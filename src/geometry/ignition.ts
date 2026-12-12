import { BufferGeometry, CatmullRomCurve3, Float32BufferAttribute, LatheGeometry, TubeGeometry, Vector2, Vector3 } from 'three'
import type { Object3D } from 'three'
import type { Assembly, Mat, V } from '../assembly'
import { D, RAD, cylZ, side, tdc } from '../spec'
import { plugTerminal } from './heads'

const TAU = Math.PI * 2
const capY = D.cam * Math.cos(D.bank * RAD)
const capX = D.cam * Math.sin(D.bank * RAD)
const capZ = 341
const terminalOrder = [[2, 4, 6, 0, 3, 1, 5], [11, 7, 9, 0, 12, 10, 8]]
const terminalSpacing = 10

function bankToWorld(point: V, bank: number): V {
  return new Vector3(...point).applyAxisAngle(new Vector3(0, 0, 1), -bank * D.bank * RAD).toArray()
}

function cable(a: Assembly, parent: Object3D, material: Mat, route: V[], radius: number, segments = 26, sides = 12) {
  const curve = new CatmullRomCurve3(route.map(point => new Vector3(...point)), false, 'centripetal')
  return a.mesh(parent, new TubeGeometry(curve, segments, radius, sides, false), material)
}

function collar(a: Assembly, parent: Object3D, material: Mat, outer: number, inner: number,
    length: number, at: V, tangent: V, bevel = 0.25) {
  const mesh = a.ring(parent, material, outer, inner, length, at, 'y', 20, bevel)
  mesh.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), new Vector3(...tangent).normalize())
  return mesh
}

function terminal(bank: number, i: number): V {
  return [bank * (capX + 55), capY + (3 - i) * terminalSpacing, capZ + 29]
}

function buildDistributor(a: Assembly, bank: number) {
  const bankLabel = bank < 0 ? '1–6' : '7–12'
  const assembly = a.part('ignition', `Camshaft distributor · bank ${bankLabel}`, 'plastic',
    'Routes the ignition coil output to each cylinder in the bank.', [bank * 54, 4, 65], {
      bank, relation: 'Upper timing cover, camshaft, ignition coil and high-voltage leads',
      status: 'Documented location and cable order · estimated contours',
    })
  assembly.position.set(bank * capX, capY, capZ)
  a.ring(assembly, 'machined', 44.4, 37, 5.5, [0, 0, 1], 'z', 50, 0.5)
  a.ring(assembly, 'gasket', 41.4, 37, 1.55, [0, 0, 3.7], 'z', 45)
  const cap = a.part('ignition', `Distributor cap · bank ${bankLabel}`, 'plastic',
    'Insulated cover containing six fixed contacts and the coil terminal.', [0, 0, 39], { parent: assembly })
  const profile = [[38, 4], [42, 4], [43, 6], [43.8, 10], [43.5, 18], [42, 29],
    [40.4, 34], [36.5, 38], [32, 40], [0, 40], [0, 36.5], [33, 36.5],
    [37.6, 33], [39.3, 23], [39.8, 10], [38, 4]].map(([r, z]) => new Vector2(r, z))
  a.mesh(cap, new LatheGeometry(profile, 56).rotateX(Math.PI / 2), 'plastic')
  a.box(cap, 'plastic', [25, 69, 18], [bank * 28, 0, 27.5], 5.3)
  a.box(cap, 'gasket', [4, 63, 1.4], [bank * 29, 0, 36.3], 0.5)
  for (const angle of [72, 204, 297]) {
    const phi = (bank < 0 ? angle : 180 - angle) * RAD
    const x = 43 * Math.cos(phi)
    const y = 43 * Math.sin(phi)
    a.ring(cap, 'plastic', 7.6, 2.8, 9.8, [x, y, 7], 'z', 18, 0.85)
    a.bolt(cap, [x, y, 12.0], 4.2, 'z')
  }
  const order = terminalOrder[bank < 0 ? 0 : 1]
  const events = D.fire.filter(n => side(n) === bank)
  const first = events[0]
  const phaseAtFirst = tdc(first) / 2 * RAD
  for (let index = 0; index < order.length; index++) {
    const y = (3 - index) * terminalSpacing
    const n = order[index]
    const pin = a.part('ignition', n ? `Distributor terminal ${n}` : `Distributor coil inlet · bank ${bankLabel}`,
      'plastic', 'Insulates the crimp terminal and locates the high-tension socket.', [bank * 41, 0, 0], {
        parent: cap, cylinder: n || undefined, detail: true,
      })
    a.ring(pin, 'plastic', 4.65, 2.45, 13, [bank * 42, y, 29], 'x', 20, 0.35)
    a.ring(pin, 'brass', 2.72, 1.48, 8, [bank * 43, y, 29], 'x', 16, 0.18)
    a.ring(pin, 'rubber', 4.6, 2.58, 10, [bank * 50, y, 29], 'x', 18, 0.7)
    if (n) {
      const angle = -(tdc(n) - tdc(first)) * RAD / 2
      const contact = a.cyl(pin, 'brass', 2.7, 4.5, [28.8 * Math.cos(angle), 28.8 * Math.sin(angle), 28], 'z', 16)
      contact.name = `Distributor fixed contact ${n}`
    }
  }
  a.cyl(cap, 'copper', 3.4, 9, [0, 0, 29], 'z', 20)
  a.cyl(cap, 'dark', 2.5, 3.8, [0, 0, 23.2], 'z', 16)

  const rotor = a.part('ignition', `Distributor rotor · bank ${bankLabel}`, 'gasket',
    'Sweeps the six cap contacts at half crankshaft speed to route the coil pulse.',
    [0, 0, 26], { parent: assembly, dimensions: 'Approx. 58 mm sweep diameter',
      status: 'Derived rotation and phasing · estimated rotor profile' })
  a.cyl(rotor, 'polished', 7.4, 13.5, [0, 0, 5.5], 'z', 24)
  a.cyl(rotor, 'gasket', 11.6, 9.4, [0, 0, 16.5], 'z', 28)
  a.box(rotor, 'gasket', [34, 12, 7], [10, 0, 18.2], 2.8)
  a.box(rotor, 'brass', [33, 4.6, 1.2], [11.7, 0, 22.35], 0.4)
  a.box(rotor, 'brass', [3.1, 9.2, 3.3], [27.4, 0, 23.6], 0.8).name = 'Distributor rotor tip'
  a.drive(state => { rotor.rotation.z = phaseAtFirst - state.cam * RAD })
}

