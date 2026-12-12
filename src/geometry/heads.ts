import {
  BufferAttribute, BufferGeometry, CatmullRomCurve3, CylinderGeometry, DynamicDrawUsage,
  ExtrudeGeometry, LatheGeometry, Path, Shape, Vector2, Vector3,
} from 'three'
import { Brush, Evaluator, SUBTRACTION } from 'three-bvh-csg'
import type { Assembly, V } from '../assembly'
import { D, RAD, cylZ, side, tdc } from '../spec'
import { lift } from '../simulation'

const gasketThickness = 1.65
export const gasketTop = D.deck + gasketThickness
const springBase = 44
const retainerBase = 80
const valveTip = 88
const springHeight = retainerBase - springBase
const camBaseRadius = 14
const followerRadius = 8
const camBearingRadius = 16.35
const guideBoreDiameter = 7
const sparkThreadMajor = 14
const sparkThreadPitch = 1.25
const sparkGap = 0.8
const valveAxisInclination = 7 * RAD
const halfHeadLength = 280.5
const coverBottom = 332
const rockerWidth = 12.6

type ValveDatum = {
  face: V
  axis: V
  angle: number
  diameter: number
}

export function valveDatum(n: number, intake: boolean): ValveDatum {
  const outward = side(n) * (intake ? -1 : 1)
  return {
    face: [outward * (intake ? 15.3 : 18.3), D.deck + (intake ? 7.9 : 9.9), cylZ(n) + outward * 14],
    axis: [outward * Math.sin(valveAxisInclination), Math.cos(valveAxisInclination), 0],
    angle: -outward * valveAxisInclination,
    diameter: intake ? D.intake : D.exhaust,
  }
}

/** Connection points in bank-local space. Inlet is inboard, exhaust outboard. */
export function headPort(n: number, intake: boolean): V {
  const outward = side(n) * (intake ? -1 : 1)
  return [outward * 72, intake ? 258 : 246, cylZ(n) + outward * 14]
}

export function plugTerminal(n: number): V {
  const s = side(n)
  return [s * 87, 267, cylZ(n) - s * 23]
}

function sparkDatum(s: number, z: number) {
  const tip = new Vector3(15 * s, D.deck + 7.5, z - s * 23)
  const terminal = new Vector3(s * 87, 267, z - s * 23)
  return { tip, terminal, axis: terminal.clone().sub(tip).normalize(), length: tip.distanceTo(terminal) }
}

function poly(points: readonly [number, number][]): Shape {
  const shape = new Shape()
  points.forEach(([x, y], i) => i ? shape.lineTo(x, y) : shape.moveTo(x, y))
  shape.closePath()
  return shape
}

function filletedProfile(points: [number, number][], radius: number) {
  const shape = new Shape()
  const corners = points.map(p => new Vector2(...p))
  corners.forEach((point, i) => {
    const previous = corners[(i - 1 + corners.length) % corners.length]
    const next = corners[(i + 1) % corners.length]
    const before = point.clone().lerp(previous, Math.min(radius / point.distanceTo(previous), 0.33))
    const after = point.clone().lerp(next, Math.min(radius / point.distanceTo(next), 0.33))
    if (i === 0) shape.moveTo(before.x, before.y)
    else shape.lineTo(before.x, before.y)
    shape.quadraticCurveTo(point.x, point.y, after.x, after.y)
  })
  shape.closePath()
  return shape
}

function hole(shape: Shape, x: number, y: number, rx: number, ry = rx) {
  const path = new Path()
  path.absellipse(x, y, rx, ry, 0, 2 * Math.PI, true)
  shape.holes.push(path)
}

function roundedLoop(path: Path, rx: number, ry: number, radius: number) {
  path.moveTo(-rx + radius, -ry)
  path.lineTo(rx - radius, -ry)
  path.quadraticCurveTo(rx, -ry, rx, -ry + radius)
  path.lineTo(rx, ry - radius)
  path.quadraticCurveTo(rx, ry, rx - radius, ry)
  path.lineTo(-rx + radius, ry)
  path.quadraticCurveTo(-rx, ry, -rx, ry - radius)
  path.lineTo(-rx, -ry + radius)
  path.quadraticCurveTo(-rx, -ry, -rx + radius, -ry)
  path.closePath()
}

function extrusion(shape: Shape, depth: number, bevel = 0, curveSegments = 8) {
  return new ExtrudeGeometry(shape, {
    depth, bevelEnabled: bevel > 0, bevelSegments: 2, bevelThickness: bevel,
    bevelSize: bevel, steps: 1, curveSegments,
  })
}

// The shape is drawn in bank-local XZ. Extrusion advances down into the deck.
function deckGeometry(shape: Shape, y: number, thickness: number) {
  return extrusion(shape, thickness).rotateX(Math.PI / 2).translate(0, y, 0)
}

function turned(profile: [number, number][], segments = 36) {
  return new LatheGeometry(profile.map(([r, y]) => new Vector2(r, y)), segments)
}

function cylCutter(radius: number, length: number, position: Vector3, axis: Vector3, segments = 24) {
  const geo = new CylinderGeometry(radius, radius, length, segments)
  const brush = new Brush(geo)
  brush.position.copy(position)
  brush.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), axis)
  brush.updateMatrixWorld(true)
  return brush
}

/** The same bank-local path drives the machined duct and the illustrative gas flow. */
export function headPortCenterline(n: number, intake: boolean): V[] {
  return portPoints(intake, valveDatum(n, intake))
}

function portPoints(intake: boolean, datum: ValveDatum): V[] {
  const outward = Math.sign(datum.face[0])
  const z = datum.face[2]
  const y = intake ? 258 : 246
  const entry = new Vector3(...datum.face).addScaledVector(new Vector3(...datum.axis), 4.35)
  return [
    entry.toArray(),
    [outward * (intake ? 19 : 21), datum.face[1] + 14, z],
    [outward * 38, y - 7, z],
    [outward * 60, y, z],
    [outward * 81, y, z],
  ]
}

