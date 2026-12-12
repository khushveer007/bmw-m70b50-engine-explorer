import { Box3, DoubleSide, Mesh, Ray } from 'three'
import type { BufferGeometry, Object3D } from 'three'
import type { MeshBVH } from 'three-mesh-bvh'
import { meshDistance, treeFor } from './mesh-distance'
import { containsSurfaceComponent } from './mesh-containment'
import type { Assembly, Part } from '../src/assembly'
import { simulate } from '../src/simulation'
import { numberCheck, unexecutedCheck, type Check, cycleDeg, stepDeg } from './kinematic-validation'

type CollisionCategory =
  | 'piston and valve'
  | 'piston and head'
  | 'rod and crankcase'
  | 'crankshaft and crankcase'
  | 'crankshaft and rod'
  | 'crankshaft and piston'
  | 'opposing rods'

type GeometryTree = BufferGeometry & { boundsTree?: MeshBVH }
type MeshProbe = {
  mesh: Mesh
  part: Part
  geometry: GeometryTree
  bounds: Box3
  rate: number
  name: string
}
type Pair = {
  category: CollisionCategory
  a: MeshProbe
  b: MeshProbe
  rate: number
  axialGap: number
  searchDistance: number
  minimum: number
  minimumAngle: number
  contactSamples: number
  unresolvedIntervals: number
  queryCount: number
  exactMinimum: boolean
  firstContact: { angle: number, point: number[], kind: 'surface' | 'containment' } | null
  containmentTested: boolean
}

const collisionThreshold = 1e-6
const refinementDepth = 4
const maxPhase = cycleDeg

export const contactAllowances = [
  'Bearing shells and journals share pressurized clearances. The crank bore joins are excluded only at the same nominal journal, with corresponding axes and widths checked separately.',
  'A rod can rotate on its own journal and wrist pin. Crank web versus rod side faces and opposing rods remain in scope.',
  'Piston rings form a sliding contact with the running surface. Bore diameter is measured on mesh geometry. Ring-to-bore contact is outside this clearance sweep.',
  'Static assembled mating joints (gaskets, bolt seats, flanges and material interfaces) are outside the rotating-mechanism sweep.',
]

function ownerByNode(assembly: Assembly) {
  return new Map<Object3D, Part>(assembly.parts.map(part => [part.object, part]))
}

function describeMesh(mesh: Mesh, part: Part, number: number) {
  return mesh.name ? `${part.name} / ${mesh.name}` : `${part.name} [mesh ${number}]`
}

function collectMeshes(assembly: Assembly) {
  const owner = ownerByNode(assembly)
  const probes: MeshProbe[] = []
  const meshCount = new Map<Part, number>()
  assembly.root.traverse(object => {
    if (!(object instanceof Mesh)) return
    let container = object.parent
    while (container && !owner.has(container)) container = container.parent
    const part = container ? owner.get(container) : undefined
    if (!part) return
    const geometry = object.geometry as GeometryTree
    if (!geometry.getAttribute('position')?.count) return
    geometry.computeBoundingBox()
    if (!geometry.boundingBox) return
    const bounds = geometry.boundingBox.clone().applyMatrix4(object.matrixWorld)
    const count = 1 + (meshCount.get(part) ?? 0)
    meshCount.set(part, count)
    const worldRadius = Math.hypot(
      Math.max(Math.abs(bounds.min.x), Math.abs(bounds.max.x)),
      Math.max(Math.abs(bounds.min.y), Math.abs(bounds.max.y)),
    )
    // Conservative displacement bounds in mm/degree for rigid points in the swept parts.
    const speed = {
      crank: worldRadius * Math.PI / 180,
      rods: 1.65,
      pistons: 0.85,
      valves: 0.3,
    }
    probes.push({
      mesh: object, geometry, bounds, part, rate: speed[part.system as keyof typeof speed] ?? 0,
      name: describeMesh(object, part, count),
    })
  })
  return probes
}

function aabbSeparation(a: Box3, b: Box3) {
  const dx = Math.max(0, a.min.x - b.max.x, b.min.x - a.max.x)
  const dy = Math.max(0, a.min.y - b.max.y, b.min.y - a.max.y)
  const dz = Math.max(0, a.min.z - b.max.z, b.min.z - a.max.z)
  return Math.hypot(dx, dy, dz)
}

