import {
  BufferGeometry, CylinderGeometry, ExtrudeGeometry, Float32BufferAttribute,
  Path, Shape, ShapeUtils, Vector2,
} from 'three'
import type { Group } from 'three'
import { Brush, Evaluator, SUBTRACTION } from 'three-bvh-csg'
import type { Assembly, V } from '../assembly'
import { D, RAD, tdc, throwZ } from '../spec'

const TAU = 2 * Math.PI
const TORQUE_PLATE_Z = -316
const MAIN_WIDTH = 26
const CRANKPIN_WIDTH = 36
const ROD_WIDTH = 16.7
const SHELL_WIDTH = 16
const BIG_END_RADIUS = 24.004
const SHELL_CLEARANCE = 0.03
const SMALL_END_BORE_RADIUS = 12.8
const PIN_HALF_LENGTH = 35.8
const SKIRT_RADIUS = D.piston / 2
const Y_AXIS: V = [-Math.PI / 2, 0, 0]

type SectionPoint = readonly [radius: number, axial: number, centerX?: number, centerY?: number]
type RadiusAdjustment = (theta: number, axial: number) => number
type AxialAdjustment = (theta: number, axial: number) => number

/** Sweep a closed profile in radial/axial coordinates around local Z. */
function revolved(
  section: ReadonlyArray<SectionPoint>, segments = 64, start = 0, sweep = TAU,
  adjustRadius?: RadiusAdjustment, adjustAxial?: AxialAdjustment,
): BufferGeometry {
  const vertices: number[] = []
  const faces: number[] = []
  const full = Math.abs(sweep - TAU) < 1e-9
  for (let i = 0; i <= segments; i++) {
    const theta = start + i * sweep / segments
    const cx = Math.cos(theta)
    const cy = Math.sin(theta)
    for (const [radius, axial, offsetX = 0, offsetY = 0] of section) {
      const r = radius + (adjustRadius?.(theta, axial) ?? 0)
      const z = axial + (adjustAxial?.(theta, axial) ?? 0)
      vertices.push(offsetX + r * cx, offsetY + r * cy, z)
    }
  }

  const count = section.length
  for (let i = 0; i < segments; i++) {
    for (let j = 0; j < count; j++) {
      const current = i * count + j
      const next = i * count + (j + 1) % count
      faces.push(current, current + count, next, current + count, next + count, next)
    }
  }

  if (!full) {
    const sectionFaces = ShapeUtils.triangulateShape(section.map(([r, z]) => new Vector2(r, z)), [])
    for (const end of [0, segments]) {
      const first = vertices.length / 3
      const startVertex = end * count * 3
      vertices.push(...vertices.slice(startVertex, startVertex + count * 3))
      for (const [a, b, c] of sectionFaces) {
        if (end === 0) faces.push(first + a, first + b, first + c)
        else faces.push(first + a, first + c, first + b)
      }
    }
  }

  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(vertices, 3))
  geometry.setIndex(faces)
  geometry.computeVertexNormals()
  if (full) {
    // Match shading at the coincident first and last ring, including CSG input.
    const normals = geometry.getAttribute('normal')
    for (let j = 0; j < count; j++) {
      const k = segments * count + j
      const x = normals.getX(j) + normals.getX(k)
      const y = normals.getY(j) + normals.getY(k)
      const z = normals.getZ(j) + normals.getZ(k)
      const length = Math.hypot(x, y, z) || 1
      normals.setXYZ(j, x / length, y / length, z / length)
      normals.setXYZ(k, x / length, y / length, z / length)
    }
  }
  return geometry
}

function extruded(shape: Shape, thickness: number, edge: number, curveSegments = 20): ExtrudeGeometry {
  return new ExtrudeGeometry(shape, {
    depth: thickness - 2 * edge,
    bevelEnabled: true,
    bevelThickness: edge,
    bevelSize: edge,
    bevelSegments: 2,
    steps: 1,
    curveSegments,
  }).translate(0, 0, edge - thickness / 2)
}

function borePath(shape: Shape, x: number, y: number, r: number) {
  const hole = new Path()
  hole.absarc(x, y, r, 0, TAU, false)
  shape.holes.push(hole)
}