/** A manifold cutter with a smooth circular cross section and sealed end caps. */
function portCutter(intake: boolean, datum: ValveDatum) {
  const r = intake ? 18 : 15.5
  const curve = new CatmullRomCurve3(portPoints(intake, datum).map(point => new Vector3(...point)))
  const sections = 15
  const sides = 24
  const vertices: number[] = []
  const indices: number[] = []
  const zAxis = new Vector3(0, 0, 1)
  for (let j = 0; j <= sections; j++) {
    const u = j / sections
    const center = curve.getPointAt(u)
    const tangent = curve.getTangentAt(u)
    const normal = zAxis.clone().cross(tangent).normalize()
    const bulge = 1 - 0.09 * Math.sin(Math.PI * u)
    for (let i = 0; i < sides; i++) {
      const phase = (i * 2 * Math.PI) / sides
      const p = center.clone().addScaledVector(normal, r * bulge * Math.cos(phase))
        .addScaledVector(zAxis, r * Math.sin(phase))
      vertices.push(p.x, p.y, p.z)
      if (j < sections) {
        const a = j * sides + i
        const b = j * sides + (i + 1) % sides
        indices.push(a, b, a + sides, b, b + sides, a + sides)
      }
    }
  }
  const cap = vertices.length / 3
  vertices.push(...curve.points[0].toArray(), ...curve.points.at(-1)!.toArray())
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides
    indices.push(cap, j, i, cap + 1, sections * sides + i, sections * sides + j)
  }
  const geometry = new BufferGeometry().setIndex(indices)
  geometry.setAttribute('position', new BufferAttribute(Float32Array.from(vertices), 3))
  geometry.computeVertexNormals()
  return new Brush(geometry)
}

/** Profile for one casting station. Repetition retains the internal chamber and both ducts. */
function headCell() {
  const outer = filletedProfile([
    [-64, gasketTop], [64, gasketTop], [68, gasketTop + 4], [68, 217], [72, 224],
    [72, 275], [67, 283], [54, 291], [39, 288], [-39, 288], [-54, 291],
    [-67, 283], [-72, 275], [-72, 224], [-68, 217], [-68, gasketTop + 4],
  ], 1.65)
  let cell = new Brush(extrusion(outer, D.pitch, 0, 4).translate(0, 0, -D.pitch / 2))
  const evaluator = new Evaluator()
  evaluator.useGroups = false
  evaluator.attributes = ['position', 'normal']
  function cut(cutter: Brush) {
    cell.updateMatrixWorld(true)
    cutter.updateMatrixWorld(true)
    const result = evaluator.evaluate(cell, cutter, SUBTRACTION)
    cell.disposeCacheData()
    cell.geometry.dispose()
    cutter.disposeCacheData()
    cutter.geometry.dispose()
    cell = result
  }
  const chamber = turned([
    [0, gasketTop - 4], [41.96, gasketTop - 4], [41.96, gasketTop + 1.08], [40.82, gasketTop + 3.8],
    [38.6, gasketTop + 5.6], [33.25, gasketTop + 8.1], [27, gasketTop + 9.1],
    [16, gasketTop + 11], [0, gasketTop + 11.5],
  ], 40)
  cut(new Brush(chamber))

  for (const intake of [true, false]) {
    const datum = valveDatum(7, intake)
    datum.face[2] -= cylZ(7)
    const pos = new Vector3(...datum.face)
    const axis = new Vector3(...datum.axis)
    // Machined seat register, followed by the swept port, stem drill and spring counterbore.
    cut(cylCutter(datum.diameter / 2 + 0.18, D.lift + 13.8,
      pos.clone().addScaledVector(axis, 1.2), axis, 42))
    cut(cylCutter(datum.diameter / 2 + 2.8, 7.1, pos.clone().addScaledVector(axis, 2.7), axis, 36))
    cut(portCutter(intake, datum))
    cut(cylCutter(6.85, 75, pos.clone().addScaledVector(axis, 52), axis))
    cut(cylCutter(16.25, 72, pos.clone().addScaledVector(axis, springBase + 33), axis))
    const pivot = rockerDesign(datum).pivot
    cut(cylCutter(6.88, 34, new Vector3(pivot.x, pivot.y - 12.1, datum.face[2]), new Vector3(0, 1, 0), 20))
  }
  for (const z of [-45.5, -39.5, 39.5, 45.5]) {
    for (const x of [-53, 53])
      cut(cylCutter(6.48, 91, new Vector3(x, gasketTop + 40, z), new Vector3(0, 1, 0), 16))
    for (const x of [-39, 39])
      cut(cylCutter(3.8, 91, new Vector3(x, gasketTop + 40, z), new Vector3(0, 1, 0), 14))
  }
  for (const x of [-54.5, 54.5]) {
    for (const z of [-14, 14]) {
      const drill = new CylinderGeometry(4.5, 4.5, 31, 14)
      const cutter = new Brush(drill.scale(1, 1, 6.5 / 4.5).translate(x, gasketTop + 7, z))
      cut(cutter)
    }
  }
  const spark = sparkDatum(1, 0)
  cut(cylCutter(7.18, 24.5, spark.tip.clone().addScaledVector(spark.axis, 10.3), spark.axis, 24))
  cut(cylCutter(9.65, spark.length - 20.27, spark.tip.clone().addScaledVector(spark.axis, (spark.length + 23.72) / 2), spark.axis, 24))
  const geom = cell.geometry
  const position = geom.getAttribute('position')
  const index = geom.getIndex()
  const triangles: number[] = []
  const count = index ? index.count : position.count
  for (let i = 0; i < count; i += 3) {
    const ia = index ? index.getX(i) : i
    const ib = index ? index.getX(i + 1) : i + 1
    const ic = index ? index.getX(i + 2) : i + 2
    const za = position.getZ(ia), zb = position.getZ(ib), zc = position.getZ(ic)
    const onEnd = Math.abs(Math.abs(za) - D.pitch / 2) < 1e-5
      && Math.abs(za - zb) < 1e-5 && Math.abs(za - zc) < 1e-5
    if (!onEnd) triangles.push(ia, ib, ic)
  }
  return geom.setIndex(triangles)
}