function pairCategories(probes: MeshProbe[]) {
  const piston = probes.filter(p => p.part.system === 'pistons' && !/^Wrist pin\b|^Wrist-pin/.test(p.part.name))
  const valves = probes.filter(p => p.mesh.userData.feature === 'valve-head' || /^(Intake|Exhaust) valve \d+$/.test(p.part.name))
  const heads = probes.filter(p => p.mesh.userData.feature === 'head-roof' || /^Head gasket\b/.test(p.part.name) || /^Cylinder head\b/i.test(p.part.name))
  const crankcase = probes.filter(p => /^(Alusil crankcase|Main bearing cap \d+|Main oil gallery|Cylinder \d+ honed bore|Rear main seal carrier)$/.test(p.part.name))
  const rods = probes.filter(p => p.part.system === 'rods')
  const crank = probes.filter(p => p.part.system === 'crank')
  const crankWebs = crank.filter(p => /^Crank web\b/.test(p.part.name))
  return [
    { id: 'piston and valve', left: piston, right: valves, include: (a, b) => a.part.cylinder === b.part.cylinder },
    { id: 'piston and head', left: piston, right: heads, include: (a, b) => !b.part.bank || a.part.bank === b.part.bank },
    { id: 'rod and crankcase', left: rods, right: crankcase },
    { id: 'crankshaft and crankcase', left: crank, right: crankcase },
    { id: 'crankshaft and rod', left: crankWebs, right: rods },
    { id: 'crankshaft and piston', left: crank, right: piston },
    { id: 'opposing rods', left: rods, right: rods, include: (a, b) => a.part.cylinder !== undefined && b.part.cylinder === a.part.cylinder + 6 },
  ] as { id: CollisionCategory, left: MeshProbe[], right: MeshProbe[], include?: (a: MeshProbe, b: MeshProbe) => boolean }[]
}

function matingContact(a: MeshProbe, b: MeshProbe): boolean {
  const main = /^Main journal (\d+)$/.exec(a.part.name)
  if (main && (b.part.name === `Main bearing cap ${main[1]}` || b.mesh.name === `Upper saddle ${main[1]}`)) return true
  return a.part.name === 'Crankshaft rear flange' && b.part.name === 'Rear main seal carrier'
}

function buildPairs(categories: ReturnType<typeof pairCategories>, step: number) {
  const pairs: Pair[] = []
  const allowedContacts = new Set<string>()
  for (const c of categories) {
    for (const a of c.left) {
      for (const b of c.right) {
        if (a.mesh === b.mesh || c.include && !c.include(a, b)) continue
        if (matingContact(a, b)) {
          allowedContacts.add(`${a.name} × ${b.name}`)
          continue
        }
        // All swept motion preserves world Z. Reject pairs with permanently distant axial ranges.
        const axialGap = Math.max(a.bounds.min.z - b.bounds.max.z, b.bounds.min.z - a.bounds.max.z)
        if (axialGap > 3) continue
        const rate = a.rate + b.rate
        pairs.push({
          category: c.id, a, b, minimum: Infinity, minimumAngle: 0, exactMinimum: false,
          rate, axialGap, searchDistance: Math.max(0.20, rate * step / 2 + 0.025),
          contactSamples: 0, unresolvedIntervals: 0, queryCount: 0, firstContact: null, containmentTested: false,
        })
      }
    }
  }
  return { pairs, allowedContacts: [...allowedContacts].sort() }
}

function surfaceDistance(pair: Pair, angle: number, radius: number) {
  if (pair.axialGap > collisionThreshold) {
    if (pair.minimum === Infinity) pair.minimum = pair.axialGap
    return pair.axialGap
  }
  const boxGap = aabbSeparation(pair.a.bounds, pair.b.bounds)
  let distance = boxGap
  if (boxGap < radius) {
    pair.queryCount++
    const nearest = meshDistance(pair.a.mesh, pair.b.mesh, pair.a.rate ? angle : -1, pair.b.rate ? angle : -1, radius, collisionThreshold)
    if (nearest) {
      distance = nearest.distance
      if (distance <= collisionThreshold) {
        pair.contactSamples++
        if (!pair.firstContact) pair.firstContact = { angle, point: nearest.point.toArray(), kind: 'surface' }
      }
      if (distance <= pair.minimum || !pair.exactMinimum) {
        pair.minimum = distance
        pair.minimumAngle = angle
        pair.exactMinimum = true
      }
    } else {
      distance = radius
    }
  }
  if (!pair.exactMinimum && distance < pair.minimum) {
    pair.minimum = distance
    pair.minimumAngle = angle
  }
  return distance
}

