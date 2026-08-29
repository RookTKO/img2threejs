import * as THREE from "three";
import {
  addOutlined,
  emptyRuntime,
  physical,
  pivot,
  seededJaggedSphere,
  socket,
  toon,
  type ModelRuntime,
} from "./helpers.js";

export type ProceduralModelOptions = {
  wireframe?: boolean;
};

export function createGemCoreCrystalClusterModel(_options: ProceduralModelOptions = {}): THREE.Group {
  const root = new THREE.Group();
  root.name = "GemCore Crystal Cluster";
  const runtime: ModelRuntime = emptyRuntime();

  const hostPivot = pivot("host-rock", runtime, root);
  const host = new THREE.Mesh(seededJaggedSphere(0.78, 11, 2), toon("#b14db8"));
  host.scale.set(1.22, 0.74, 1.08);
  addOutlined(hostPivot, host, runtime, "host-rock", 1.035);

  const lobe = new THREE.Mesh(seededJaggedSphere(0.42, 19, 1), toon("#8a2f9a"));
  lobe.position.set(-0.22, -0.12, 0.18);
  lobe.scale.set(1.1, 0.7, 0.95);
  addOutlined(hostPivot, lobe, runtime, "host-lobe", 1.04);

  const pocket = new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 12), toon("#6b2480"));
  pocket.position.set(0.3, -0.02, 0.16);
  pocket.scale.set(1.15, 0.65, 0.9);
  addOutlined(hostPivot, pocket, runtime, "geode-pocket", 1.06);

  const bed = pivot("crystal-cluster", runtime, hostPivot);
  bed.position.set(0, 0.12, 0);
  const bedPlate = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.18, 0.04, 8), toon("#7c3aa2"));
  bedPlate.position.y = 0.02;
  addOutlined(bed, bedPlate, runtime, "crystal-cluster", 1.04);

  const crystalMat = physical("#ffd54f", {
    roughness: 0.14,
    metalness: 0.06,
    emissive: new THREE.Color("#ffb000"),
    emissiveIntensity: 0.32,
  });

  const spikes: Array<[string, THREE.Vector3Tuple, THREE.Vector3Tuple, number, number]> = [
    ["crystal-a", [-0.1, 0.06, 0.04], [-0.16, 0.86, 0.08], 0.14, 0.82],
    ["crystal-b", [0.16, 0.08, -0.1], [0.32, 0.66, -0.2], 0.1, 0.58],
    ["crystal-c", [0.02, 0.1, 0.18], [0.06, 0.52, 0.38], 0.08, 0.44],
  ];
  for (const [id, start, end, radius, length] of spikes) {
    const group = pivot(id, runtime, bed);
    const geo = new THREE.ConeGeometry(radius, length, 5, 1);
    const mesh = new THREE.Mesh(geo, crystalMat);
    const origin = new THREE.Vector3(...start);
    const tip = new THREE.Vector3(...end);
    const dir = tip.clone().sub(origin);
    group.position.copy(origin);
    group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
    mesh.position.y = dir.length() * 0.5;
    addOutlined(group, mesh, runtime, id, 1.045);
    runtime.destructionGroups[id] = [group];
    socket(bed, runtime, "crystal-cluster", id.replace("crystal-", "spike-"), start);
  }

  const shardMat = crystalMat.clone();
  for (let i = 0; i < 10; i += 1) {
    const shard = new THREE.Mesh(new THREE.ConeGeometry(0.04 + (i % 3) * 0.01, 0.14 + (i % 4) * 0.04, 4, 1), shardMat);
    const a = (i / 10) * Math.PI * 2 + 0.22;
    shard.position.set(Math.cos(a) * 0.52, 0.08 + (i % 3) * 0.06, Math.sin(a) * 0.4);
    shard.quaternion.setFromEuler(new THREE.Euler(-0.55 + (i % 4) * 0.16, a, 0.18));
    addOutlined(hostPivot, shard, runtime, `shard-${i}`, 1.08);
  }

  socket(hostPivot, runtime, "host-rock", "spike-bed", [0, 0.22, 0]);
  root.userData.sculptRuntime = runtime;
  root.userData.actionReadiness = { note: "Hero crystals are detachable fracture groups." };
  return root;
}

export function createGemCoreCrystalClusterLookDevLights(mode: "neutral" | "grazing" | "reference" = "reference"): THREE.Group {
  const lights = new THREE.Group();
  lights.add(new THREE.HemisphereLight(0xc9eef2, 0x3b1848, 0.65));
  const key = new THREE.DirectionalLight(0xfff1d0, mode === "grazing" ? 3.2 : 2.05);
  key.position.set(-3.4, 6.5, 4.8);
  lights.add(key);
  const fill = new THREE.DirectionalLight(0x7ac4c8, 0.4);
  fill.position.set(4.5, 2, 2.5);
  lights.add(fill);
  const rim = new THREE.DirectionalLight(0xe8b4ff, 0.75);
  rim.position.set(0.2, 1.4, -5);
  lights.add(rim);
  return lights;
}

export function configureGemCoreCrystalClusterRenderer(renderer: THREE.WebGLRenderer): void {
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
}

export function frameGemCoreCrystalClusterCamera(
  camera: THREE.PerspectiveCamera,
  object: THREE.Object3D,
  options: { margin?: number; azimuthDeg?: number; elevationDeg?: number } = {},
): void {
  const box = new THREE.Box3().setFromObject(object);
  if (box.isEmpty()) return;
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z) * (options.margin ?? 1.25);
  const distance = maxDim / 2 / Math.tan((camera.fov * Math.PI) / 360);
  const az = THREE.MathUtils.degToRad(options.azimuthDeg ?? 32);
  const el = THREE.MathUtils.degToRad(options.elevationDeg ?? 16);
  const dir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
  camera.position.copy(center).addScaledVector(dir, distance);
  camera.near = 0.05;
  camera.far = distance + maxDim * 3;
  camera.lookAt(center);
  camera.updateProjectionMatrix();
}