function headGasket(a: Assembly, bank: ReturnType<Assembly['group']>, s: number, center: number) {
  const part = a.part('heads', `Head gasket • bank ${s === -1 ? '1' : '2'}`, 'gasket',
    'Seals the cylinder bores, coolant transfer ports and oil return openings against the deck.',
    [s * 29, 37, 0], { parent: bank, bank: s, dimensions: '1.65 mm installed thickness (estimated)' })
  const shape = new Shape()
  roundedLoop(shape, 68, halfHeadLength, 9)
  for (let i = 0; i < 6; i++) {
    const z = (2.5 - i) * D.pitch
    hole(shape, 0, z, D.bore / 2 + 0.35)
    for (const x of [-54.5, 54.5]) for (const offset of [-14, 14]) hole(shape, x, z + offset, 4.5, 6.5)
    a.ring(part, 'machined', D.bore / 2 + 1.15, D.bore / 2 + 0.35, gasketThickness + 0.04,
      [0, D.deck + gasketThickness / 2, z + center], 'y', 44, 0.14)
  }
  for (const z of [-267, -182, -91, 0, 91, 182, 267]) {
    for (const x of [-53, 53]) hole(shape, x, z, 6.4)
  }
  for (const z of [-262, -182, -91, 0, 91, 182, 262]) for (const x of [-39, 39]) hole(shape, x, z, 3.8)
  hole(shape, -s * 61, 248, 2.7)
  a.mesh(part, deckGeometry(shape, gasketTop, gasketThickness).translate(0, 0, center), 'gasket')
}

function valveProfile(r: number) {
  return turned([
    [0, 0], [r - 0.8, 0], [r, 0.55], [r, 1], [r - 2.4, 3.4], [r - 5.6, 4.15],
    [9, 5.2], [6.3, 6.9], [4.3, 9.6], [3.48, 12.4], [0, 12.4],
  ], 40)
}

function valveSeat(a: Assembly, head: ReturnType<Assembly['group']>, n: number, intake: boolean) {
  const data = valveDatum(n, intake)
  const kind = intake ? 'Intake' : 'Exhaust'
  const valveR = data.diameter / 2
  const seat = a.part('heads', `${kind} valve seat ${n}`, 'iron', 'Provides a hardened 45° contact surface to seal the poppet.',
    [0, -15, (intake ? 1 : -1) * 2], { parent: head, cylinder: n, bank: side(n), detail: true,
      status: 'Verified service seat dimensions. Estimated insert body.',
      dimensions: intake ? 'Ø41.5 mm seat OD · 1.65 ±0.25 mm face · 45°' : 'Ø34.6 mm seat OD · 2.00 ±0.25 mm face · 45°' })
  seat.position.set(...data.face)
  seat.rotation.z = data.angle

  // The visual seat uses a 0.06 mm nominal offset to avoid tessellation contact at zero lift.
  const serviceRadius = (intake ? 41.5 : 34.6) / 2
  const seatStart = 1 + valveR - serviceRadius + 0.06
  const radialWidth = (intake ? 1.65 : 2) / Math.sqrt(2)
  const inside = serviceRadius - radialWidth
  const seatProfile: [number, number][] = [
    [valveR + 0.65, 0.3], [valveR + 0.085, 1.04],
    [serviceRadius, seatStart], [inside, seatStart + radialWidth],
    [valveR - 3.75, 5.35], [valveR - 3.78, 6.24], [valveR + 3.0, 6.24],
    [valveR + 3.0, 1.85], [valveR + 1.92, 0.62],
    [valveR + 0.65, 0.3],
  ]
  a.mesh(seat, turned(seatProfile.reverse(), 40), 'iron')
}

/** Concentric helix with a deforming pitch and a constant wire radius. */
function coil(radius: number, wireRadius: number, turns: number, direction: number) {
  const slices = Math.ceil(turns * 14)
  const sides = 7
  const tube = new BufferGeometry()
  const size = ((slices + 1) * sides + 2) * 3
  const positions = new Float32Array(size)
  const normals = new Float32Array(size)
  const stations = Array.from({ length: slices + 1 }, (_, i) => {
    const f = i / slices
    const theta = f * direction * turns * Math.PI * 2
    return { f, cos: Math.cos(theta), sin: Math.sin(theta) }
  })
  const ring = Array.from({ length: sides }, (_, i) => {
    const theta = i / sides * Math.PI * 2
    return { cos: Math.cos(theta), sin: Math.sin(theta) }
  })
  const indices: number[] = []
  for (let i = 0; i < slices; i++) for (let j = 0; j < sides; j++) {
    const p = i * sides + j, q = i * sides + (j + 1) % sides
    if (direction > 0) indices.push(p, q, p + sides, q, q + sides, p + sides)
    else indices.push(p, p + sides, q, q, p + sides, q + sides)
  }
  const cap = (slices + 1) * sides
  for (let j = 0; j < sides; j++) {
    const next = (j + 1) % sides
    if (direction > 0) indices.push(cap, next, j, cap + 1, slices * sides + j, slices * sides + next)
    else indices.push(cap, j, next, cap + 1, slices * sides + next, slices * sides + j)
  }
  const position = new BufferAttribute(positions, 3).setUsage(DynamicDrawUsage)
  const normal = new BufferAttribute(normals, 3).setUsage(DynamicDrawUsage)
  tube.setIndex(indices).setAttribute('position', position).setAttribute('normal', normal)
  let lastHeight = -1
  function compress(height: number) {
    if (height === lastHeight) return
    lastHeight = height
    const rise = height - 2 * wireRadius
    const gradient = rise / (direction * turns * Math.PI * 2 * radius)
    const cosPitch = 1 / Math.sqrt(1 + gradient * gradient)
    const sinPitch = gradient * cosPitch
    for (let i = 0; i <= slices; i++) {
      const station = stations[i]
      const centerY = wireRadius + station.f * rise
      for (let j = 0; j < sides; j++) {
        const nRadial = ring[j].cos
        const nVertical = ring[j].sin * cosPitch
        const nTangential = -ring[j].sin * sinPitch
        const nx = station.cos * nRadial - station.sin * nTangential
        const nz = station.sin * nRadial + station.cos * nTangential
        const index = (i * sides + j) * 3
        positions[index] = radius * station.cos + wireRadius * nx
        positions[index + 1] = centerY + wireRadius * nVertical
        positions[index + 2] = radius * station.sin + wireRadius * nz
        normals[index] = nx
        normals[index + 1] = nVertical
        normals[index + 2] = nz
      }
    }
    for (const [capIndex, stationIndex] of [[cap, 0], [cap + 1, slices]]) {
      const station = stations[stationIndex]
      const i = capIndex * 3
      const end = stationIndex ? direction : -direction
      positions[i] = radius * station.cos
      positions[i + 1] = wireRadius + station.f * rise
      positions[i + 2] = radius * station.sin
      normals[i] = -station.sin * cosPitch * end
      normals[i + 1] = sinPitch * end
      normals[i + 2] = station.cos * cosPitch * end
    }
    position.needsUpdate = true
    normal.needsUpdate = true
  }
  compress(springHeight)
  tube.computeBoundingBox()
  tube.computeBoundingSphere()
  return { tube, compress }
}

