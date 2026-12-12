import { BufferGeometry, ExtrudeGeometry, Float32BufferAttribute, Path, Shape, Vector2 } from 'three'
import type { Object3D } from 'three'
import type { Assembly, V } from '../assembly'
import { D, RAD, cylZ } from '../spec'

const TAU = 2 * Math.PI
const blockFace = 290
const deckBase = 193.5
const panJoint = -78
const boreSamples = 160
const mainWidth = 22.6
const mainR = D.main / 2
const shellID = mainR + 0.042
const housingR = mainR + 2.05
const capSeat = (index: number) => (3 - index) * D.pitch
const upperPanZ = 14

type P = [number, number]
type Hole = { x: number; z: number; width: number; length: number; samples: number }

// Polygon and loft functions work in millimeters. A loft ring advances CCW in X/Z.
function ellipse(x: number, z: number, rX: number, rZ: number, samples: number): P[] {
  return Array.from({ length: samples }, (_, i) => {
    const t = i * TAU / samples
    return [x + rX * Math.cos(t), z + rZ * Math.sin(t)]
  })
}

function roundedRect(hx: number, hz: number, fillet: number, z = 0, x = 0): P[] {
  const centers: P[] = [[hx - fillet, hz - fillet], [-hx + fillet, hz - fillet],
    [-hx + fillet, -hz + fillet], [hx - fillet, -hz + fillet]]
  return centers.flatMap(([cx, cz], corner) => Array.from({ length: 7 }, (_, i): P => {
    const t = (corner + i / 6) * Math.PI / 2
    return [x + cx + fillet * Math.cos(t), z + cz + fillet * Math.sin(t)]
  }))
}

function shapeFrom(outline: P[], holes: P[][] = []) {
  const toVector = ([x, y]: P) => new Vector2(x, y)
  const shape = new Shape(outline.map(toVector))
  shape.holes = holes.map(h => new Path(h.map(toVector)))
  return shape
}

function section(outline: P[], holes: P[][], depth: number, bevel = 0) {
  return new ExtrudeGeometry(shapeFrom(outline, holes), {
    depth, steps: 1, curveSegments: 1, bevelEnabled: bevel > 0,
    bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2,
  })
}

function horizontal(outline: P[], holes: P[][], top: number, thickness: number, bevel = 0) {
  return section(outline, holes, thickness, bevel).rotateX(Math.PI / 2).translate(0, top, 0)
}