function journalGeometry(radius: number, width: number): BufferGeometry {
  const body = revolved([
    [0, -width / 2], [radius - .55, -width / 2], [radius, -width / 2 + .55],
    [radius, width / 2 - .55], [radius - .55, width / 2], [0, width / 2],
  ], 112)
  const cutter = new CylinderGeometry(2.8, 2.15, 13, 28).rotateZ(-Math.PI / 2)
  cutter.translate(radius - 4, 0, 2.8)
  const evaluator = new Evaluator()
  evaluator.attributes = ['position', 'normal']
  evaluator.useGroups = false
  const journal = new Brush(body)
  const oilPort = new Brush(cutter)
  journal.updateMatrixWorld()
  oilPort.updateMatrixWorld()
  const geometry = evaluator.evaluate(journal, oilPort, SUBTRACTION).geometry
  body.dispose()
  cutter.dispose()
  return geometry
}

/** Forging geometry with the pin centered on (0, throw) and counterweight below the main. */
function crankCheek(counterweight: boolean): BufferGeometry {
  const shape = new Shape()
  shape.moveTo(-21, D.r + 11)
  shape.bezierCurveTo(-19, D.r + 25, 19, D.r + 25, 21, D.r + 11)
  shape.bezierCurveTo(21.5, D.r - 12, 27, 29, 39, 8)
  if (counterweight) {
    shape.bezierCurveTo(43, -3, 52, -18, 57, -33)
    shape.bezierCurveTo(59, -41, 49, -51, 37, -60)
    shape.bezierCurveTo(18, -72, -18, -72, -37, -60)
    shape.bezierCurveTo(-49, -51, -59, -41, -57, -33)
    shape.bezierCurveTo(-52, -18, -43, -3, -39, 8)
  } else {
    shape.bezierCurveTo(48, -4, 46, -21, 43, -35)
    shape.bezierCurveTo(39, -48, 19, -57, 0, -57)
    shape.bezierCurveTo(-19, -57, -39, -48, -43, -35)
    shape.bezierCurveTo(-46, -21, -48, -4, -39, 8)
  }
  shape.bezierCurveTo(-27, 29, -21.5, D.r - 12, -21, D.r + 11)
  return extruded(shape, (D.pitch - MAIN_WIDTH - CRANKPIN_WIDTH) / 2, 1.15)
}

