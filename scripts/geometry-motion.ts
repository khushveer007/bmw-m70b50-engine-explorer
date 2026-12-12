import { Mesh, Vector3 } from 'three'
import type { Object3D } from 'three'
import type { Assembly, Part } from '../src/assembly'
import { simulate } from '../src/simulation'
import { tdc } from '../src/spec'
import { beltLayouts, timingLayout } from '../src/geometry/drivePaths'
import { cycleDeg, exactCheck, numberCheck, stepDeg, type Check } from './kinematic-validation'

const degToRad = Math.PI / 180
const world = (object: Object3D) => new Vector3().setFromMatrixPosition(object.matrixWorld)
const wrappedAngleError = (value: number, target: number) => Math.abs(Math.atan2(Math.sin(value - target), Math.cos(value - target)))
const isPoppet = (part: Part) => /^(Intake|Exhaust) valve \d+$/i.test(part.name)
const intake = (part: Part) => /^Intake\b/i.test(part.name)

export function validateGeometryMotion(assembly: Assembly) {
  const byName = new Map(assembly.parts.map(part => [part.name, part]))
  const get = (name: string) => byName.get(name)?.object
  const place = (part: Part) => world(part.object)
  const zero = simulate(0)
  const setPose = (angle: number, explosion = 0) => {
    const state = simulate(angle)
    assembly.update(state, explosion)
    assembly.root.updateMatrixWorld(true)
    return state
  }
  const rods = assembly.parts.filter(part => /^Connecting rod \d+$/.test(part.name))
  const links = assembly.parts.filter(part => /^Timing chain link \d+$/.test(part.name))
  const poppets = assembly.parts.filter(isPoppet)
  const springs = assembly.parts.filter(part => /^(Intake|Exhaust) (outer|inner) valve spring \d+$/i.test(part.name))
  const timing = timingLayout()
  const belts = beltLayouts()
  const meshCount = new Map<string, number>()
  const checks: Check[] = [
    numberCheck('rendered connecting rods', 12, rods.length, 0, 'rods'),
    numberCheck('rendered wrist pins', 12, assembly.parts.filter(part => /^Wrist pin \d+$/.test(part.name)).length, 0, 'pins'),
    numberCheck('rendered shared crankpins', 6, assembly.parts.filter(part => /^Crankpin \d+$/.test(part.name)).length, 0, 'journals'),
    numberCheck('rendered main journals', 7, assembly.parts.filter(part => /^Main journal \d+$/.test(part.name)).length, 0, 'journals'),
    numberCheck('rendered cam lobes', 24, assembly.parts.filter(part => /cam lobe \d+$/i.test(part.name)).length, 0, 'lobes'),
    numberCheck('rendered poppets', 24, poppets.length, 0, 'valves'),
    numberCheck('rendered concentric valve springs', 48, springs.length, 0, 'springs'),
    numberCheck('rendered simplex timing chain links', timing.count, links.length, 0, 'links'),
    numberCheck('timing loop pitch closure', timing.count * timing.pitch, timing.totalLength, 1e-8, 'mm'),
  ]
  assembly.root.traverse(object => {
    if (!(object instanceof Mesh)) return
    const vertexCount = object.geometry.getAttribute('position')?.count ?? 0
    meshCount.set(object.uuid, vertexCount)
  })
  checks.push(numberCheck('empty mesh buffers', 0, [...meshCount.values()].filter(value => !value).length, 0, 'meshes'))

  const closed = new Map<number, Map<Part, Vector3>>()
  for (const cylinder of zero.cylinders) {
    setPose(tdc(cylinder.n))
    closed.set(cylinder.n, new Map(poppets.filter(part => part.cylinder === cylinder.n).map(part => [part, place(part)])))
  }
  const coilFeatures = new Map(springs.map(spring => [
    spring,
    spring.object.children.find((object): object is Mesh => object instanceof Mesh && object.userData.feature === 'valve-spring'),
  ]))

  const residual = { pin: 0, pinAxis: 0, wrist: 0, piston: 0, rodLength: 0, spring: 0, poppet: 0, sprockets: 0, belts: 0,
    linkPosition: 0, linkEnds: 0, invalid: 0, missing: 0 }
  let maxLinkStrain = 0
  const temporary = new Vector3()
  const joint = new Vector3()
  for (let sample = 0; sample <= cycleDeg / stepDeg; sample++) {
    const angle = sample * stepDeg
    const pose = setPose(angle)
    for (const rod of rods) {
      const n = rod.cylinder
      if (!n) {
        residual.missing++
        continue
      }
      const pin = get(`Crankpin ${(n - 1) % 6 + 1}`)
      const wrist = get(`Wrist pin ${n}`)
      const piston = get(`Piston ${n}`)
      if (!pin || !wrist || !piston) {
        residual.missing++
        continue
      }
      const c = pose.cylinders[n - 1]
      const pinPosition = world(pin)
      const wristPosition = world(wrist)
      const rodOrigin = place(rod)
      const rodTop = temporary.set(0, 135, 0).applyMatrix4(rod.object.matrixWorld)
      const pistonPosition = world(piston)
      residual.pin = Math.max(residual.pin, Math.hypot(rodOrigin.x - pinPosition.x, rodOrigin.y - pinPosition.y))
      residual.pinAxis = Math.max(residual.pinAxis, Math.abs(Math.abs(pinPosition.z - rodOrigin.z) - 8.5))
      residual.wrist = Math.max(residual.wrist, rodTop.distanceTo(wristPosition), pistonPosition.distanceTo(wristPosition))
      residual.rodLength = Math.max(residual.rodLength, Math.abs(rodTop.distanceTo(rodOrigin) - 135))
      residual.piston = Math.max(residual.piston, pistonPosition.distanceTo(joint.set(c.x, c.y, c.z)))
    }
    for (const valve of poppets) {
      const c = pose.cylinders[(valve.cylinder ?? 0) - 1]
      const start = closed.get(c?.n)?.get(valve)
      if (!c || !start) {
        residual.missing++
        continue
      }
      const actual = place(valve)
      const axis = temporary.set(0, 1, 0).transformDirection(valve.object.matrixWorld)
      const lift = intake(valve) ? c.intake : c.exhaust
      residual.poppet = Math.max(residual.poppet, actual.distanceTo(joint.copy(start).addScaledVector(axis, -lift)))
    }
    for (const [spring, mesh] of coilFeatures) {
      const c = pose.cylinders[(spring.cylinder ?? 0) - 1]
      const installedHeight: number | undefined = spring.object.userData.installedHeight
      if (!mesh || !c || installedHeight === undefined) {
        residual.missing++
        continue
      }
      const vertices = mesh.geometry.getAttribute('position')
      const wireRadius = vertices.getY(vertices.count - 2)
      const movingTip = vertices.getY(vertices.count - 1) + wireRadius
      const lift = intake(spring) ? c.intake : c.exhaust
      residual.spring = Math.max(residual.spring, Math.abs(movingTip - (installedHeight - lift)))
    }
    for (const [i, sprocket] of timing.sprockets.entries()) {
      const node = get(sprocket.name)
      if (!node) {
        residual.missing++
        continue
      }
      residual.sprockets = Math.max(residual.sprockets, wrappedAngleError(node.rotation.z, -angle * degToRad / (i === 0 ? 1 : 2)))
    }
    for (const belt of belts) {
      for (const wheel of belt.wheels) {
        const node = get(wheel.name)
        if (!node) {
          residual.missing++
          continue
        }
        const expected = -angle * degToRad * belt.wheels[0].radius / wheel.radius
        residual.belts = Math.max(residual.belts, wrappedAngleError(node.rotation.z, expected))
      }
    }
    for (const [i, part] of links.entries()) {
      const travel = angle * timing.sprockets[0].teeth * timing.pitch / 360
      const expected = timing.path.sample(i * timing.pitch + travel)
      const origin = place(part)
      const tip = temporary.set(timing.pitch, 0, 0).applyMatrix4(part.object.matrixWorld)
      const following = links[(i + 1) % links.length]
      residual.linkPosition = Math.max(residual.linkPosition, origin.distanceTo(joint.set(expected.x, expected.y, timing.z)))
      residual.linkEnds = Math.max(residual.linkEnds, tip.distanceTo(place(following)))
      maxLinkStrain = Math.max(maxLinkStrain, Math.abs(part.object.scale.x - 1))
    }
    assembly.root.traverse(object => {
      if (!object.matrixWorld.elements.every(Number.isFinite)) residual.invalid++
    })
  }

  setPose(123.25)
  const installed = new Map<Object3D, number[]>()
  assembly.root.traverse(object => installed.set(object, object.matrixWorld.toArray()))
  const poseDelta = (skip?: (object: Object3D) => boolean) => {
    let max = 0
    for (const [object, start] of installed) {
      if (skip?.(object)) continue
      for (const [index, value] of object.matrixWorld.elements.entries()) max = Math.max(max, Math.abs(value - start[index]))
    }
    return max
  }
  setPose(597.75, 1)
  setPose(-15.25, 0.4)
  setPose(123.25)
  const reassembly = poseDelta()
  const coreFilter = (object: Object3D) => {
    let part = assembly.owner(object)
    // Transported links and accessory rotors follow their own non-periodic mechanical ratios.
    return !part || !['block', 'crank', 'pistons', 'rods', 'heads', 'valves', 'cams', 'covers'].includes(part.system)
  }
  setPose(843.25)
  const repeated = poseDelta(coreFilter)

  checks.push(
    numberCheck('crankpin bearing centers measured in scene', 0, residual.pin, 0.01, 'mm'),
    numberCheck('big-end axial station measured in scene', 0, residual.pinAxis, 0.01, 'mm'),
    numberCheck('wrist-pin joint measured in scene', 0, residual.wrist, 0.01, 'mm'),
    numberCheck('rod length measured in scene', 0, residual.rodLength, 0.01, 'mm'),
    numberCheck('piston wrist center follows the simulation', 0, residual.piston, 0.01, 'mm'),
    numberCheck('rendered poppet motion follows valve lift', 0, residual.poppet, 0.01, 'mm'),
    numberCheck('rendered spring height follows valve lift', 0, residual.spring, 0.01, 'mm'),
    numberCheck('crank and cam sprocket phase at 2:1', 0, residual.sprockets, 1e-8, 'rad'),
    numberCheck('accessory wheel angular ratios track belt pitch speed', 0, residual.belts, 1e-8, 'rad'),
    numberCheck('chain link travel follows pitch path', 0, residual.linkPosition, 0.01, 'mm'),
    numberCheck('chain link ends stay joined', 0, residual.linkEnds, 0.01, 'mm'),
    numberCheck('finite scene matrices', 0, residual.invalid, 0, 'transforms'),
    numberCheck('missing mechanism joint or motion probes', 0, residual.missing, 0, 'probe samples'),
    numberCheck('reassembly restores absolute scene transforms', 0, reassembly, 1e-9, 'max matrix element difference'),
    numberCheck('core rendered mechanism repeats after 720°', 0, repeated, 1e-9, 'max matrix element difference'),
    exactCheck('unique logical component IDs', assembly.parts.length, new Set(assembly.parts.map(part => part.id)).size),
  )
  return { checks, parts: assembly.parts.length, meshes: meshCount.size, maximumTimingLinkPitchApproximation: maxLinkStrain }
}