function rockerDesign(data: ValveDatum) {
  const sign = Math.sign(data.axis[0])
  const tip = new Vector2(data.face[0], data.face[1]).addScaledVector(new Vector2(data.axis[0], data.axis[1]), valveTip)
  const axis = new Vector2(data.axis[0], data.axis[1])
  const pivot = new Vector2(-sign * 25, tip.y)
  const relative = tip.clone().sub(pivot)
  const offset = relative.dot(axis)
  const branch = Math.sign(axis.cross(relative))
  return {
    pivot, tip, relative, sign,
    angle(amount: number) {
      const x = relative.x - axis.x * amount
      const y = relative.y - axis.y * amount
      const delta = Math.atan2(axis.x * y - axis.y * x, axis.x * x + axis.y * y)
      return delta - branch * Math.acos(offset / Math.hypot(x, y))
    },
  }
}

/** Offset curve of the rocker pad center, sampled in the rotating frame of the cam. */
function lobeGeometry(datum: ValveDatum, intake: boolean) {
  const rocker = rockerDesign(datum)
  const sections = 720
  const camCenter = new Vector2(0, D.cam)
  const pad = new Vector2(0, D.cam - camBaseRadius - followerRadius)
  const axis = new Vector2()
  function padAt(phase: number) {
    const movement = lift((phase + 720) % 720, intake)
    return pad.clone().rotateAround(rocker.pivot, rocker.angle(movement))
      .sub(camCenter).rotateAround(axis, phase * RAD / 2)
  }
  const polygon = Array.from({ length: sections }, (_, i) => {
    const phase = i * 720 / sections
    const center = padAt(phase)
    const derivative = padAt(phase + 0.001).sub(padAt(phase - 0.001))
    const normal = new Vector2(derivative.y, -derivative.x).normalize()
    return center.addScaledVector(normal, -followerRadius)
  })
  // The central face retains the generated outline. A thin tapered band finishes each end.
  const halfWidth = (rockerWidth - 1.5) / 2
  const rim = 0.5
  const count = polygon.length
  const stations = [
    [-halfWidth, 0.971], [-halfWidth + rim, 1],
    [halfWidth - rim, 1], [halfWidth, 0.971],
  ]
  const vertices: number[] = []
  const indices: number[] = []
  for (const [z, scale] of stations) for (const p of polygon) vertices.push(p.x * scale, p.y * scale, z)
  vertices.push(0, 0, -halfWidth, 0, 0, halfWidth)
  for (let i = 0; i < count; i++) {
    const j = (i + 1) % count
    for (let k = 0; k < stations.length - 1; k++) {
      const start = k * count
      const end = start + count
      indices.push(start + i, start + j, end + j, start + i, end + j, end + i)
    }
    indices.push(stations.length * count, j, i, stations.length * count + 1, 3 * count + i, 3 * count + j)
  }
  const body = new BufferGeometry().setIndex(indices)
  body.setAttribute('position', new BufferAttribute(Float32Array.from(vertices), 3))
  body.computeVertexNormals()
  return body
}