function buildCrankshaft(a: Assembly) {
  const crank = a.part('crank', 'Crankshaft', 'steel',
    'Seven-bearing Ck45 forging with six shared throws. Converts reciprocating motion into shaft torque.',
    [0, -95, 0], {
      dimensions: '37.5 mm throw · 75 mm stroke · 6 crankpins · 7 mains',
      status: 'Verified layout · derived phasing · estimated forgings',
      relation: 'Concentric with the main bearings, driving the timing chain, oil pump and accessories.',
    })
  a.drive((state) => { crank.rotation.z = -state.angle * RAD })

  const mainGeometry = journalGeometry(D.main / 2, MAIN_WIDTH)
  const pinGeometry = journalGeometry(D.pin / 2, CRANKPIN_WIDTH)
  const cheekGeometry = crankCheek(false)
  const weightedCheekGeometry = crankCheek(true)

  for (let i = 0; i < 7; i++) {
    const main = a.part('crank', `Main journal ${i + 1}`, 'polished',
      'Ground journal carrying the shaft on a pressurized film within the main shells.', [0, 0, 0], {
        parent: crank,
        dimensions: 'Ø75 mm nominal · 26 mm running face',
        status: 'Verified nominal diameter · estimated running face width',
        relation: `Runs in main bearing ${i + 1}.`,
      })
    main.position.z = (3 - i) * D.pitch
    a.mesh(main, mainGeometry, 'polished', [0, 0, 0], [0, 0, (73 * i + 25) * RAD])
  }

  for (let i = 0; i < 6; i++) {
    const z = throwZ(i)
    const phase = (D.bank + tdc(i + 1)) * RAD
    const pin = a.part('crank', `Crankpin ${i + 1}`, 'polished',
      'Shared cylindrical journal supporting two separate connecting rods side by side.', [0, 0, 0], {
        parent: crank,
        dimensions: 'Ø45 mm nominal · 36 mm running face',
        status: 'Verified nominal diameter · estimated running face width',
        relation: `Shared by cylinders ${i + 1} and ${i + 7}.`,
      })
    pin.position.set(-D.r * Math.sin(phase), D.r * Math.cos(phase), z)
    pin.rotation.z = phase
    a.mesh(pin, pinGeometry, 'polished')
    // The middle profiles are recessed where the section shows a smaller radial projection.
    const weighted = i < 2 || i > 3
    const offset = (D.pitch - MAIN_WIDTH + CRANKPIN_WIDTH) / 4
    for (const end of [1, -1]) {
      const cheek = a.part('crank', `Crank web ${i + 1} · ${end > 0 ? 'front' : 'rear'}`, 'steel',
        weighted
          ? 'Thick forged cheek links the journals and carries a counterweight opposite the throw.'
          : 'Compact counterweighted cheek links the neighboring main and rod journals.',
        [0, 0, 0], {
          parent: crank,
          dimensions: '14.5 mm axial · contour reconstructed from BMW drawings',
          relation: `Integral to crankpin ${i + 1} and main journal ${i + (end > 0 ? 1 : 2)}.`,
        })
      cheek.position.z = z + end * offset
      cheek.rotation.z = phase
      a.mesh(cheek, weighted ? weightedCheekGeometry : cheekGeometry, 'steel')
    }
  }

  const nose = a.part('crank', 'Crankshaft nose', 'machined',
    'Stepped shaft locating the drive sprockets and vibration damper.', [0, 0, 0], {
      parent: crank,
      dimensions: 'Ø40 mm and Ø35 mm stepped shoulders',
      relation: 'Spans the oil pump sprocket, timing sprocket and accessory drive stack.',
    })
  a.mesh(nose, revolved([
    [0, 285.5], [21, 285.5], [21, 286], [20, 286.6], [20, 328.7],
    [19.6, 329], [17.5, 329], [17.5, 359.8], [16.4, 361], [8.4, 361], [8, 360.5], [8, 346], [0, 346],
  ]), 'machined')
  a.box(nose, 'dark', [5.8, 2.7, 24], [0, 19.55, 314.5], .48)

  const flange = a.part('crank', 'Crankshaft rear flange', 'machined',
    'Machined crank flange supports the automatic-transmission drive plate and centers it on the axis.',
    [0, 0, 0], {
      parent: crank,
      dimensions: 'Ø90 mm flange · Ø38 mm register',
      relation: 'Eight fasteners clamp the drive plate to the flange.',
    })
  a.mesh(flange, revolved([
    [0, -323], [19, -323], [19, -313], [43, -313], [45, -311.5],
    [45, -303], [42, -299], [27, -294], [27, -285], [0, -285],
  ]), 'machined')
  buildDrivePlate(a, crank)
}

