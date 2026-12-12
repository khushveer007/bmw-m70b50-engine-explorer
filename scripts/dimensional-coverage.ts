import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { buildModel } from '../src/model'
import type { Part, System } from '../src/assembly'
import { D, clearance } from '../src/spec'

const root = new URL('../', import.meta.url)
const references = readFileSync(new URL('REFERENCES.md', root), 'utf8')
const urls = Object.fromEntries([...references.matchAll(/^\[([^\]]+)\]:\s*<(https?:\/\/[^>]+)>/gm)].map(([, key, url]) => [key, url]))

const systemSources: Record<System, string[]> = {
  block: ['tis-bore', 'training-sections', 'training-block', 'training-caps', 'training-oil'],
  sump: ['training-sections', 'training-pump', 'training-oil'],
  crank: ['tis-crank-a', 'tis-crank-b', 'training-crank', 'training-bearing', 'charm-flexplate'],
  pistons: ['tis-piston-a', 'tis-piston-b', 'training-piston', 'training-head'],
  rods: ['tis-rod', 'training-rod', 'training-bearing'],
  heads: ['tis-head', 'tis-seats', 'training-head'],
  valves: ['tis-valves', 'tis-seats', 'training-valves', 'training-events'],
  cams: ['tis-cam', 'training-head', 'training-chain', 'training-events'],
  covers: ['training-head', 'training-sections', 'training-chain', 'photo'],
  timing: ['training-chain', 'shop-chain'],
  intake: ['training-intake', 'training-render', 'photo'],
  fuel: ['training-intake', 'training-dme'],
  exhaust: ['training-exhaust', 'training-sections'],
  accessories: ['training-belts', 'training-sections', 'training-cooling'],
  ignition: ['training-ignition', 'tis-plug', 'tis-firing', 'charm-id'],
  cooling: ['training-cooling', 'shop-water'],
}

const referenceUrls = (keys: string[]) => keys.map(key => {
  const url = urls[key]
  if (!url) throw new Error(`Missing URL for ${key} in REFERENCES.md`)
  return url
})
const measured = (parameter: string, value: number, unit: string, keys: string[], note?: string) =>
  ({ parameter, value, unit, evidence: 'manufacturer', sourceUrls: referenceUrls(keys), note })
const derived = (parameter: string, value: number, unit: string, keys: string[], method: string) =>
  ({ parameter, value, unit, evidence: 'derived', sourceUrls: referenceUrls(keys), method })
const estimated = (parameter: string, value: number, unit: string, keys: string[], basis: string) =>
  ({ parameter, value, unit, evidence: 'estimated', sourceUrls: referenceUrls(keys), basis })

const parameters = [
  measured('Included bank angle', 2 * D.bank, '°', ['tis-engine', 'training-block']),
  measured('Bore', D.bore, 'mm', ['tis-engine', 'tis-bore']),
  measured('Stroke', D.stroke, 'mm', ['tis-engine']),
  measured('Cylinder pitch', D.pitch, 'mm', ['training-block', 'bmw-archive']),
  measured('Bank stagger', D.offset, 'mm', ['training-rod', 'shop-rod'], 'Cylinders 7–12 rearward.'),
  measured('Connecting rod eye centers', D.rod, 'mm', ['training-rod']),
  measured('Main journal nominal diameter', D.main, 'mm', ['tis-crank-a', 'training-bearing']),
  measured('Rod journal nominal diameter', D.pin, 'mm', ['tis-crank-b', 'training-bearing']),
  measured('Piston skirt service reference diameter', D.piston, 'mm', ['tis-piston-a'], 'Stage 0 A lower limit.'),
  measured('Intake valve plate diameter', D.intake, 'mm', ['tis-valves', 'training-valves']),
  measured('Exhaust valve plate diameter', D.exhaust, 'mm', ['tis-valves', 'training-valves'], 'Early production.'),
  measured('Peak valve lift', D.lift, 'mm', ['training-valves']),
  measured('Valve opening duration', D.duration, '° crank', ['training-valves', 'training-events']),
  measured('Compression ratio', D.compression, ':1', ['tis-engine']),
  measured('Maximum speed', D.limit, 'rpm', ['tis-engine']),
  derived('Crank throw radius', D.r, 'mm', ['tis-engine'], 'Half of nominal stroke.'),
  derived('Wrist pin nominal diameter', D.wrist, 'mm', ['tis-rod'], 'Nominal size inferred from the verified bush bore and fit.'),
  derived('Firing TDC spacing', 720 / D.fire.length, '° crank', ['tis-firing'], 'Equal spacing for the 12 events in each four-stroke cycle.'),
  derived('Total swept volume', D.fire.length * Math.PI * (D.bore / 2) ** 2 * D.stroke / 1000, 'cm³', ['tis-engine'], 'Bore area × stroke × 12.'),
  derived('Equivalent clearance volume per cylinder', clearance, 'cm³', ['tis-engine', 'training-events'], 'Swept volume per cylinder divided by geometric compression ratio less one.'),
  derived('Intake center from firing TDC', D.intakeCenter, '° crank', ['training-valves', 'training-events'], '104° past gas-exchange TDC, at 360° + 104°.'),
  derived('Exhaust center from firing TDC', D.exhaustCenter, '° crank', ['training-valves', 'training-events'], '108° before gas-exchange TDC, at 360° − 108°.'),
  estimated('Crank-to-deck', D.deck, 'mm', ['training-head', 'training-sections'], 'Scaled section with ±4 mm engineering estimate.'),
  estimated('Piston compression height', D.crown, 'mm', ['training-head', 'shop-head'], 'Scaled piston section and nominal protrusion class, uncertainty approximately ±3 mm.'),
  estimated('Camshaft axis to crankshaft axis', D.cam, 'mm', ['training-sections', 'training-chain'], 'Selected packaging dimension for the procedural head. See dimensional-coverage notes for variation from the scaled diagram.'),
  estimated('Timing chain plane from crankshaft origin', D.timingZ, 'mm', ['training-sections', 'training-chain'], 'Axial packaging estimate from the front castings and longitudinal section.'),
  estimated('Illustrative spark advance', D.advance, '° crank', ['training-ignition', 'charm-ignition'], 'Visualization value. No numerical factory Motronic table is available in the cited sources.'),
]

