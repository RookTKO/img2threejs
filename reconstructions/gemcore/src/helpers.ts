import * as THREE from "three";

export type ModelRuntime = {
  nodes: Record<string, THREE.Object3D>;
  meshes: Record<string, THREE.Mesh>;
  sockets: Record<string, THREE.Object3D>;
  colliders: Record<string, unknown>;
  destructionGroups: Record<string, THREE.Object3D[]>;
};

export function emptyRuntime(): ModelRuntime {
  return { nodes: {}, meshes: {}, sockets: {}, colliders: {}, destructionGroups: {} };
}

export function toon(
  color: number | string,
  extras: THREE.MeshToonMaterialParameters = {},
): THREE.MeshToonMaterial {
  return new THREE.MeshToonMaterial({
    color,
    gradientMap: null,
    ...extras,
  });
}

export function physical(
  color: number | string,
  extras: THREE.MeshPhysicalMaterialParameters = {},
): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color,
    roughness: 0.42,
    metalness: 0.04,
    ...extras,
  });
}

export function roundedBoxGeometry(width: number, height: number, depth: number, radius: number, segments = 4): THREE.BufferGeometry {
  const r = Math.min(radius, width / 2, height / 2, depth / 2);
  const shape = new THREE.Shape();
  const x = -width / 2;
  const y = -height / 2;
  shape.moveTo(x + r, y);
  shape.lineTo(x + width - r, y);
  shape.absarc(x + width - r, y + r, r, -Math.PI / 2, 0, false);
  shape.lineTo(x + width, y + height - r);
  shape.absarc(x + width - r, y + height - r, r, 0, Math.PI / 2, false);
  shape.lineTo(x + r, y + height);
  shape.absarc(x + r, y + height - r, r, Math.PI / 2, Math.PI, false);
  shape.lineTo(x, y + r);
  shape.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5, false);
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: r * 0.35,
    bevelSize: r * 0.35,
    bevelSegments: segments,
    curveSegments: 8,
  });
  geometry.translate(0, 0, -depth / 2);
  geometry.computeVertexNormals();
  return geometry;
}

export function paintHelix(
  geometry: THREE.BufferGeometry,
  dark = new THREE.Color("#141416"),
  light = new THREE.Color("#f4f4f6"),
  turns = 2.55,
): void {
  const position = geometry.getAttribute("position");
  const colors = new Float32Array(position.count * 3);
  const color = new THREE.Color();
  geometry.computeBoundingBox();
  const box = geometry.boundingBox ?? new THREE.Box3();
  const height = Math.max(1e-4, box.max.y - box.min.y);
  for (let i = 0; i < position.count; i += 1) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    const t = (y - box.min.y) / height;
    const theta = Math.atan2(z, x);
    // Jagged lightning-bolt flute: a sharp square-ish helix, not a smooth candy cane.
    const jagged = theta + 0.22 * Math.sign(Math.sin(t * 22 + theta * 3));
    const phase = jagged * 2 + t * turns * Math.PI * 2;
    color.copy(Math.sin(phase) > -0.08 ? light : dark);
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
}

export function outlineMesh(source: THREE.Mesh, inflate = 1.055, color = 0x111111): THREE.Mesh {
  const mesh = new THREE.Mesh(
    source.geometry,
    new THREE.MeshBasicMaterial({ color, side: THREE.BackSide }),
  );
  mesh.scale.copy(source.scale).multiplyScalar(inflate);
  mesh.position.copy(source.position);
  mesh.quaternion.copy(source.quaternion);
  mesh.userData.outline = true;
  return mesh;
}

export function addMesh(
  parent: THREE.Object3D,
  mesh: THREE.Mesh,
  runtime: ModelRuntime,
  id: string,
): THREE.Mesh {
  mesh.name = id;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  runtime.meshes[id] = mesh;
  return mesh;
}

export function addOutlined(
  parent: THREE.Object3D,
  mesh: THREE.Mesh,
  runtime: ModelRuntime,
  id: string,
  inflate = 1.055,
): THREE.Mesh {
  addMesh(parent, mesh, runtime, id);
  parent.add(outlineMesh(mesh, inflate));
  return mesh;
}

export function pivot(name: string, runtime: ModelRuntime, parent?: THREE.Object3D): THREE.Group {
  const group = new THREE.Group();
  group.name = name;
  runtime.nodes[name] = group;
  parent?.add(group);
  return group;
}

export function socket(parent: THREE.Object3D, runtime: ModelRuntime, owner: string, id: string, position: THREE.Vector3Tuple): THREE.Object3D {
  const node = new THREE.Object3D();
  node.name = id;
  node.position.set(...position);
  parent.add(node);
  runtime.sockets[`${owner}:${id}`] = node;
  return node;
}

export function seededJaggedSphere(radius: number, seed = 7, detail = 1): THREE.BufferGeometry {
  const geometry = new THREE.IcosahedronGeometry(radius, detail);
  const position = geometry.getAttribute("position");
  const rng = mulberry(seed);
  for (let i = 0; i < position.count; i += 1) {
    const scale = 0.78 + rng() * 0.42;
    position.setXYZ(i, position.getX(i) * scale, position.getY(i) * scale * 0.72, position.getZ(i) * scale);
  }
  geometry.computeVertexNormals();
  return geometry;
}

function mulberry(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

export function sparkBurst(count = 7): THREE.Group {
  const group = new THREE.Group();
  const material = new THREE.MeshBasicMaterial({ color: 0xffe27a });
  for (let i = 0; i < count; i += 1) {
    const shard = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.22, 3), material);
    const yaw = (i / count) * Math.PI * 2;
    const pitch = -0.4 + (i % 3) * 0.18;
    shard.position.set(Math.cos(yaw) * 0.08, -0.04, Math.sin(yaw) * 0.08);
    shard.rotation.set(pitch, yaw, 0.2);
    group.add(shard);
  }
  return group;
}