function buildDrivePlate(a: Assembly, crank: Group) {
  const plate = a.part('crank', 'Torque-converter drive plate', 'dark',
    'Thin stamped plate bolts to the crankshaft and transfers torque to the automatic transmission.',
    [0, 0, -125], {
      parent: crank,
      dimensions: 'Ø290 mm plate · rear mounting plane z = −316 mm',
      status: 'Estimated automatic-transmission geometry',
      relation: 'Bolted to the crank flange. The outer starter ring engages during cranking.',
    })
  plate.position.z = TORQUE_PLATE_Z
  const blank = new Shape()
  blank.absarc(0, 0, 46, 0, TAU)
  borePath(blank, 0, 0, 19.06)
  for (let i = 0; i < 8; i++) {
    const angle = TAU * i / 8
    borePath(blank, 31 * Math.cos(angle), 31 * Math.sin(angle), 5.1)
  }
  const inner = extruded(blank, 4.6, .54, 26)
  a.mesh(plate, inner, 'machined', [0, 0, .7])
  a.mesh(plate, revolved([
    [44.8, -1.6], [47.5, -1.6], [51.3, -2.2], [77, -4.5], [101, -4.8],
    [119, -4.22], [129, -3.8], [144, -3.8], [145, -3.15], [145, .55],
    [144, 1.2], [129, 1.2], [119, .58], [101, .1], [77, .39], [51.3, 2.5],
    [47.5, 3], [44.8, 3],
  ], 108), 'dark')
  a.mesh(plate, revolved([[19.06, -3.2], [38, -3.2], [40, -2.5], [40, -1.3], [19.06, -1.3]]), 'machined')
  for (let i = 0; i < 8; i++) {
    const angle = TAU * i / 8
    a.bolt(plate, [31 * Math.cos(angle), 31 * Math.sin(angle), -3.25], 6.5, 'z', -1)
  }
  for (let i = 0; i < 3; i++) {
    const angle = TAU * (i + .25) / 3
    const pad = a.part('crank', `Converter mounting pad ${i + 1}`, 'machined',
      'Slotted mounting face for a torque-converter fastener.', [0, 0, -22], { parent: plate })
    pad.position.set(123.5 * Math.cos(angle), 123.5 * Math.sin(angle), -3.8)
    pad.rotation.z = angle
    a.ring(pad, 'machined', 10.2, 5.25, 4.8, [0, 0, -2], 'z', 24, .45)
  }
  const ring = a.part('crank', 'Starter ring gear', 'steel',
    'Hardened external teeth receive initial torque from the starter motor pinion.', [0, 0, -35], {
      parent: plate,
      dimensions: 'Ø305 mm · 118 teeth',
      status: 'Estimated envelope and tooth count',
      relation: 'Seats on the perimeter of the torque-converter drive plate.',
    })
  const gear = new Shape()
  const teeth = 118
  for (let i = 0; i < teeth; i++) {
    for (const [at, r] of [[0, 148.1], [.16, 148.4], [.28, 152.1], [.37, 152.35], [.59, 152.35], [.69, 152.05], [.83, 148.4]]) {
      const angle = TAU * (i + at) / teeth
      const x = r * Math.cos(angle)
      const y = r * Math.sin(angle)
      if (i === 0 && at === 0) gear.moveTo(x, y)
      else gear.lineTo(x, y)
    }
  }
  gear.closePath()
  const gearBore = new Path()
  for (let i = 0; i < 240; i++) {
    const angle = TAU * i / 240
    const x = 144.75 * Math.cos(angle)
    const y = 144.75 * Math.sin(angle)
    if (i === 0) gearBore.moveTo(x, y)
    else gearBore.lineTo(x, y)
  }
  gearBore.closePath()
  gear.holes.push(gearBore)
  a.mesh(ring, extruded(gear, 10.2, .22, 18), 'steel', [0, 0, -1.6])
}

function connectingRodForging(): BufferGeometry {
  const shape = new Shape()
  const split = .77
  const reliefRadius = BIG_END_RADIUS + .7
  const splitAngle = Math.asin(split / reliefRadius)
  shape.moveTo(reliefRadius * Math.cos(splitAngle), split)
  shape.absarc(0, 0, reliefRadius, splitAngle, Math.PI - splitAngle, false)
  shape.lineTo(-36.5, split)
  shape.lineTo(-36.5, 11)
  shape.bezierCurveTo(-36, 14, -29, 14, -24, 18)
  shape.bezierCurveTo(-20, 22, -18, 28, -13, 35)
  shape.bezierCurveTo(-8, 51, -7, 107, -10, 118)
  shape.bezierCurveTo(-13, 121, -17, 127, -17, 135)
  shape.bezierCurveTo(-17, 158, 17, 158, 17, 135)
  shape.bezierCurveTo(17, 127, 13, 121, 10, 118)
  shape.bezierCurveTo(7, 107, 8, 51, 13, 35)
  shape.bezierCurveTo(18, 28, 20, 22, 24, 18)
  shape.bezierCurveTo(29, 14, 36, 14, 36.5, 11)
  shape.lineTo(36.5, split)
  shape.closePath()
  borePath(shape, 0, D.rod, SMALL_END_BORE_RADIUS + .7)
  // A narrow edge chamfer is cut after the shape, including around both eyes.
  return extruded(shape, ROD_WIDTH, .7, 28)
}