export function validateClearances(assembly: Assembly, options: { coarseStep?: number, only?: string, verbose?: boolean, start?: number, end?: number } = {}) {
  const coarseStep = options.coarseStep ?? stepDeg
  const start = options.start ?? 0
  const end = options.end ?? maxPhase
  const stepCount = Math.ceil((end - start) / coarseStep)
  const startTime = performance.now()
  assembly.update(simulate(0))
  assembly.root.updateMatrixWorld(true)
  const allCategories = pairCategories(collectMeshes(assembly))
  const categories = options.only ? allCategories.filter(c => c.id.includes(options.only!)) : allCategories
  const { pairs, allowedContacts } = buildPairs(categories, coarseStep)
  const active = new Set(pairs.flatMap(pair => [pair.a, pair.b]))
  const update = (angle: number) => {
    assembly.update(simulate(angle))
    assembly.root.updateMatrixWorld(true)
    for (const probe of active) {
      if (probe.rate === 0) continue
      probe.bounds.copy(probe.geometry.boundingBox!).applyMatrix4(probe.mesh.matrixWorld)
    }
  }

  // With no surface crossings, containment can only persist from the initial pose.
  if (start === 0) {
    for (const pair of pairs) {
      if (aabbSeparation(pair.a.bounds, pair.b.bounds) > collisionThreshold) continue
      const first = containsSurfaceComponent(pair.a.mesh, pair.b.mesh)
      const second = containsSurfaceComponent(pair.b.mesh, pair.a.mesh)
      pair.containmentTested = first.tested || second.tested
      const point = first.contactPoint ?? second.contactPoint
      if (point) {
        pair.firstContact = { angle: 0, point, kind: 'containment' }
        pair.contactSamples++
        pair.minimum = 0
        pair.exactMinimum = true
      }
    }
  }
  let adaptiveAngles = 0
  const maxPairCount = pairs.length
  const testedPairs = pairs.map((_, index) => index)
  const samples = Array.from({ length: stepCount + 1 }, () => new Float32Array(pairs.length))

  // The sum-of-endpoint gap test follows from a Lipschitz bound on relative material-point motion.
  // For two genuine lower bounds d(a), d(b), a positive sum above V*(b-a) excludes a hidden contact.
  function refine(leftAngle: number, rightAngle: number, left: Float32Array, right: Float32Array, candidates: number[], depth: number) {
    const span = rightAngle - leftAngle
    const close = candidates.filter(index => {
      const lo = left[index]
      const hi = right[index]
      const speed = pairs[index].rate
      if (pairs[index].axialGap > collisionThreshold || lo <= collisionThreshold || hi <= collisionThreshold) return false
      return lo + hi <= speed * span + 2 * collisionThreshold
    })
    if (close.length === 0) return
    if (depth === refinementDepth) {
      for (const index of close) pairs[index].unresolvedIntervals++
      return
    }
    const midAngle = (leftAngle + rightAngle) / 2
    const mid = new Float32Array(pairs.length)
    update(midAngle)
    adaptiveAngles++
    for (const index of close) {
      const pair = pairs[index]
      mid[index] = surfaceDistance(pair, midAngle, Math.max(0.05, pair.rate * span / 2 + 0.002))
    }
    refine(leftAngle, midAngle, left, mid, close, depth + 1)
    refine(midAngle, rightAngle, mid, right, close, depth + 1)
  }

  for (let i = 0; i <= stepCount; i++) {
    const angle = Math.min(start + i * coarseStep, end)
    update(angle)
    const distances = samples[i]
    for (let j = 0; j < pairs.length; j++) {
      const pair = pairs[j]
      // A pair with detected contact already fails. Record its first contact and continue
      // gathering failures in other pairs, avoiding thousands of repeated narrow-phase hits.
      if (pair.firstContact) {
        distances[j] = 0
        continue
      }
      distances[j] = surfaceDistance(pair, angle, pair.searchDistance)
    }
    if (options.verbose && i % Math.max(1, Math.floor(stepCount / 12)) === 0) {
      console.error(`Collision sweep ${angle.toFixed(2)}° · ${pairs.length} mesh pairs · ${pairs.filter(p => p.firstContact).length} pairs in contact`)
    }
  }
  for (let i = 1; i <= stepCount; i++) {
    const refinementCandidates = testedPairs.filter(index => !pairs[index].firstContact)
    refine(start + (i - 1) * coarseStep, Math.min(start + i * coarseStep, end), samples[i - 1], samples[i], refinementCandidates, 0)
  }

  const results = categories.map(category => {
    const family = pairs.filter(pair => pair.category === category.id)
    const min = family.reduce<Pair | undefined>((prev, next) => !prev || next.minimum < prev.minimum ? next : prev, undefined)
    const failures = family.filter(pair => pair.firstContact)
    const unresolved = family.filter(pair => pair.unresolvedIntervals > 0 && !pair.firstContact)
    const untested = family.length === 0 || coarseStep > 0.5
    return {
      category: category.id,
      status: failures.length > 0 ? 'fail' : untested || unresolved.length ? 'unexecuted' : 'pass',
      meshesCompared: [category.left.length, category.right.length],
      meshPairs: family.length,
      pairsInContact: failures.length,
      unresolvedIntervals: unresolved.reduce((sum, pair) => sum + pair.unresolvedIntervals, 0),
      initialPoseClosedMeshPairsTested: family.filter(pair => pair.containmentTested).length,
      narrowPhaseQueries: family.reduce((sum, pair) => sum + pair.queryCount, 0),
      minimumSampledClearanceMm: min?.minimum ?? null,
      exactAtReportedSample: min?.exactMinimum ?? false,
      minimumAtCrankDegrees: min?.minimumAngle ?? null,
      closestMeshes: min ? [min.a.name, min.b.name] : [],
      contacts: failures.map(pair => ({ meshes: [pair.a.name, pair.b.name], ...pair.firstContact })),
      nearContacts: unresolved.map(pair => ({ meshes: [pair.a.name, pair.b.name], clearanceMm: pair.minimum, intervals: pair.unresolvedIntervals })),
    }
  })
  return {
    method: 'AABB broad phase, triangle-mesh BVH nearest surfaces, adaptive refinement of small unproven intervals.',
    coverage: 'Rigid moving mechanism surfaces in the listed categories. Three-direction ray parity tests containment at 0° for triangulated watertight shells. Open and non-manifold meshes receive surface checks.',
    clearanceThresholdMm: collisionThreshold,
    minAngle: start,
    maxAngle: end,
    coarseStepDeg: coarseStep,
    coarseSamples: stepCount + 1,
    adaptiveAngles,
    minRefinedStepDeg: coarseStep / 2 ** refinementDepth,
    totalMeshPairs: maxPairCount,
    runSeconds: (performance.now() - startTime) / 1000,
    contactAllowances,
    nominalFitsExcluded: allowedContacts,
    results,
  }
}