function loft(rings: V[][]) {
  const points = rings.flat(1)
  const width = rings[0].length
  const index: number[] = []
  for (let row = 0; row + 1 < rings.length; row++) {
    for (let sample = 0; sample < width; sample++) {
      const i = row * width + sample
      const j = row * width + (sample + 1) % width
      index.push(i, i + width, j + width, i, j + width, j)
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(points.flat(), 3))
  g.setIndex(index)
  g.computeVertexNormals()
  return g
}

function ringLevel(hx: number, hz: number, r: number, y: number, z = 0): V[] {
  return roundedRect(hx, hz, r, z).map(([x, z]): V => [x, y, z])
}

const bankStations = [-267, -182, -91, 0, 91, 182, 267]
const drainStations = [-262, -182, -91, 0, 91, 182, 262]

function deckHoles(sign: number, center: number, cylinders: number[]): Hole[] {
  const holes: Hole[] = []
  for (const n of cylinders) {
    for (const x of [-54.5, 54.5]) {
      for (const offset of [-14, 14]) {
        holes.push({ x, z: cylZ(n) + offset, width: 4.5, length: 6.5, samples: 20 })
      }
    }
  }
  for (const x of [-53, 53]) {
    for (const z of bankStations) {
      holes.push({ x, z: center + z, width: 5.5, length: 5.5, samples: 22 })
    }
  }
  for (const x of [-39, 39]) {
    for (const z of drainStations) {
      holes.push({ x, z: center + z, width: 3.8, length: 3.8, samples: 18 })
    }
  }
  holes.push({ x: -sign * 61, z: center + 248, width: 2.7, length: 2.7, samples: 16 })
  return holes
}

function internalThread(radius: number, pitch: number, turns: number) {
  const positions: number[] = []
  const indices: number[] = []
  const stations = 20 * turns
  for (let i = 0; i <= stations; i++) {
    const turn = i / 20
    const theta = turn * TAU
    const y = -turn * pitch
    for (const [r, h] of [[radius, y + 0.31], [radius - 0.55, y], [radius, y - 0.31]]) {
      positions.push(r * Math.cos(theta), h, r * Math.sin(theta))
    }
    if (i < stations) {
      const p = i * 3
      indices.push(p, p + 3, p + 4, p, p + 4, p + 1, p + 1, p + 4, p + 5, p + 1, p + 5, p + 2)
    }
  }
  const thread = new BufferGeometry()
  thread.setAttribute('position', new Float32BufferAttribute(positions, 3))
  thread.setIndex(indices)
  thread.computeVertexNormals()
  return thread
}

function buildBore(a: Assembly, bank: Object3D, n: number, sign: number) {
  const z = cylZ(n)
  const workingRadius = D.bore / 2
  const barrelRadius = 45.3
  const makeRing = (radius: number, height: (x: number) => number) =>
    ellipse(0, z, radius, radius, boreSamples).map(([x, z]): V => [x, height(x), z])

  // Both banks have a relieved entry into the crankcase and a narrow common water jacket.
  const scallop = (x: number) => {
    const crankEnvelope = Math.sqrt(81 ** 2 - x ** 2)
    const valleyWall = 76 - sign * x * 0.20
    return Math.max(crankEnvelope, valleyWall)
  }
  const insideBottom = makeRing(workingRadius, scallop)
  const outsideBottom = makeRing(44.8, x => scallop(x * workingRadius / 44.8) + 1.25)
  a.mesh(bank, loft([insideBottom, outsideBottom]), 'machined').name = `Barrel entry chamfer ${n}`
  a.mesh(bank, loft([
    outsideBottom, makeRing(barrelRadius, x => scallop(x * workingRadius / barrelRadius) + 3),
    makeRing(barrelRadius, () => 181),
    makeRing(47, () => deckBase),
  ]), 'cast').name = `Cylinder barrel casting ${n}`

  const bore = a.part('block', `Cylinder ${n} honed bore`, 'machined',
    'Guides the piston and seals its ring pack against the machined aluminum–silicon bore.', [0, 0, 0], {
      parent: bank, cylinder: n, bank: sign,
      status: 'Verified diameter · estimated lower profile',
      dimensions: 'Ø84 mm nominal', relation: `Machined directly into the crankcase, mates with piston ${n}.`,
    })
  a.mesh(bore, loft([makeRing(workingRadius, () => deckBase), insideBottom]), 'machined')
    .name = `Bore working surface ${n}`
}

function buildBanks(a: Assembly, block: Object3D) {
  const headThread = internalThread(5.52, 1.5, 8)
  for (const sign of [-1, 1]) {
    const bank = a.group(block, [0, 0, 0], [0, 0, -sign * D.bank * RAD])
    const cylinders = Array.from({ length: 6 }, (_, i) => (sign < 0 ? 1 : 7) + i)
    const center = -sign * D.offset / 2
    const openings = deckHoles(sign, center, cylinders)
    const holes = [
      ...cylinders.map(n => ellipse(0, cylZ(n), D.bore / 2, D.bore / 2, boreSamples)),
      ...openings.map(h => ellipse(h.x, h.z, h.width, h.length, h.samples)),
    ]
    const deck = horizontal(roundedRect(68, 280.5, 7, center), holes, D.deck, D.deck - deckBase)
    a.mesh(bank, deck, 'machined').name = `Bank ${sign} machined deck`
    for (const n of cylinders) buildBore(a, bank, n, sign)
    const threads = a.part('block', `Head bolt threaded bores · bank ${sign < 0 ? '1–6' : '7–12'}`,
      'machined', 'Threads engage the head bolts below the machined deck face.', [0, 0, 0], {
        parent: bank, bank: sign, detail: true, dimensions: '14 threaded bores · modeled 1.5 mm thread pitch',
        status: 'Estimated thread profile and axial hole locations',
      })
    for (const x of [-53, 53]) {
      for (const z of bankStations) a.mesh(threads, headThread, 'machined', [x, D.deck - 0.7, z + center])
    }

    const innerWall: P[] = [[-68, 194], [-66, 187], [-62, 155], [-59, 129], [-56, 113],
      [-51, 109], [-46, 112], [-50, 140], [-55, 177], [-59, 194]]
    const outerWall: P[] = [[61, 194], [66, 194], [70, 186], [69, 162], [71, 138],
      [75, 126], [78, 105], [75, 95], [68, 95], [64, 110], [62, 146], [58, 181]]
    for (const profile of [innerWall, outerWall]) {
      const mirror = profile.map(([x, y]): P => [x * sign, y])
      a.mesh(bank, section(mirror, [], 554, 0.8), 'cast', [0, 0, center - 277])
    }

    // Long outer shoulders and thin cast ribs join the upper cylinder jacket to the skirt.
    a.box(bank, 'cast', [14, 9, 558], [sign * 67, 183, center], 2.8)
    a.box(bank, 'cast', [13, 8, 549], [sign * 69, 151, center], 2)
    for (const z of bankStations) {
      const stiffener: P[] = [[64, 188], [72, 185], [75, 154], [80, 136],
        [79, 123], [75, 118], [68, 125], [64, 140]].map(([x, y]): P => [sign * x, y])
      a.mesh(bank, section(stiffener, [], 5, 1.2), 'cast', [0, 0, z + center - 2.5])
    }
    const walls: P[] = [[-66, 194], [-58, 131], [-38, 119], [53, 108], [74, 111],
      [72, 153], [66, 194]]
    for (const axialSign of [-1, 1]) {
      a.mesh(bank, section(walls.map(([x, y]): P => [x * sign, y]), [], 7, 0.7),
        'cast', [0, 0, center + axialSign * 276 - 3.5])
    }

    // Drain bores return oil through the castings next to the bore webs.
    for (const x of [-39, 39]) {
      for (const z of drainStations.slice(1, -1)) {
        a.ring(bank, 'cast', 6.6, 3.8, deckBase - 100, [x, (deckBase + 100) / 2, z + center], 'y', 18, 0)
      }
    }
  }

  const bridge: P[] = [[-26, 159], [-15, 147], [15, 147], [26, 159], [24, 151],
    [16, 141], [-16, 141], [-24, 151]]
  a.mesh(block, section(bridge, [], 563, 1), 'cast', [0, 0, -281.5]).name = 'Valley tie web'
  for (const axial of [-225, -150, -75, 0, 75, 150, 225]) {
    a.box(block, 'cast', [20, 8, 10], [0, 151, axial], 2)
  }

  // Open bore geometry in the longitudinal gallery and its branches.
  const rail = a.part('block', 'Main oil gallery', 'cast',
    'Distributes filtered oil to seven main bearings and both cylinder heads.', [0, 0, 0], {
      parent: block, dimensions: 'Ø10 mm passage used in this model',
      status: 'Documented route · estimated drill sizes', relation: 'Crankcase, oil filter return and bearing oil feeds.',
    })
  a.ring(rail, 'cast', 9, 5, 561, [0, 135, 0], 'z', 24, 0)
  for (let i = 0; i < 7; i++) {
    a.ring(rail, 'cast', 6, 2.25, 86, [0, 88, capSeat(i)], 'y', 18, 0)
  }
  for (const z of [-284, 284]) {
    const plug = a.part('block', 'Oil gallery plug', 'dark',
      'Closes the drilled end of the crankcase feed gallery.', [0, 0, Math.sign(z) * 25],
      { parent: rail, detail: true })
    a.cyl(plug, 'steel', 7, 6, [0, 135, z], 'z', 6)
    a.ring(plug, 'copper', 7.2, 4.8, 1, [0, 135, z - Math.sign(z) * 3.4], 'z', 18)
  }
}

function buildSkirt(a: Assembly, block: Object3D) {
  const profile: P[] = [[117, -75], [129, -75], [139, -62], [141, -42], [145, -16],
    [159, 20], [161, 52], [149, 80], [136, 105], [127, 115], [118, 110],
    [131, 79], [147, 50], [148, 22], [135, -10], [129, -40], [128, -58], [117, -66]]
  for (const sign of [-1, 1]) {
    const mirror = (outline: P[]) => outline.map(([x, y]): P => [sign * x, y])
    a.mesh(block, section(mirror(profile), [], 558, 1.8), 'cast', [0, 0, -279])
    a.box(block, 'cast', [18, 13, 565], [sign * 128, -63, 0], 4)
    a.box(block, 'cast', [15, 13, 562], [sign * 156, 39, 0], 4)
    for (let i = 0; i < 7; i++) {
      const rib: P[] = [[137, 7], [156, 26], [165, 50], [152, 79], [133, 102],
        [131, 96], [148, 55], [147, 28], [134, 9]]
      a.mesh(block, section(mirror(rib), [], 8, 1.8), 'cast', [0, 0, capSeat(i) - 4])
      const sideBoss = a.group(block, [sign * 154, 44, capSeat(i)])
      a.ring(sideBoss, 'cast', 10.3, 4.8, 9, [sign * 5, 0, 0], 'x', 22, 1.2)
    }
  }

  const end: P[] = [[-131, -75], [-151, -53], [-159, -16], [-156, 45], [-137, 83], [-117, 111],
    [-65, 147], [-16, 117], [16, 117], [65, 147], [117, 111], [137, 83], [156, 45],
    [159, -16], [151, -53], [131, -75], [86, -75], [80, -60], [-80, -60], [-86, -75]]
  const mountingHoles = [-1, 1].flatMap(s => [
    ellipse(s * 129, -57, 4.9, 4.9, 16), ellipse(s * 142, 25, 4.9, 4.9, 16),
    ellipse(s * 108, 103, 4.9, 4.9, 16), ellipse(s * 61, 126, 4.9, 4.9, 16),
  ])
  const crankPass = ellipse(0, 0, 45, 45, 64)
  const pockets = [-1, 1].map(s => [[s * 33, 92], [s * 55, 116], [s * 112, 93],
    [s * 129, 66], [s * 105, 61], [s * 56, 66]] as P[])
  for (const sign of [-1, 1]) {
    const face = section(end, [crankPass, ...mountingHoles, ...pockets], 6, 0.8)
    a.mesh(block, face, 'machined', [0, 0, sign * (blockFace - 3) - 3]).name =
      sign > 0 ? 'Front timing housing mounting face' : 'Rear transmission flange'
  }

  const seal = a.part('block', 'Rear main seal carrier', 'aluminum',
    'Locates the oil seal at the drive flange of the crankshaft.', [0, -20, -65], {
      dimensions: 'Ø94 mm carrier, estimated',
      relation: 'Rear flange and crankshaft output flange',
    })
  a.ring(seal, 'machined', 47, 38.5, 7, [0, 0, -292], 'z', 48, 1)
  a.mesh(seal, section(ellipse(0, 0, 38.4, 38.4, 80), [ellipse(0, 0, 27.05, 27.05, 80)], 1.2, 0),
    'rubber', [0, 0, -293.6])
  for (let i = 0; i < 6; i++) {
    const t = i * TAU / 6
    a.bolt(seal, [44 * Math.cos(t), 44 * Math.sin(t), -296.5], 4.0, 'z', -1)
  }
}

function halfAnnulus(outer: number, inner: number, top: boolean, inset = 0): P[] {
  const start = top ? 0 : Math.PI
  const arc = (r: number) => Array.from({ length: 97 }, (_, i): P => {
    const theta = start + inset + (Math.PI - 2 * inset) * i / 96
    return [r * Math.cos(theta), r * Math.sin(theta)]
  })
  return [...arc(outer), ...arc(inner).reverse()]
}

function capContour(top: boolean): P[] {
  const semicircle = Array.from({ length: 97 }, (_, i): P => {
    const theta = (top ? 1 : -1) * (1 - i / 96) * Math.PI
    return [housingR * Math.cos(theta), housingR * Math.sin(theta)]
  })
  const shoulders: P[] = top
    ? [[-116, -47], [-121, -22], [-120, 18], [-108, 31], [-81, 39], [-56, 44], [-30, 58],
      [30, 58], [56, 44], [81, 39], [108, 31], [120, 18], [121, -22], [116, -47], [98, -46],
      [67, -42], [59, -9], [57, 0]]
    : [[-58, 0], [-60, -28], [-65, -36], [-87, -47], [-91, -55], [-86, -65],
      [-73, -67], [-57, -59], [-42, -64], [-17, -70], [17, -70], [42, -64], [57, -59],
      [73, -67], [86, -65], [91, -55], [87, -47], [65, -36], [60, -28], [58, 0]]
  return [...shoulders, ...semicircle.reverse(), ...(top ? [[-57, 0], [-59, -9], [-67, -42], [-98, -46]] as P[] : [])]
}

function buildMainBearings(a: Assembly, block: Object3D) {
  const saddleGeo = section(capContour(true), [], mainWidth)
  const capWindows = [
    [[-33, -43], [-20, -48], [-5, -51], [-4, -61], [-20, -59], [-33, -54]],
    [[33, -43], [20, -48], [5, -51], [4, -61], [20, -59], [33, -54]],
  ] as P[][]
  const capGeo = section(capContour(false), capWindows, mainWidth)
  for (let i = 0; i < 7; i++) {
    const z = capSeat(i)
    const rear = i === 6
    const saddle = a.mesh(block, saddleGeo, 'cast', [0, 0, z - mainWidth / 2])
    saddle.name = `Upper saddle ${i + 1}`
    const cap = a.part('block', `Main bearing cap ${i + 1}`, 'iron',
      'Supports the crankshaft from below and transfers its loads into the crankcase through four bolts.',
      [0, -100 - 9 * i, 0], {
        relation: 'Upper main saddle and crankshaft main journal',
        dimensions: 'Four-bolt splayed cap · width estimated at 22.6 mm',
        status: 'Documented arrangement · estimated casting profile',
      })
    a.mesh(cap, capGeo, 'iron', [0, 0, z - mainWidth / 2])
    for (const sign of [-1, 1]) {
      a.bolt(cap, [sign * 49, -64, z], 7.1, 'y', -1)
      const angled = a.group(cap, [sign * 78, -60.3, z], [0, 0, sign * 29 * RAD])
      a.bolt(angled, [0, 0, 0], 7.0, 'y', -1)
    }
    for (const top of [true, false]) {
      const shell = a.part('block', `Main bearing ${top ? 'upper' : 'lower'} shell ${i + 1}`,
        'brushed', 'Provides the replaceable bearing surface for the main journal.',
        [0, top ? 31 : -28, 0], {
          parent: top ? block : cap, dimensions: 'Ø75 mm nominal × 22.6 mm width',
          status: 'Verified nominal dimensions · estimated shell wall and tang',
          relation: rear ? 'Rear thrust location and crankshaft main journal' : 'Main bearing saddle and crankshaft',
        })
      const arc = halfAnnulus(housingR, shellID, top, 0.007)
      a.mesh(shell, section(arc, [], mainWidth), 'brushed', [0, 0, z - mainWidth / 2])
      if (rear) {
        const flange = section(halfAnnulus(43.5, shellID, top, 0.009), [], 1.3)
        // Thrust cheeks lie just outside the supported strip on this rear journal.
        for (const offset of [-12.6, 11.3]) a.mesh(shell, flange, 'brushed', [0, 0, z + offset])
      }
      const tabX = top ? -housingR + 0.35 : housingR - 0.35
      a.box(shell, 'brushed', [3, 2, 4], [tabX, top ? 1.1 : -1.1, z + 8], 0.5)
    }
  }
}

function buildMounts(a: Assembly) {
  for (const sign of [-1, 1]) {
    const bracket = a.part('block', `${sign < 0 ? 'Right' : 'Left'} engine mount arm`, 'cast',
      'Transfers engine loads into the elastomer mount and vehicle subframe.', [sign * 135, -50, -10], {
        status: 'Estimated cast contour and mounting location',
        relation: 'Crankcase flank to rubber engine mount',
      })
    const outline: P[] = [[147, 64], [170, 63], [189, 42], [201, 21], [225, 5], [224, -12],
      [201, -20], [184, -11], [165, -10], [144, 0], [140, 25]]
    const lightening: P[] = [[167, 42], [180, 32], [189, 14], [192, 3], [183, 1], [174, 14], [160, 27]]
    const mirrored = (p: P[]) => p.map(([x, y]): P => [sign * x, y])
    a.mesh(bracket, section(mirrored(outline), [mirrored(lightening)], 18, 2), 'cast', [0, 0, 75])
    for (const z of [65, 104]) {
      const gusset: P[] = [[154, 45], [167, 46], [216, 1], [206, -7], [158, 12], [151, 16]]
      a.mesh(bracket, section(mirrored(gusset), [], 6, 1.6), 'cast', [0, 0, z])
    }
    a.box(bracket, 'machined', [39, 7, 58], [sign * 207, -15, 88], 3.5)
    const rubber = a.part('block', 'Rubber engine mount', 'rubber',
      'Isolates combustion and torque-reaction vibration from the chassis.',
      [sign * 9, -59, 0], { parent: bracket, relation: 'Mount arm and vehicle subframe' })
    a.cyl(rubber, 'dark', 23, 3.3, [sign * 209, -20.5, 88], 'y', 24)
    a.cyl(rubber, 'rubber', 25, 23, [sign * 209, -34, 88], 'y', 32, 22)
    a.cyl(rubber, 'dark', 26, 3.4, [sign * 209, -46, 88], 'y', 24)
    for (const y of [18, 43]) {
      for (const z of [68, 105]) {
        a.ring(bracket, 'cast', 9.3, 4.9, 7, [sign * 159, y, z], 'x', 20, 0.9)
        a.bolt(bracket, [sign * 163, y, z], 6.0, 'x', sign)
      }
    }
  }
}

function buildPan(a: Assembly) {
  const jointProfile = roundedRect(132, 301, 21, upperPanZ)
  const jointHole = roundedRect(118, 285, 19, upperPanZ)
  const seal = a.part('sump', 'Crankcase to upper pan gasket', 'gasket',
    'Seals the cast oil-catching assembly against the underside of the crankcase.',
    [0, -107, 0], { status: 'Estimated gasket thickness and cut outline' })
  const boltStations: P[] = []
  for (const sign of [-1, 1]) {
    for (let i = -5; i <= 5; i++) boltStations.push([sign * 124, 46 * i])
    for (const x of [-81, -26, 26, 81]) boltStations.push([x, sign * 292 + upperPanZ])
  }
  a.mesh(seal, horizontal(jointProfile, [jointHole, ...boltStations.map(([x, z]) =>
    ellipse(x, z, 4.1, 4.1, 12))], panJoint, 1.7), 'gasket')

  const upper = a.part('sump', 'Cast upper oil pan', 'cast',
    'Catches drainage from the crankcase and supports the rear transmission mounting flange.',
    [0, -185, 0], {
      dimensions: 'Estimated 264 × 602 mm flange',
      status: 'Documented two-piece construction · estimated contours',
      relation: 'Crankcase, windage tray and lower oil sump',
    })
  a.mesh(upper, horizontal(jointProfile, [jointHole, ...boltStations.map(([x, z]) =>
    ellipse(x, z, 4.2, 4.2, 12))], panJoint - 1.7, 7), 'machined')
  const panFloorY = -116
  const shallowFloor = roundedRect(115, 297, 20, upperPanZ)
  const wellOuter = roundedRect(111.5, 142, 21, 168)
  const wellClearance = roundedRect(101, 132, 19, 168)
  a.mesh(upper, loft([
    ringLevel(116, 297, 20, panFloorY, upperPanZ), ringLevel(124, 285, 20, -102, upperPanZ),
    ringLevel(128, 298, 21, -89, upperPanZ), ringLevel(132, 301, 21, -87, upperPanZ),
    ringLevel(119, 288, 19, -87, upperPanZ), ringLevel(109, 293, 18, panFloorY + 3, upperPanZ),
  ]), 'cast')
  a.mesh(upper, horizontal(shallowFloor, [wellClearance], panFloorY + 3, 3.0), 'cast')
  a.mesh(upper, horizontal(wellOuter, [wellClearance], panFloorY - 1, 5.8, 0.35), 'machined')
  const transmission: P[] = [[-124, -84], [124, -84], [112, -118], [65, -143],
    [15, -151], [-15, -151], [-65, -143], [-112, -118]]
  for (const side of [-1, 1]) {
    for (const z of [-238, -198, -158, -118, -78, -38, 2, 42, 82, 122, 162, 202, 242]) {
      const rib: P[] = [[116, -112], [127, -104], [132, -89], [132, -84], [121, -84], [115, -103]]
      a.mesh(upper, section(rib.map(([x, y]): P => [side * x, y]), [], 4, 0.7), 'cast', [0, 0, z])
    }
  }
  a.mesh(upper, section(transmission,
    [-1, 1].flatMap(s => [ellipse(s * 107, -106, 5.4, 5.4, 18), ellipse(s * 54, -130, 5.4, 5.4, 18)]),
    11, 1.6), 'cast', [0, 0, -284])
  for (const [x, z] of boltStations) a.bolt(upper, [x, -87, z], 5.2, 'y', -1)

  const tray = a.part('sump', 'Windage tray and oil catch grid', 'brushed',
    'Strips oil shed by the crankshaft and limits aeration before it reaches the pickup.',
    [0, -155, -70], { relation: 'Between crankcase and shallow oil pan' })
  for (const side of [-1, 1]) {
    a.box(tray, 'brushed', [11, 3.1, 471], [side * 88, -93.8, -30], 0.8)
    for (const z of [-229, -138, -47, 44, 135, 209]) {
      const louver: P[] = [[-25, -100.5], [22, -95], [26, -92.4], [23, -91],
        [-23, -96.8], [-27, -98.9]]
      a.mesh(tray, section(louver, [], 166, 0.4), 'brushed', [-83, 0, z], [0, -Math.PI / 2, 0])
      a.bolt(tray, [side * 87, -91.8, z], 3.7, 'y')
    }
  }

  const lowerGasket = a.part('sump', 'Lower sump gasket', 'gasket',
    'Closes the joint between the deep steel sump and the alloy catch pan.',
    [0, -168, 24], { relation: 'Upper oil pan and lower oil sump' })
  a.mesh(lowerGasket, horizontal(wellOuter, [wellClearance], -122.5, 1.4), 'gasket')

  const bowl = a.part('sump', 'Lower deep oil sump', 'dark',
    'Stores the oil supply below the pickup and attenuates pump noise.',
    [0, -247, 56], {
      dimensions: 'Est. 223 × 284 × 76 mm',
      status: 'Documented sandwich steel construction · estimated stampings',
      relation: 'Lower pan gasket, level sensor and pressure pump pickup',
    })
  a.mesh(bowl, loft([
    ringLevel(84, 105, 23, -196, 155), ringLevel(90, 114, 24, -193, 155),
    ringLevel(96, 123, 22, -181, 161), ringLevel(102, 137, 22, -153, 168),
    ringLevel(104, 139, 21, -134, 168), ringLevel(111.5, 142, 21, -128, 168),
    ringLevel(111.5, 142, 21, -124, 168), ringLevel(101, 132, 19, -124, 168),
    ringLevel(99, 133, 21, -139, 168), ringLevel(95, 132, 21, -154, 168),
    ringLevel(89, 116, 21, -180, 161), ringLevel(86, 107, 21, -191, 155),
  ]), 'dark')
  a.mesh(bowl, horizontal(roundedRect(86, 107, 21, 155), [], -191, 5), 'dark')

  for (const x of [-59, -28, 3, 34, 65]) {
    a.box(bowl, 'dark', [13, 4.8, 167], [x, -196.7, 147], 2.3)
  }
  for (const sign of [-1, 1]) {
    for (const z of [59, 97, 135, 173, 211, 249])
      a.bolt(bowl, [sign * 106, -129, z], 4.6, 'y', -1)
  }
  const drain = a.part('sump', 'Oil drain plug', 'steel', 'Drains the deep sump during service.',
    [33, -51, 0], { parent: bowl, detail: true })
  a.ring(drain, 'copper', 8.5, 5.6, 1.3, [76, -195, 115], 'y', 20)
  a.cyl(drain, 'steel', 7.8, 5.5, [76, -198.3, 115], 'y', 6, 7.8)

  const oil = a.part('sump', 'Sump oil volume', 'oil',
    'Shows the approximate static oil reserve around the pump pickup.',
    [0, -3, 0], { parent: bowl, status: 'Illustrative static level', dimensions: 'Volume shown schematically' })
  const level = roundedRect(92, 104, 23, 148)
  const bottom = roundedRect(84, 95, 21, 147)
  a.mesh(oil, loft([
    bottom.map(([x, z]): V => [x, -190.5, z]),
    level.map(([x, z]): V => [x, -169, z]),
  ]), 'oil')
  a.mesh(oil, horizontal(level, [], -169, 1), 'oil')

  const sender = a.part('sump', 'Oil level sender', 'black',
    'Reports low oil level from the deep part of the sump.', [40, -65, 28], {
      parent: bowl, status: 'Documented fitment · estimated sensor size', relation: 'Sump and vehicle harness',
    })
  a.box(sender, 'machined', [41, 6, 33], [-47, -199, 103], 3)
  a.cyl(sender, 'plastic', 10.5, 9, [-48, -205.5, 104], 'y', 24, 9)
  for (const x of [-62, -34]) a.bolt(sender, [x, -202, 103], 4.0, 'y', -1)
  a.tube(sender, 'rubber', [[-49, -207, 107], [-71, -205, 117], [-103, -187, 132],
    [-126, -164, 144], [-137, -146, 168]], 3.2, 16, 9)
  a.box(sender, 'plastic', [15, 11, 22], [-137, -145, 173], 1.5)
}

function sprocketOutline(teeth: number, pitchRadius: number): P[] {
  const offsets = [-0.50, -0.27, -0.15, 0.15, 0.27]
  const radii = [-1.7, -0.7, 1.45, 1.45, -0.7]
  return Array.from({ length: teeth }, (_, i) => offsets.map((offset, j): P => {
    const theta = (i + offset) * TAU / teeth
    return [(pitchRadius + radii[j]) * Math.cos(theta), (pitchRadius + radii[j]) * Math.sin(theta)]
  })).flat()
}

function chainPlate(pitch: number) {
  const outline: P[] = roundedRect(pitch / 2 + 2.5, 2.65, 2.25)
  return section(outline, [
    ellipse(-pitch / 2, 0, 1.05, 1.05, 10),
    ellipse(pitch / 2, 0, 1.05, 1.05, 10),
  ], 0.75, 0.12)
}

function buildOilPump(a: Assembly) {
  const pitch = 8
  const gearTeeth = 18
  const links = 56
  const pitchR = gearTeeth * pitch / TAU
  const span = (links - gearTeeth) * pitch / 2
  const clocking = 4.5 * RAD
  const pumpX = span * Math.sin(clocking)
  const pumpY = -span * Math.cos(clocking)
  const driveZ = 292
  const pump = a.part('sump', 'Tandem oil pump housing', 'cast',
    'The pressure section draws from the deep sump. The scavenging section returns oil from the shallow pan.',
    [31, -189, 44], {
      status: 'Documented tandem internal gear pump · estimated casing',
      relation: 'Crankshaft drive, sump pickup and oil filter feed',
    })
  pump.position.set(pumpX, pumpY, 0)
  const housing: P[] = [[-27, -23], [-17, -31], [16, -31], [25, -23], [29, -8], [28, 23],
    [16, 28], [-15, 28], [-27, 23], [-29, 3]]
  const gearPocket = ellipse(2, 0, 19.2, 19.2, 64)
  const caseBolts: P[] = [[-21, -21], [20, -22], [-21, 20], [21, 20]]
  const caseBoltHoles = caseBolts.map(([x, y]) => ellipse(x, y, 3.1, 3.1, 12))
  for (const z of [248, 263]) {
    a.mesh(pump, section(housing, [gearPocket, ...caseBoltHoles], 13.5, 1.0), 'cast', [0, 0, z])
  }
  for (const z of [245, 261.5, 277.5]) {
    a.mesh(pump, section(housing, [ellipse(0, 0, 5.45, 5.45, 24), ...caseBoltHoles], 2.4, 0.45),
      'machined', [0, 0, z])
  }
  for (const [x, y] of caseBolts) a.bolt(pump, [x, y, 280], 4.1, 'z')
  a.cyl(pump, 'steel', 5.4, 59, [0, 0, 270], 'z', 24)
  for (const x of [-24, 24]) {
    a.box(pump, 'cast', [17, 58, 12], [x, 35, 252], 3)
    a.bolt(pump, [x, 59, 252], 5.5, 'y')
  }

  const profile = (radius: number, teeth: number, amplitude: number) =>
    Array.from({ length: teeth * 16 }, (_, i): P => {
      const theta = i * TAU / (teeth * 16)
      const r = radius + amplitude * Math.cos(teeth * theta)
      return [r * Math.cos(theta), r * Math.sin(theta)]
    })
  const innerOutline = profile(11.4, 6, 1.9)
  const outerOutline = rotorSweep(innerOutline)
  const innerProfile = section(innerOutline, [ellipse(0, 0, 5.4, 5.4, 24)], 10, 0)
  const outerProfile = section(ellipse(0, 0, 18.85, 18.85, 128), [outerOutline], 10, 0)
  for (const [z, type] of [[250, 'scavenge'], [265, 'pressure']] as const) {
    const inner = a.part('sump', `Oil pump ${type} inner rotor`, 'machined',
      'The inner gear is driven by the pump shaft.', [0, 0, 37], { parent: pump })
    const outer = a.part('sump', `Oil pump ${type} outer rotor`, 'steel',
      'The eccentric outer rotor forms the chambers of the internal gear pump.',
      [0, 0, 68], { parent: pump, status: 'Illustrative gear envelope and ratio' })
    a.mesh(inner, innerProfile, 'machined', [0, 0, z])
    outer.position.x = 2
    a.mesh(outer, outerProfile, 'steel', [0, 0, z])
    a.drive(state => {
      inner.rotation.z = -state.angle * RAD
      outer.rotation.z = -state.angle * RAD * 6 / 7
    })
  }

  const pickup = a.part('sump', 'Pressure pump pickup and screen', 'brushed',
    'The strainer intercepts debris at the pressure pump inlet.', [0, -50, -60], {
      parent: pump, status: 'Documented location and function · estimated contours',
    })
  a.tube(pickup, 'steel', [[0, -12, 263], [-8, -20, 239], [-13, -26, 210],
    [-13, -34, 187]], 8.3, 18, 14)
  a.cyl(pickup, 'brushed', 21, 7, [-13, -32.5, 187], 'y', 32, 13)
  a.ring(pickup, 'machined', 21.5, 18.6, 2.6, [-13, -36.5, 187], 'y', 32)
  for (let i = -4; i <= 4; i++) {
    const chord = Math.sqrt(18.4 ** 2 - (4 * i) ** 2) * 2
    a.cyl(pickup, 'dark', 0.62, chord, [-13 + 4 * i, -36.9, 187], 'z', 6)
    a.cyl(pickup, 'dark', 0.57, chord, [-13, -37.15, 187 + 4 * i], 'x', 6)
  }

  const scavenge = a.part('sump', 'Rear pan scavenge tube', 'brushed',
    'Returns oil from the shallow pan to the deep reservoir.', [0, -30, -60], { parent: pump })
  a.tube(scavenge, 'steel', [[-12, 1, 245], [-26, 17, 220], [-39, 51, 133],
    [-41, 51, -72], [-41, 47, -171], [-41, 41, -203]], 5.7, 30, 10)
  a.ring(scavenge, 'machined', 12, 5.3, 4, [-41, 42, -204], 'y', 20, 0.6)

  const sprocket = (name: string, x: number, y: number, holeR: number, z: number) => {
    const part = a.part('sump', name, 'steel', 'Transfers rotation through the oil pump roller chain.',
      [0, -119, 62], {
        status: 'Documented chain drive · estimated sprocket and teeth',
        dimensions: '18 teeth · estimated 8 mm pitch',
      })
    part.position.set(x, y, z)
    const bolt = holeR > 8 ? [] : [ellipse(15.7, 0, 2.4, 2.4, 12), ellipse(-15.7, 0, 2.4, 2.4, 12)]
    a.mesh(part, section(sprocketOutline(gearTeeth, pitchR), [ellipse(0, 0, holeR, holeR, 42), ...bolt],
      6.2, 0.2), 'steel', [0, 0, -3.1])
    a.ring(part, 'machined', Math.min(21, holeR + 7), holeR, 7.9, [0, 0, 0], 'z', 40, 0.15)
    a.drive(state => { part.rotation.z = clocking + Math.PI / gearTeeth - state.angle * RAD })
  }
  sprocket('Oil drive crankshaft sprocket', 0, 0, 20.04, driveZ)
  sprocket('Oil pump driven sprocket', pumpX, pumpY, 5.4, driveZ)

  const chain = a.part('sump', 'Oil pump roller chain', 'dark',
    'Transfers drive torque from the crankshaft sprocket to the oil pump sprocket.', [0, -127, 98], {
      dimensions: '56 links · estimated 8 mm pitch', status: 'Documented drive type · estimated sizes',
    })
  const plate = chainPlate(pitch)
  const length = links * pitch
  const arcLength = Math.PI * pitchR
  const at = (distance: number): P => {
    const s = ((distance % length) + length) % length
    let x: number
    let y: number
    if (s < span) {
      x = pitchR
      y = -s
    } else if (s < span + arcLength) {
      const theta = (s - span) / pitchR
      x = pitchR * Math.cos(theta)
      y = -span - pitchR * Math.sin(theta)
    } else if (s < 2 * span + arcLength) {
      x = -pitchR
      y = s - 2 * span - arcLength
    } else {
      const theta = (s - 2 * span - arcLength) / pitchR
      x = -pitchR * Math.cos(theta)
      y = pitchR * Math.sin(theta)
    }
    return [x * Math.cos(clocking) - y * Math.sin(clocking), x * Math.sin(clocking) + y * Math.cos(clocking)]
  }
  for (let i = 0; i < links; i++) {
    const link = a.part('sump', `Oil pump chain link ${i + 1}`, 'steel',
      'A roller, pin and pair of plates carry load to adjoining joints.',
      [0, 0, 0], { parent: chain, detail: true })
    for (const sign of [-1, 1]) {
      a.mesh(link, plate, i % 2 ? 'steel' : 'dark', [0, 0, (i % 2 ? 4.2 : 3.4) * sign - 0.375])
    }
    a.cyl(link, 'polished', 1.8, 6.4, [-pitch / 2, 0, 0], 'z', 9)
    a.cyl(link, 'steel', 1.03, 10.1, [-pitch / 2, 0, 0], 'z', 8)
    a.drive(state => {
      const travel = pitch * (i + gearTeeth * (state.totalAngle % (360 * links / gearTeeth)) / 360)
      const [x, y] = at(travel)
      const [nextX, nextY] = at(travel + pitch)
      link.position.set((x + nextX) / 2, (y + nextY) / 2, driveZ)
      link.rotation.z = Math.atan2(nextY - y, nextX - x)
      link.scale.x = Math.hypot(nextX - x, nextY - y) / pitch
    })
  }
}

// Sample the swept radial envelope of the assumed inner rotor in the outer rotor's frame.
function rotorSweep(inner: P[]): P[] {
  const teeth = 7
  const raysPerTooth = 32
  const radii = new Float64Array(raysPerTooth)
  for (let step = 0; step < 180; step++) {
    const crank = -TAU * step / (6 * 180)
    const beta = -6 * crank / 7
    const relative = crank + beta
    const outline = inner.map(([x, y]): P => [
      x * Math.cos(relative) - y * Math.sin(relative) - 2 * Math.cos(beta),
      x * Math.sin(relative) + y * Math.cos(relative) - 2 * Math.sin(beta),
    ])
    for (let j = 0; j < teeth; j++) {
      for (let ray = 0; ray < raysPerTooth; ray++) {
        const theta = (j + ray / raysPerTooth) * TAU / teeth
        const tx = Math.cos(theta)
        const ty = Math.sin(theta)
        for (let i = 0; i < outline.length; i++) {
          const [ax, ay] = outline[i]
          const [bx, by] = outline[(i + 1) % outline.length]
          const da = tx * ay - ty * ax
          const db = tx * by - ty * bx
          if (da * db >= 0) continue
          const t = da / (da - db)
          const radius = tx * (ax + t * (bx - ax)) + ty * (ay + t * (by - ay))
          radii[ray] = Math.max(radii[ray], radius)
        }
      }
    }
  }
  return Array.from({ length: raysPerTooth * teeth }, (_, i) => {
    const theta = i * TAU / (raysPerTooth * teeth)
    const radius = radii[i % raysPerTooth] + 0.13
    return [radius * Math.cos(theta), radius * Math.sin(theta)]
  })
}

function buildRemoteFilter(a: Assembly) {
  const base: V = [300, 10, 144]
  const filter = a.part('accessories', 'Remote oil filter and thermostat housing', 'cast',
    'Contains a replaceable cartridge, a drain-back check valve and the thermostat for the oil cooler.',
    [84, 18, 9], {
      status: 'Documented remote housing · estimated geometry and display mounting location',
      dimensions: '1 L oil capacity per BMW course manual · housing Ø75 mm estimated',
      relation: 'Pressure pump discharge, oil cooler and main oil gallery',
    })
  filter.position.fromArray(base)

  a.box(filter, 'cast', [71, 31, 65], [0, 0, 0], 10)
  a.ring(filter, 'cast', 37.5, 33.9, 118, [0, 74, 0], 'y', 52, 1.1)
  a.ring(filter, 'machined', 39, 34, 6, [0, 128, 0], 'y', 52, 0.85)
  a.torus(filter, 'brushed', 37.5, 1.25, [0, 29, 0], 'y', 48)
  for (let i = 0; i < 10; i++) {
    const t = i * TAU / 10
    a.box(filter, 'cast', [7, 18, 3.6], [36.5 * Math.cos(t), 21, 36.5 * Math.sin(t)], 1.3, [0, -t, 0])
  }
  const cap = a.part('accessories', 'Oil filter service cap', 'machined',
    'Closes the filter chamber and supports the cartridge spring.',
    [0, 81, 0], { parent: filter })
  a.cyl(cap, 'machined', 38.6, 5.2, [0, 134, 0], 'y', 52, 37.2)
  a.cyl(cap, 'cast', 37.2, 5.2, [0, 138, 0], 'y', 52, 33.8)
  a.torus(cap, 'rubber', 34.4, 1.22, [0, 131.1, 0], 'y', 48)
  a.cyl(cap, 'machined', 14, 8, [0, 144, 0], 'y', 6, 12.6)
  const cartridge = a.part('accessories', 'Pleated oil filter cartridge', 'gasket',
    'Filters debris from the pressure pump discharge through folded filter media.',
    [0, 60, 0], { parent: filter, dimensions: 'Ø58 × 100 mm estimated' })
  const pleats = Array.from({ length: 128 }, (_, i): P => {
    const theta = i * TAU / 128
    const radius = i % 2 ? 24 : 29
    return [radius * Math.cos(theta), radius * Math.sin(theta)]
  })
  a.mesh(cartridge, horizontal(pleats, [ellipse(0, 0, 22, 22, 48)], 121, 99), 'gasket')
  for (const y of [22, 121]) a.ring(cartridge, 'brushed', 29.9, 16.1, 2.4, [0, y, 0], 'y', 44, 0.28)
  a.ring(cartridge, 'machined', 12, 9.1, 105, [0, 73.5, 0], 'y', 24, 0.35)

  const thermostat = a.part('accessories', 'Oil cooler thermostat', 'brass',
    'Diverts filtered oil through the cooler when the wax element extends at operating temperature.',
    [68, 0, 0], { parent: filter, status: 'Documented function · simplified internal valve geometry' })
  a.ring(filter, 'cast', 14, 8, 38, [19, -4, -11], 'x', 30, 0.8)
  a.cyl(thermostat, 'brass', 7.6, 32, [21, -4, -11], 'x', 24)
  a.cyl(thermostat, 'machined', 13.5, 6, [39.5, -4, -11], 'x', 6)
  a.ring(thermostat, 'copper', 12.8, 8.4, 1.0, [37.4, -4, -11], 'x', 24)

  const filterMount = a.part('accessories', 'Oil filter support bracket', 'dark',
    'Represents the vehicle-side bracket locating the remote filter canister.',
    [69, -24, 4], { parent: filter, status: 'Illustrative engine display support' })
  a.mesh(filterMount, horizontal(roundedRect(33, 34, 6), [
    ellipse(-25, -18, 5, 5, 16), ellipse(-25, 18, 5, 5, 16),
  ], -17, 4, 0.4), 'dark')
  a.box(filterMount, 'dark', [7, 50, 67], [31, 4, 0], 1.6)
  for (const z of [-20, 20]) a.bolt(filterMount, [35, 19, z], 5.4, 'x')

  const hoseEnds: V[][] = [
    [[11, 3, 27], [16, 1, 60], [-2, -11, 108], [-43, -31, 128], [-122, -44, 130]],
    [[-14, -7, 29], [-21, -10, 57], [-44, -25, 79], [-70, -38, 97], [-142, -49, 99]],
  ]
  const lines = a.part('accessories', 'Remote filter feed and return lines', 'rubber',
    'Carry pressurized oil between the remote housing and crankcase unions.',
    [44, -27, 18], { status: 'Documented routing function · estimated hose paths' })
  lines.position.fromArray(base)
  for (const route of hoseEnds) {
    a.tube(lines, 'rubber', route, 6, 32, 14)
    const [start, end] = [route[0], route[route.length - 1]]
    a.cyl(lines, 'machined', 8, 16, start, 'z', 24)
    a.cyl(lines, 'brushed', 9.4, 8, [start[0], start[1], start[2] - 4], 'z', 6)
    a.cyl(lines, 'brushed', 8, 16, end, 'x', 20)
  }
}

export function buildBlock(a: Assembly) {
  const block = a.part('block', 'Alusil crankcase', 'cast',
    'The closed-deck crankcase locates the cylinders, main bearings and oil and coolant circuits.',
    [0, 0, 0], {
      dimensions: 'Ø84 mm × 91 mm pitch · 17 mm bank stagger',
      status: 'Verified bore, pitch and stagger · estimated cast contours',
      relation: 'Carries both cylinder heads, crankshaft, bearing caps and oil pan',
    })
  buildBanks(a, block)
  buildSkirt(a, block)
  buildMainBearings(a, block)
  buildMounts(a)
  buildPan(a)
  buildOilPump(a)
  buildRemoteFilter(a)
}