function buildValve(a: Assembly, bank: ReturnType<Assembly['group']>, head: ReturnType<Assembly['group']>,
                    cam: ReturnType<Assembly['group']>, n: number, intake: boolean, lobe: BufferGeometry,
                    poppet: BufferGeometry) {
  const data = valveDatum(n, intake)
  const s = side(n)
  const kind = intake ? 'Intake' : 'Exhaust'
  const localSign = Math.sign(data.axis[0])
  const options = { cylinder: n, bank: s }
  const axis = new Vector3(...data.axis)
  const face = new Vector3(...data.face)
  const stationary = a.group(head, data.face, [0, 0, data.angle])
  valveSeat(a, head, n, intake)

  const guide = a.part('heads', `${kind} valve guide ${n}`, 'brass', 'Centers the valve stem in the casting as it slides against the oil film.',
    [0, 17, 0], { parent: stationary, ...options, detail: true, dimensions: 'Ø7 mm H7 nominal bore',
      status: 'Verified bore. Estimated guide outside dimensions.' })
  a.ring(guide, 'brass', 6.80, guideBoreDiameter / 2, 29, [0, 34.7, 0], 'y', 22, 0.34)
  a.ring(guide, 'rubber', 7.95, guideBoreDiameter / 2 - 0.14, 6.4, [0, 49, 0], 'y', 22, 0.65)
  a.ring(guide, 'steel', 8, 7.45, 1.5, [0, 49.9, 0], 'y', 22, 0.14)

  const pad = a.part('valves', `${kind} spring seat ${n}`, 'steel', 'Locates both valve springs against the machined pocket.',
    [0, 9, 0], { parent: stationary, ...options, detail: true })
  a.ring(pad, 'steel', 15.6, 6.84, 1.8, [0, springBase - 0.9, 0], 'y', 30, 0.18)
  a.ring(pad, 'dark', 9.35, 7.25, 1, [0, springBase + 0.2, 0], 'y', 22, 0.12)

  const valve = a.part('valves', `${kind} valve ${n}`, 'polished', `The Nimonic poppet controls ${intake ? 'mixture entry' : 'spent gas flow'} in cylinder ${n}.`,
    [localSign * 48, -44, 0], {
      parent: bank, ...options, dimensions: `Ø${data.diameter} mm plate · Ø7 mm nominal stem · 10.6 mm maximum lift`,
      status: 'Verified nominal diameters and lift. Estimated stem length and contour.',
      relation: `Cylinder ${n} · matching cam lobe, rocker, hydraulic pivot and concentric springs`,
    })
  valve.rotation.z = data.angle
  const poppetMesh = a.mesh(valve, poppet, 'polished')
  poppetMesh.userData.feature = 'valve-head'
  const stem = a.cyl(valve, 'brushed', intake ? 3.4825 : 3.476, valveTip - 12, [0, (valveTip + 12) / 2, 0], 'y', 24)
  stem.userData.feature = 'valve-stem'
  for (const y of [81.1, 82.3, 83.5]) a.ring(valve, 'dark', 3.49, 3.12, 0.45, [0, y, 0], 'y', 18)

  const retainer = a.part('valves', `${kind} spring retainer ${n}`, 'steel',
    'Captures both springs with a pair of split keepers at the valve stem tip.', [0, 18, 0],
    { parent: valve, ...options, dimensions: 'Retainer undersurface 80 mm from modeled valve face' })
  a.mesh(retainer, turned([
    [3.5, 79.2], [7.6, 79.2], [8.2, 80], [13.9, 80], [15.2, 81.35],
    [14.6, 82.9], [8.0, 83.5], [6.6, 85.2], [3.6, 85.2], [3.5, 79.2],
  ]), 'steel').userData.feature = 'valve-retainer'
  for (const angle of [0, Math.PI]) {
    const split = turned([[3.5, 82.2], [5.4, 82.2], [6.3, 85.8], [3.5, 86.35], [3.5, 82.2]], 20)
    // The dark axial split on opposing sides identifies the collet interface.
    const center = a.group(retainer, [0, 0, 0], [0, angle, 0])
    if (angle === 0) a.mesh(center, split, 'dark')
    else split.dispose()
    a.box(center, 'rubber', [0.35, 2.8, 1.0], [0, 84.65, 5.8], 0)
  }
  a.cyl(retainer, 'polished', 5.45, 1.35, [0, 87.28, 0], 'y', 22)

  const springs = [
    { radius: 12.96, wire: 1.55, turns: 6.12, direction: 1, name: 'outer' },
    { radius: 8.8, wire: 1.12, turns: 8.05, direction: -1, name: 'inner' },
  ].map(({ radius, wire, turns, direction, name }) => {
    const spring = a.part('valves', `${kind} ${name} valve spring ${n}`, 'dark',
      'Returns the valve toward its seat. Opposite spring hand reduces the risk of interlocking.',
      [localSign * (name === 'inner' ? 16 : 31), 18, 0],
      { parent: bank, ...options, dimensions: '36 mm nominal installed height in this model' })
    spring.position.copy(face).addScaledVector(axis, springBase)
    spring.rotation.z = data.angle
    spring.userData.installedHeight = springHeight
    spring.userData.wireRadius = wire
    spring.userData.turns = turns
    spring.userData.coilRadius = radius
    const { tube, compress } = coil(radius, wire, turns, direction)
    const mesh = a.mesh(spring, tube, name === 'inner' ? 'steel' : 'dark')
    mesh.userData.feature = 'valve-spring'
    return compress
  })

  const design = rockerDesign(data)
  const pivot = [design.pivot.x, design.pivot.y, data.face[2]] satisfies V
  const lash = a.part('valves', `${kind} hydraulic lash adjuster ${n}`, 'machined',
    'Hydraulically maintains running clearance at the rocker pivot.', [-localSign * 15, 32, 0],
    { parent: bank, ...options, detail: true })
  lash.position.set(...pivot)
  const compensator = turned([
    [0, -28], [5.6, -28], [6.8, -26.5], [6.8, -19.8], [6.1, -19.5], [6.1, -13.6],
    [6.8, -13.25], [6.8, -8.3], [5, -7.7], [4.2, -6.6], [4.2, -3.8], [3.6, -1.5], [0, 0],
  ], 24)
  a.mesh(lash, compensator, 'machined')
  a.ring(lash, 'dark', 6.85, 6.07, 0.8, [0, -18.6, 0], 'y', 20)

  const rocker = a.part('valves', `${kind} rocker arm ${n}`, 'iron', 'Transfers cam lift to the valve tip about the hydraulic pivot.',
    [localSign * 26, 24, 0], { parent: bank, ...options,
      relation: `Cylinder ${n} · lobe-generated follower motion · hydraulic fulcrum` })
  rocker.position.set(...pivot)
  const oc = -design.pivot.x
  const tipX = design.relative.x
  const top = D.cam - camBaseRadius - design.pivot.y
  const tipDistance = Math.abs(tipX)
  const rockerOutline: [number, number][] = [
    [-5.9, -0.8], [1, -4.3], [12, -6.0], [18, -8.75], [26, -10.8],
    [33, -8.2], [40, -5.65], [tipDistance - 1.5, -1.55], [tipDistance + 5, -0.68],
    [tipDistance + 5.9, 3.0], [tipDistance + 2.25, 5.0], [39.6, 0.8],
    [33.0, top - 5.7], [29.0, top - 5.55], [25.0, top - 5.3], [21.0, top - 5.55],
    [17.0, top - 5.6], [12.0, -2.05], [6.0, 2.7], [-4.4, 3.3],
  ]
  const rockerShape = poly(rockerOutline.map(([x, y]) => [x * localSign, y]))
  hole(rockerShape, oc, Math.min(-7.5, top - 7.2), 3.15, 0.8)
  a.mesh(rocker, extrusion(rockerShape, rockerWidth, 0.55).translate(0, 0, -rockerWidth / 2), 'iron')
  const padArc = Array.from({ length: 33 }, (_, i) => {
    const theta = 0.28 + (Math.PI - 0.56) * i / 32
    return [followerRadius * Math.cos(theta), followerRadius * Math.sin(theta)] as [number, number]
  })
  padArc.push([-followerRadius * Math.cos(0.28), -0.8], [followerRadius * Math.cos(0.28), -0.8])
  const contactPad = extrusion(poly(padArc), rockerWidth + 0.9).translate(0, 0, -(rockerWidth + 0.9) / 2)
  const camPad = a.mesh(rocker, contactPad, 'polished', [oc, top - followerRadius, 0])
  camPad.userData.feature = 'cam-follower-pad'
  camPad.userData.curvatureRadius = followerRadius
  const end = a.group(rocker, [tipX + data.axis[0] * 0.65, data.axis[1] * 0.65, 0], [0, 0, data.angle])
  a.box(end, 'polished', [10.2, 1.3, rockerWidth - 1.2], [0, 0, 0], 0.36)
    .userData.feature = 'valve-follower-pad'

  const camLobe = a.part('cams', `${kind} cam lobe ${n}`, 'polished', 'The machined lobe profile controls the matching rocker according to the documented valve timing.',
    [0, 0, localSign * 8], { parent: cam, ...options, dimensions: `Ø${2 * camBaseRadius} mm model base circle · 248° crank duration`,
      status: 'Verified opening duration. Derived profile for the estimated follower geometry.' })
  camLobe.position.z = data.face[2]
  camLobe.rotation.z = tdc(n) * RAD / 2
  a.mesh(camLobe, lobe, 'polished').userData.feature = 'cam-lobe'

  a.drive((state) => {
    const cylinder = state.cylinders[n - 1]
    const movement = intake ? cylinder.intake : cylinder.exhaust
    valve.position.copy(face).addScaledVector(axis, -movement)
    rocker.rotation.z = design.angle(movement)
    for (const compress of springs) compress(springHeight - movement)
  })
}

