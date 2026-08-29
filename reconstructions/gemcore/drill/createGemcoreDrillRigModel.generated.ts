import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { BokehPass } from 'three/examples/jsm/postprocessing/BokehPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

export type ProceduralModelOptions = {
  wireframe?: boolean;
  castShadow?: boolean;
  receiveShadow?: boolean;
  textureSize?: number;
  textureAnisotropy?: number;
  qualityPriority?: 'reference-fidelity' | 'balanced';
};

export type ProceduralModelRuntime = {
  nodes: Record<string, THREE.Object3D>;
  meshes: Record<string, THREE.Mesh>;
  sockets: Record<string, THREE.Object3D>;
  colliders: Record<string, unknown>;
  destructionGroups: Record<string, THREE.Object3D[]>;
};

type SculptMaterialSpec = Record<string, any>;

function hashString(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function readLayerNumber(value: unknown, keys: string[], fallback: number): number {
  if (typeof value === 'number') return value;
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    for (const key of keys) {
      if (typeof record[key] === 'number') return record[key] as number;
    }
  }
  return fallback;
}

function hexToRgb(hex: string): [number, number, number] {
  const normalized = /^#[0-9a-f]{3}$/i.test(hex)
    ? '#' + hex.slice(1).split('').map((part) => part + part).join('')
    : hex;
  const value = /^#[0-9a-f]{6}$/i.test(normalized) ? Number.parseInt(normalized.slice(1), 16) : 0x8a7a5f;
  return [clampAlbedoChannel((value >> 16) & 255), clampAlbedoChannel((value >> 8) & 255), clampAlbedoChannel(value & 255)];
}

function materialPalette(spec: SculptMaterialSpec): string[] {
  const palette = spec.colorVariation?.palette;
  if (Array.isArray(palette) && palette.length > 0) return palette.filter((value) => typeof value === 'string');
  const secondary = spec.albedo?.secondary;
  const colors = [spec.baseColor ?? spec.color ?? spec.albedo?.dominant, ...(Array.isArray(secondary) ? secondary : [])];
  return colors.filter((value): value is string => typeof value === 'string' && value.startsWith('#'));
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function clampAlbedoChannel(value: number): number {
  return Math.max(30, Math.min(240, Math.round(value)));
}

function clampPbrF0(value: number): number {
  return Math.max(0.02, Math.min(1, value));
}

function clampPbrIor(value: number): number {
  return Math.max(1, Math.min(2.5, value));
}

function clampPbrMetalness(value: number): number {
  return value >= 0.5 ? 1 : 0;
}

function clampedAlbedoColor(spec: SculptMaterialSpec): THREE.Color {
  const source = typeof spec.baseColor === 'string' ? spec.baseColor : '#8A7A5F';
  // setStyle with an explicit SRGBColorSpace, NOT the numeric constructor.
  //
  // `new THREE.Color(r, g, b)` treats its arguments as LINEAR working-space components,
  // while an authored `baseColor` hex is sRGB. Feeding one to the other skipped the
  // transfer function and lifted every dark albedo: #2e2a28, authored as a near-black
  // vinyl, rendered at roughly sRGB 0.46 — a mid grey. The error is largest exactly where
  // it matters most, because the transfer curve is steepest near black.
  return new THREE.Color().setStyle(source, THREE.SRGBColorSpace);
}

function smoothCurve(value: number): number {
  return value * value * (3 - 2 * value);
}

function periodicHash(x: number, y: number, seed: number, periodX: number, periodY: number): number {
  const wrappedX = ((x % periodX) + periodX) % periodX;
  const wrappedY = ((y % periodY) + periodY) % periodY;
  let value = Math.imul(wrappedX + seed * 17, 374761393) ^ Math.imul(wrappedY + seed * 31, 668265263);
  value = Math.imul(value ^ (value >>> 13), 1274126177);
  return ((value ^ (value >>> 16)) >>> 0) / 4294967295;
}

function periodicValueNoise(u: number, v: number, seed: number, periodX: number, periodY: number): number {
  const x = u * periodX;
  const y = v * periodY;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const tx = smoothCurve(x - x0);
  const ty = smoothCurve(y - y0);
  const a = periodicHash(x0, y0, seed, periodX, periodY);
  const b = periodicHash(x0 + 1, y0, seed, periodX, periodY);
  const c = periodicHash(x0, y0 + 1, seed, periodX, periodY);
  const d = periodicHash(x0 + 1, y0 + 1, seed, periodX, periodY);
  return THREE.MathUtils.lerp(THREE.MathUtils.lerp(a, b, tx), THREE.MathUtils.lerp(c, d, tx), ty);
}

type SurfaceBand = {
  frequency: number;
  amplitude: number;
  stretchX: number;
  stretchY: number;
  ridge: boolean;
};

function surfaceBands(spec: SculptMaterialSpec): SurfaceBand[] {
  const source = Array.isArray(spec.surfaceFrequencyBands) ? spec.surfaceFrequencyBands : [];
  const parsed = source.flatMap((item: unknown) => {
    if (!item || typeof item !== 'object') return [];
    const band = item as Record<string, unknown>;
    const frequency = typeof band.frequency === 'number' ? band.frequency : 0;
    const amplitude = typeof band.amplitude === 'number' ? band.amplitude : 0;
    if (frequency <= 0 || amplitude <= 0) return [];
    const stretch = Array.isArray(band.stretch) ? band.stretch : [1, 1];
    const description = `${String(band.pattern ?? '')} ${String(band.role ?? '')}`.toLowerCase();
    return [{
      frequency,
      amplitude,
      stretchX: typeof stretch[0] === 'number' ? Math.max(0.1, stretch[0]) : 1,
      stretchY: typeof stretch[1] === 'number' ? Math.max(0.1, stretch[1]) : 1,
      ridge: /(ridge|groove|grain|fiber|striated|crack)/.test(description),
    }];
  });
  return parsed.length > 0 ? parsed : [
    { frequency: 2, amplitude: 0.42, stretchX: 1, stretchY: 1, ridge: false },
    { frequency: 12, amplitude: 0.22, stretchX: 1, stretchY: 1, ridge: false },
    { frequency: 56, amplitude: 0.08, stretchX: 1, stretchY: 1, ridge: false },
  ];
}

function sampleSurface(u: number, v: number, bands: SurfaceBand[], seed: number): number {
  let value = 0;
  let weight = 0;
  for (let index = 0; index < bands.length; index += 1) {
    const band = bands[index];
    const periodX = Math.max(1, Math.round(band.frequency * band.stretchX));
    const periodY = Math.max(1, Math.round(band.frequency * band.stretchY));
    let sample = periodicValueNoise(u, v, seed + index * 1013, periodX, periodY);
    if (band.ridge) sample = 1 - Math.abs(sample * 2 - 1);
    value += sample * band.amplitude;
    weight += band.amplitude;
  }
  return weight > 0 ? clamp01(value / weight) : 0.5;
}

function mixPalette(colors: [number, number, number][], value: number): [number, number, number] {
  if (colors.length === 1) return colors[0];
  const scaled = clamp01(value) * (colors.length - 1);
  const index = Math.min(colors.length - 2, Math.floor(scaled));
  const mix = scaled - index;
  const a = colors[index];
  const b = colors[index + 1];
  return [
    Math.round(THREE.MathUtils.lerp(a[0], b[0], mix)),
    Math.round(THREE.MathUtils.lerp(a[1], b[1], mix)),
    Math.round(THREE.MathUtils.lerp(a[2], b[2], mix)),
  ];
}

type ColorGradientStop = { offset: number; color: string };
type ColorGradientSpec = {
  type: 'linear' | 'radial';
  axis: [number, number];
  stops: ColorGradientStop[];
};

function parseRgba(value: string): [number, number, number] {
  const match = /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(value);
  if (!match) return [138, 122, 95];
  return [clampAlbedoChannel(Number(match[1])), clampAlbedoChannel(Number(match[2])), clampAlbedoChannel(Number(match[3]))];
}

// Analytical per-pixel gradient sample. The extraction schema's colorGradient carries
// exact rgba(...) stop colors (see extract_part_color_recipe.py), so this samples the
// same trend directly in JS math rather than round-tripping through a Canvas 2D
// createLinearGradient/createRadialGradient object — same visual result, and it composes
// directly with the existing noise/height-correlated colorVariation blend below.
function sampleColorGradient(gradient: ColorGradientSpec, u: number, v: number): [number, number, number] {
  const stops = gradient.stops.length >= 2 ? gradient.stops : [{ offset: 0, color: 'rgba(138,122,95,1)' }, { offset: 1, color: 'rgba(138,122,95,1)' }];
  let t: number;
  if (gradient.type === 'radial') {
    const [cx, cy] = gradient.axis;
    const dx = u - cx;
    const dy = v - cy;
    const maxRadius = Math.max(0.001, Math.hypot(Math.max(cx, 1 - cx), Math.max(cy, 1 - cy)));
    t = clamp01(Math.hypot(dx, dy) / maxRadius);
  } else {
    const [ax, ay] = gradient.axis;
    const projection = (u - 0.5) * ax + (v - 0.5) * ay;
    const maxProjection = 0.5 * (Math.abs(ax) + Math.abs(ay)) || 0.5;
    t = clamp01(projection / maxProjection + 0.5);
  }
  const scaled = t * (stops.length - 1);
  const index = Math.min(stops.length - 2, Math.max(0, Math.floor(scaled)));
  const mix = scaled - index;
  const a = parseRgba(stops[index].color);
  const b = parseRgba(stops[index + 1].color);
  return [
    THREE.MathUtils.lerp(a[0], b[0], mix),
    THREE.MathUtils.lerp(a[1], b[1], mix),
    THREE.MathUtils.lerp(a[2], b[2], mix),
  ];
}

function writePixel(data: Uint8ClampedArray, offset: number, red: number, green: number, blue: number): void {
  data[offset] = Math.max(0, Math.min(255, Math.round(red)));
  data[offset + 1] = Math.max(0, Math.min(255, Math.round(green)));
  data[offset + 2] = Math.max(0, Math.min(255, Math.round(blue)));
  data[offset + 3] = 255;
}

function makeCanvas(size: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  return canvas;
}

function createMapTexture(
  canvas: HTMLCanvasElement,
  colorSpace: THREE.ColorSpace,
  spec: SculptMaterialSpec,
  options: ProceduralModelOptions,
): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
  const projection = spec.textureProjection && typeof spec.textureProjection === 'object' ? spec.textureProjection : {};
  const repeat = Array.isArray(projection.repeat) ? projection.repeat : [2, 2];
  texture.colorSpace = colorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(
    typeof repeat[0] === 'number' ? repeat[0] : 2,
    typeof repeat[1] === 'number' ? repeat[1] : 2,
  );
  texture.anisotropy = Math.max(1, Math.round(options.textureAnisotropy ?? projection.anisotropy ?? 8));
  texture.needsUpdate = true;
  return texture;
}

