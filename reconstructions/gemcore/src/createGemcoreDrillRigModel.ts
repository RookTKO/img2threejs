import * as THREE from "three";
import {
  addOutlined,
  emptyRuntime,
  paintHelix,
  physical,
  pivot,
  roundedBoxGeometry,
  socket,
  sparkBurst,
  toon,
} from "./helpers.js";

export type ProceduralModelOptions = {
  wireframe?: boolean;
  castShadow?: boolean;
  receiveShadow?: boolean;
};

export function createGemCoreDrillRigModel(_options: ProceduralModelOptions = {}): THREE.Group {
  const root = new THREE.Group();
  root.name = "GemCore Drill Rig";
  const runtime = emptyRuntime();
  runtime.nodes.hull = root;

  const hullPivot = pivot("hull", runtime, root);
  const hull = new THREE.Mesh(roundedBoxGeometry(0.9, 1.08, 0.8, 0.16), toon("#fde94f"));
  addOutlined(hullPivot, hull, runtime, "hull", 1.04);

  const skirt = new THREE.Mesh(roundedBoxGeometry(1.02, 0.14, 0.68, 0.05), toon("#f3d23a"));
  skirt.position.set(0, -0.38, 0.02);
  addOutlined(hullPivot, skirt, runtime, "tread-skirt", 1.045);

  const seam = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.028, 0.06), toon("#1a1a1e"));
  seam.position.set(0, 0.02, 0.39);
  addOutlined(hullPivot, seam, runtime, "hull-panel-line", 1.1);

  const hatch = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.2, 0.05), toon("#efcf3a"));
  hatch.position.set(0, -0.08, 0.4);
  addOutlined(hullPivot, hatch, runtime, "hatch-panel", 1.08);
  const port = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.07, 0.03), toon("#e23b3b"));
  port.position.set(0, -0.1, 0.44);
  addOutlined(hullPivot, port, runtime, "front-port", 1.12);
  const portInner = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.04, 0.02), toon("#7a2a88"));
  portInner.position.set(0, -0.1, 0.46);
  hullPivot.add(portInner);

  const vent = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.16, 0.2), toon("#e8c42a"));
  vent.position.set(0.46, 0.04, 0.06);
  addOutlined(hullPivot, vent, runtime, "intake-vent", 1.08);

  const dash = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.05, 0.14), toon("#d9b42a"));
  dash.position.set(0, 0.22, 0.16);
  addOutlined(hullPivot, dash, runtime, "cockpit-dash", 1.06);

  const canopyPivot = pivot("canopy", runtime, hullPivot);
  canopyPivot.position.set(0, 0.38, 0.08);
  const canopy = new THREE.Mesh(
    new THREE.SphereGeometry(0.4, 28, 18, 0, Math.PI * 2, 0, Math.PI * 0.58),
    physical("#eef6f4", {
      roughness: 0.06,
      metalness: 0,
      transmission: 0.28,
      thickness: 0.14,
      transparent: true,
      opacity: 0.88,
      ior: 1.4,
    }),
  );
  canopy.scale.set(1.02, 0.62, 1.08);
  canopy.rotation.x = THREE.MathUtils.degToRad(12);
  addOutlined(canopyPivot, canopy, runtime, "canopy", 1.02);

  const frame = new THREE.Mesh(new THREE.TorusGeometry(0.37, 0.03, 10, 28), toon("#1a1a1e"));
  frame.rotation.x = Math.PI / 2.15;
  frame.position.set(0, -0.06, 0.05);
  addOutlined(canopyPivot, frame, runtime, "canopy-frame", 1.08);

  const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.2, 8), toon("#1a1a1e"));
  antenna.position.set(-0.28, 0.22, 0.02);
  antenna.rotation.z = 0.35;
  hullPivot.add(antenna);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.034, 12, 10), toon("#1a1a1e"));
  bulb.position.set(-0.34, 0.32, 0.02);
  addOutlined(hullPivot, bulb, runtime, "antenna-bulb", 1.12);

  const pilotPivot = pivot("pilot", runtime, canopyPivot);
  const pilot = new THREE.Mesh(new THREE.SphereGeometry(0.125, 24, 16), toon("#fafafc"));
  pilot.position.set(0, 0.0, 0.06);
  addOutlined(pilotPivot, pilot, runtime, "pilot", 1.06);
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x111111 });
  const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.016, 10, 8), eyeMat);
  const eyeR = eyeL.clone();
  eyeL.position.set(-0.038, 0.035, 0.155);
  eyeR.position.set(0.038, 0.035, 0.155);
  pilotPivot.add(eyeL, eyeR);
  const cheekMat = new THREE.MeshBasicMaterial({ color: 0xf49ab0 });
  const cheekL = new THREE.Mesh(new THREE.SphereGeometry(0.026, 10, 8), cheekMat);
  const cheekR = cheekL.clone();
  cheekL.position.set(-0.065, -0.01, 0.125);
  cheekR.position.set(0.065, -0.01, 0.125);
  cheekL.scale.set(1, 0.7, 0.55);
  cheekR.scale.set(1, 0.7, 0.55);
  pilotPivot.add(cheekL, cheekR);

  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.12, 20), toon("#1c1c22"));
  collar.position.set(0, -0.5, 0.04);
  addOutlined(hullPivot, collar, runtime, "hull-collar", 1.06);

  const drillPivot = pivot("drill-bit", runtime, hullPivot);
  drillPivot.position.set(0, -0.56, 0.04);
  const drillGeo = new THREE.ConeGeometry(0.24, 1.05, 28, 12);
  paintHelix(drillGeo);
  const drill = new THREE.Mesh(drillGeo, toon("#141416", { vertexColors: true }));
  drill.position.y = -0.52;
  drill.rotation.x = Math.PI;
  addOutlined(drillPivot, drill, runtime, "drill-bit", 1.035);
  runtime.destructionGroups["drill-bit"] = [drillPivot];

  const sparks = sparkBurst(8);
  sparks.name = "spark-emitter";
  sparks.position.set(0, -1.05, 0.02);
  drillPivot.add(sparks);
  runtime.nodes["spark-emitter"] = sparks;
  runtime.meshes["spark-emitter"] = sparks.children[0] as THREE.Mesh;

  const pillMat = toon("#ff3b3b", { emissive: new THREE.Color("#ff3b3b"), emissiveIntensity: 1.4 });
  const shoulderL = new THREE.Mesh(new THREE.SphereGeometry(0.04, 12, 10), pillMat);
  const shoulderR = shoulderL.clone();
  shoulderL.position.set(-0.42, 0.18, 0.22);
  shoulderR.position.set(0.42, 0.18, 0.22);
  shoulderL.scale.set(1.15, 0.7, 1);
  shoulderR.scale.set(1.15, 0.7, 1);
  addOutlined(hullPivot, shoulderL, runtime, "indicator-pills", 1.1);
  hullPivot.add(shoulderR);

  const sidePill = new THREE.Mesh(new THREE.SphereGeometry(0.032, 10, 8), toon("#3aa0e8"));
  sidePill.position.set(0.46, -0.06, 0.12);
  hullPivot.add(sidePill);

  socket(hullPivot, runtime, "hull", "drill-mount", [0, -0.5, 0.04]);
  socket(hullPivot, runtime, "hull", "canopy-seat", [0, 0.4, 0.1]);
  socket(hullPivot, runtime, "hull", "light-rail", [0, 0.02, 0]);

  root.userData.sculptRuntime = runtime;
  root.userData.actionReadiness = {
    note: "drill-bit.rotation.y spins the cone; sockets live on hull.",
  };
  root.userData.lookDevTargets = { qualityPriority: "cel-illustration" };
  return root;
}

