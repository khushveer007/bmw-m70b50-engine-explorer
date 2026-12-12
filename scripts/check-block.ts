import assert from 'node:assert/strict'
import { Box3, Matrix4, Mesh, Raycaster, Vector3 } from 'three'
import { MeshBVH } from 'three-mesh-bvh'
import type { BufferGeometry } from 'three'
import { Assembly } from '../src/assembly'
import { buildBlock } from '../src/geometry/block'
import { simulate } from '../src/simulation'
import { D, RAD, cylZ } from '../src/spec'

const assembly = new Assembly()
buildBlock(assembly)
assembly.update(simulate(0))
const getPart = (name: string) => {
  const part = assembly.parts.find(part => part.name === name)
  assert(part, name)
  return part.object
}
const near = (value: number, expected: number, tolerance: number) =>
  assert(Math.abs(value - expected) <= tolerance, `${value} vs ${expected} ± ${tolerance}`)

const meshes: Mesh[] = []
assembly.root.traverse(object => {
  if (object instanceof Mesh) meshes.push(object)
})
assert(meshes.length > 0)
for (const mesh of meshes) {
  const positions = mesh.geometry.getAttribute('position').array
  assert(positions.every(Number.isFinite), mesh.name)
  const triangles = (mesh.geometry.index?.count ?? positions.length / 3) / 3
  assert(triangles > 0, mesh.name)
}
let maximumBoreDeviation = 0
for (const cylinder of simulate(0).cylinders) {
  const part = getPart(`Cylinder ${cylinder.n} honed bore`)
  const origin = part.localToWorld(new Vector3(0, 160, cylZ(cylinder.n)))
  for (let azimuth = 0; azimuth < 72; azimuth++) {
    const phi = (azimuth * 5 + 0.113) * RAD
    const local = new Vector3(Math.cos(phi), 0, Math.sin(phi))
    const ray = new Raycaster(origin, local.transformDirection(part.matrixWorld))
    const hit = ray.intersectObject(part, true)[0]
    assert(hit, `Bore ${cylinder.n} must have an inward facing wall at ${azimuth * 5}°`)
    maximumBoreDeviation = Math.max(maximumBoreDeviation, Math.abs(hit.distance - D.bore / 2))
  }
}
near(maximumBoreDeviation, 0, 0.01)

for (let i = 1; i <= 7; i++) {
  for (const half of ['upper', 'lower']) {
    const shell = getPart(`Main bearing ${half} shell ${i}`)
    const primary = new Box3().setFromObject(shell.children[0])
    near(primary.max.z - primary.min.z, 22.6, 0.001)
    near((primary.max.z + primary.min.z) / 2, (4 - i) * D.pitch, 0.001)
  }
}

const chain = Array.from({ length: 56 }, (_, index) => getPart(`Oil pump chain link ${index + 1}`))
const pairs = ['pressure', 'scavenge'].map(stage => {
  const a = getPart(`Oil pump ${stage} inner rotor`).children[0] as Mesh
  const b = getPart(`Oil pump ${stage} outer rotor`).children[0] as Mesh
  return { a, b, bvh: new MeshBVH(a.geometry) }
})
const outerGeometry = pairs[0].b.geometry as BufferGeometry & { boundsTree: MeshBVH }
outerGeometry.boundsTree = new MeshBVH(outerGeometry)
let maxJointResidual = 0
let minPitch = Infinity
const matrix = new Matrix4()
for (let step = 0; step <= 1440; step++) {
  const angle = step * 0.5
  assembly.update(simulate(angle))
  for (let i = 0; i < chain.length; i++) {
    const previous = chain[i]
    const next = chain[(i + 1) % chain.length]
    const expected = previous.localToWorld(new Vector3(4, 0, 0))
    const actual = next.localToWorld(new Vector3(-4, 0, 0))
    maxJointResidual = Math.max(maxJointResidual, expected.distanceTo(actual))
    const start = previous.localToWorld(new Vector3(-4, 0, 0))
    minPitch = Math.min(minPitch, start.distanceTo(expected))
  }
  for (const { a, b, bvh } of pairs) {
    matrix.copy(a.matrixWorld).invert().multiply(b.matrixWorld)
    const collision = bvh.bvhcast(outerGeometry.boundsTree, matrix, {
      intersectsTriangles: (inner, outer) => inner.intersectsTriangle(outer),
    })
    assert(!collision, `Oil pump rotor contact at ${angle}°`)
  }
}
near(maxJointResidual, 0, 0.000001)
near(minPitch, 8, 0.05)

const originals = meshes.map(mesh => mesh.matrixWorld.clone())
assembly.update(simulate(720), 1)
assembly.update(simulate(720), 0)
for (const [i, mesh] of meshes.entries()) {
  mesh.matrixWorld.elements.forEach((value, j) => near(value, originals[i].elements[j], 0.000001))
}

console.log(JSON.stringify({ boreRays: 864, meshes: meshes.length, maximumBoreDeviation,
  chainLinks: chain.length, samples: 1441, maxJointResidual, minPitch, crankcaseChecks: 'passed' }, null, 2))