type ProceduralTextureSet = {
  albedo: THREE.Texture;
  roughness: THREE.Texture;
  height: THREE.Texture;
  normal: THREE.Texture;
  ao: THREE.Texture;
  source: 'reference-pixel-extraction' | 'procedural';
};

function referenceMapUrl(spec: SculptMaterialSpec, channel: string): string | null {
  const reference = spec.referencePbr;
  if (!reference || typeof reference !== 'object') return null;
  if (reference.usable === false) return null;
  const confidence = typeof reference.confidence === 'number'
    ? reference.confidence
    : (typeof reference.estimatedFidelity === 'number' ? reference.estimatedFidelity : 0);
  const threshold = typeof reference.targetThreshold === 'number' ? reference.targetThreshold : 0.7;
  if (confidence < threshold) return null;
  const maps = reference.maps;
  if (!maps || typeof maps !== 'object') return null;
  const map = (maps as Record<string, unknown>)[channel];
  if (!map || typeof map !== 'object') return null;
  const record = map as Record<string, unknown>;
  const url = typeof record.url === 'string' && record.url.trim() ? record.url : record.path;
  return typeof url === 'string' && url.trim() ? url : null;
}

function createLoadedMapTexture(
  url: string,
  colorSpace: THREE.ColorSpace,
  spec: SculptMaterialSpec,
  options: ProceduralModelOptions,
): THREE.Texture {
  const texture = new THREE.TextureLoader().load(url);
  const projection = spec.textureProjection && typeof spec.textureProjection === 'object' ? spec.textureProjection : {};
  const repeat = Array.isArray(projection.repeat) ? projection.repeat : [1, 1];
  texture.colorSpace = colorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(
    typeof repeat[0] === 'number' ? repeat[0] : 1,
    typeof repeat[1] === 'number' ? repeat[1] : 1,
  );
  texture.anisotropy = Math.max(1, Math.round(options.textureAnisotropy ?? projection.anisotropy ?? 8));
  texture.needsUpdate = true;
  return texture;
}

function makeReferenceTextureSet(spec: SculptMaterialSpec, options: ProceduralModelOptions): ProceduralTextureSet | null {
  const albedo = referenceMapUrl(spec, 'albedo');
  const roughness = referenceMapUrl(spec, 'roughness');
  const height = referenceMapUrl(spec, 'height');
  const normal = referenceMapUrl(spec, 'normal');
  const ao = referenceMapUrl(spec, 'ao');
  if (!albedo || !roughness || !height || !normal || !ao) return null;
  return {
    albedo: createLoadedMapTexture(albedo, THREE.SRGBColorSpace, spec, options),
    roughness: createLoadedMapTexture(roughness, THREE.NoColorSpace, spec, options),
    height: createLoadedMapTexture(height, THREE.NoColorSpace, spec, options),
    normal: createLoadedMapTexture(normal, THREE.NoColorSpace, spec, options),
    ao: createLoadedMapTexture(ao, THREE.NoColorSpace, spec, options),
    source: 'reference-pixel-extraction',
  };
}

function makeProceduralTextureSet(
  id: string,
  spec: SculptMaterialSpec,
  options: ProceduralModelOptions,
): ProceduralTextureSet | null {
  if (typeof document === 'undefined') return null;
  const qualityFirst = (options.qualityPriority ?? 'reference-fidelity') === 'reference-fidelity';
  const requested = options.textureSize ?? spec.textureResolution;
  const requestedSize = typeof requested === 'number' && Number.isFinite(requested)
    ? requested
    : (qualityFirst ? 1024 : 512);
  const size = Math.max(256, Math.min(2048, 2 ** Math.round(Math.log2(requestedSize))));
  const canvases = {
    albedo: makeCanvas(size),
    roughness: makeCanvas(size),
    height: makeCanvas(size),
    normal: makeCanvas(size),
    ao: makeCanvas(size),
  };
  const contexts = {
    albedo: canvases.albedo.getContext('2d'),
    roughness: canvases.roughness.getContext('2d'),
    height: canvases.height.getContext('2d'),
    normal: canvases.normal.getContext('2d'),
    ao: canvases.ao.getContext('2d'),
  };
  if (!contexts.albedo || !contexts.roughness || !contexts.height || !contexts.normal || !contexts.ao) return null;
  const images = {
    albedo: contexts.albedo.createImageData(size, size),
    roughness: contexts.roughness.createImageData(size, size),
    height: contexts.height.createImageData(size, size),
    normal: contexts.normal.createImageData(size, size),
    ao: contexts.ao.createImageData(size, size),
  };
  const seed = hashString(id);
  const bands = surfaceBands(spec);
  const heightField = new Float32Array(size * size);
  const roughnessField = new Float32Array(size * size);
  const palette = materialPalette(spec);
  const fallback = typeof spec.baseColor === 'string' ? spec.baseColor : '#8A7A5F';
  const colors = (palette.length >= 2 ? palette : [fallback, '#6E614B', '#A08F70']).map(hexToRgb);
  const baseRoughness = clamp01(readLayerNumber(spec.roughness, ['base'], 0.76));
  const roughnessVariation = clamp01(readLayerNumber(spec.roughness, ['variation'], 0.18));
  const colorAmplitude = clamp01(readLayerNumber(spec.colorVariation, ['amplitude', 'variation'], 0.18));
  const heightCorrelation = clamp01(readLayerNumber(spec.colorVariation, ['heightCorrelation'], 0.3));
  const colorGradient: ColorGradientSpec | undefined = spec.colorGradient;
  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const index = y * size + x;
      const height = sampleSurface(u, v, bands, seed + 101);
      const roughNoise = sampleSurface(u, v, bands, seed + 7001);
      const colorNoise = sampleSurface(u, v, bands, seed + 15013);
      heightField[index] = height;
      roughnessField[index] = clamp01(baseRoughness + (roughNoise - 0.5) * roughnessVariation * 2);
      let color: [number, number, number];
      if (colorGradient) {
        // Evidence-derived spatial gradient (Plan 1.3 Workstream C) takes priority
        // over the noise-based palette blend below — it is a measured trend, not a guess.
        color = sampleColorGradient(colorGradient, u, v);
      } else {
        const paletteValue = clamp01(
          0.5 + (colorNoise - 0.5) * colorAmplitude * 2 + (height - 0.5) * heightCorrelation
        );
        color = mixPalette(colors, paletteValue);
      }
      writePixel(images.albedo.data, index * 4, color[0], color[1], color[2]);
    }
  }
  const normalStrength = Math.max(0.05, readLayerNumber(spec.normal, ['strength', 'amplitude'], 0.35));
  const aoStrength = clamp01(readLayerNumber(spec.ambientOcclusion, ['cavityStrength', 'strength'], 0.35));
  for (let y = 0; y < size; y += 1) {
    const up = ((y - 1 + size) % size) * size;
    const down = ((y + 1) % size) * size;
    for (let x = 0; x < size; x += 1) {
      const left = (x - 1 + size) % size;
      const right = (x + 1) % size;
      const index = y * size + x;
      const center = heightField[index];
      const dx = (heightField[y * size + right] - heightField[y * size + left]) * normalStrength * 6;
      const dy = (heightField[down + x] - heightField[up + x]) * normalStrength * 6;
      const inverseLength = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const normalX = -dx * inverseLength;
      const normalY = -dy * inverseLength;
      const normalZ = inverseLength;
      const neighborAverage = (
        heightField[y * size + left] + heightField[y * size + right]
        + heightField[up + x] + heightField[down + x]
      ) * 0.25;
      const cavity = Math.max(0, neighborAverage - center);
      const ao = clamp01(1 - aoStrength * (cavity * 12 + (1 - center) * 0.16));
      const offset = index * 4;
      const heightByte = center * 255;
      const roughnessByte = roughnessField[index] * 255;
      writePixel(images.height.data, offset, heightByte, heightByte, heightByte);
      writePixel(images.roughness.data, offset, roughnessByte, roughnessByte, roughnessByte);
      writePixel(
        images.normal.data, offset,
        (normalX * 0.5 + 0.5) * 255,
        (normalY * 0.5 + 0.5) * 255,
        (normalZ * 0.5 + 0.5) * 255,
      );
      writePixel(images.ao.data, offset, ao * 255, ao * 255, ao * 255);
    }
  }
  contexts.albedo.putImageData(images.albedo, 0, 0);
  contexts.roughness.putImageData(images.roughness, 0, 0);
  contexts.height.putImageData(images.height, 0, 0);
  contexts.normal.putImageData(images.normal, 0, 0);
  contexts.ao.putImageData(images.ao, 0, 0);
  return {
    albedo: createMapTexture(canvases.albedo, THREE.SRGBColorSpace, spec, options),
    roughness: createMapTexture(canvases.roughness, THREE.NoColorSpace, spec, options),
    height: createMapTexture(canvases.height, THREE.NoColorSpace, spec, options),
    normal: createMapTexture(canvases.normal, THREE.NoColorSpace, spec, options),
    ao: createMapTexture(canvases.ao, THREE.NoColorSpace, spec, options),
    source: 'procedural',
  };
}

