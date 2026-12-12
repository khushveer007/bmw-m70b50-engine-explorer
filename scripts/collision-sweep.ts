import { fork } from 'node:child_process'
import { availableParallelism } from 'node:os'
import { fileURLToPath } from 'node:url'
import type { Assembly } from '../src/assembly'
import { cycleDeg } from './kinematic-validation'
import { validateClearances } from './geometry-collision'

type Report = ReturnType<typeof validateClearances>
type Result = Report['results'][number]
const key = (record: { meshes: string[] }) => JSON.stringify(record.meshes)

function mergeResults(group: Result[]): Result {
  const contacts = new Map<string, Result['contacts'][number]>()
  const near = new Map<string, Result['nearContacts'][number]>()
  let minimum = group[0]
  for (const result of group) {
    if ((result.minimumSampledClearanceMm ?? Infinity) < (minimum.minimumSampledClearanceMm ?? Infinity)) minimum = result
    for (const location of result.contacts) {
      const current = contacts.get(key(location))
      if (!current || (location.angle ?? Infinity) < (current.angle ?? Infinity)) contacts.set(key(location), location)
    }
    for (const location of result.nearContacts) {
      const current = near.get(key(location))
      near.set(key(location), {
        ...location,
        clearanceMm: Math.min(location.clearanceMm, current?.clearanceMm ?? Infinity),
        intervals: location.intervals + (current?.intervals ?? 0),
      })
    }
  }
  for (const contact of contacts.keys()) near.delete(contact)
  return {
    ...minimum,
    status: contacts.size ? 'fail' : group.some(result => result.status === 'unexecuted') ? 'unexecuted' : 'pass',
    contacts: [...contacts.values()],
    nearContacts: [...near.values()],
    pairsInContact: contacts.size,
    unresolvedIntervals: [...near.values()].reduce((sum, location) => sum + location.intervals, 0),
    initialPoseClosedMeshPairsTested: group.reduce((sum, result) => sum + result.initialPoseClosedMeshPairsTested, 0),
    narrowPhaseQueries: group.reduce((sum, result) => sum + result.narrowPhaseQueries, 0),
  }
}

function runRange(start: number, end: number, verbose: boolean) {
  const script = fileURLToPath(new URL('./collision-worker.ts', import.meta.url))
  return new Promise<Report>((resolve, reject) => {
    const child = fork(script, [String(start), String(end), ...(verbose ? ['--verbose'] : [])], {
      execArgv: ['--import', 'tsx'],
      stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
    })
    child.once('message', report => resolve(report as Report))
    child.once('error', reject)
    child.once('exit', code => reject(new Error(`Collision sweep worker ${start}–${end}° quit (exit code ${code}).`)))
  })
}

export async function runCollisionSweep(assembly: Assembly, verbose: boolean) {
  const start = performance.now()
  const configured = Number(process.env.M70_COLLISION_WORKERS)
  const workers = configured > 0 && Number.isInteger(configured)
    ? Math.min(configured, 8)
    : Math.min(4, availableParallelism())
  if (workers < 2 || cycleDeg % workers !== 0) return { ...validateClearances(assembly, { verbose }), workers: 1 }
  const interval = cycleDeg / workers
  const parts = await Promise.all(Array.from({ length: workers }, (_, i) => runRange(i * interval, (i + 1) * interval, verbose)))
  const result = {
    ...parts[0],
    minAngle: 0,
    maxAngle: cycleDeg,
    coarseSamples: parts.reduce((sum, part) => sum + part.coarseSamples, 1 - workers),
    adaptiveAngles: parts.reduce((sum, part) => sum + part.adaptiveAngles, 0),
    results: parts[0].results.map((_, index) => mergeResults(parts.map(part => part.results[index]))),
    runSeconds: (performance.now() - start) / 1000,
    workers,
  }
  return result
}
