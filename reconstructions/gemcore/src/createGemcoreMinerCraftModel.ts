import * as THREE from "three";
import {
  addOutlined,
  emptyRuntime,
  paintHelix,
  pivot,
  roundedBoxGeometry,
  socket,
  toon,
} from "./helpers.js";

export type ProceduralModelOptions = {
  wireframe?: boolean;
};

export function createGemCoreMinerCraftModel(_options: ProceduralModelOptions = {}): THREE.Group {
  const root = new THREE.Group();
  root.name = "GemCore Miner Craft";
  const runtime = emptyRuntime();

  const body = pivot("craft-body", runtime, root);
  const hull = new THREE.Mesh(roundedBoxGeometry(0.62, 0.3, 1.05, 0.1), toon("#6ec8d6"));
  addOutlined(body, hull, runtime, "craft-body", 1.045);

  const rail = new THREE.Mesh(roundedBoxGeometry(0.74, 0.07, 0.82, 0.03), toon("#4e96a8"));
  rail.position.y = -0.06;
  addOutlined(body, rail, runtime, "side-rail", 1.06);

  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.06, 0.18), toon("#9ad4de"));
  bar.position.set(0, 0.14, 0.04);
  addOutlined(body, bar, runtime, "canopy-bar", 1.08);

  const lampMat = toon("#1c2430");
  const lampL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.04, 0.08), lampMat);
  const lampR = lampL.clone();
  lampL.position.set(-0.12, 0.12, 0.28);
  lampR.position.set(0.12, 0.12, 0.28);
  addOutlined(body, lampL, runtime, "headlamp-l", 1.12);
  body.add(lampR);

  const drillPivot = pivot("craft-drill", runtime, body);
  drillPivot.position.set(0, 0, 0.54);
  const drillGeo = new THREE.ConeGeometry(0.125, 0.48, 18, 8);
  paintHelix(drillGeo, new THREE.Color("#2a2a30"), new THREE.Color("#c8c8d0"), 1.9);
  const drill = new THREE.Mesh(
    drillGeo,
    new THREE.MeshBasicMaterial({ vertexColors: true }),
  );
  drill.rotation.x = Math.PI / 2;
  drill.position.z = 0.26;
  addOutlined(drillPivot, drill, runtime, "craft-drill", 1.05);

  const bell = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 0.12, 14), toon("#2c2c32"));
  bell.rotation.x = Math.PI / 2;
  bell.position.set(0, 0, -0.54);
  addOutlined(body, bell, runtime, "thruster-bell", 1.08);

  const flamePivot = pivot("thruster-flame", runtime, body);
  const flame = new THREE.Mesh(
    new THREE.ConeGeometry(0.1, 0.55, 8, 1),
    new THREE.MeshBasicMaterial({ color: 0xff9a28, transparent: true, opacity: 0.94 }),
  );
  flame.rotation.x = Math.PI / 2;
  flame.position.set(0, 0, -0.88);
  flamePivot.add(flame);
  runtime.meshes["thruster-flame"] = flame;
  const core = new THREE.Mesh(
    new THREE.ConeGeometry(0.045, 0.36, 7, 1),
    new THREE.MeshBasicMaterial({ color: 0xffe27a }),
  );
  core.rotation.x = Math.PI / 2;
  core.position.set(0, 0, -0.78);
  flamePivot.add(core);

  const rivetMat = toon("#3a3a42");
  for (let i = 0; i < 6; i += 1) {
    const rivet = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.018, 8), rivetMat);
    const a = (i / 6) * Math.PI * 2;
    rivet.position.set(Math.cos(a) * 0.28, 0.1, Math.sin(a) * 0.32);
    rivet.rotation.z = Math.PI / 2;
    rivet.name = `hull-rivet-${i}`;
    body.add(rivet);
  }

  socket(body, runtime, "craft-body", "drill-nose", [0, 0, 0.54]);
  socket(body, runtime, "craft-body", "thrust-port", [0, 0, -0.54]);
  runtime.destructionGroups["craft-drill"] = [drillPivot];
  root.userData.sculptRuntime = runtime;
  root.userData.actionReadiness = { note: "craft-drill.rotation.z spins; thruster-flame is an emitter." };
  return root;
}

export function createGemCoreMinerCraftLookDevLights(mode: "neutral" | "grazing" | "reference" = "reference"): THREE.Group {
  const lights = new THREE.Group();
  lights.add(new THREE.HemisphereLight(0xf4b7e2, 0x1a0a1a, 0.55));
  const key = new THREE.PointLight(0xf4b7e2, mode === "grazing" ? 18 : 11, 8);
  key.position.set(0, 1.5, 0.3);
  lights.add(key);
  const fill = new THREE.DirectionalLight(0x6a4a88, 0.35);
  fill.position.set(2.5, 3, 2);
  lights.add(fill);
  const rim = new THREE.DirectionalLight(0xffb24a, 0.85);
  rim.position.set(0, 0.4, -3);
  lights.add(rim);
  return lights;
}

export function configureGemCoreMinerCraftRenderer(renderer: THREE.WebGLRenderer): void {
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.95;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
}

export function frameGemCoreMinerCraftCamera(
  camera: THREE.PerspectiveCamera,
  object: THREE.Object3D,
  options: { margin?: number; azimuthDeg?: number; elevationDeg?: number } = {},
): void {
  const box = new THREE.Box3().setFromObject(object);
  if (box.isEmpty()) return;
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z) * (options.margin ?? 1.32);
  const distance = maxDim / 2 / Math.tan((camera.fov * Math.PI) / 360);
  const az = THREE.MathUtils.degToRad(options.azimuthDeg ?? 0);
  const el = THREE.MathUtils.degToRad(options.elevationDeg ?? 58);
  const dir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
  camera.position.copy(center).addScaledVector(dir, distance);
  camera.near = 0.05;
  camera.far = distance + maxDim * 3;
  camera.lookAt(center);
  camera.updateProjectionMatrix();
}