function createSculptMaterial(id: string, spec: SculptMaterialSpec, options: ProceduralModelOptions, denseComponent = false): THREE.MeshPhysicalMaterial {
  // A material that declares -- with evidence -- that its subject carries no texture
  // detail gets NO texture set. Synthesising one anyway is not a harmless default: the
  // branch below then forces color to white and roughness to 1 and reads both from the
  // generated maps, so the authored albedo and the reference-derived roughness are both
  // discarded, and the model gains mottling the reference does not have. Measured on the
  // tuxedo cat, whose black fur rendered as speckled grey-and-white from a palette that
  // only ever described two flat regions.
  const textureless = (spec.textureless as { declared?: boolean } | undefined)?.declared === true;
  const textures = textureless
    ? null
    : makeReferenceTextureSet(spec, options) ?? makeProceduralTextureSet(id, spec, options);
  const material = new THREE.MeshPhysicalMaterial({
    color: textures ? 0xffffff : clampedAlbedoColor(spec),
    roughness: textures ? 1 : clamp01(readLayerNumber(spec.roughness, ['base'], 0.76)),
    metalness: clampPbrMetalness(readLayerNumber(spec.metalness, ['base'], 0.0)),
    clearcoat: clamp01(readLayerNumber(spec.clearcoat, ['base', 'amount'], 0)),
    clearcoatRoughness: clamp01(readLayerNumber(spec.clearcoatRoughness, ['base'], 0.25)),
    transmission: clamp01(readLayerNumber(spec.transmission, ['base', 'amount'], 0)),
    ior: clampPbrIor(readLayerNumber(spec.ior, ['base', 'value'], 1.5)),
    thickness: Math.max(0, readLayerNumber(spec.thickness, ['base', 'amount'], 0)),
    attenuationDistance: Math.max(0.001, readLayerNumber(spec.attenuationDistance, ['base', 'value'], Infinity)),
    attenuationColor: new THREE.Color(typeof spec.attenuationColor === 'string' ? spec.attenuationColor : '#ffffff'),
    sheen: clamp01(readLayerNumber(spec.sheen, ['base', 'amount'], 0)),
    sheenColor: new THREE.Color(typeof spec.sheenColor === 'string' ? spec.sheenColor : '#ffffff'),
    sheenRoughness: clamp01(readLayerNumber(spec.sheenRoughness, ['base'], 1.0)),
    iridescence: clamp01(readLayerNumber(spec.iridescence, ['base', 'amount'], 0)),
    iridescenceIOR: clampPbrIor(readLayerNumber(spec.iridescenceIOR, ['base', 'value'], 1.3)),
    anisotropy: clamp01(readLayerNumber(spec.anisotropy, ['base', 'amount'], 0)),
    anisotropyRotation: readLayerNumber(spec.anisotropy, ['rotation'], 0),
    specularIntensity: clampPbrF0(readLayerNumber(spec.specularF0 ?? spec.f0 ?? spec.specularIntensity, ['base', 'value'], 1.0)),
    specularColor: new THREE.Color(typeof spec.specularColor === 'string' ? spec.specularColor : '#ffffff'),
    emissive: new THREE.Color(typeof spec.emissive === 'string' ? spec.emissive : '#000000'),
    emissiveIntensity: Math.max(0, readLayerNumber(spec.emissiveIntensity, ['base'], 1.0)),
    opacity: clamp01(readLayerNumber(spec.opacity, ['base'], 1)),
    transparent: readLayerNumber(spec.transmission, ['base', 'amount'], 0) > 0 || readLayerNumber(spec.opacity, ['base'], 1) < 1,
    alphaTest: Math.max(0, readLayerNumber(spec.alpha, ['cutoff', 'alphaTest'], 0)),
    wireframe: options.wireframe ?? false,
    side: spec.doubleSided === true ? THREE.DoubleSide : THREE.FrontSide,
    flatShading: spec.flatShading === true,
  });
  if (textures) {
    material.map = textures.albedo;
    material.roughnessMap = textures.roughness;
    material.normalMap = textures.normal;
    material.normalScale.setScalar(Math.max(0.05, readLayerNumber(spec.normal, ['strength', 'amplitude'], 0.35)));
    material.aoMap = textures.ao;
    material.aoMap.channel = 0;
    material.aoMapIntensity = readLayerNumber(spec.ambientOcclusion, ['cavityStrength', 'strength'], 0.35);
    const denseMesh = denseComponent || spec.denseMesh === true || spec.geometryDensity === 'dense' || spec.topologyClass === 'dense';
    const bumpScale = Math.max(0, readLayerNumber(spec.bump, ['amplitude', 'strength'], 0));
    const effectiveBumpScale = denseMesh ? Math.max(0.05, bumpScale) : bumpScale;
    if (effectiveBumpScale > 0) {
      material.bumpMap = textures.height;
      material.bumpScale = effectiveBumpScale;
    }
    const displacementScale = Math.max(0, readLayerNumber(spec.displacement, ['amplitude', 'strength'], 0));
    const effectiveDisplacementScale = denseMesh ? Math.max(0.005, displacementScale) : displacementScale;
    if (effectiveDisplacementScale > 0) {
      material.displacementMap = textures.height;
      material.displacementScale = effectiveDisplacementScale;
      material.displacementBias = -effectiveDisplacementScale * 0.5;
    }
  }
  material.envMapIntensity = readLayerNumber(spec, ['envMapIntensity'], 0.8);
  material.userData.sculptMaterial = spec;
  material.userData.proceduralMapsIndependent = true;
  material.userData.pbrConstraints = { albedoRange: [30, 240], binaryMetalness: true, f0Range: [0.02, 1], iorRange: [1, 2.5] };
  material.userData.pbrTextureSource = textures?.source ?? 'flat-fallback';
  material.userData.referencePbr = spec.referencePbr ?? null;
  material.userData.referenceMaterialId = spec.referenceMaterialId ?? spec.materialReference?.profileId ?? null;
  material.userData.materialEvidence = spec.materialEvidence ?? null;
  material.userData.validationViews = spec.materialReference?.validationViews ?? [];
  material.needsUpdate = true;
  return material;
}

type AttachmentEndpoint = {
  start: THREE.Vector3;
  midpoint: THREE.Vector3;
  quaternion: THREE.Quaternion;
  length: number;
  baseRadius: number;
  endRadius: number;
};

function readVector3(value: unknown, fallback: [number, number, number]): THREE.Vector3 {
  if (Array.isArray(value) && value.length === 3 && value.every((item) => typeof item === 'number')) {
    return new THREE.Vector3(value[0], value[1], value[2]);
  }
  return new THREE.Vector3(fallback[0], fallback[1], fallback[2]);
}

function readNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function makeAttachmentEndpoint(attachment: unknown): AttachmentEndpoint | null {
  if (!attachment || typeof attachment !== 'object') return null;
  const record = attachment as Record<string, unknown>;
  const start = readVector3(record.localStart, [0, 0, 0]);
  const end = readVector3(record.localEnd, [0, 1, 0]);
  const delta = end.clone().sub(start);
  const length = delta.length();
  if (length <= 0.0001) return null;
  const direction = delta.clone().normalize();
  const quaternion = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction);
  const baseRadius = Math.max(0.005, readNumber(record.baseRadius, 0.06));
  const endRadius = Math.max(0.003, readNumber(record.endRadius, baseRadius * 0.55));
  return {
    start,
    midpoint: delta.multiplyScalar(0.5),
    quaternion,
    length,
    baseRadius,
    endRadius,
  };
}