export function measureBores(assembly: Assembly): Check[] {
  assembly.update(simulate(0))
  assembly.root.updateMatrixWorld(true)
  const bores = collectMeshes(assembly).filter(probe => /^Bore working surface \d+$/.test(probe.mesh.name))
  const readings: number[] = []
  let stationResidual = 0
  let missingRay = 0
  const ray = new Ray()
  for (const probe of bores) {
    const n = probe.part.cylinder
    if (!n) continue
    const bvh = treeFor(probe.geometry)
    const box = probe.geometry.boundingBox!
    const centerZ = (box.min.z + box.max.z) / 2
    const expectedZ = 227.5 - (n - 1) % 6 * 91 + (n <= 6 ? 8.5 : -8.5)
    stationResidual = Math.max(stationResidual, Math.abs(expectedZ - centerZ))
    ray.origin.set(0, box.max.y - 6, centerZ)
    for (let i = 0; i < 24; i++) {
      const a = (i + 0.29) * Math.PI / 24
      ray.direction.set(Math.cos(a), 0, Math.sin(a))
      const forward = bvh.raycastFirst(ray, DoubleSide)
      ray.direction.negate()
      const rearward = bvh.raycastFirst(ray, DoubleSide)
      if (forward && rearward) readings.push(forward.distance + rearward.distance)
      else missingRay++
    }
  }
  return [
    numberCheck('modeled cylinder bores', 12, bores.length, 0, 'bores'),
    numberCheck('rendered bore station error', 0, stationResidual, 0.01, 'mm'),
    numberCheck('missing bore measurement rays', 0, missingRay, 0, 'rays'),
    readings.length ? numberCheck('rendered bore diameter deviation', 0, Math.max(...readings.map(d => Math.abs(d - 84))), 0.02, 'mm',
      `24 diameter rays per bore. Range ${Math.min(...readings).toFixed(6)}–${Math.max(...readings).toFixed(6)} mm reflects round-mesh faceting.`)
      : unexecutedCheck('rendered bore diameter deviation', 84, 'No nominal working-surface meshes returned radial intersections.'),
  ]
}
