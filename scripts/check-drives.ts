import { mkdir, writeFile } from 'node:fs/promises';
import { Box3, Matrix4, Mesh, type BufferGeometry } from 'three';
import { MeshBVH, SAH, type ExtendedTriangle } from 'three-mesh-bvh';
import { buildModel } from '../src/model';
import { simulate } from '../src/simulation';

type Geometry = BufferGeometry & { boundsTree?: MeshBVH };
interface Probe {
  mesh: Mesh<Geometry>;
  ancestors: string[];
  label: string;
  bounds: Box3;
}

const model = buildModel();
model.update(simulate(0));
const probes: Probe[] = [];
model.root.traverse(object => {
  if (!(object instanceof Mesh) || !object.geometry.getAttribute('position')?.count) return;
  const ancestors: string[] = [];
  for (let owner = object.parent; owner; owner = owner.parent) {
    const index = owner.userData.partIndex as number | undefined;
    if (index !== undefined) ancestors.push(model.parts[index].name);
  }
  object.geometry.computeBoundingBox();
  const bounds = object.geometry.boundingBox.clone().applyMatrix4(object.matrixWorld);
  const label = `${ancestors.join(' / ')} [mesh ${object.parent?.children.indexOf(object) ?? 0}]`;
  probes.push({ mesh: object, ancestors, bounds, label });
});

const pairs = [
  {
    label: 'Vibration damper and trigger wheel versus front cover, pump and pickups',
    from: /^Crankshaft vibration damper$|^Crankshaft position trigger wheel$/,
    to: /^Lower timing chain cover$|^Water pump and thermostat housing$|^Crankshaft position pickups$/,
  },
  {
    label: 'Timing chain versus sprockets and guide shoes',
    from: /^Timing chain link \d+$/,
    to: /^Crankshaft timing sprocket$|^Camshaft sprocket ·|^Pivoting timing chain guide$|^Fixed timing chain guide$|^Upper timing chain bridge guide$/,
  },
  {
    label: 'Timing chain and sprockets versus block and cover castings',
    from: /^Crankshaft timing sprocket$|^Camshaft sprocket ·|^Timing chain link \d+$/,
    to: /^Alusil crankcase$|^Lower timing chain cover$|^Upper timing cover ·/,
  },
  {
    label: 'Both accessory belts versus all pulleys and fan coupling',
    from: /^Coolant pump and A\/C belt$|^Alternator and hydraulic pump belt$/,
    to: /pulley\b|^Viscous fan coupling hub$/,
  },
  {
    label: 'Water pump rotor versus seal, housing and timing cover',
    from: /^Water pump shaft and impeller$/,
    to: /^Water pump and thermostat housing$|^Lower timing chain cover$|^Timing case back casting$/,
  },
  {
    label: 'Alternator rotor versus stator, alternator housing and hydraulic pump',
    from: /^Alternator rotor and cooling fan$/,
    to: /^Alternator housing$|^Alternator stator windings$|^Tandem hydraulic pump$/,
  },
];

function overlapsInAxialRange(a: Probe, b: Probe) {
  return a.bounds.min.z <= b.bounds.max.z && a.bounds.max.z >= b.bounds.min.z;
}

const checks = pairs.map(pair => {
  const left = probes.filter(probe => probe.ancestors.some(name => pair.from.test(name)));
  const right = probes.filter(probe => probe.ancestors.some(name => pair.to.test(name)));
  if (!left.length || !right.length) throw new Error(`Missing component meshes for ${pair.label}`);
  const candidates = left.flatMap(a => right.filter(b => a !== b && overlapsInAxialRange(a, b)).map(b => ({ a, b })));
  return { label: pair.label, candidates, queries: 0, contacts: 0, firstContact: null as null | {
    degrees: number;
    meshA: string;
    meshB: string;
  } };
});

const active = new Set(checks.flatMap(check => check.candidates.flatMap(({ a, b }) => [a, b])));
const worldToLocal = new Matrix4();
const relative = new Matrix4();
const step = 0.5;
const degreeSweep = 720;
const samples = degreeSweep / step + 1;
function tree(geometry: Geometry) {
  geometry.boundsTree ??= new MeshBVH(geometry, { indirect: true, strategy: SAH, maxLeafTris: 4 });
  return geometry.boundsTree;
}
const intersectsTriangles = (a: ExtendedTriangle, b: ExtendedTriangle) => a.intersectsTriangle(b);
for (let i = 0; i < samples; i++) {
  const angle = i * step;
  model.update(simulate(angle));
  for (const probe of active) probe.bounds.copy(probe.mesh.geometry.boundingBox!).applyMatrix4(probe.mesh.matrixWorld);
  for (const check of checks) {
    for (const { a, b } of check.candidates) {
      if (!a.bounds.intersectsBox(b.bounds)) continue;
      check.queries++;
      const hierarchy = tree(a.mesh.geometry);
      const other = tree(b.mesh.geometry);
      worldToLocal.copy(a.mesh.matrixWorld).invert();
      relative.multiplyMatrices(worldToLocal, b.mesh.matrixWorld);
      if (hierarchy.bvhcast(other, relative, { intersectsTriangles })) {
        check.contacts++;
        check.firstContact ??= { degrees: angle, meshA: a.label, meshB: b.label };
      }
    }
  }
}

const results = checks.map(check => ({
  test: check.label,
  candidatePairsAfterAxialFilter: check.candidates.length,
  boundingVolumeHierarchyQueries: check.queries,
  expectedIntersections: 0,
  observedIntersections: check.contacts,
  firstIntersection: check.firstContact,
  pass: check.contacts === 0,
}));
const report = {
  stepDegrees: step,
  sampleCount: samples,
  cycleDegrees: degreeSweep,
  method: 'AABB rejection and MeshBVH surface intersections in assembled model transforms',
  limitations: [
    'This sampled sweep covers the listed surface pairs only.',
    'Tests inspect surface intersections. They do not detect complete containment or bound the clearance between samples.',
    'Other accessory and static mating interfaces remain outside this sweep.',
  ],
  results,
};
await mkdir('reports', { recursive: true });
await writeFile('reports/drive-clearance.json', JSON.stringify(report, null, 2) + '\n');
console.table(results.map(({ test, observedIntersections, pass }) => ({ test, observedIntersections, pass })));
model.dispose();
if (results.some(result => !result.pass)) process.exitCode = 1;