function connectingRodCap(): BufferGeometry {
  const shape = new Shape()
  const reliefRadius = BIG_END_RADIUS + .7
  const split = -.77
  const splitAngle = Math.asin(-split / reliefRadius)
  shape.moveTo(-reliefRadius * Math.cos(splitAngle), split)
  shape.absarc(0, 0, reliefRadius, Math.PI + splitAngle, TAU - splitAngle, false)
  shape.lineTo(36.5, split)
  shape.lineTo(36.5, -12)
  shape.quadraticCurveTo(36.5, -15.5, 32, -15.5)
  shape.quadraticCurveTo(24, -15.5, 18, -23.5)
  shape.bezierCurveTo(10.5, -33.5, -10.5, -33.5, -18, -23.5)
  shape.quadraticCurveTo(-24, -15.5, -32, -15.5)
  shape.quadraticCurveTo(-36.5, -15.5, -36.5, -12)
  shape.lineTo(-36.5, split)
  shape.closePath()
  return extruded(shape, ROD_WIDTH, .7, 28)
}

function rodWebRelief(): BufferGeometry {
  const section = new Shape()
  section.moveTo(-9, 35)
  section.quadraticCurveTo(0, 30, 9, 35)
  section.bezierCurveTo(4.5, 53, 4, 98, 5.5, 115)
  section.quadraticCurveTo(0, 118, -5.5, 115)
  section.bezierCurveTo(-4, 98, -4.5, 53, -9, 35)
  return extruded(section, 3.3, .3, 12)
}

function hollowedRod(): BufferGeometry {
  const rod = new Brush(connectingRodForging())
  const relief = rodWebRelief()
  const evaluator = new Evaluator()
  evaluator.attributes = ['position', 'normal']
  evaluator.useGroups = false
  rod.updateMatrixWorld()
  const obverse = new Brush(relief)
  obverse.position.z = ROD_WIDTH / 2 - .6
  obverse.updateMatrixWorld()
  const oneFace = evaluator.evaluate(rod, obverse, SUBTRACTION)
  const reverse = new Brush(relief)
  reverse.position.z = -obverse.position.z
  reverse.updateMatrixWorld()
  const twoFaces = evaluator.evaluate(oneFace, reverse, SUBTRACTION)
  rod.geometry.dispose()
  oneFace.geometry.dispose()
  relief.dispose()
  return twoFaces.geometry
}