// Generated from ObjectSculptSpec target: GemCore Drill Rig
// Sculpt build pass: blockout
// This factory is intentionally pass-gated. Finish browser screenshot review before unlocking deeper passes.
export function createGemCoreDrillRigModel(options: ProceduralModelOptions = {}): THREE.Group {
  const root = new THREE.Group();
  root.name = "GemCore Drill Rig";
  root.userData.reconstructionEvidence = {"itemFamily": null, "subtype": null, "componentAdapter": null, "route": null, "exactnessTier": null, "referenceCamera": {"solved": false, "fovDegrees": 40.0, "aspect": 1.0, "orientation": {"yaw": 0.0, "pitch": 0.0, "roll": 0.0}, "positionHint": [0.0, 0.0, 3.0], "note": "For likeness work, solve the reference camera (forge/stage1_intake/solve_camera_pose.py) so the review render aligns with the photo and the reference can be projected. Confirm by overlay review."}, "approximationNotes": []};
  root.userData.materialPipeline = {};
  root.userData.materialReferenceRegistry = null;

  const materialMap: Record<string, THREE.Material> = {};
  materialMap["hull-paint"] = createSculptMaterial(
    "hull-paint",
    {"id": "hull-paint", "name": "Caterpillar yellow hull paint", "type": "physical", "shaderModel": "MeshPhysicalMaterial", "qualityTier": "hero", "baseColor": "#FDE94F", "color": "#FDE94F", "albedo": {"dominant": "#FDE94F", "secondary": ["#E8C42A", "#FFF7A0"], "samplingNotes": "Sampled from the GemCore library-capsule illustration; lighting removed by choosing mid-tone cel fills, not highlight pixels."}, "colorVariation": {"palette": ["#FDE94F", "#E8C42A", "#FFF7A0"], "pattern": "hard-region", "amplitude": 0.08, "regionalMasks": ["seam-darken"]}, "roughness": {"base": 0.42, "variation": 0.06, "map": "independent-cel-fill", "localResponse": "slightly lower roughness on highlight facets"}, "metalness": {"base": 0.04, "variation": 0.0}, "clearcoat": 0.15, "clearcoatRoughness": 0.2, "emissive": "#000000", "emissiveIntensity": 0.0, "transmission": 0.0, "thickness": 0.0, "ior": 1.5, "ambientOcclusion": {"cavityStrength": 0.2, "contactShadowBias": 0.25, "notes": "Darken inset ports, crystal roots, and hull/drill collar."}, "wear": {"edgeWear": 0.0, "scratches": [], "chips": []}, "dirt": {"amount": 0.0, "cavityBias": 0.0, "color": "#2F2A22"}, "localOverrides": [{"id": "hatch-shadow", "region": "front inset", "roughness": 0.5, "color": "#E0B81C"}], "textureless": {"declared": true, "evidence": ["library-capsule-2x.jpg and hero-capsule.jpg: cel-shaded illustration with flat colour regions and hard black outlines", "no grain, print, pore, or photographic microstructure is resolvable on the hull, drill, crystals, or craft"]}, "shaderNotes": ["Cel-shaded reconstruction: MeshToonMaterial or MeshPhysicalMaterial with a hard outline hull.", "Do not invent photographic grain. Colour regions are flat with black contour."], "notes": "Caterpillar yellow hull paint"},
    options
  );
  materialMap["drill-metal"] = createSculptMaterial(
    "drill-metal",
    {"id": "drill-metal", "name": "Spiral drill metal", "type": "physical", "shaderModel": "MeshPhysicalMaterial", "qualityTier": "hero", "baseColor": "#141416", "color": "#141416", "albedo": {"dominant": "#141416", "secondary": ["#F5F5F5", "#2A2A30"], "samplingNotes": "Sampled from the GemCore library-capsule illustration; lighting removed by choosing mid-tone cel fills, not highlight pixels."}, "colorVariation": {"palette": ["#141416", "#F5F5F5", "#2A2A30"], "pattern": "hard-region", "amplitude": 0.08, "regionalMasks": ["seam-darken"]}, "roughness": {"base": 0.22, "variation": 0.06, "map": "independent-cel-fill", "localResponse": "slightly lower roughness on highlight facets"}, "metalness": {"base": 0.55, "variation": 0.0}, "clearcoat": 0.0, "clearcoatRoughness": 0.2, "emissive": "#000000", "emissiveIntensity": 0.0, "transmission": 0.0, "thickness": 0.0, "ior": 1.5, "ambientOcclusion": {"cavityStrength": 0.2, "contactShadowBias": 0.25, "notes": "Darken inset ports, crystal roots, and hull/drill collar."}, "wear": {"edgeWear": 0.0, "scratches": [], "chips": []}, "dirt": {"amount": 0.0, "cavityBias": 0.0, "color": "#2F2A22"}, "localOverrides": [{"id": "drill-highlight-streak", "region": "leading helical facet", "roughness": 0.08, "color": "#FFFFFF"}], "textureless": {"declared": true, "evidence": ["library-capsule-2x.jpg and hero-capsule.jpg: cel-shaded illustration with flat colour regions and hard black outlines", "no grain, print, pore, or photographic microstructure is resolvable on the hull, drill, crystals, or craft"]}, "shaderNotes": ["Cel-shaded reconstruction: MeshToonMaterial or MeshPhysicalMaterial with a hard outline hull.", "Do not invent photographic grain. Colour regions are flat with black contour."], "notes": "Spiral drill metal"},
    options
  );
  materialMap["canopy-glass"] = createSculptMaterial(
    "canopy-glass",
    {"id": "canopy-glass", "name": "Wrap canopy glass", "type": "physical", "shaderModel": "MeshPhysicalMaterial", "qualityTier": "hero", "baseColor": "#BAE6F2", "color": "#BAE6F2", "albedo": {"dominant": "#BAE6F2", "secondary": ["#FFFFFF", "#7FB7C9"], "samplingNotes": "Sampled from the GemCore library-capsule illustration; lighting removed by choosing mid-tone cel fills, not highlight pixels."}, "colorVariation": {"palette": ["#BAE6F2", "#FFFFFF", "#7FB7C9"], "pattern": "hard-region", "amplitude": 0.08, "regionalMasks": ["seam-darken"]}, "roughness": {"base": 0.08, "variation": 0.06, "map": "independent-cel-fill", "localResponse": "slightly lower roughness on highlight facets"}, "metalness": {"base": 0.0, "variation": 0.0}, "clearcoat": 0.4, "clearcoatRoughness": 0.2, "emissive": "#000000", "emissiveIntensity": 0.0, "transmission": 0.55, "thickness": 0.12, "ior": 1.45, "ambientOcclusion": {"cavityStrength": 0.2, "contactShadowBias": 0.25, "notes": "Darken inset ports, crystal roots, and hull/drill collar."}, "wear": {"edgeWear": 0.0, "scratches": [], "chips": []}, "dirt": {"amount": 0.0, "cavityBias": 0.0, "color": "#2F2A22"}, "localOverrides": [], "textureless": {"declared": true, "evidence": ["library-capsule-2x.jpg and hero-capsule.jpg: cel-shaded illustration with flat colour regions and hard black outlines", "no grain, print, pore, or photographic microstructure is resolvable on the hull, drill, crystals, or craft"]}, "shaderNotes": ["Cel-shaded reconstruction: MeshToonMaterial or MeshPhysicalMaterial with a hard outline hull.", "Do not invent photographic grain. Colour regions are flat with black contour."], "notes": "Wrap canopy glass"},
    options
  );
  materialMap["pilot-vinyl"] = createSculptMaterial(
    "pilot-vinyl",
    {"id": "pilot-vinyl", "name": "Pilot vinyl", "type": "physical", "shaderModel": "MeshPhysicalMaterial", "qualityTier": "hero", "baseColor": "#FAFAFC", "color": "#FAFAFC", "albedo": {"dominant": "#FAFAFC", "secondary": ["#F49AB0", "#111111"], "samplingNotes": "Sampled from the GemCore library-capsule illustration; lighting removed by choosing mid-tone cel fills, not highlight pixels."}, "colorVariation": {"palette": ["#FAFAFC", "#F49AB0", "#111111"], "pattern": "hard-region", "amplitude": 0.08, "regionalMasks": ["seam-darken"]}, "roughness": {"base": 0.48, "variation": 0.06, "map": "independent-cel-fill", "localResponse": "slightly lower roughness on highlight facets"}, "metalness": {"base": 0.0, "variation": 0.0}, "clearcoat": 0.0, "clearcoatRoughness": 0.2, "emissive": "#000000", "emissiveIntensity": 0.0, "transmission": 0.0, "thickness": 0.0, "ior": 1.5, "ambientOcclusion": {"cavityStrength": 0.2, "contactShadowBias": 0.25, "notes": "Darken inset ports, crystal roots, and hull/drill collar."}, "wear": {"edgeWear": 0.0, "scratches": [], "chips": []}, "dirt": {"amount": 0.0, "cavityBias": 0.0, "color": "#2F2A22"}, "localOverrides": [{"id": "cheek-blush", "region": "cheeks", "color": "#F49AB0"}], "textureless": {"declared": true, "evidence": ["library-capsule-2x.jpg and hero-capsule.jpg: cel-shaded illustration with flat colour regions and hard black outlines", "no grain, print, pore, or photographic microstructure is resolvable on the hull, drill, crystals, or craft"]}, "shaderNotes": ["Cel-shaded reconstruction: MeshToonMaterial or MeshPhysicalMaterial with a hard outline hull.", "Do not invent photographic grain. Colour regions are flat with black contour."], "notes": "Pilot vinyl"},
    options
  );
  materialMap["spark-emissive"] = createSculptMaterial(
    "spark-emissive",
    {"id": "spark-emissive", "name": "Impact spark", "type": "physical", "shaderModel": "MeshPhysicalMaterial", "qualityTier": "hero", "baseColor": "#FFE27A", "color": "#FFE27A", "albedo": {"dominant": "#FFE27A", "secondary": ["#FFB030", "#FFFFFF"], "samplingNotes": "Sampled from the GemCore library-capsule illustration; lighting removed by choosing mid-tone cel fills, not highlight pixels."}, "colorVariation": {"palette": ["#FFE27A", "#FFB030", "#FFFFFF"], "pattern": "hard-region", "amplitude": 0.08, "regionalMasks": ["seam-darken"]}, "roughness": {"base": 0.35, "variation": 0.06, "map": "independent-cel-fill", "localResponse": "slightly lower roughness on highlight facets"}, "metalness": {"base": 0.0, "variation": 0.0}, "clearcoat": 0.0, "clearcoatRoughness": 0.2, "emissive": "#FFE27A", "emissiveIntensity": 2.4, "transmission": 0.0, "thickness": 0.0, "ior": 1.5, "ambientOcclusion": {"cavityStrength": 0.2, "contactShadowBias": 0.25, "notes": "Darken inset ports, crystal roots, and hull/drill collar."}, "wear": {"edgeWear": 0.0, "scratches": [], "chips": []}, "dirt": {"amount": 0.0, "cavityBias": 0.0, "color": "#2F2A22"}, "localOverrides": [{"id": "indicator-glow", "region": "side pills", "emissive": "#FF4B4B", "roughness": 0.3}], "textureless": {"declared": true, "evidence": ["library-capsule-2x.jpg and hero-capsule.jpg: cel-shaded illustration with flat colour regions and hard black outlines", "no grain, print, pore, or photographic microstructure is resolvable on the hull, drill, crystals, or craft"]}, "shaderNotes": ["Cel-shaded reconstruction: MeshToonMaterial or MeshPhysicalMaterial with a hard outline hull.", "Do not invent photographic grain. Colour regions are flat with black contour."], "notes": "Impact spark"},
    options
  );

  const nodes: Record<string, THREE.Object3D> = { root };
  const meshes: Record<string, THREE.Mesh> = {};
  const sockets: Record<string, THREE.Object3D> = {};
  const colliders: Record<string, unknown> = {};
  const destructionGroups: Record<string, THREE.Object3D[]> = {};

  const endpoint_hull_0 = makeAttachmentEndpoint(null);
  const node_hull_0 = new THREE.Group();
  node_hull_0.name = "Yellow hull__pivot";
  node_hull_0.scale.set(1, 1, 1);
  if (endpoint_hull_0) {
    node_hull_0.position.copy(endpoint_hull_0.start);
    node_hull_0.rotation.set(0.0, 0.0, 0.0);
  } else {
    node_hull_0.position.set(0.0, 0.18, 0.0);
    node_hull_0.rotation.set(0.0, 0.0, 0.0);
  }
  node_hull_0.userData.sculptComponent = {"id": "hull", "name": "Yellow hull", "level": "macro", "role": "body", "importance": 0.95, "confidence": 0.84, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Yellow hull is a discrete comic-style solid assembled from a box primitive, not a continuous organic sculpt.", "geometryDescriptor": {"topologyIntent": "cel-shaded hard-surface reconstruction", "edgeTreatment": {"type": "chamfer", "bevelRadius": 0.045, "segments": 3}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "smooth vertex normals with inverted-hull outline"}, "parent": null, "attachment": null, "dimensions": {"width": 0.92, "height": 0.78, "depth": 0.72, "units": "relative", "confidence": 0.84}, "transform": {"position": [0.0, 0.18, 0.0], "rotation": [0.0, 0.0, 0.0], "scale": [0.92, 0.78, 0.72]}, "actionProfile": {"animationRole": "root", "pivot": {"mode": "center", "localPosition": [0.0, 0.0, 0.0], "axis": [0.0, 1.0, 0.0], "confidence": 0.8}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [{"id": "drill-mount", "localPosition": [0.0, -0.42, 0.06]}, {"id": "canopy-seat", "localPosition": [0.0, 0.38, 0.12]}, {"id": "light-rail", "localPosition": [0.0, 0.02, 0.0]}], "collider": {"type": "box", "offset": [0.0, 0.0, 0.0], "scale": [1.0, 1.0, 1.0], "isTrigger": false, "notes": "box proxy"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "hull", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "hull-paint"}}, "material": "hull-paint", "materialLayers": ["hull-paint"], "deformations": [], "joints": [], "seams": [], "localFeatures": [{"id": "hull-chamfer", "kind": "bevel", "description": "Soft chamfer on the yellow hull so the silhouette is rounded, not cubic.", "placement": "outer box edges", "size": 0.05, "orientation": "object-space", "geometryEffect": true, "materialEffect": false, "confidence": 0.88}, {"id": "hull-panel-line", "kind": "linework", "description": "Dark inset panel line around the front hatch.", "placement": "front face", "size": 0.015, "orientation": "object-space", "geometryEffect": false, "materialEffect": true, "confidence": 0.8}, {"id": "toon-outline", "kind": "contour", "description": "Thick black inverted-hull outline on every hero part.", "placement": "silhouette", "size": 0.025, "orientation": "object-space", "geometryEffect": false, "materialEffect": true, "confidence": 0.95}], "surfaceDetail": {"macroRoughness": 0.22, "microRoughness": 0.04, "bumpAmplitude": 0.0, "normalPattern": "none — textureless cel fill", "displacementPattern": "", "occlusionPattern": "cavity darkening at seams and inset ports", "edgeWearPattern": "hard black outline instead of photographic wear", "notes": "Identity is silhouette, flat colour regions, and outline, not PBR maps."}, "evidenceRefs": ["full-object"], "details": [], "fidelityTier": "form-refinement", "colorMaterialRecipe": {"dominantAlbedo": "rgba(253, 233, 79, 1.0)", "secondaryAlbedo": "rgba(236, 196, 42, 1.0)", "materialClass": "plastic", "materialClassConfidence": 0.9}};
  node_hull_0.userData.actionProfile = {"animationRole": "root", "pivot": {"mode": "center", "localPosition": [0.0, 0.0, 0.0], "axis": [0.0, 1.0, 0.0], "confidence": 0.8}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [{"id": "drill-mount", "localPosition": [0.0, -0.42, 0.06]}, {"id": "canopy-seat", "localPosition": [0.0, 0.38, 0.12]}, {"id": "light-rail", "localPosition": [0.0, 0.02, 0.0]}], "collider": {"type": "box", "offset": [0.0, 0.0, 0.0], "scale": [1.0, 1.0, 1.0], "isTrigger": false, "notes": "box proxy"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "hull", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "hull-paint"}};
  (nodes["root"] ?? root).add(node_hull_0);
  nodes["hull"] = node_hull_0;
  const mesh_hull_0Geometry = endpoint_hull_0
    ? new THREE.CylinderGeometry(endpoint_hull_0.endRadius, endpoint_hull_0.baseRadius, endpoint_hull_0.length, 32, 12)
    : new THREE.BoxGeometry(1, 1, 1, 12, 12, 12);
  if (!endpoint_hull_0) {
    mesh_hull_0Geometry.scale(0.92, 0.78, 0.72);
  }
  const mesh_hull_0 = new THREE.Mesh(
    mesh_hull_0Geometry,
    materialMap["hull-paint"] ?? new THREE.MeshStandardMaterial({ color: 0x888888 })
  );
  mesh_hull_0.name = "Yellow hull";
  if (endpoint_hull_0) {
    mesh_hull_0.position.copy(endpoint_hull_0.midpoint);
    mesh_hull_0.quaternion.copy(endpoint_hull_0.quaternion);
  }
  mesh_hull_0.castShadow = options.castShadow ?? true;
  mesh_hull_0.receiveShadow = options.receiveShadow ?? true;
  mesh_hull_0.userData.sculptComponent = {"id": "hull", "name": "Yellow hull", "level": "macro", "role": "body", "importance": 0.95, "confidence": 0.84, "primitive": "box", "topologyClass": "assembled-solid", "topologyRationale": "Yellow hull is a discrete comic-style solid assembled from a box primitive, not a continuous organic sculpt.", "geometryDescriptor": {"topologyIntent": "cel-shaded hard-surface reconstruction", "edgeTreatment": {"type": "chamfer", "bevelRadius": 0.045, "segments": 3}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "smooth vertex normals with inverted-hull outline"}, "parent": null, "attachment": null, "dimensions": {"width": 0.92, "height": 0.78, "depth": 0.72, "units": "relative", "confidence": 0.84}, "transform": {"position": [0.0, 0.18, 0.0], "rotation": [0.0, 0.0, 0.0], "scale": [0.92, 0.78, 0.72]}, "actionProfile": {"animationRole": "root", "pivot": {"mode": "center", "localPosition": [0.0, 0.0, 0.0], "axis": [0.0, 1.0, 0.0], "confidence": 0.8}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [{"id": "drill-mount", "localPosition": [0.0, -0.42, 0.06]}, {"id": "canopy-seat", "localPosition": [0.0, 0.38, 0.12]}, {"id": "light-rail", "localPosition": [0.0, 0.02, 0.0]}], "collider": {"type": "box", "offset": [0.0, 0.0, 0.0], "scale": [1.0, 1.0, 1.0], "isTrigger": false, "notes": "box proxy"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "hull", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "hull-paint"}}, "material": "hull-paint", "materialLayers": ["hull-paint"], "deformations": [], "joints": [], "seams": [], "localFeatures": [{"id": "hull-chamfer", "kind": "bevel", "description": "Soft chamfer on the yellow hull so the silhouette is rounded, not cubic.", "placement": "outer box edges", "size": 0.05, "orientation": "object-space", "geometryEffect": true, "materialEffect": false, "confidence": 0.88}, {"id": "hull-panel-line", "kind": "linework", "description": "Dark inset panel line around the front hatch.", "placement": "front face", "size": 0.015, "orientation": "object-space", "geometryEffect": false, "materialEffect": true, "confidence": 0.8}, {"id": "toon-outline", "kind": "contour", "description": "Thick black inverted-hull outline on every hero part.", "placement": "silhouette", "size": 0.025, "orientation": "object-space", "geometryEffect": false, "materialEffect": true, "confidence": 0.95}], "surfaceDetail": {"macroRoughness": 0.22, "microRoughness": 0.04, "bumpAmplitude": 0.0, "normalPattern": "none — textureless cel fill", "displacementPattern": "", "occlusionPattern": "cavity darkening at seams and inset ports", "edgeWearPattern": "hard black outline instead of photographic wear", "notes": "Identity is silhouette, flat colour regions, and outline, not PBR maps."}, "evidenceRefs": ["full-object"], "details": [], "fidelityTier": "form-refinement", "colorMaterialRecipe": {"dominantAlbedo": "rgba(253, 233, 79, 1.0)", "secondaryAlbedo": "rgba(236, 196, 42, 1.0)", "materialClass": "plastic", "materialClassConfidence": 0.9}};
  node_hull_0.add(mesh_hull_0);
  meshes["hull"] = mesh_hull_0;
  colliders["hull"] = {"type": "box", "offset": [0.0, 0.0, 0.0], "scale": [1.0, 1.0, 1.0], "isTrigger": false, "notes": "box proxy"};
  destructionGroups["hull"] ??= [];
  destructionGroups["hull"].push(node_hull_0);
  const socket_hull_drill_mount_0 = new THREE.Object3D();
  socket_hull_drill_mount_0.name = "drill-mount";
  socket_hull_drill_mount_0.position.set(0.0, -0.42, 0.06);
  socket_hull_drill_mount_0.rotation.set(0, 0, 0);
  socket_hull_drill_mount_0.userData.socket = {"id": "drill-mount", "localPosition": [0.0, -0.42, 0.06]};
  node_hull_0.add(socket_hull_drill_mount_0);
  sockets["hull:drill-mount"] = socket_hull_drill_mount_0;
  const socket_hull_canopy_seat_1 = new THREE.Object3D();
  socket_hull_canopy_seat_1.name = "canopy-seat";
  socket_hull_canopy_seat_1.position.set(0.0, 0.38, 0.12);
  socket_hull_canopy_seat_1.rotation.set(0, 0, 0);
  socket_hull_canopy_seat_1.userData.socket = {"id": "canopy-seat", "localPosition": [0.0, 0.38, 0.12]};
  node_hull_0.add(socket_hull_canopy_seat_1);
  sockets["hull:canopy-seat"] = socket_hull_canopy_seat_1;
  const socket_hull_light_rail_2 = new THREE.Object3D();
  socket_hull_light_rail_2.name = "light-rail";
  socket_hull_light_rail_2.position.set(0.0, 0.02, 0.0);
  socket_hull_light_rail_2.rotation.set(0, 0, 0);
  socket_hull_light_rail_2.userData.socket = {"id": "light-rail", "localPosition": [0.0, 0.02, 0.0]};
  node_hull_0.add(socket_hull_light_rail_2);
  sockets["hull:light-rail"] = socket_hull_light_rail_2;

  const endpoint_canopy_1 = makeAttachmentEndpoint(null);
  const node_canopy_1 = new THREE.Group();
  node_canopy_1.name = "Wrap canopy__pivot";
  node_canopy_1.scale.set(1, 1, 1);
  if (endpoint_canopy_1) {
    node_canopy_1.position.copy(endpoint_canopy_1.start);
    node_canopy_1.rotation.set(0.0, 0.0, 0.0);
  } else {
    node_canopy_1.position.set(0.0, 0.38, 0.16);
    node_canopy_1.rotation.set(0.0, 0.0, 0.0);
  }
  node_canopy_1.userData.sculptComponent = {"id": "canopy", "name": "Wrap canopy", "level": "macro", "role": "canopy", "importance": 0.9, "confidence": 0.84, "primitive": "sphere", "topologyClass": "assembled-solid", "topologyRationale": "Wrap canopy is a discrete comic-style solid assembled from a sphere primitive, not a continuous organic sculpt.", "geometryDescriptor": {"topologyIntent": "cel-shaded hard-surface reconstruction", "edgeTreatment": {"type": "none", "bevelRadius": 0.0, "segments": 1}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "smooth vertex normals with inverted-hull outline"}, "parent": "hull", "attachment": null, "dimensions": {"width": 0.72, "height": 0.42, "depth": 0.62, "units": "relative", "confidence": 0.84}, "transform": {"position": [0.0, 0.38, 0.16], "rotation": [0.0, 0.0, 0.0], "scale": [0.72, 0.42, 0.62]}, "actionProfile": {"animationRole": "static", "pivot": {"mode": "center", "localPosition": [0.0, 0.0, 0.0], "axis": [0.0, 1.0, 0.0], "confidence": 0.8}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "sphere", "offset": [0.0, 0.0, 0.0], "scale": [1.0, 1.0, 1.0], "isTrigger": false, "notes": "sphere proxy"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "canopy", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "canopy-glass"}}, "material": "canopy-glass", "materialLayers": ["canopy-glass"], "deformations": [], "joints": [], "seams": [], "localFeatures": [{"id": "canopy-rim", "kind": "contour", "description": "Thick black rim where glass meets hull.", "placement": "glass/hull junction", "size": 0.03, "orientation": "object-space", "geometryEffect": false, "materialEffect": true, "confidence": 0.86}], "surfaceDetail": {"macroRoughness": 0.22, "microRoughness": 0.04, "bumpAmplitude": 0.0, "normalPattern": "none — textureless cel fill", "displacementPattern": "", "occlusionPattern": "cavity darkening at seams and inset ports", "edgeWearPattern": "hard black outline instead of photographic wear", "notes": "Identity is silhouette, flat colour regions, and outline, not PBR maps."}, "evidenceRefs": ["full-object"], "details": [], "fidelityTier": "form-refinement", "colorMaterialRecipe": {"dominantAlbedo": "rgba(186, 230, 242, 0.55)", "secondaryAlbedo": "rgba(255, 255, 255, 0.35)", "materialClass": "glass", "materialClassConfidence": 0.84}};
  node_canopy_1.userData.actionProfile = {"animationRole": "static", "pivot": {"mode": "center", "localPosition": [0.0, 0.0, 0.0], "axis": [0.0, 1.0, 0.0], "confidence": 0.8}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "sphere", "offset": [0.0, 0.0, 0.0], "scale": [1.0, 1.0, 1.0], "isTrigger": false, "notes": "sphere proxy"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "canopy", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "canopy-glass"}};
  (nodes["hull"] ?? root).add(node_canopy_1);
  nodes["canopy"] = node_canopy_1;
  const mesh_canopy_1Geometry = endpoint_canopy_1
    ? new THREE.CylinderGeometry(endpoint_canopy_1.endRadius, endpoint_canopy_1.baseRadius, endpoint_canopy_1.length, 32, 12)
    : new THREE.SphereGeometry(0.5, 64, 40);
  if (!endpoint_canopy_1) {
    mesh_canopy_1Geometry.scale(0.72, 0.42, 0.62);
  }
  const mesh_canopy_1 = new THREE.Mesh(
    mesh_canopy_1Geometry,
    materialMap["canopy-glass"] ?? new THREE.MeshStandardMaterial({ color: 0x888888 })
  );
  mesh_canopy_1.name = "Wrap canopy";
  if (endpoint_canopy_1) {
    mesh_canopy_1.position.copy(endpoint_canopy_1.midpoint);
    mesh_canopy_1.quaternion.copy(endpoint_canopy_1.quaternion);
  }
  mesh_canopy_1.castShadow = options.castShadow ?? true;
  mesh_canopy_1.receiveShadow = options.receiveShadow ?? true;
  mesh_canopy_1.userData.sculptComponent = {"id": "canopy", "name": "Wrap canopy", "level": "macro", "role": "canopy", "importance": 0.9, "confidence": 0.84, "primitive": "sphere", "topologyClass": "assembled-solid", "topologyRationale": "Wrap canopy is a discrete comic-style solid assembled from a sphere primitive, not a continuous organic sculpt.", "geometryDescriptor": {"topologyIntent": "cel-shaded hard-surface reconstruction", "edgeTreatment": {"type": "none", "bevelRadius": 0.0, "segments": 1}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "smooth vertex normals with inverted-hull outline"}, "parent": "hull", "attachment": null, "dimensions": {"width": 0.72, "height": 0.42, "depth": 0.62, "units": "relative", "confidence": 0.84}, "transform": {"position": [0.0, 0.38, 0.16], "rotation": [0.0, 0.0, 0.0], "scale": [0.72, 0.42, 0.62]}, "actionProfile": {"animationRole": "static", "pivot": {"mode": "center", "localPosition": [0.0, 0.0, 0.0], "axis": [0.0, 1.0, 0.0], "confidence": 0.8}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": false, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "sphere", "offset": [0.0, 0.0, 0.0], "scale": [1.0, 1.0, 1.0], "isTrigger": false, "notes": "sphere proxy"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "canopy", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "canopy-glass"}}, "material": "canopy-glass", "materialLayers": ["canopy-glass"], "deformations": [], "joints": [], "seams": [], "localFeatures": [{"id": "canopy-rim", "kind": "contour", "description": "Thick black rim where glass meets hull.", "placement": "glass/hull junction", "size": 0.03, "orientation": "object-space", "geometryEffect": false, "materialEffect": true, "confidence": 0.86}], "surfaceDetail": {"macroRoughness": 0.22, "microRoughness": 0.04, "bumpAmplitude": 0.0, "normalPattern": "none — textureless cel fill", "displacementPattern": "", "occlusionPattern": "cavity darkening at seams and inset ports", "edgeWearPattern": "hard black outline instead of photographic wear", "notes": "Identity is silhouette, flat colour regions, and outline, not PBR maps."}, "evidenceRefs": ["full-object"], "details": [], "fidelityTier": "form-refinement", "colorMaterialRecipe": {"dominantAlbedo": "rgba(186, 230, 242, 0.55)", "secondaryAlbedo": "rgba(255, 255, 255, 0.35)", "materialClass": "glass", "materialClassConfidence": 0.84}};
  node_canopy_1.add(mesh_canopy_1);
  meshes["canopy"] = mesh_canopy_1;
  colliders["canopy"] = {"type": "sphere", "offset": [0.0, 0.0, 0.0], "scale": [1.0, 1.0, 1.0], "isTrigger": false, "notes": "sphere proxy"};
  destructionGroups["canopy"] ??= [];
  destructionGroups["canopy"].push(node_canopy_1);

  const attachment_drill_bit_2 = {"parentSocket": "drill-mount", "localStart": [0.0, -0.36, 0.06], "localEnd": [0.0, -1.18, 0.1], "contactType": "embed", "baseRadius": 0.22, "endRadius": 0.02, "embedDepth": 0.04, "gapTolerance": 0.012, "evidenceRefs": ["full-object"]};
  const endpoint_drill_bit_2 = makeAttachmentEndpoint(attachment_drill_bit_2);
  const node_drill_bit_2 = new THREE.Group();
  node_drill_bit_2.name = "Spiral drill__pivot";
  node_drill_bit_2.scale.set(1, 1, 1);
  if (endpoint_drill_bit_2) {
    node_drill_bit_2.position.copy(endpoint_drill_bit_2.start);
    node_drill_bit_2.rotation.set(0.0, 0.0, 0.0);
  } else {
    node_drill_bit_2.position.set(0.0, -0.72, 0.08);
    node_drill_bit_2.rotation.set(0.0, 0.0, 0.0);
  }
  node_drill_bit_2.userData.sculptComponent = {"id": "drill-bit", "name": "Spiral drill", "level": "macro", "role": "tool", "importance": 0.96, "confidence": 0.84, "primitive": "cone", "topologyClass": "assembled-solid", "topologyRationale": "Spiral drill is a discrete comic-style solid assembled from a cone primitive, not a continuous organic sculpt.", "geometryDescriptor": {"topologyIntent": "cel-shaded hard-surface reconstruction", "edgeTreatment": {"type": "none", "bevelRadius": 0.0, "segments": 1}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "smooth vertex normals with inverted-hull outline"}, "parent": "hull", "attachment": {"parentSocket": "drill-mount", "localStart": [0.0, -0.36, 0.06], "localEnd": [0.0, -1.18, 0.1], "contactType": "embed", "baseRadius": 0.22, "endRadius": 0.02, "embedDepth": 0.04, "gapTolerance": 0.012, "evidenceRefs": ["full-object"]}, "dimensions": {"width": 0.42, "height": 0.95, "depth": 0.42, "units": "relative", "confidence": 0.84}, "transform": {"position": [0.0, -0.72, 0.08], "rotation": [0.0, 0.0, 0.0], "scale": [0.42, 0.95, 0.42]}, "actionProfile": {"animationRole": "spin", "pivot": {"mode": "center", "localPosition": [0.0, 0.0, 0.0], "axis": [0.0, 1.0, 0.0], "confidence": 0.8}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": true, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "capsule", "offset": [0.0, 0.0, 0.0], "scale": [1.0, 1.0, 1.0], "isTrigger": false, "notes": "capsule proxy"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "drill-bit", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "drill-metal"}}, "material": "drill-metal", "materialLayers": ["drill-metal"], "deformations": [], "joints": [], "seams": [], "localFeatures": [{"id": "spiral-flute", "kind": "groove", "description": "Helical black/white screw flute wrapping the cone.", "placement": "cone surface", "size": 0.07, "orientation": "object-space", "geometryEffect": true, "materialEffect": false, "confidence": 0.92}, {"id": "collar-seam", "kind": "seam", "description": "Join ring where the cone meets the hull.", "placement": "proximal cone", "size": 0.03, "orientation": "object-space", "geometryEffect": false, "materialEffect": false, "confidence": 0.82}], "surfaceDetail": {"macroRoughness": 0.22, "microRoughness": 0.04, "bumpAmplitude": 0.0, "normalPattern": "none — textureless cel fill", "displacementPattern": "", "occlusionPattern": "cavity darkening at seams and inset ports", "edgeWearPattern": "hard black outline instead of photographic wear", "notes": "Identity is silhouette, flat colour regions, and outline, not PBR maps."}, "evidenceRefs": ["full-object"], "details": [], "fidelityTier": "form-refinement", "colorMaterialRecipe": {"dominantAlbedo": "rgba(18, 18, 20, 1.0)", "secondaryAlbedo": "rgba(245, 245, 245, 1.0)", "materialClass": "metal", "materialClassConfidence": 0.88}};
  node_drill_bit_2.userData.actionProfile = {"animationRole": "spin", "pivot": {"mode": "center", "localPosition": [0.0, 0.0, 0.0], "axis": [0.0, 1.0, 0.0], "confidence": 0.8}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": true, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "capsule", "offset": [0.0, 0.0, 0.0], "scale": [1.0, 1.0, 1.0], "isTrigger": false, "notes": "capsule proxy"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "drill-bit", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "drill-metal"}};
  (nodes["hull"] ?? root).add(node_drill_bit_2);
  nodes["drill-bit"] = node_drill_bit_2;
  const mesh_drill_bit_2Geometry = endpoint_drill_bit_2
    ? new THREE.CylinderGeometry(endpoint_drill_bit_2.endRadius, endpoint_drill_bit_2.baseRadius, endpoint_drill_bit_2.length, 32, 12)
    : new THREE.ConeGeometry(0.5, 1, 48, 1);
  if (!endpoint_drill_bit_2) {
    mesh_drill_bit_2Geometry.scale(0.42, 0.95, 0.42);
  }
  const mesh_drill_bit_2 = new THREE.Mesh(
    mesh_drill_bit_2Geometry,
    materialMap["drill-metal"] ?? new THREE.MeshStandardMaterial({ color: 0x888888 })
  );
  mesh_drill_bit_2.name = "Spiral drill";
  if (endpoint_drill_bit_2) {
    mesh_drill_bit_2.position.copy(endpoint_drill_bit_2.midpoint);
    mesh_drill_bit_2.quaternion.copy(endpoint_drill_bit_2.quaternion);
  }
  mesh_drill_bit_2.castShadow = options.castShadow ?? true;
  mesh_drill_bit_2.receiveShadow = options.receiveShadow ?? true;
  mesh_drill_bit_2.userData.sculptComponent = {"id": "drill-bit", "name": "Spiral drill", "level": "macro", "role": "tool", "importance": 0.96, "confidence": 0.84, "primitive": "cone", "topologyClass": "assembled-solid", "topologyRationale": "Spiral drill is a discrete comic-style solid assembled from a cone primitive, not a continuous organic sculpt.", "geometryDescriptor": {"topologyIntent": "cel-shaded hard-surface reconstruction", "edgeTreatment": {"type": "none", "bevelRadius": 0.0, "segments": 1}, "deformationStack": [], "uvStrategy": "generated procedural coordinates", "normalStrategy": "smooth vertex normals with inverted-hull outline"}, "parent": "hull", "attachment": {"parentSocket": "drill-mount", "localStart": [0.0, -0.36, 0.06], "localEnd": [0.0, -1.18, 0.1], "contactType": "embed", "baseRadius": 0.22, "endRadius": 0.02, "embedDepth": 0.04, "gapTolerance": 0.012, "evidenceRefs": ["full-object"]}, "dimensions": {"width": 0.42, "height": 0.95, "depth": 0.42, "units": "relative", "confidence": 0.84}, "transform": {"position": [0.0, -0.72, 0.08], "rotation": [0.0, 0.0, 0.0], "scale": [0.42, 0.95, 0.42]}, "actionProfile": {"animationRole": "spin", "pivot": {"mode": "center", "localPosition": [0.0, 0.0, 0.0], "axis": [0.0, 1.0, 0.0], "confidence": 0.8}, "transformChannels": {"translate": true, "rotate": true, "scale": true, "bend": false, "twist": true, "detach": false, "visibility": true, "materialState": true}, "sockets": [], "collider": {"type": "capsule", "offset": [0.0, 0.0, 0.0], "scale": [1.0, 1.0, 1.0], "isTrigger": false, "notes": "capsule proxy"}, "constraints": [], "destruction": {"breakable": false, "fractureGroup": "drill-bit", "seamRefs": [], "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": "drill-metal"}}, "material": "drill-metal", "materialLayers": ["drill-metal"], "deformations": [], "joints": [], "seams": [], "localFeatures": [{"id": "spiral-flute", "kind": "groove", "description": "Helical black/white screw flute wrapping the cone.", "placement": "cone surface", "size": 0.07, "orientation": "object-space", "geometryEffect": true, "materialEffect": false, "confidence": 0.92}, {"id": "collar-seam", "kind": "seam", "description": "Join ring where the cone meets the hull.", "placement": "proximal cone", "size": 0.03, "orientation": "object-space", "geometryEffect": false, "materialEffect": false, "confidence": 0.82}], "surfaceDetail": {"macroRoughness": 0.22, "microRoughness": 0.04, "bumpAmplitude": 0.0, "normalPattern": "none — textureless cel fill", "displacementPattern": "", "occlusionPattern": "cavity darkening at seams and inset ports", "edgeWearPattern": "hard black outline instead of photographic wear", "notes": "Identity is silhouette, flat colour regions, and outline, not PBR maps."}, "evidenceRefs": ["full-object"], "details": [], "fidelityTier": "form-refinement", "colorMaterialRecipe": {"dominantAlbedo": "rgba(18, 18, 20, 1.0)", "secondaryAlbedo": "rgba(245, 245, 245, 1.0)", "materialClass": "metal", "materialClassConfidence": 0.88}};
  node_drill_bit_2.add(mesh_drill_bit_2);
  meshes["drill-bit"] = mesh_drill_bit_2;
  colliders["drill-bit"] = {"type": "capsule", "offset": [0.0, 0.0, 0.0], "scale": [1.0, 1.0, 1.0], "isTrigger": false, "notes": "capsule proxy"};
  destructionGroups["drill-bit"] ??= [];
  destructionGroups["drill-bit"].push(node_drill_bit_2);

  root.userData.sculptRuntime = { nodes, meshes, sockets, colliders, destructionGroups } satisfies ProceduralModelRuntime;
  root.userData.lookDevTargets = {"qualityPriority": "reference-fidelity", "materialPass": {"albedoPaletteRequired": true, "roughnessVariationRequired": true, "normalOrBumpRequired": true, "localOverridesRequired": true, "minimumTextureResolution": 1024, "preferredTextureResolution": 2048, "independentMapChannels": ["albedo", "roughness", "height", "normal", "ambient-occlusion"], "requiredSurfaceFrequencyBands": ["macro", "meso", "micro"], "geometryReliefRequiredWhenSilhouetteAffected": true, "referencePbrExtraction": {"requiredWhenSourceImagePresent": true, "targetThreshold": 0.7, "stopOnLowConfidence": true, "script": "forge/stage1_intake/extract_pbr_evidence.py", "acceptedLimitation": "single-image extraction is reference-derived inference, not exact photogrammetry"}, "mustAvoid": ["single flat albedo per material", "uniform roughness", "albedo texture reused as roughness/height/normal/AO", "single-frequency random noise", "plastic-looking smooth bark, stone, cloth, foliage, or aged material", "local color/detail described only in prose without material masks", "claiming exact PBR recovery when confidence is below the target threshold"]}, "lightingPass": {"requiredTerms": ["key light", "fill light", "rim or environment light", "exposure", "tone mapping", "background", "contact shadow"], "mustAvoid": ["ambient-only lighting", "flat value range", "missing contact shadow", "reference lighting copied without separating material readability"]}, "screenshotReview": ["Compare albedo palette and local color zones.", "Compare roughness/normal/bump response under light.", "Compare cavity dirt, edge wear, stains, moss, scratches, or other local masks.", "Compare key/fill/rim structure, exposure, tone mapping, background, and contact shadows.", "Capture a neutral-light render to verify material readability without reference lighting.", "Capture a grazing-light close-up to expose flat normals, uniform roughness, tiling, and plastic highlights.", "Capture a reference-matched render from the same camera framing as the source."]};
  root.userData.actionReadiness = {
    note: 'Use root.userData.sculptRuntime.nodes for transforms, sockets for attachments, colliders for physics proxies, and destructionGroups for breakable sets.',
  };
  return root;
}

export function createGemCoreDrillRigLookDevLights(
  mode: 'neutral' | 'grazing' | 'reference' = 'neutral',
): THREE.Group {
  const lights = new THREE.Group();
  lights.name = "GemCore Drill Rig look-dev lights";
  const hemi = new THREE.HemisphereLight(
    mode === 'reference' ? 0xfff0d6 : 0xf2f4ff,
    0x363b42,
    mode === 'grazing' ? 0.28 : mode === 'reference' ? 0.72 : 0.85,
  );
  lights.add(hemi);
  const key = new THREE.DirectionalLight(
    mode === 'reference' ? 0xffcf8a : 0xfff4e8,
    mode === 'grazing' ? 4.2 : mode === 'reference' ? 2.6 : 2.15,
  );
  if (mode === 'grazing') key.position.set(7.5, 1.1, 4.0);
  else if (mode === 'reference') key.position.set(-4.5, 7.5, 5.0);
  else key.position.set(-4.0, 6.0, 5.5);
  key.castShadow = true;
  key.shadow.mapSize.set(4096, 4096);
  key.shadow.bias = -0.00025;
  key.shadow.normalBias = 0.018;
  key.shadow.radius = 7;
  key.shadow.blurSamples = 24;
  key.shadow.camera.near = 0.5;
  key.shadow.camera.far = 30;
  key.shadow.camera.left = -2.6;
  key.shadow.camera.right = 2.6;
  key.shadow.camera.top = 2.6;
  key.shadow.camera.bottom = -2.6;
  key.shadow.camera.updateProjectionMatrix();
  lights.add(key);
  const fill = new THREE.DirectionalLight(0xa8c4ff, mode === 'grazing' ? 0.12 : 0.42);
  fill.position.set(4.0, 3.0, 3.5);
  lights.add(fill);
  const rim = new THREE.DirectionalLight(0xfff1c4, mode === 'grazing' ? 0.28 : 0.85);
  rim.position.set(0.5, 4.5, -6.0);
  lights.add(rim);
  lights.userData.reviewMode = mode;
  lights.userData.lightingFromPhoto = [{"role": "key", "directionHint": [-0.4, 0.7, 0.5], "color": "#fff4d6", "intensity": 1.8, "notes": "High-key illustration lighting from upper left."}, {"role": "fill", "directionHint": [0.6, 0.2, 0.4], "color": "#9ad7e8", "intensity": 0.45, "notes": "Cool teal cave fill."}, {"role": "rim", "directionHint": [0.1, 0.2, -0.8], "color": "#ffe27a", "intensity": 0.7, "notes": "Yellow spark rim at the drill tip."}, {"role": "ambient", "color": "#3d7f8c", "intensity": 0.55, "notes": "Teal environment. ACES filmic tone mapping, exposure 1.0, contact shadow on a dark ground plane."}];
  lights.userData.lookDevTargets = {"qualityPriority": "reference-fidelity", "materialPass": {"albedoPaletteRequired": true, "roughnessVariationRequired": true, "normalOrBumpRequired": true, "localOverridesRequired": true, "minimumTextureResolution": 1024, "preferredTextureResolution": 2048, "independentMapChannels": ["albedo", "roughness", "height", "normal", "ambient-occlusion"], "requiredSurfaceFrequencyBands": ["macro", "meso", "micro"], "geometryReliefRequiredWhenSilhouetteAffected": true, "referencePbrExtraction": {"requiredWhenSourceImagePresent": true, "targetThreshold": 0.7, "stopOnLowConfidence": true, "script": "forge/stage1_intake/extract_pbr_evidence.py", "acceptedLimitation": "single-image extraction is reference-derived inference, not exact photogrammetry"}, "mustAvoid": ["single flat albedo per material", "uniform roughness", "albedo texture reused as roughness/height/normal/AO", "single-frequency random noise", "plastic-looking smooth bark, stone, cloth, foliage, or aged material", "local color/detail described only in prose without material masks", "claiming exact PBR recovery when confidence is below the target threshold"]}, "lightingPass": {"requiredTerms": ["key light", "fill light", "rim or environment light", "exposure", "tone mapping", "background", "contact shadow"], "mustAvoid": ["ambient-only lighting", "flat value range", "missing contact shadow", "reference lighting copied without separating material readability"]}, "screenshotReview": ["Compare albedo palette and local color zones.", "Compare roughness/normal/bump response under light.", "Compare cavity dirt, edge wear, stains, moss, scratches, or other local masks.", "Compare key/fill/rim structure, exposure, tone mapping, background, and contact shadows.", "Capture a neutral-light render to verify material readability without reference lighting.", "Capture a grazing-light close-up to expose flat normals, uniform roughness, tiling, and plastic highlights.", "Capture a reference-matched render from the same camera framing as the source."]};
  return lights;
}

// PBR materials (clearcoat/iridescence/transmission/anisotropy) need an environment
// map to visually behave as intended — call this once per renderer and assign the
// result to scene.environment before rendering. No external HDR asset required.
export function createGemCoreDrillRigEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const texture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();
  return texture;
}

// Plan 1.3 §3.2 — auto-framing by bounding box. The Divine Eye can only compare a
// render to the reference if the object is FRAMED consistently (an object framed
// differently scores as wrong even when its shape is right). This positions the camera
// deterministically from the object's bounding box so it fills the frame at a stable
// margin, and sets near/far to the object scale. Call after adding the model to the
// scene, and again on resize (after updating camera.aspect).
export function frameGemCoreDrillRigCamera(
  camera: THREE.PerspectiveCamera,
  object: THREE.Object3D,
  options: { margin?: number; azimuthDeg?: number; elevationDeg?: number } = {},
): void {
  const box = new THREE.Box3().setFromObject(object);
  if (box.isEmpty()) return;
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const margin = options.margin ?? 1.15;
  const maxDim = Math.max(size.x, size.y, size.z) * margin;
  const fov = (camera.fov * Math.PI) / 180;
  // distance so the largest object dimension fits vertically in the frame
  const distance = (maxDim / 2) / Math.tan(fov / 2);
  const az = ((options.azimuthDeg ?? 0) * Math.PI) / 180;
  const el = ((options.elevationDeg ?? 0) * Math.PI) / 180;
  const dir = new THREE.Vector3(
    Math.sin(az) * Math.cos(el),
    Math.sin(el),
    Math.cos(az) * Math.cos(el),
  );
  camera.position.copy(center).addScaledVector(dir, distance);
  camera.near = Math.max(0.01, distance - maxDim);
  camera.far = distance + maxDim * 2;
  camera.lookAt(center);
  camera.updateProjectionMatrix();
}

// Plan 1.3 §3.2c — PRESENTATION composer (DOF + bloom). CRITICAL (R-POSTFX): this is
// for the showcase/hero render ONLY. The Divine Eye's EVALUATION render MUST use a
// plain renderer with NO composer — bloom blows highlights and DOF blurs edges, which
// would corrupt the deterministic IoU/DCD/edge/blowout signals. Enable dof/bloom ONLY
// when the reference photo actually exhibits them (detect_reference_effects.py authorizes).
export function createGemCoreDrillRigPresentationComposer(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  options: { dof?: boolean; bloom?: boolean; bloomStrength?: number; dofFocus?: number; dofAperture?: number } = {},
): EffectComposer {
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  if (options.dof) {
    composer.addPass(new BokehPass(scene, camera, {
      focus: options.dofFocus ?? 10.0,
      aperture: options.dofAperture ?? 0.0002,
      maxblur: 0.01,
    }));
  }
  if (options.bloom) {
    const size = new THREE.Vector2();
    renderer.getSize(size);
    composer.addPass(new UnrealBloomPass(size, options.bloomStrength ?? 0.4, 0.4, 0.85));
  }
  return composer;
}

export function configureGemCoreDrillRigRenderer(renderer: THREE.WebGLRenderer): void {
  // Load-bearing for view-dependent finishes (anodized / Doppler): without ACES + sRGB
  // the environment reflection reads flat/washed instead of a believable metal response.
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
}

export function createGemCoreDrillRigInspectControls(
  camera: THREE.Camera,
  domElement: HTMLElement,
): OrbitControls {
  // View-dependent finishes only read correctly once the user orbits — their color
  // comes from the environment reflection, not albedo, so free rotation matters here.
  const controls = new OrbitControls(camera, domElement);
  controls.enableDamping = true;
  controls.minDistance = 1.0;
  controls.maxDistance = 8.0;
  controls.autoRotate = false;
  return controls;
}
