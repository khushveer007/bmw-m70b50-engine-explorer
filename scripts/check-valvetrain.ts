import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { BufferAttribute, Matrix4, Mesh, Vector3 } from 'three'
import { MeshBVH } from 'three-mesh-bvh'
import { Assembly } from '../src/assembly'
import { buildHeads } from '../src/geometry/heads'
import { D } from '../src/spec'
import { simulate } from '../src/simulation'

const toleranceMm = 0.01
const stepDeg = 0.5
const sampleCount = 720 / stepDeg
const assembly = new Assembly()
buildHeads(assembly)

const objects = new Map(assembly.parts.map(part => [part.name, part.object]))
function mesh(named: string, feature?: string) {
  const part = objects.get(named)
  assert.ok(part, named)
  const meshes: Mesh[] = []
  part.traverse(object => {
    if (object instanceof Mesh && (!feature || object.userData.feature === feature)) meshes.push(object)
  })
  assert.ok(meshes.length, named)
  return meshes
}

function treeFor(mesh: Mesh) {
  const geometry = mesh.geometry as Mesh['geometry'] & { boundsTree?: MeshBVH }
  geometry.boundsTree ??= new MeshBVH(geometry)
  return geometry.boundsTree
}

const inverse = new Matrix4()
const relative = new Matrix4()
function overlaps(fixed: Mesh, moving: Mesh) {
  inverse.copy(fixed.matrixWorld).invert()
  relative.multiplyMatrices(inverse, moving.matrixWorld)
  treeFor(moving)
  return treeFor(fixed).intersectsGeometry(moving.geometry, relative)
}

const camContacts = Array.from({ length: 12 }, (_, i) => i + 1).flatMap(n => ['Intake', 'Exhaust'].map(kind => {
  const [lobe] = mesh(`${kind} cam lobe ${n}`, 'cam-lobe')
  const [pad] = mesh(`${kind} rocker arm ${n}`, 'cam-follower-pad')
  const [valve] = mesh(`${kind} valve ${n}`, 'valve-head')
  const [tipPad] = mesh(`${kind} rocker arm ${n}`, 'valve-follower-pad')
  const [retainer] = mesh(`${kind} spring retainer ${n}`, 'valve-retainer')
  const springs = ['inner', 'outer'].map(which => mesh(`${kind} ${which} valve spring ${n}`, 'valve-spring')[0])
  const source = n === 1 || n === 7 ? {
    seat: mesh(`${kind} valve seat ${n}`)[0],
    chamber: mesh(`Cylinder head • bank ${n === 1 ? '1' : '2'}`, 'head-roof')
      .find(candidate => candidate.userData.cylinder === n)!,
    rocker: mesh(`${kind} rocker arm ${n}`).filter(candidate => candidate !== pad),
  } : null
  return { n, kind, lobe, pad, valve, tipPad, retainer, springs, source }
}))

const hit = new Vector3()
const contact = new Vector3()
const rockerPoint = new Vector3()
const lowerCoil = new Vector3()
const upperCoil = new Vector3()
const retainerPoint = new Vector3()
let maxLobeError = 0
let maxValveTipError = 0
let maxSpringError = 0
let minAdjacentCoilClearance = Infinity
let minCamContactAngle = Infinity
let poppetCastingSamples = 0
let poppetSeatSamples = 0
let camRockerSamples = 0

