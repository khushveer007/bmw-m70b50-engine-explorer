import assert from 'node:assert/strict'
import { Mesh, Raycaster, Vector3 } from 'three'
import { Assembly } from '../src/assembly'
import { plugTerminal } from '../src/geometry/heads'
import { buildIgnition } from '../src/geometry/ignition'
import { simulate } from '../src/simulation'
import { D, RAD, side, tdc } from '../src/spec'

const a = new Assembly()
buildIgnition(a)
const part = (name: string) => {
  const find = a.parts.find(p => p.name === name)
  assert(find, name)
  return find.object
}
const mesh = (name: string, feature: string) => {
  const find = part(name).children.find(object => object instanceof Mesh && object.name === feature)
  assert(find instanceof Mesh)
  return find
}
const yaw = (v: Vector3) => Math.atan2(v.y, v.x)
const angleResidual = (lhs: number, rhs: number) => Math.abs(Math.atan2(Math.sin(lhs - rhs), Math.cos(lhs - rhs)))
const zAxis = new Vector3(0, 0, 1)

let maximumWiringResidual = 0
let maximumRotorEventResidual = 0
let maximumRotorPhaseResidual = 0
for (const n of D.fire) {
  a.update(simulate(tdc(n)))
  const bank = side(n)
  const label = bank < 0 ? '1–6' : '7–12'
  const rotor = part(`Distributor rotor · bank ${label}`)
  const axis = part(`Camshaft distributor · bank ${label}`).getWorldPosition(new Vector3())
  const fixed = mesh(`Distributor terminal ${n}`, `Distributor fixed contact ${n}`)
  const tip = mesh(`Distributor rotor · bank ${label}`, 'Distributor rotor tip')
  maximumRotorEventResidual = Math.max(maximumRotorEventResidual,
    angleResidual(yaw(fixed.getWorldPosition(new Vector3()).sub(axis)), yaw(tip.getWorldPosition(new Vector3()).sub(axis))))
  const geometry = mesh(`Spark plug lead ${n}`, `Ignition cable ${n}`).geometry
  const ringSize = 11
  const vertex = geometry.getAttribute('position')
  const endpoint = new Vector3()
  for (let i = vertex.count - ringSize; i < vertex.count - 1; i++) {
    endpoint.add(new Vector3().fromBufferAttribute(vertex, i))
  }
  endpoint.divideScalar(ringSize - 1)
  const boot = new Vector3(...plugTerminal(n)).applyAxisAngle(zAxis, -bank * D.bank * RAD)
  maximumWiringResidual = Math.max(maximumWiringResidual, endpoint.distanceTo(boot))
  for (let sample = 0; sample <= 1440; sample++) {
    const dt = sample * 0.5
    a.update(simulate(dt))
    const expected = (tdc(bank < 0 ? 1 : 7) - dt) * RAD / 2
    maximumRotorPhaseResidual = Math.max(maximumRotorPhaseResidual, angleResidual(rotor.rotation.z, expected))
  }
}

a.update(simulate(0))
for (const hose of ['Radiator outlet hose', 'Radiator return hose']) {
  const tube = mesh(hose, 'Hollow molded hose')
  const pos = tube.geometry.getAttribute('position')
  const rings = [1, 35]
  for (const ring of rings) {
    const center = new Vector3()
    const offset = ring * 22
    for (let j = offset; j < offset + 22; j++) center.add(new Vector3().fromBufferAttribute(pos, j))
    center.divideScalar(22)
    const angularEdge = new Vector3().fromBufferAttribute(pos, offset + 1)
      .lerp(new Vector3().fromBufferAttribute(pos, offset + 2), 0.45)
    const direction = angularEdge.sub(center).normalize()
    // The first hit from the center must be the inward-facing wall.
    const ray = new Raycaster(center, direction, 0, 16)
    assert(ray.intersectObject(tube).length > 0, `Inward-facing hose wall on ${hose}`)
  }
}
assert(maximumRotorEventResidual < 1e-10)
assert(maximumRotorPhaseResidual < 1e-10)
assert(maximumWiringResidual < 0.0001)
console.log(JSON.stringify({ sparkLeads: 12, sampleCount: 1441, maximumWiringResidualMm: maximumWiringResidual,
  maximumRotorEventResidualRad: maximumRotorEventResidual, maximumRotorPhaseResidualRad: maximumRotorPhaseResidual }, null, 2))
