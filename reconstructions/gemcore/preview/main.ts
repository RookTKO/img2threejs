import * as THREE from "three";
import {
  configureGemCoreDrillRigRenderer,
  createGemCoreDrillRigLookDevLights,
  createGemCoreDrillRigModel,
  frameGemCoreDrillRigCamera,
} from "../src/createGemcoreDrillRigModel.js";
import {
  configureGemCoreCrystalClusterRenderer,
  createGemCoreCrystalClusterLookDevLights,
  createGemCoreCrystalClusterModel,
  frameGemCoreCrystalClusterCamera,
} from "../src/createGemcoreCrystalClusterModel.js";
import {
  configureGemCoreMinerCraftRenderer,
  createGemCoreMinerCraftLookDevLights,
  createGemCoreMinerCraftModel,
  frameGemCoreMinerCraftCamera,
} from "../src/createGemcoreMinerCraftModel.js";

type ModelId = "drill" | "crystals" | "craft";

const catalog: Record<
  ModelId,
  {
    create: () => THREE.Group;
    lights: () => THREE.Group;
    frame: (camera: THREE.PerspectiveCamera, object: THREE.Object3D, options?: { azimuthDeg?: number; elevationDeg?: number; margin?: number }) => void;
    configure: (renderer: THREE.WebGLRenderer) => void;
    background: number;
    defaultAzimuth: number;
    defaultElevation: number;
  }
> = {
  drill: {
    create: createGemCoreDrillRigModel,
    lights: () => createGemCoreDrillRigLookDevLights("reference"),
    frame: frameGemCoreDrillRigCamera,
    configure: configureGemCoreDrillRigRenderer,
    background: 0x4aa8b0,
    defaultAzimuth: 28,
    defaultElevation: 18,
  },
  crystals: {
    create: createGemCoreCrystalClusterModel,
    lights: () => createGemCoreCrystalClusterLookDevLights("reference"),
    frame: frameGemCoreCrystalClusterCamera,
    configure: configureGemCoreCrystalClusterRenderer,
    background: 0x3d8f8c,
    defaultAzimuth: 32,
    defaultElevation: 16,
  },
  craft: {
    create: createGemCoreMinerCraftModel,
    lights: () => createGemCoreMinerCraftLookDevLights("reference"),
    frame: frameGemCoreMinerCraftCamera,
    configure: configureGemCoreMinerCraftRenderer,
    background: 0x1a0a1a,
    defaultAzimuth: 18,
    defaultElevation: 52,
  },
};

const params = new URLSearchParams(location.search);
const modelId = (params.get("model") as ModelId) || "drill";
const view = params.get("view") || "match";
const entry = catalog[modelId] ?? catalog.drill;
if (params.get("capture") === "1") document.documentElement.classList.add("capture");

const views: Record<string, { azimuthDeg: number; elevationDeg: number }> = {
  match: { azimuthDeg: entry.defaultAzimuth, elevationDeg: entry.defaultElevation },
  front: { azimuthDeg: 0, elevationDeg: modelId === "craft" ? 58 : 8 },
  right: { azimuthDeg: 90, elevationDeg: modelId === "craft" ? 35 : 8 },
  rear: { azimuthDeg: 180, elevationDeg: modelId === "craft" ? 35 : 8 },
  left: { azimuthDeg: 270, elevationDeg: modelId === "craft" ? 35 : 8 },
  "three-quarter": { azimuthDeg: 40, elevationDeg: 16 },
};

const canvas = document.querySelector("canvas") as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(960, 960, false);
renderer.shadowMap.enabled = true;
entry.configure(renderer);

const scene = new THREE.Scene();
scene.background = new THREE.Color(entry.background);
const camera = new THREE.PerspectiveCamera(32, 1, 0.05, 40);
const model = entry.create();
if (modelId === "drill" && view === "match") {
  model.rotation.z = -0.52;
  model.rotation.x = 0.18;
}
scene.add(model);
scene.add(entry.lights());

const ground = new THREE.Mesh(
  new THREE.CircleGeometry(3.4, 48),
  new THREE.MeshStandardMaterial({ color: 0x16343c, roughness: 0.9, metalness: 0 }),
);
ground.rotation.x = -Math.PI / 2;
ground.position.y = new THREE.Box3().setFromObject(model).min.y - 0.02;
ground.receiveShadow = true;
if (modelId !== "craft") scene.add(ground);

const chosen = views[view] ?? views.match;
entry.frame(camera, model, chosen);

const runtime = model.userData.sculptRuntime as { nodes: Record<string, THREE.Object3D>; meshes: Record<string, THREE.Mesh> };
const named = new Set(Object.keys(runtime?.meshes ?? {}));
let unnamedMeshes = 0;
model.traverse((obj) => {
  const mesh = obj as THREE.Mesh;
  if (!mesh.isMesh || mesh.userData.outline) return;
  if (!named.has(mesh.name)) unnamedMeshes += 1;
});
const parts = Object.keys(runtime?.meshes ?? {}).map((name) => ({
  name,
  kind: "part",
  module: name,
  triangles: Math.floor(((runtime.meshes[name].geometry.index?.count ?? runtime.meshes[name].geometry.getAttribute("position").count) as number) / 3),
}));

(window as unknown as Record<string, unknown>).__IMG2THREEJS_PARTS__ = {
  model: modelId,
  parts,
  unnamedMeshes,
  integralMeshes: parts.length,
};
(window as unknown as Record<string, unknown>).__interactive = false;
(window as unknown as Record<string, unknown>).__IMG2THREEJS_CAPTURE__ = {
  setCamera(spec: { azimuthDeg?: number; elevationDeg?: number; view?: string }) {
    const next = spec.view && views[spec.view] ? views[spec.view] : spec;
    entry.frame(camera, model, {
      azimuthDeg: next.azimuthDeg ?? chosen.azimuthDeg,
      elevationDeg: next.elevationDeg ?? chosen.elevationDeg,
    });
    renderer.render(scene, camera);
  },
};

let spinning = params.get("spin") === "1";
function loop(now: number) {
  if (spinning) {
    const drill = runtime?.nodes["drill-bit"] ?? runtime?.nodes["craft-drill"];
    if (drill) drill.rotation.y = now * 0.004;
  }
  renderer.render(scene, camera);
  (window as unknown as Record<string, unknown>).__IMG2THREEJS_READY__ = true;
  (window as unknown as Record<string, unknown>).__ready = true;
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