function sparkPlug(a: Assembly, bank: ReturnType<Assembly['group']>, n: number) {
  const s = side(n)
  const spark = sparkDatum(s, cylZ(n))
  const part = a.part('ignition', `Spark plug ${n}`, 'ceramic',
    'The insulated center electrode delivers the ignition spark to the ground strap.',
    [s * 71, 40, 0], { parent: bank, bank: s, cylinder: n,
      dimensions: 'Ø14 mm nominal thread · 0.8 mm gap',
      status: 'Verified nominal thread diameter and service gap range. Estimated terminal envelope and pitch.' })
  part.position.copy(spark.tip)
  part.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), spark.axis)
  a.cyl(part, 'ceramic', 2.85, 8, [0, 4.6, 0], 'y', 18, 3.15)
  a.cyl(part, 'copper', 0.72, 2.35, [0, 1.175, 0], 'y', 16)
  a.box(part, 'steel', [2.3, 3.8, 2.3], [4.3, 0.55 - sparkGap, 0], 0.33)
  a.box(part, 'steel', [4.5, 1.15, 2.3], [2.19, -sparkGap - 1.15 / 2, 0], 0.24)
  a.mesh(part, turned([
    [3.15, 3.2], [6.55, 3.2], [6.55, 20.2], [7.5, 20.2], [7.5, 22.4], [6.35, 23],
    [6.1, 29], [4.75, 29], [4.75, 24], [3.15, 3.2],
  ], 28), 'polished')
  const threadRadius = sparkThreadMajor / 2 - 0.315
  const threadPath = Array.from({ length: 195 }, (_, i): V => {
    const turns = 12.5 * i / 194
    return [threadRadius * Math.cos(turns * 2 * Math.PI),
      3.58 + sparkThreadPitch * turns, threadRadius * Math.sin(turns * 2 * Math.PI)]
  })
  a.tube(part, 'steel', threadPath, 0.315, 195, 5)
  a.cyl(part, 'polished', 9.0, 8.8, [0, 28.4, 0], 'y', 6)
  a.ring(part, 'copper', 7.92, 6.2, 1.4, [0, 21.9, 0], 'y', 24, 0.18)
  const porcelain: [number, number][] = [[0, 31], [5.75, 31], [5.2, 36.2], [4.6, 42]]
  for (let i = 0; i < 5; i++) {
    const t = 42 + i * 3.25
    porcelain.push([4.6, t], [5.15, t + 0.85], [5.03, t + 1.72], [4.48, t + 2.23])
  }
  porcelain.push([4.1, 61.2], [3.4, 62], [0, 62])
  a.mesh(part, turned(porcelain, 30), 'ceramic')
  a.cyl(part, 'steel', 2.25, 5.2, [0, 63, 0], 'y', 20)

  const boot = a.part('ignition', `Plug boot ${n}`, 'rubber', 'Insulates the high voltage terminal at the end of the spark plug.',
    [s * 31, 24, 0], { parent: part, bank: s, cylinder: n })
  a.mesh(boot, turned([
    [4.5, 59], [7.8, 59], [7.95, 60.4], [7.95, 68], [6.75, 73],
    [6.8, 80], [5.5, spark.length], [3.8, spark.length], [3.6, 72], [4.5, 59],
  ], 30), 'rubber')
  a.ring(boot, 'plastic', 8.1, 7.2, 2.05, [0, 61, 0], 'y', 22, 0.25)
}

function bearingSaddle(upper: boolean, depth: number) {
  const points: [number, number][] = []
  const r1 = camBearingRadius + 0.9, r2 = 25.2
  const baseAngle = upper ? 0 : Math.PI
  for (let i = 0; i <= 28; i++) {
    const phi = baseAngle + Math.PI * i / 28
    points.push([r2 * Math.cos(phi), r2 * Math.sin(phi)])
  }
  for (let i = 28; i >= 0; i--) {
    const phi = baseAngle + Math.PI * i / 28
    points.push([r1 * Math.cos(phi), r1 * Math.sin(phi)])
  }
  return extrusion(poly(points), depth, 0.8).translate(0, 0, -depth / 2)
}