function buildRods(a: Assembly) {
  const rodGeometry = hollowedRod()
  const capGeometry = connectingRodCap()
  const shellRadius = D.pin / 2 + SHELL_CLEARANCE
  const half = SHELL_WIDTH / 2
  const shellProfile: SectionPoint[] = [
    [shellRadius + .12, -half], [BIG_END_RADIUS - .22, -half],
    [BIG_END_RADIUS - .003, -half + .2], [BIG_END_RADIUS - .003, half - .2],
    [BIG_END_RADIUS - .22, half], [shellRadius + .12, half],
    [shellRadius, half - .15], [shellRadius, -half + .15],
  ]
  const shell = revolved(shellProfile, 64, .0025, Math.PI - .005)
  const bush = revolved([
    [11.065, -7.25], [12.56, -7.25], [12.78, -7], [12.78, 7], [12.56, 7.25],
    [11.065, 7.25], [11.004, 7.11], [11.004, -7.11],
  ])
  const capBolt = revolved([
    [0, -18.15], [4.35, -18.15], [4.8, -17.7], [4.8, -15.5], [3.4, -15.5],
    [3.3, -13.7], [3.25, 9.5], [2.95, 10.2], [0, 10.2],
  ], 12)
  for (let n = 1; n <= 12; n++) {
    const bank = n <= 6 ? -1 : 1
    const opts = { bank, cylinder: n }
    const rod = a.part('rods', `Connecting rod ${n}`, 'steel',
      'Forged I-section link. Swings about the crankpin while locating the wrist pin at the small eye.',
      [bank * 66, 39, 0], {
        ...opts,
        dimensions: '135 mm eye centers · Ø48 mm bare big-end eye · 16.7 mm big-end width',
        status: 'Verified centers and eye diameter · estimated exterior',
        relation: `Connects piston ${n} to shared crankpin ${((n - 1) % 6) + 1}.`,
      })
    a.mesh(rod, rodGeometry, 'steel')
    const cap = a.part('rods', `Connecting rod cap ${n}`, 'steel',
      'Removable lower half of the split big end. Two bolts clamp its bearing shell around the crankpin.',
      [0, -32, 0], { ...opts, parent: rod, dimensions: 'Ø48 mm bare split bore' })
    a.mesh(cap, capGeometry, 'steel')
    for (const x of [-30, 30]) {
      const sideName = x < 0 ? 'A' : 'B'
      const bolt = a.part('rods', `Connecting rod bolt ${n} · ${sideName}`, 'dark',
        'Matched high-strength fastener clamps the cap to the forged rod.', [0, -14, 0],
        { ...opts, parent: cap, detail: true })
      a.mesh(bolt, capBolt, 'dark', [x, 0, 0], Y_AXIS)
      a.cyl(bolt, 'polished', 4.8, 1.1, [x, -18.2, 0], 'y', 12)
    }

    for (const upper of [true, false]) {
      const bearing = a.part('rods', `Big-end bearing shell ${n} · ${upper ? 'upper' : 'lower'}`, 'polished',
        'Thin split bearing insert supports the crankpin on an oil film.',
        [0, upper ? 18 : -16, 0], {
          ...opts, parent: upper ? rod : cap,
          dimensions: 'Ø45 mm journal nominal · 16 mm axial width',
          status: 'Verified nominal journal diameter and shell width',
          relation: 'Locates in the Ø48 mm rod and cap bore.',
        })
      const start = upper ? 0 : Math.PI
      a.mesh(bearing, shell, 'polished', [0, 0, 0], [0, 0, start])
      a.box(bearing, 'brass', [2.2, 1.1, 2.6], [upper ? 23.4 : -23.4, upper ? .65 : -.65, 5.5], .19)
    }
    const small = a.part('rods', `Small-end bushing ${n}`, 'brass',
      'Bronze-colored sleeve provides the bearing surface for the wrist pin.',
      [0, 0, -bank * 34], {
        ...opts, parent: rod,
        dimensions: 'Ø22.005–22.010 mm BMW bush bore',
        status: 'Verified bore range · estimated sleeve length and finish',
      })
    small.position.y = D.rod
    a.mesh(small, bush, 'brass')

    // The outward big-end face is bank-specific and remains within the axial bay.
    const boss = bank * -1
    a.box(rod, 'machined', [7.5, 5.4, .72], [29, 6.9, boss * (ROD_WIDTH / 2 - .37)], .22)
    a.drive((state) => {
      const current = state.cylinders[n - 1]
      rod.position.set(current.pinX, current.pinY, current.z)
      rod.rotation.z = current.rodAngle
    })
  }
}

export const pistonBowlProfile = [[30.3, 0], [29.2, .5], [25.1, 4.2], [22.5, 5.1]] as const

export function pistonBowlCenter(bank: number): [number, number] {
  return [bank * 5, -bank * 8.8]
}

function pistonCrown(bank: number): BufferGeometry {
  const land = SKIRT_RADIUS - .28
  const top = D.crown
  // Bank-specific bowl follows Figure 12. Section centers convert local −Z to sweep +Y.
  const [cx, axial] = pistonBowlCenter(bank)
  const cy = -axial
  const recess = pistonBowlProfile.map(([radius, depth]): SectionPoint => [radius, top - depth, cx, cy])
  return revolved([
    [31.8, 12], [39.7, 12], [land - .5, 12.6], [land, 13.4], [land, 15.9],
    [38.7, 16.05], [38.65, 19.95], [land, 20.1], [land, 22.05],
    [39.25, 22.2], [39.25, 24.45], [land, 24.6], [land, 26.55],
    [39.25, 26.7], [39.25, 28.65], [land - .09, 28.8],
    [land - .09, top - .8], [land - .58, top],
    ...recess, [0, top - pistonBowlProfile.at(-1)![1], cx, cy],
    [0, 18.2], [29.5, 18.2], [31.8, 16.5],
  ], 104)
}

