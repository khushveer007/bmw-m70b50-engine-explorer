import { strict as assert } from 'node:assert';
import { cpus, release } from 'node:os';
import { mkdir, writeFile } from 'node:fs/promises';
import { BoxGeometry, InstancedMesh, Matrix4, Mesh, Plane, Raycaster, Vector3 } from 'three';
import { Assembly } from '../src/assembly';
import { Display } from '../src/display';
import { buildModel } from '../src/model';
import { simulate } from '../src/simulation';

function testDisplay() {
  const assembly = new Assembly();
  const front = assembly.part('block', 'Front', 'steel', 'Test mesh', [0, 0, 7]);
  const back = assembly.part('block', 'Back', 'steel', 'Test mesh', [0, 0, 0]);
  const side = assembly.part('block', 'Side', 'steel', 'Test mesh', [0, 0, 0]);
  front.position.z = 3;
  side.position.x = 2.5;
  const geometry = new BoxGeometry(1, 1, 1);
  const meshes = [front, back, side].map(part => assembly.mesh(part, geometry, 'steel'));
  const mergeOwner = assembly.part('block', 'Siblings', 'iron', 'Test mesh', [0, 0, 0]);
  mergeOwner.position.x = 9;
  const changed = assembly.mesh(mergeOwner, new BoxGeometry(1, 1, 1), 'iron');
  assembly.mesh(mergeOwner, new BoxGeometry(2, 1, 1), 'iron', [3, 0, 0]);
  assembly.update(simulate(0));
  const display = new Display(assembly);
  const alone = () => display.root.children.filter(child => !(child instanceof InstancedMesh)).length;
  const group = display.root.children.find(child => child instanceof InstancedMesh) as InstancedMesh;
  assert.equal(group.count, 3, 'Shared geometry and material form one instance group');
  assert.equal(alone(), 1, 'Unique stationary sibling geometry is merged');
  const ray = new Raycaster(new Vector3(0, 0, 15), new Vector3(0, 0, -1));
  assert.equal(display.pick(ray)?.name, 'Front');
  const cut = new Plane(new Vector3(0, 0, -1), 1);
  assert.equal(display.pick(ray, [cut])?.name, 'Back', 'Picking skips clipped hits');
  assembly.update(simulate(17), 0.5);
  display.sync();
  const matrix = new Matrix4();
  group.getMatrixAt(0, matrix);
  assert.equal(new Vector3().setFromMatrixPosition(matrix).z, 6.5, 'Instance follows explosion and pose');

  meshes[0].visible = false;
  display.sync();
  assert.equal(display.pick(ray)?.name, 'Back', 'Picking skips hidden components');
  meshes[0].visible = true;
  meshes[1].castShadow = true;
  display.refresh();
  assert.equal(display.root.children.filter(child => (child as Mesh).castShadow).length, 1);
  meshes[1].castShadow = false;
  display.refresh();
  changed.position.y = 2;
  assembly.update(simulate(0));
  display.sync();
  assert.equal(alone(), 2, 'Mesh-local motion invalidates the static merge');
  const ghost = assembly.materials.steel.clone();
  ghost.transparent = true;
  ghost.opacity = 0.3;
  for (const mesh of meshes) mesh.material = ghost;
  display.sync();
  assert.equal(display.root.children.filter(child => (child as Mesh).material === ghost).length, 3,
    'Transparent meshes retain separate render sorting');
  display.dispose();
  ghost.dispose();
  assembly.dispose();
}

testDisplay();
const assembly = buildModel();
let sourceMeshCount = 0;
assembly.root.traverse(child => { if (child instanceof Mesh) sourceMeshCount++; });
const start = performance.now();
const display = new Display(assembly);
const setupMs = performance.now() - start;
const inventory = {
  sourceMeshCount,
  displayMeshCount: display.root.children.length,
  instancedBatches: display.root.children.filter(child => child instanceof InstancedMesh).length,
};
const samples: number[] = [];
for (let i = 0; i < 360; i++) {
  const pose = (i % 130) * 13;
  const explosion = Math.max(0, Math.min((i - 120) / 80, 0.65));
  assembly.update(simulate(pose, 700), explosion);
  const frameStart = performance.now();
  display.sync();
  if (i >= 60) samples.push(performance.now() - frameStart);
}
samples.sort((a, b) => a - b);
const round = (n: number) => Number(n.toFixed(3));
const cpu = cpus();
const result = {
  test: 'Display instancing, merged siblings, explosion poses, clipped picking, visibility and material changes',
  pass: true,
  environment: { runtime: process.version, platform: process.platform, kernel: release(), model: cpu[0]?.model, logicalCpus: cpu.length },
  inventory,
  setupMs: round(setupMs),
  sync: {
    frames: samples.length,
    medianMs: round(samples[Math.floor(samples.length * 0.5)]),
    p95Ms: round(samples[Math.floor(samples.length * 0.95)]),
  },
  scope: 'Node CPU measurements. Source assembly update, actual WebGL commands, GPU time and frame rate are outside this benchmark.',
};
await mkdir('reports', { recursive: true });
await writeFile('reports/display-benchmark.json', JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify(result, null, 2));
display.dispose();
assembly.dispose();