function buildHarness(a: Assembly, bank: number) {
  const bankLabel = bank < 0 ? '1–6' : '7–12'
  const order = terminalOrder[bank < 0 ? 0 : 1]
  const firstCylinder = bank < 0 ? 1 : 7
  const leadZ = (n: number) => plugTerminal(n)[2]
  const railRange: [number, number] = [leadZ(firstCylinder + 5) - 21, leadZ(firstCylinder) + 26]
  const railY = 213
  const railX = bank * 249
  const rail = a.part('ignition', `High-voltage lead guide · bank ${bankLabel}`, 'plastic',
    'Retains six spark leads along the outer head and keeps them clear of the exhaust.',
    [bank * 92, 24, -12], { bank, status: 'Estimated rail contour and mounting locations',
      relation: 'Camshaft distributor, spark plug boots and head mounting points' })
  a.box(rail, 'plastic', [13, 12, railRange[1] - railRange[0]], [railX - bank * 12, railY, (railRange[0] + railRange[1]) / 2], 2.8)
  for (let i = 0; i < 7; i++) {
    const z = railRange[0] + (railRange[1] - railRange[0]) * i / 6
    const clip = a.part('ignition', `Spark cable clip · bank ${bankLabel} · ${i + 1}`, 'plastic',
      'Retains the cable bundle in the heat shielding rail.', [bank * 17, 9, 0], { parent: rail, detail: true })
    a.box(clip, 'plastic', [29, 12, 7], [railX + bank * 9, railY, z], 2.9)
    if (i % 2 === 0) {
      a.box(clip, 'steel', [24, 4, 13], [railX - bank * 20, railY - 6, z], 1.1)
      a.bolt(clip, [railX - bank * 24, railY - 4, z], 3.7, 'y')
    }
  }
  for (let index = 0; index < order.length; index++) {
    const n = order[index]
    if (!n) continue
    const from = terminal(bank, index)
    const to = bankToWorld(plugTerminal(n), bank)
    const track = n - firstCylinder
    const spreadX = railX + bank * (2.55 * track - 3)
    const entryZ = railRange[1] - 1.4 * track
    const route: V[] = [from, [bank * (235 + 3.5 * index), from[1] + 0.3, capZ + 31 + 1.7 * index],
      [bank * (254 + 2 * index), 237 + index * 2.4, 334 + 3.2 * index],
      [spreadX, railY + 4, entryZ + 9],
      [spreadX, railY + 3, to[2] + 17],
      [to[0] + bank * 11, to[1] + 4, to[2] + 7], to]
    const lead = a.part('ignition', `Spark plug lead ${n}`, 'rubber',
      'Connects the cylinder’s distributor terminal to its spark plug.', [bank * 83, 26 + track * 3.5, track * 4], {
        bank, cylinder: n, dimensions: 'Ø5.4 mm modeled insulation', status: 'Documented terminal mapping · estimated route',
        relation: `Distributor terminal ${n} and plug boot ${n}`,
      })
    cable(a, lead, 'rubber', route, 2.7, 46, 10).name = `Ignition cable ${n}`
    collar(a, lead, 'plastic', 4.25, 2.45, 9, from, [bank, 0, 0])
    if (track === 5) {
      const sensor = a.part('ignition', `Cylinder identification pickup ${n}`, 'plastic',
        'Senses current in the reference cylinder’s spark lead for bank synchronization.',
        [bank * 41, 14, 0], { parent: lead, detail: true, status: 'Documented function · estimated molded body' })
      const center: V = [spreadX, railY + 3, to[2] + 27]
      a.ring(sensor, 'plastic', 8.5, 3.1, 8, center, 'z', 24, 1.55)
      a.box(sensor, 'plastic', [8.5, 8, 7], [center[0] + bank * 7, center[1] + 5, center[2]], 1.7)
      cable(a, sensor, 'rubber', [[center[0] + bank * 9, center[1] + 8, center[2]],
        [center[0] + bank * 18, center[1] + 23, center[2] - 7],
        [center[0] + bank * 12, center[1] + 36, center[2] - 10]], 1.5, 14, 8)
    }
  }

  const coil = a.part('ignition', `Ignition coil · bank ${bankLabel}`, 'plastic',
    'Raises the system voltage to the level needed to fire the spark plugs.',
    [bank * 70, 49, 18], { bank, status: 'Documented dual-coil circuit · estimated chassis-side mounting',
      relation: 'Coil primary harness and distributor center terminal' })
  const center: V = [bank * 302, 247, 228]
  coil.position.fromArray(center)
  a.box(coil, 'brushed', [33, 46, 37], [0, 0, 0], 2.6)
  for (const x of [-17, 17]) a.box(coil, 'dark', [3.5, 48, 39], [x, 0, 0], 1.15)
  a.box(coil, 'plastic', [35, 39, 42], [0, 5, 3], 4.1)
  a.ring(coil, 'plastic', 8.0, 2.6, 15, [0, 9, 29], 'z', 22, 0.6)
  a.box(coil, 'plastic', [20, 13, 16], [0, -8, 27], 2)
  for (const x of [-5, 5]) a.cyl(coil, 'brass', 1.35, 6.3, [x, -7, 37.3], 'z', 12)
  a.box(coil, 'steel', [39, 4, 44], [0, -23, 0], 1.8)
  a.bolt(coil, [0, -23, 19], 4.9, 'y', -1)
  const coilCable = a.part('ignition', `High-tension coil lead · bank ${bankLabel}`, 'rubber',
    'Carries the pulse from the ignition coil to the distributor center contact.',
    [bank * 68, 33, 48], { bank, status: 'Estimated path and length' })
  const middle = terminal(bank, 3)
  cable(a, coilCable, 'rubber', [middle, [bank * 255, middle[1], capZ + 30], [bank * 297, 265, 340],
    [center[0], center[1] + 11, center[2] + 53], [center[0], center[1] + 9, center[2] + 34]], 3.1, 34)

  const primary = a.part('ignition', `Ignition and injection wiring trunk · bank ${bankLabel}`, 'plastic',
    'Routes the switched coil supply and injector branches along the inner bank.',
    [-bank * 41, 62, -19], { bank, status: 'Estimated routing and connector dimensions' })
  const trunkX = bank * 85
  const trunkY = 304
  const points: V[] = [[trunkX, trunkY, 271], [trunkX, trunkY, 254], [trunkX, trunkY, -225],
    [trunkX, trunkY, -280], [trunkX, trunkY, -298]]
  cable(a, primary, 'rubber', points, 7.2, 32, 14)
  for (let n = firstCylinder; n < firstCylinder + 6; n++) {
    const z = cylZ(n) - bank * 14
    const branch = a.part('ignition', `Injector connector branch ${n}`, 'rubber',
      'Connects the injector solenoid to the electronic engine control unit.',
      [-bank * 22, 34, 0], { parent: primary, cylinder: n, detail: true })
    cable(a, branch, 'rubber', [[trunkX, trunkY, z + 19], [bank * 74, 304, z + 23],
      [bank * 63, 301, z + 23], [bank * 59, 301, z + 16]], 2.4, 10, 8)
    a.box(branch, 'plastic', [11, 9, 8], [bank * 59, 301, z + 19], 1.65)
    a.box(branch, 'steel', [12, 1.6, 7], [bank * 59, 305, z + 19], 0.4)
  }
}