function pistonSkirt(): BufferGeometry {
  const section: SectionPoint[] = [
    [35.5, -23.25], [40.3, -23.25], [41.05, -22.48], [41.74, -14],
    [SKIRT_RADIUS - .03, -2], [SKIRT_RADIUS, 4.1], [SKIRT_RADIUS - .07, 10.8],
    [41.31, 12.75], [36.2, 12.75], [35.5, 11.75], [35.5, -6],
  ]
  const skirt = new Brush(revolved(section, 88, 0, TAU,
    (theta, axial) => -.13 * Math.sin(theta) ** 2 * Math.max(0, 1 - Math.abs(axial) / 24),
    (theta, axial) => Math.max(0, 1 - (axial + 23.25) / 32) * 6.5 * Math.sin(theta) ** 4)
    .rotateX(-Math.PI / 2))
  const pinPocket = new Shape()
  pinPocket.moveTo(-21, -9.8)
  pinPocket.quadraticCurveTo(-20.9, -14.3, -16.7, -14.3)
  pinPocket.lineTo(16.7, -14.3)
  pinPocket.quadraticCurveTo(20.9, -14.3, 21, -9.8)
  pinPocket.lineTo(21, 7.6)
  pinPocket.quadraticCurveTo(21, 12.2, 17, 12.2)
  pinPocket.lineTo(-17, 12.2)
  pinPocket.quadraticCurveTo(-21, 12.2, -21, 7.6)
  pinPocket.closePath()
  const relief = extruded(pinPocket, 16, 1.0, 10)
  const evaluator = new Evaluator()
  evaluator.attributes = ['position', 'normal']
  evaluator.useGroups = false
  skirt.updateMatrixWorld()
  const front = new Brush(relief)
  front.position.z = 39.5
  front.updateMatrixWorld()
  const first = evaluator.evaluate(skirt, front, SUBTRACTION)
  const rear = new Brush(relief)
  rear.position.z = -39.5
  rear.updateMatrixWorld()
  const second = evaluator.evaluate(first, rear, SUBTRACTION)
  skirt.geometry.dispose()
  first.geometry.dispose()
  relief.dispose()
  return second.geometry
}

function pistonPinBoss(): BufferGeometry {
  const shape = new Shape()
  shape.moveTo(-15, -6)
  shape.bezierCurveTo(-14, -13, -6, -16, 0, -16)
  shape.bezierCurveTo(6, -16, 14, -13, 15, -6)
  shape.bezierCurveTo(17, 1, 20, 9, 20, 16)
  shape.quadraticCurveTo(0, 20, -20, 16)
  shape.bezierCurveTo(-20, 9, -17, 1, -15, -6)
  borePath(shape, 0, 0, D.wrist / 2 + .76)
  return extruded(shape, 23, .73, 28)
}

function pistonRings(): Array<{ name: string; center: number; geometry: BufferGeometry; gap: number }> {
  const outer = D.bore / 2 - .008
  const topGap = .26
  const taperGap = .31
  const oilGap = .37
  const opening = (mm: number) => mm / outer
  return [
    {
      name: 'Top compression ring',
      center: 27.68,
      gap: topGap,
      geometry: revolved([
        [39.39, -.825], [outer - .25, -.825], [outer, -.39], [outer, .39],
        [outer - .25, .825], [39.93, .825], [39.39, .4],
      ], 96, opening(topGap) / 2, TAU - opening(topGap)),
    },
    {
      name: 'Second compression ring',
      center: 23.34,
      gap: taperGap,
      geometry: revolved([
        [39.4, -.96], [outer - .16, -.96], [outer, -.8], [outer - .19, .76],
        [outer - .42, .96], [39.4, .96],
      ], 96, opening(taperGap) / 2, TAU - opening(taperGap)),
    },
    {
      name: 'Oil control ring',
      center: 18,
      gap: oilGap,
      geometry: revolved([
        [39.1, -1.78], [outer - .19, -1.78], [outer, -1.52], [outer - .14, -1.21],
        [40.7, -.99], [40.36, -.67], [40.36, .67], [40.7, .99], [outer - .14, 1.21],
        [outer, 1.52], [outer - .19, 1.78], [39.1, 1.78],
      ], 96, opening(oilGap) / 2, TAU - opening(oilGap)),
    },
  ]
}