export function createGemCoreDrillRigLookDevLights(mode: "neutral" | "grazing" | "reference" = "reference"): THREE.Group {
  const lights = new THREE.Group();
  lights.name = "GemCore Drill Rig look-dev lights";
  lights.add(new THREE.HemisphereLight(mode === "reference" ? 0xb8e4ea : 0xf2f4ff, 0x1b3340, 0.72));
  const key = new THREE.DirectionalLight(0xfff1c8, mode === "grazing" ? 3.4 : 2.35);
  key.position.set(-4.2, 7.2, 5.4);
  key.castShadow = true;
  lights.add(key);
  const fill = new THREE.DirectionalLight(0x7ec9d6, 0.42);
  fill.position.set(5, 2.4, 3);
  lights.add(fill);
  const rim = new THREE.DirectionalLight(0xffe27a, 0.85);
  rim.position.set(0.4, 1.2, -6);
  lights.add(rim);
  return lights;
}

export function configureGemCoreDrillRigRenderer(renderer: THREE.WebGLRenderer): void {
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
}

export function frameGemCoreDrillRigCamera(
  camera: THREE.PerspectiveCamera,
  object: THREE.Object3D,
  options: { margin?: number; azimuthDeg?: number; elevationDeg?: number } = {},
): void {
  const box = new THREE.Box3().setFromObject(object);
  if (box.isEmpty()) return;
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const margin = options.margin ?? 1.18;
  const maxDim = Math.max(size.x, size.y, size.z) * margin;
  const distance = maxDim / 2 / Math.tan((camera.fov * Math.PI) / 360);
  const az = THREE.MathUtils.degToRad(options.azimuthDeg ?? 28);
  const el = THREE.MathUtils.degToRad(options.elevationDeg ?? 18);
  const dir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
  camera.position.copy(center).addScaledVector(dir, distance);
  camera.near = Math.max(0.05, distance - maxDim);
  camera.far = distance + maxDim * 3;
  camera.lookAt(center);
  camera.updateProjectionMatrix();
}