function hollowHose(a: Assembly, parent: Object3D, material: Mat, route: V[], radius: number,
    thickness: number, segments: number, sides: number) {
  const curve = new CatmullRomCurve3(route.map(point => new Vector3(...point)), false, 'centripetal')
  const { normals, binormals } = curve.computeFrenetFrames(segments, false)
  const count = (segments + 1) * sides
  const vertices: number[] = []
  const indices: number[] = []
  const center = new Vector3()
  const p = new Vector3()
  for (const r of [radius, radius - thickness]) {
    for (let i = 0; i <= segments; i++) {
      curve.getPointAt(i / segments, center)
      for (let j = 0; j < sides; j++) {
        const azimuth = j * TAU / sides
        p.copy(center).addScaledVector(normals[i], r * Math.cos(azimuth))
          .addScaledVector(binormals[i], r * Math.sin(azimuth))
        vertices.push(...p)
      }
    }
  }
  for (let i = 0; i < segments; i++) {
    for (let j = 0; j < sides; j++) {
      const start = i * sides
      const p = start + j
      const q = start + (j + 1) % sides
      indices.push(p, q, p + sides, q, q + sides, p + sides)
      indices.push(p + count, p + sides + count, q + count, q + count, p + sides + count, q + sides + count)
    }
  }
  for (let j = 0; j < sides; j++) {
    const k = (j + 1) % sides
    indices.push(j, j + count, k + count, j, k + count, k)
    const end = segments * sides
    indices.push(end + j, end + k + count, end + j + count, end + j, end + k, end + k + count)
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(vertices, 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return a.mesh(parent, geometry, material)
}

function buildCoolant(a: Assembly) {
  const hoses: { name: string; path: V[]; radius: number; bank: number }[] = [
    { name: 'Radiator outlet hose', bank: -1, radius: 18.7,
      path: [[-108, 154, 346], [-122, 151, 350], [-155, 149, 352], [-187, 155, 364], [-213, 171, 403],
        [-244, 174, 417], [-269, 164, 418]] },
    { name: 'Radiator return hose', bank: 1, radius: 18.8,
      path: [[102, 176, 344], [116, 172, 348], [157, 171, 354], [184, 159, 368], [208, 143, 390],
        [238, 139, 408], [265, 140, 411]] },
  ]
  for (const { name, path, radius, bank } of hoses) {
    const group = a.part('cooling', name, 'rubber', 'Carries coolant between the front thermostat assembly and the vehicle radiator.',
      [bank * 77, 17, 54], { bank, dimensions: `Ø${(radius * 2).toFixed(1)} mm estimated`,
        status: 'Documented coolant topology · estimated molded hose routing and sizes' })
    hollowHose(a, group, 'rubber', path, radius, 3.8, 36, 22).name = 'Hollow molded hose'
    for (const [index, p] of [[0, path[0]], [path.length - 1, path[path.length - 1]]] as const) {
      const neighbor = path[index === 0 ? index + 1 : index - 1]
      const tangent = new Vector3(...p).sub(new Vector3(...neighbor)).normalize()
      const loc = new Vector3(...p).addScaledVector(tangent, -7).toArray()
      const clamp = a.part('cooling', 'Worm-drive hose clamp', 'brushed',
        'Compresses the molded hose onto the beaded metal union.', [bank * 22, 0, 0], {
          parent: group, detail: true,
        })
      collar(a, clamp, 'brushed', radius + 1.15, radius - 0.35, 8, loc, tangent.toArray())
      a.box(clamp, 'brushed', [9, 5, 12], [loc[0], loc[1] + radius + 2, loc[2]], 0.85)
      a.cyl(clamp, 'steel', 2.45, 12, [loc[0], loc[1] + radius + 3, loc[2]], 'z', 12)
    }
    const end = path[path.length - 1]
    const plug = a.part('cooling', 'Hose sealing collar', 'rubber', 'Reinforces the open hose end at the radiator fitting.',
      [0, 0, 0], { parent: group, detail: true })
    collar(a, plug, 'rubber', radius + 0.08, radius - 3.9, 1.4, end, [bank, 0, 0])
  }

  const bypass = a.part('cooling', 'Valley coolant return pipes', 'machined',
    'Carry coolant through the valley between the front pump and the rear crossover.',
    [12, 82, -15], { dimensions: 'Ø24 and Ø29 mm modeled tubes', status: 'Documented flow direction · estimated tubes and bracket locations',
      relation: 'Thermostat, crankcase jackets and rear crossover' })
  for (const [x, y, r] of [[-24, 157, 12], [18, 164, 14.5]]) {
    a.ring(bypass, 'machined', r, r - 2.0, 583, [x, y, -2.5], 'z', 30, 0.45)
    for (const end of [-294, 289]) {
      a.ring(bypass, 'rubber', r + 1.0, r - 0.8, 3.8, [x, y, end], 'z', 26, 0.5)
      a.ring(bypass, 'aluminum', r + 2.5, r - 1.5, 8, [x, y, end - Math.sign(end) * 5], 'z', 30, 0.65)
    }
  }
  for (const z of [-214, -32, 150]) {
    a.box(bypass, 'cast', [68, 6, 11], [-3, 149.5, z], 2.2)
    a.bolt(bypass, [-1, 152.5, z], 4.2, 'y')
  }

  const crossover = a.part('cooling', 'Rear coolant crossover and heater takeoff', 'cast',
    'Collects flow from the rear ports on both banks and branches to the heater circuit.',
    [0, 58, -90], { status: 'Documented circuit · estimated cast water necks' })
  hollowHose(a, crossover, 'cast', [[-97, 208, -283], [-68, 207, -298], [-26, 194, -305],
    [21, 193, -306], [63, 203, -304], [95, 208, -292]], 13, 2.8, 32, 20)
  a.ring(crossover, 'machined', 18, 10.7, 6, [-97, 208, -284], 'z', 26, 0.55)
  a.ring(crossover, 'machined', 18, 10.7, 6, [95, 208, -293], 'z', 26, 0.55)
  for (const sign of [-1, 1]) a.bolt(crossover, [sign * 104, 189, -297], 4.7, 'z', -1)
  hollowHose(a, crossover, 'rubber', [[38, 195, -309], [38, 195, -320], [64, 216, -341],
    [95, 228, -351], [114, 233, -352]], 9, 2.8, 24, 16)
  collar(a, crossover, 'steel', 9.8, 8.5, 6, [41, 198, -320], [-0.12, 0.09, 1])
  const sensor = a.part('cooling', 'Engine temperature sensor', 'brass',
    'Measures coolant temperature at the rear collector.', [22, 40, -29], { parent: crossover })
  a.cyl(sensor, 'brass', 6.8, 7.5, [-33, 203, -306], 'y', 6)
  a.ring(sensor, 'copper', 6.9, 3.4, 1.4, [-33, 201, -306], 'y', 20)
  a.box(sensor, 'plastic', [11, 15, 10], [-33, 214, -306], 1.55)
  for (const dx of [-2.5, 2.5]) a.cyl(sensor, 'brass', 0.85, 4, [-33 + dx, 222, -306], 'y', 9)
}

export function buildIgnition(a: Assembly) {
  for (const bank of [-1, 1]) {
    buildDistributor(a, bank)
    buildHarness(a, bank)
  }
  buildCoolant(a)
}