function buildPistons(a: Assembly) {
  const crowns = [pistonCrown(-1), pistonCrown(1)]
  const skirt = pistonSkirt()
  const bossGeometry = pistonPinBoss()
  const pinRadius = D.wrist / 2
  const pinGeometry = revolved([
    [pinRadius - 3.1, -PIN_HALF_LENGTH], [pinRadius - .6, -PIN_HALF_LENGTH],
    [pinRadius, -PIN_HALF_LENGTH + .6], [pinRadius, PIN_HALF_LENGTH - .6],
    [pinRadius - .6, PIN_HALF_LENGTH], [pinRadius - 3.1, PIN_HALF_LENGTH],
    [pinRadius - 4.5, PIN_HALF_LENGTH - 2], [pinRadius - 4.5, -PIN_HALF_LENGTH + 2],
  ], 80)
  const clipGeometry = revolved([
    [10.2, -.5], [11.43, -.5], [11.7, -.24], [11.7, .24], [11.43, .5], [10.2, .5],
  ], 52, .15, TAU - .3)
  const collarGeometry = revolved([
    [11.035, 35.55], [13.4, 35.55], [13.6, 35.82], [13.6, 37.04], [13.38, 37.25],
    [11.12, 37.25], [11.035, 37.12], [11.035, 36.91], [11.8, 36.91], [11.8, 35.87], [11.035, 35.87],
  ], 72)
  const rings = pistonRings()

  for (let n = 1; n <= 12; n++) {
    const bank = n <= 6 ? -1 : 1
    const opts = { bank, cylinder: n }
    const piston = a.part('pistons', `Piston ${n}`, 'aluminum',
      'Reciprocating light-alloy piston with an offset crown bowl, three ring grooves and a relieved, iron-coated skirt.',
      [bank * 114, 178, 0], {
        ...opts,
        dimensions: `Ø${D.piston} mm nominal skirt reference · ${D.crown} mm wrist pin to crown`,
        status: 'Verified skirt reference · estimated crown height and contours',
        relation: `Slides in the Ø84 mm bore and transmits cylinder ${n} gas force through the wrist pin.`,
      })
    piston.rotation.z = -bank * D.bank * RAD
    a.mesh(piston, crowns[bank < 0 ? 0 : 1], 'aluminum', [0, 0, 0], Y_AXIS)
    a.mesh(piston, skirt, 'brushed')
    for (const end of [-1, 1]) {
      a.mesh(piston, bossGeometry, 'aluminum', [0, 0, end * 24.2])
      a.mesh(piston, collarGeometry, 'machined', [0, 0, 0], [0, end < 0 ? Math.PI : 0, 0])
      const clip = a.part('pistons', `Wrist-pin retaining ring ${n} · ${end > 0 ? 'front' : 'rear'}`, 'dark',
        'Spring clip bears in a groove and limits axial movement of the floating wrist pin.',
        [0, 0, end * 22], { ...opts, parent: piston, detail: true })
      a.mesh(clip, clipGeometry, 'dark', [0, 0, end * 36.39], [0, 0, end * .8])
    }

    const pin = a.part('pistons', `Wrist pin ${n}`, 'polished',
      'Hollow hardened pin transmits force between the piston bosses and the connecting rod small end.',
      [0, 0, -bank * 83], {
        ...opts, parent: piston,
        dimensions: `Ø${D.wrist} mm nominal · ${2 * PIN_HALF_LENGTH} mm overall length`,
        status: 'Derived nominal bore fit · estimated pin length and wall',
        relation: `Coaxial with the small-end bushing of connecting rod ${n}.`,
      })
    a.mesh(pin, pinGeometry, 'polished')

    for (let i = 0; i < rings.length; i++) {
      const definition = rings[i]
      const surface = i === 0 ? 'polished' : 'dark'
      const ring = a.part('pistons', `${definition.name} ${n}`, surface,
        i === 2 ? 'Scrapes oil from the bore as the piston travels.' : 'Split gas seal bridges the piston-to-bore running clearance.',
        [0, 17 + (2 - i) * 14, 0], {
          ...opts, parent: piston,
          dimensions: `${definition.gap.toFixed(2)} mm modeled end gap`,
          status: 'BMW ring type and service range · estimated section',
          relation: `Fits groove ${i + 1} of piston ${n}.`,
        })
      a.mesh(ring, definition.geometry, surface, [0, definition.center, 0], [-Math.PI / 2, 0, .71 + i * TAU / 3])
    }
    a.drive((state) => {
      const current = state.cylinders[n - 1]
      piston.position.set(current.x, current.y, current.z)
    })
  }
}

export function buildRotating(a: Assembly) {
  buildCrankshaft(a)
  buildRods(a)
  buildPistons(a)
}