function labels(part: Part) {
  const status = part.status.toLowerCase()
  const tokens = {
    manufacturer: /\bverified\b|bmw ring type and service range/.test(status),
    derived: /\bderived\b/.test(status),
    documentedLayout: /\bdocumented\b/.test(status),
    estimated: /\bestimated\b|reconstruct/.test(status),
    simplified: /\bsimplified\b|\billustrative\b/.test(status),
    unknown: !part.dimensions || /\bunknown\b|\bunverified\b/.test(status),
  }
  return Object.entries(tokens).filter(([, marked]) => marked).map(([key]) => key)
}

const assembly = buildModel()
const parts = assembly.parts.map(part => ({
  id: part.id,
  name: part.name,
  system: part.system,
  parentId: part.parentId ?? null,
  bank: part.bank ?? null,
  cylinder: part.cylinder ?? null,
  dimensions: part.dimensions ?? null,
  status: part.status,
  evidenceLabels: labels(part),
}))
const evidenceKeys = ['manufacturer', 'derived', 'documentedLayout', 'estimated', 'simplified', 'unknown']
const count = (items: typeof parts) => Object.fromEntries(evidenceKeys.map(key => [key, items.filter(part => part.evidenceLabels.includes(key)).length]))
const systems = Object.fromEntries(Object.entries(systemSources).map(([key, sourceKeys]) => {
  const matching = parts.filter(part => part.system === key)
  return [key, {
    componentCount: matching.length,
    componentsWithDimensionNotes: matching.filter(part => part.dimensions !== null).length,
    evidenceStatusCounts: count(matching),
    sourceUrls: referenceUrls(sourceKeys),
  }]
}))
const report = {
  schemaVersion: 1,
  engine: 'BMW M70B50 early E32 750i',
  units: 'mm unless recorded otherwise',
  partsCount: parts.length,
  partsWithDimensionNotes: parts.filter(part => part.dimensions !== null).length,
  evidenceStatusCounts: count(parts),
  interpretation: 'Component evidence labels come from inspection metadata and may overlap. A manufacturer label applies to the cited nominal dimensions or selected attributes. Whole-part contours generally retain estimated dimensions. System URLs describe the subsystem and do not verify every part individually.',
  parameters,
  systems,
  parts,
}
const reportFolder = fileURLToPath(new URL('reports/', root))
mkdirSync(reportFolder, { recursive: true })
writeFileSync(new URL('reports/dimensional-coverage.json', root), JSON.stringify(report, null, 2) + '\n')
console.log(`Dimensional register · ${parts.length} logical components · ${report.partsWithDimensionNotes} with dimension notes · ${parameters.length} explicit parameters with URLs`)
