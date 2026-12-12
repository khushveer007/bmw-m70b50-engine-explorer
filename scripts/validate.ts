import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { BoxGeometry, Mesh } from 'three'
import { buildModel } from '../src/model'
import { exactCheck, numberCheck, validateKinematics, validateTransport, type Check } from './kinematic-validation'
import { measureBores } from './geometry-collision'
import { runCollisionSweep } from './collision-sweep'
import { validateGeometryMotion } from './geometry-motion'
import { testMeshDistances } from './mesh-distance'
import { containsSurfaceComponent } from './mesh-containment'

const folder = fileURLToPath(new URL('../reports/', import.meta.url))
mkdirSync(folder, { recursive: true })
const writeReport = (name: string, data: object) => writeFileSync(resolve(folder, name), JSON.stringify(data, null, 2) + '\n')

const numerical = validateKinematics()
const transport = validateTransport()
const assembly = buildModel()
const geometryMotion = validateGeometryMotion(assembly)
const testBox = new BoxGeometry(2, 2, 2)
const distanceTest = testMeshDistances(() => new Mesh(testBox))
const container = new Mesh(new BoxGeometry(6, 6, 6))
const contained = new Mesh(testBox)
const separate = new Mesh(testBox)
separate.position.set(4.5, 0, 0)
separate.updateMatrixWorld(true)
const containmentTest = {
  contained: Boolean(containsSurfaceComponent(container, contained).contactPoint),
  separate: Boolean(containsSurfaceComponent(container, separate).contactPoint),
}
const checks = [
  ...numerical.checks,
  ...transport.checks,
  ...geometryMotion.checks,
  ...measureBores(assembly),
  numberCheck('mesh distance regression with 0.25 mm gap', 0.25, distanceTest.nominalGap ?? Infinity, 1e-9, 'mm'),
  exactCheck('mesh distance respects maximum search radius', true, distanceTest.belowSearchCutoff === null),
  numberCheck('mesh distance detects overlapping faces', 0, distanceTest.faceCrossing ?? Infinity, 1e-9, 'mm'),
  exactCheck('ray parity detects fully enclosed mesh', true, containmentTest.contained),
  exactCheck('ray parity excludes separate mesh', false, containmentTest.separate),
]
const statuses = (observations: { status: string }[]) => ({
  pass: observations.filter(check => check.status === 'pass').length,
  fail: observations.filter(check => check.status === 'fail').length,
  unexecuted: observations.filter(check => check.status === 'unexecuted').length,
})
const metadata = { engine: 'BMW M70B50', schemaVersion: 1, nodeVersion: process.version }
writeReport('validation.json', {
  ...metadata,
  summary: statuses(checks),
  geometry: {
    logicalParts: geometryMotion.parts,
    meshInstances: geometryMotion.meshes,
    timingLinkPitchApproximation: geometryMotion.maximumTimingLinkPitchApproximation,
  },
  sampling: { stepDeg: numerical.stepDeg, samplesPerSpeed: numerical.samplesPerSpeed, rpmResults: numerical.speeds },
  endurance: {
    crankRevolutionsForward: transport.acceleratedCrankRevolutions,
    crankRevolutionsReverse: transport.reversalCrankRevolutions,
    sampledFrames: transport.sampledFrames,
  },
  firingEvents: numerical.firingEvents,
  checks,
})

function printCheck(check: Check) {
  console.log(`[${check.status.toUpperCase()}] ${check.id} · expected ${JSON.stringify(check.expected)} · measured ${JSON.stringify(check.measured)}`)
}
for (const check of checks) printCheck(check)
const collisions = await runCollisionSweep(assembly, process.argv.includes('--verbose'))
const collisionSummary = statuses(collisions.results)
writeReport('collisions.json', { ...metadata, summary: collisionSummary, ...collisions })
for (const result of collisions.results) {
  console.log(`[${result.status.toUpperCase()}] ${result.category} · ${result.meshPairs} mesh pairs · ${result.pairsInContact} contacts · ${result.unresolvedIntervals} unresolved intervals`)
}
console.log('Numerical and scene validation', statuses(checks))
console.log('Collision validation', collisionSummary)
if (checks.some(check => check.status !== 'pass') || collisions.results.some(result => result.status !== 'pass')) process.exitCode = 1