function buildCam(a: Assembly, bank: ReturnType<Assembly['group']>, head: ReturnType<Assembly['group']>, s: number, center: number) {
  const bankLabel = s === -1 ? '1' : '2'
  const rear = center - 286
  const front = D.timingZ + 6.0
  const cam = a.part('cams', `Overhead camshaft • bank ${bankLabel}`, 'steel',
    'The seven-bearing overhead camshaft drives one intake and one exhaust valve per cylinder at half crankshaft speed.',
    [s * 115, 138, 0], { parent: bank, bank: s,
      dimensions: `${(front - rear).toFixed(1)} mm modeled length · seven bearings`,
      status: 'Verified bearing count and speed ratio. Estimated length and diameters.' })
  cam.position.y = D.cam
  a.cyl(cam, 'steel', 10.8, front - rear, [0, 0, (front + rear) / 2], 'z', 32)
  a.ring(cam, 'polished', 22.6, 8.5, 7.5, [0, 0, D.timingZ - 7.95], 'z', 36, 0.85)
  a.cyl(cam, 'polished', 11.8, 14.2, [0, 0, D.timingZ + 0.75], 'z', 32)
  a.box(cam, 'dark', [4.75, 2.75, 10], [0, 11.75, D.timingZ + 2.2], 0.38)
  a.cyl(cam, 'polished', 12.3, 11, [0, 0, rear + 4.55], 'z', 28)
  a.drive(state => { cam.rotation.z = -state.cam * RAD })

  const spray = a.part('cams', `Camshaft oil spray rail • bank ${bankLabel}`, 'steel',
    'Feeds a metered oil spray to the cam-follower interfaces.', [s * 10, 54, 0],
    { parent: bank, bank: s, dimensions: 'Estimated Ø6 mm tube and drilling positions' })
  a.tube(spray, 'steel', [[0, 351, center - 257], [0, 351.5, center - 158], [0, 351.5, center + 160], [0, 351, center + 268]], 3.0, 24, 10)
  for (const z of [-227.5, -136.5, -45.5, 45.5, 136.5, 227.5])
    a.cyl(spray, 'dark', 1.25, 0.65, [0, 348.52, z + center], 'y', 12)
  for (const z of [-273, -182, -91, 0, 91, 182, 273]) {
    const i = Math.round(z / D.pitch) + 4
    const bearingZ = z + center
    const bearingWidth = z === 0 ? 25.85 : 16
    a.cyl(cam, 'polished', camBearingRadius, bearingWidth + 0.15, [0, 0, bearingZ], 'z', 36)
    a.ring(cam, 'dark', camBearingRadius + 0.02, camBearingRadius - 0.26, 0.45, [0, 0, bearingZ + bearingWidth / 2 - 0.7], 'z', 32)
    const under = a.group(head, [0, D.cam, bearingZ])
    a.mesh(under, bearingSaddle(false, bearingWidth), 'cast')
    for (const x of [-22, 22]) a.box(under, 'cast', [10.5, 35, bearingWidth - 1.6], [x, -20.75, 0], 1.6)
    const cap = a.part('heads', `Cam bearing cap ${bankLabel}.${i}`, 'machined',
      'Clamps the camshaft journal between the cast saddle and the removable cap.', [0, 45, 0],
      { parent: head, bank: s, dimensions: z === 0 ? '25.85 mm nominal pilot bearing width' : '16 mm bearing width (estimated)',
        status: z === 0 ? 'Verified pilot bearing width. Estimated cap contour.' : 'Estimated' })
    cap.position.set(0, D.cam, bearingZ)
    a.mesh(cap, bearingSaddle(true, bearingWidth), 'machined')
    for (const x of [-24, 24]) {
      a.box(cap, 'cast', [12, 7.0, bearingWidth], [x, 4.2, 0], 1.4)
      a.bolt(cap, [x + Math.sign(x) * 2, 7.8, 0], 4.75)
    }
    if (i === 1 || i === 4 || i === 7) {
      a.cyl(spray, 'brass', 4.9, 7, [0, 350.2, bearingZ], 'y', 18)
      a.bolt(spray, [0, 353.7, bearingZ], 4.2)
    }
  }
  return cam
}

function castingDetail(a: Assembly, head: ReturnType<Assembly['group']>, bank: ReturnType<Assembly['group']>,
                       center: number, s: number) {
  for (const x of [-62.5, 62.5]) {
    a.box(head, 'cast', [21, 13, 550], [x, 299, center], 3.1)
    a.box(head, 'machined', [16, 4, 551], [x * 0.984, coverBottom - 2.7, center], 1.3)
    for (const z of [-272, -216, -156, -96, -35, 35, 96, 156, 216, 272])
      a.box(head, 'cast', [15.6, 31, 16.3], [x + Math.sign(x) * 0.7, 314, center + z], 3.45)
  }

  const endProfile = poly([[-62.6, gasketTop], [62.6, gasketTop], [71, 219], [68, 284], [58, 304],
    [53, coverBottom - 2], [-53, coverBottom - 2], [-58, 304], [-68, 284], [-71, 219]])
  hole(endProfile, 0, 318, 17)
  for (const dir of [-1, 1]) {
    const endZ = center + dir * 273
    a.mesh(head, extrusion(endProfile, 6.4, 0.55).translate(0, 0, endZ + (dir === -1 ? -6.4 : 0)), 'cast')
    for (const x of [-45, 45]) a.bolt(head, [x, 306, endZ + dir * 6.9], 4.4, 'z', dir)
    a.ring(head, 'machined', 20.2, 17.0, 6.2, [0, D.cam, endZ + dir * 6.4], 'z', 36, 0.7)
    a.ring(head, 'rubber', 17.3, 11.8, 4.0, [0, D.cam, endZ + dir * 7.5], 'z', 36, 0.4)
  }
  for (const z of [-267, -182, -91, 0, 91, 182, 267]) for (const x of [-53, 53]) {
    const fastener = a.part('heads', `Head bolt • bank ${s === -1 ? '1' : '2'}`, 'dark', 'Clamps the aluminum head and gasket to the block.',
      [0, 108, 0], { parent: bank, bank: s, detail: true, dimensions: 'Estimated bolt and captive washer outline' })
    fastener.position.set(x, 286, center + z)
    a.cyl(fastener, 'dark', 4.68, 84, [0, -39, 0], 'y', 20)
    a.cyl(fastener, 'steel', 9.2, 1.6, [0, 3.65, 0], 'y', 24)
    a.cyl(fastener, 'dark', 6.9, 5.7, [0, 7.05, 0], 'y', 12)
  }
}