for (let i = 0; i < sampleCount; i++) {
  const angle = stepDeg * i
  const state = simulate(angle, 6000)
  assembly.update(state)
  for (const { n, kind, lobe, pad, valve, tipPad, retainer, springs, source } of camContacts) {
    const position = lobe.geometry.getAttribute('position') as BufferAttribute
    const radius = pad.userData.curvatureRadius as number
    inverse.copy(pad.matrixWorld).invert()
    relative.multiplyMatrices(inverse, lobe.matrixWorld)
    let nearest = Infinity
    for (let vertex = 0; vertex < position.count; vertex++) {
      hit.fromBufferAttribute(position, vertex).applyMatrix4(relative)
      const distance = Math.hypot(hit.x, hit.y)
      if (distance < nearest) {
        nearest = distance
        contact.copy(hit)
      }
    }
    maxLobeError = Math.max(maxLobeError, Math.abs(nearest - radius))
    const contactAngle = Math.atan2(contact.y, contact.x)
    minCamContactAngle = Math.min(minCamContactAngle, contactAngle, Math.PI - contactAngle)

    inverse.copy(tipPad.matrixWorld).invert()
    rockerPoint.set(0, 88, 0).applyMatrix4(valve.matrixWorld).applyMatrix4(inverse)
    maxValveTipError = Math.max(maxValveTipError, Math.abs(rockerPoint.y + 0.65))

    const cylinder = state.cylinders[n - 1]
    const lift = kind === 'Intake' ? cylinder.intake : cylinder.exhaust
    for (const spring of springs) {
      const springData = spring.parent!.userData
      const wireRadius = springData.wireRadius as number
      const turns = springData.turns as number
      const coilRadius = springData.coilRadius as number
      const length = springData.installedHeight as number
      const ringPosition = spring.geometry.getAttribute('position') as BufferAttribute
      lowerCoil.fromBufferAttribute(ringPosition, ringPosition.count - 2)
      upperCoil.fromBufferAttribute(ringPosition, ringPosition.count - 1)
      inverse.copy(spring.matrixWorld).invert()
      retainerPoint.set(0, 80, 0).applyMatrix4(retainer.matrixWorld).applyMatrix4(inverse)
      maxSpringError = Math.max(maxSpringError, Math.abs(lowerCoil.y - wireRadius),
        Math.abs(upperCoil.y + wireRadius - retainerPoint.y), Math.abs(retainerPoint.y - length + lift))
      const pitch = (upperCoil.y - lowerCoil.y) / turns
      const normalPitch = pitch / Math.hypot(1, pitch / (coilRadius * Math.PI * 2))
      minAdjacentCoilClearance = Math.min(minAdjacentCoilClearance, normalPitch - 2 * wireRadius)
    }

    if (source) {
      if (overlaps(source.chamber, valve)) poppetCastingSamples++
      if (overlaps(source.seat, valve)) poppetSeatSamples++
      if (source.rocker.some(rocker => overlaps(lobe, rocker))) camRockerSamples++
    }
  }
}

const results = [
  { name: 'Lobe to curved follower contact radius', measured: maxLobeError, expectation: 0, toleranceMm, pass: maxLobeError <= toleranceMm },
  { name: 'Valve tip to follower plane', measured: maxValveTipError, expectation: 0, toleranceMm, pass: maxValveTipError <= toleranceMm },
  { name: 'Spring lower seat and retainer stroke residual', measured: maxSpringError, expectation: 0, toleranceMm, pass: maxSpringError <= toleranceMm },
  { name: 'Minimum adjacent coil clearance', measured: minAdjacentCoilClearance, expectation: '>0 mm', pass: minAdjacentCoilClearance > 0 },
  { name: 'Minimum contact setback from rocker pad edge', measured: minCamContactAngle, expectation: '>=0.28 rad', pass: minCamContactAngle >= 0.28 },
  { name: 'Poppet vs casting collision samples', measured: poppetCastingSamples, expectation: 0, pass: poppetCastingSamples === 0 },
  { name: 'Poppet vs valve seat collision samples', measured: poppetSeatSamples, expectation: 0, pass: poppetSeatSamples === 0 },
  { name: 'Cam lobe vs rocker body collision samples', measured: camRockerSamples, expectation: 0, pass: camRockerSamples === 0 },
]
await mkdir('reports', { recursive: true })
await writeFile('reports/valvetrain.json', JSON.stringify({
  pass: results.every(result => result.pass), stepDeg, sampleCount, rpm: 6000, maximumLiftMm: D.lift,
  coverage: 'Cam/pad, tip/pad and coil constraints checked for all 24 valves. Mesh intersections checked for four unique bank and valve type pairs.',
  contactAllowance: 'Valve seat includes a 0.06 mm numerical visualization offset. Nominal cam/pad tangency is measured as geometric radius residual.',
  results,
}, null, 2) + '\n')
assembly.dispose()
console.table(results)
assert.ok(results.every(result => result.pass), 'Valvetrain validation failure')
