import assert from 'node:assert/strict'
import { InstancedMesh, Matrix4, Mesh, ShaderMaterial, Vector3 } from 'three'
import { Combustion, combustionPose } from '../src/combustion'
import { pistonBowlProfile } from '../src/geometry/rotating'
import { simulate } from '../src/simulation'
import { D, RAD, cylZ, side, tdc } from '../src/spec'

const effect = new Combustion()
function get(name: string) {
  const object = effect.root.getObjectByName(name)
  assert(object, 'Missing combustion element: ' + name)
  return object
}
const volume = get('Cavity gas volume')
const intake = get('Intake runner flow')
const exhaust = get('Exhaust branch flow')
const inletDuct = get('Intake port flow')
const outletDuct = get('Exhaust port flow')
assert(volume instanceof Mesh && volume.material instanceof ShaderMaterial)
assert(intake instanceof InstancedMesh && exhaust instanceof InstancedMesh)
assert(inletDuct instanceof InstancedMesh && outletDuct instanceof InstancedMesh)

for (let halfDegree = 0; halfDegree <= 1440; halfDegree++) {
  const angle = halfDegree / 2
  const state = simulate(angle, 6_000)
  const repeated = simulate(angle + 720, 6_000)
  for (const cylinder of state.cylinders) {
    const pose = combustionPose(cylinder)
    const other = combustionPose(repeated.cylinders[cylinder.n - 1])
    const height = Math.hypot(cylinder.x, cylinder.y)
    assert.deepEqual(pose, other, 'Gas effect phase must wrap with the cylinder cycle')
    assert(Math.abs(pose.crown - (height + D.crown)) < 1e-9, 'Gas floor must follow the crown')
    assert(Math.abs(pose.crown - pose.low - pistonBowlProfile.at(-1)![1]) < 1e-9)
    assert(pose.high > pose.crown && pose.low <= pose.crown)
    assert(pose.spark === (pose.sinceSpark < 4.5))
  }
}

const matrix = new Matrix4()
function runnerMatrices(mesh: InstancedMesh) {
  return Array.from({ length: mesh.count }, (_, i) => {
    mesh.getMatrixAt(i, matrix)
    assert(matrix.elements.every(Number.isFinite))
    return matrix.toArray()
  })
}
for (let cylinder = 1; cylinder <= 12; cylinder++) {
  const fire = tdc(cylinder)
  const compression = simulate(fire + 680)
  const spark = simulate(fire - D.advance + 0.5)
  const lateSpark = simulate(fire + 1)

  effect.update(compression, true, cylinder)
  assert(effect.root.visible && !intake.visible && !exhaust.visible)
  assert.equal(volume.material.uniforms.uPhase.value, compression.cylinders[cylinder - 1].phase)
  effect.root.updateMatrixWorld(true)
  assert.equal(volume.getWorldPosition(new Vector3()).z, cylZ(cylinder))
  const direction = new Vector3(0, 1, 0).transformDirection(volume.matrixWorld)
  assert(Math.abs(direction.x - side(cylinder) * Math.sin(D.bank * RAD)) < 1e-12)

  effect.update(spark, true, cylinder)
  assert(get('Spark arc').visible)
  effect.update(lateSpark, true, cylinder)
  assert(!get('Spark arc').visible)

  const incoming = simulate(fire + 464)
  effect.update(incoming, true, cylinder)
  assert(intake.visible && inletDuct.visible && !exhaust.visible && !outletDuct.visible)
  const forward = runnerMatrices(intake)
  effect.update(simulate(fire + 252), true, cylinder)
  assert(!intake.visible && !inletDuct.visible && exhaust.visible && outletDuct.visible)
  runnerMatrices(exhaust)
  effect.update(incoming, true, cylinder)
  assert.deepEqual(runnerMatrices(intake), forward, 'Seeking across strokes must restore every particle')
}
effect.update(simulate(0), false, 1)
assert(!effect.root.visible)
effect.update(simulate(0), true, 99)
assert(!effect.root.visible)
effect.dispose()
assert.equal(effect.root.children.length, 0)
console.log('Combustion phase, moving crown, bank alignment, spark, valve gating and particle reassembly checks passed.')