function cover(a: Assembly, bank: ReturnType<Assembly['group']>, center: number, s: number) {
  const name = s === -1 ? '1' : '2'
  const gasket = a.part('covers', `Rocker cover seal • bank ${name}`, 'rubber', 'Seals the valve gear oil space along the cover perimeter.',
    [s * 45, 65, 0], { parent: bank, bank: s })
  const seal = new Shape()
  roundedLoop(seal, 70, 279.5, 14)
  const sealInside = new Path()
  roundedLoop(sealInside, 66.8, 276.3, 11)
  seal.holes.push(sealInside)
  a.mesh(gasket, deckGeometry(seal, coverBottom + 0.6, 2.2).translate(0, 0, center), 'rubber')

  const part = a.part('covers', `Rocker cover • bank ${name}`, 'black',
    'The formed outer skin and damping layer enclose the valve gear and contain oil mist.',
    [s * 99, 154, (s === -1 ? 1 : -1) * 35], {
      parent: bank, bank: s, dimensions: 'Estimated outer envelope. Thin metal–polymer–metal enclosure.', 
    })
  const lip = new Shape()
  roundedLoop(lip, 72.0, 282, 14)
  const lipInside = new Path()
  roundedLoop(lipInside, 62.5, 275, 12)
  lip.holes.push(lipInside)
  a.mesh(part, deckGeometry(lip, coverBottom + 3.1, 3.2).translate(0, 0, center), 'dark')
  const profile = new Shape()
  profile.moveTo(-68, coverBottom + 3)
  profile.lineTo(-66, 346)
  profile.quadraticCurveTo(-64, 353, -55, 359)
  profile.quadraticCurveTo(-49, 363, -39, 363)
  profile.lineTo(39, 363)
  profile.quadraticCurveTo(50, 362, 56, 359.3)
  profile.quadraticCurveTo(63, 355, 66, 346)
  profile.lineTo(68, coverBottom + 3)
  profile.lineTo(64.9, coverBottom + 3)
  profile.lineTo(63.1, 345.4)
  profile.quadraticCurveTo(60.3, 353.2, 54.2, 356.5)
  profile.quadraticCurveTo(49, 359.2, 39, 359.8)
  profile.lineTo(-39, 359.8)
  profile.quadraticCurveTo(-49, 359.7, -53.3, 356.5)
  profile.quadraticCurveTo(-62, 351.6, -63.2, 345)
  profile.lineTo(-64.9, coverBottom + 3)
  profile.closePath()
  a.mesh(part, extrusion(profile, 549, 0.35, 10).translate(0, 0, center - 274.5), 'black')

  const end = poly([[-67, coverBottom + 2.5], [67, coverBottom + 2.5], [66, 346], [59, 356], [44, 361],
    [-44, 361], [-59, 356], [-66, 346]])
  for (const dir of [-1, 1]) {
    a.mesh(part, extrusion(end, 3, 1.0).translate(0, 0, center + dir * 274.5 - (dir < 0 ? 3 : 0)), 'black')
    a.box(part, 'dark', [86, 4.7, 7.8], [0, coverBottom + 7.4, center + dir * 276], 1.9)
  }
  for (const x of [-36, -24, 24, 36])
    a.box(part, 'dark', [3.5, 2, 503], [x, 363.4, center], 0.72)
  for (const z of [-259, -172, -85, 85, 172, 259]) for (const x of [-63.3, 63.3]) {
    a.cyl(part, 'black', 8.3, 3.8, [x, 336.90, center + z], 'y', 24)
    a.bolt(part, [x, 338.8, center + z], 4.75)
  }
  if (s === -1) {
    const oilCap = a.part('covers', 'Oil filler cap', 'rubber', 'Removable cap at the engine oil fill port.',
      [0, 49, 19], { parent: part, bank: s, dimensions: 'Estimated Ø45 mm grip' })
    oilCap.position.set(30 * s, 363, center + 186)
    a.ring(part, 'cast', 20.5, 15.2, 6.8, [oilCap.position.x, 365.8, oilCap.position.z], 'y', 26, 0.75)
    a.cyl(oilCap, 'plastic', 22.4, 6.2, [0, 8.2, 0], 'y', 36, 21.45)
    for (let i = 0; i < 12; i++) {
      const angle = i * Math.PI / 6
      a.box(oilCap, 'rubber', [6, 5.5, 2.35], [20.94 * Math.cos(angle), 8.2, 20.94 * Math.sin(angle)], 0.44, [0, -angle, 0])
    }
    a.box(oilCap, 'dark', [22, 2.5, 6.5], [0, 11.8, 0], 1.0)
  }
}

export function buildHeads(a: Assembly) {
  const cell = headCell()
  const lobes = new Map<string, BufferGeometry>()
  const intakePoppet = valveProfile(D.intake / 2)
  const exhaustPoppet = valveProfile(D.exhaust / 2)
  for (const s of [-1, 1]) {
    const first = s === -1 ? 1 : 7
    const bankName = s === -1 ? '1' : '2'
    const center = -s * D.offset / 2
    const bank = a.group(a.root, [0, 0, 0], [0, 0, -s * D.bank * RAD])
    const head = a.part('heads', `Cylinder head • bank ${bankName}`, 'cast',
      'The aluminum casting carries six combustion chambers, separate intake and exhaust passages, and cam bearing saddles.',
      [s * 76, 87, 0], { parent: bank, bank: s,
        dimensions: '91 mm bore pitch · 140 mm nominal cylinder head machining height',
        status: 'Verified cylinder pitch and nominal machining height. Estimated casting and port shape.',
        relation: `Cylinders ${first}–${first + 5} · camshaft, rocker cover, block gasket and head bolts` })
    headGasket(a, bank, s, center)
    castingDetail(a, head, bank, center, s)
    const cam = buildCam(a, bank, head, s, center)
    cover(a, bank, center, s)
    for (let n = first; n < first + 6; n++) {
      const shell = a.mesh(head, cell, 'cast', [0, 0, cylZ(n)], [0, s === 1 ? 0 : Math.PI, 0])
      shell.userData.feature = 'head-roof'
      shell.userData.cylinder = n
      sparkPlug(a, bank, n)

      for (const intake of [true, false]) {
        const local = headPort(n, intake)
        const radius = intake ? 18 : 15.5
        const port = a.part('heads', `${intake ? 'Intake' : 'Exhaust'} port flange ${n}`, 'machined',
          'Seals the cast passage against its manifold gasket.', [Math.sign(local[0]) * 11, 0, 0],
          { parent: head, bank: s, cylinder: n, dimensions: `Estimated Ø${radius * 2} mm aperture` })
        a.ring(port, 'machined', radius + 4.2, radius, 1.85,
          [local[0] - Math.sign(local[0]) * 0.65, local[1], local[2]], 'x', 36, 0.34)
        for (const [dy, dz] of [[-16.5, -17.8], [16.5, 17.8]]) {
          const at: V = [local[0] - Math.sign(local[0]) * 1.35, local[1] + dy, local[2] + dz]
          a.cyl(port, 'cast', 5.2, 4.8, at, 'x', 20)
          a.ring(port, 'dark', 3.75, 2.45, 0.75,
            [at[0] + Math.sign(local[0]) * 2.8, at[1], at[2]], 'x', 18, 0.1)
        }

        const key = `${s}${intake}`
        if (!lobes.has(key)) lobes.set(key, lobeGeometry(valveDatum(n, intake), intake))
        buildValve(a, bank, head, cam, n, intake, lobes.get(key)!, intake ? intakePoppet : exhaustPoppet)
      }
    }
  }
}
