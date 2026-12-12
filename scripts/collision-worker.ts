import { buildModel } from '../src/model'
import { validateClearances } from './geometry-collision'

const [min, max] = process.argv.slice(2, 4).map(Number)
if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min || !process.send) {
  throw new Error('Collision worker requires a parent IPC process and an increasing crank-angle interval.')
}

const report = validateClearances(buildModel(), {
  start: min,
  end: max,
  verbose: process.argv.includes('--verbose'),
})
process.send(report)
