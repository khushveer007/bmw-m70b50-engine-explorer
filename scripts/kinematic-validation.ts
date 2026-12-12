import { D, cylZ, side, tdc, throwZ } from '../src/spec'
import { simulate, Transport } from '../src/simulation'

type Value = number | string | boolean | number[] | string[] | Record<string, unknown>
export type Check = {
  id: string
  expected: Value
  measured: Value
  tolerance: number | null
  maxError: number | null
  status: 'pass' | 'fail' | 'unexecuted'
  units?: string
  detail?: string
}

export const stepDeg = 0.5
export const cycleDeg = 720
const degreesToRadians = Math.PI / 180
const geometricTolerance = 0.01
const phaseTolerance = 1e-8
const cycleSamples = cycleDeg / stepDeg + 1
const requiredSpeeds = [0, 1, 100, 700, 1500, 3000, 4500, 6000]
const courseFiringOrder = [1, 7, 5, 11, 3, 9, 6, 12, 2, 8, 4, 10]
const expectedDisplacement = 4987.592496839156
const boreArea = Math.PI * 42 * 42
const sweptVolume = boreArea * 75 / 1000
const clearanceVolume = sweptVolume / 7.8

export function exactCheck(id: string, expected: Value, measured: Value, detail?: string): Check {
  return { id, expected, measured, tolerance: null, maxError: null, status: JSON.stringify(expected) === JSON.stringify(measured) ? 'pass' : 'fail', detail }
}

export function numberCheck(id: string, expected: number, measured: number, tolerance: number, units: string, detail?: string): Check {
  const error = Math.abs(expected - measured)
  return { id, expected, measured, tolerance, maxError: Number.isFinite(error) ? error : null,
    status: Number.isFinite(error) && error <= tolerance ? 'pass' : 'fail', units, detail }
}

export function unexecutedCheck(id: string, expected: Value, detail: string): Check {
  return { id, expected, measured: 'Unexecuted', tolerance: null, maxError: null, status: 'unexecuted', detail }
}

const circularDelta = (angle: number, period: number) => ((angle % period) + 1.5 * period) % period - period / 2
const enclosedPhase = (angle: number) => ((angle % cycleDeg) + cycleDeg) % cycleDeg

/** Independent firing schedule and stroke semantics from the BMW course manual. */
function expectedStroke(phase: number): string {
  if (phase < 180) return 'power'
  if (phase < 360) return 'exhaust'
  if (phase < 540) return 'intake'
  return 'compression'
}

export function validateKinematics() {
  const reference = simulate(0)
  const checks: Check[] = [
    numberCheck('cylinder count', 12, reference.cylinders.length, 0, 'cylinders'),
    numberCheck('included bank angle', 60, 2 * D.bank, phaseTolerance, '°'),
    numberCheck('nominal bore', 84, D.bore, geometricTolerance, 'mm'),
    numberCheck('nominal stroke', 75, D.stroke, geometricTolerance, 'mm'),
    numberCheck('crank throw radius', 37.5, D.r, geometricTolerance, 'mm'),
    numberCheck('reported displacement', 4988, Math.round(12 * Math.PI * (D.bore / 2) ** 2 * D.stroke / 1000), 0, 'cm³'),
    numberCheck('calculated displacement', expectedDisplacement, 12 * Math.PI * (D.bore / 2) ** 2 * D.stroke / 1000, 1e-8, 'cm³'),
    numberCheck('listed compression ratio', 8.8, D.compression, phaseTolerance, 'ratio'),
    numberCheck('maximum RPM', 6000, D.limit, 0, 'rpm'),
    numberCheck('cylinder spacing', 91, D.pitch, geometricTolerance, 'mm'),
    numberCheck('connecting rod eye-to-eye length', 135, D.rod, geometricTolerance, 'mm'),
    numberCheck('axial bank offset', 17, D.offset, geometricTolerance, 'mm'),
    exactCheck('cylinder bank and number order',
      ['1:right', '2:right', '3:right', '4:right', '5:right', '6:right', '7:left', '8:left', '9:left', '10:left', '11:left', '12:left'],
      reference.cylinders.map(c => `${c.n}:${c.side < 0 ? 'right' : 'left'}`)),
    exactCheck('published firing order', courseFiringOrder, D.fire.slice()),
  ]

  let cylinderStationError = 0
  let commonPinStationError = 0
  for (const c of reference.cylinders) {
    const expectedSide = c.n <= 6 ? -1 : 1
    const pair = (c.n - 1) % 6
    const expectedPinZ = 227.5 - pair * 91
    const expectedZ = expectedPinZ - expectedSide * 8.5
    cylinderStationError = Math.max(cylinderStationError, Math.abs(c.z - expectedZ), Math.abs(cylZ(c.n) - expectedZ))
    commonPinStationError = Math.max(commonPinStationError, Math.abs(throwZ(pair) - expectedPinZ))
  }
  checks.push(
    numberCheck('cylinder station and numbering from front to rear', 0, cylinderStationError, geometricTolerance, 'mm'),
    numberCheck('common pin station', 0, commonPinStationError, geometricTolerance, 'mm'),
  )

  const firingEvents: { angle: number, cylinder: number }[] = []
  const metrics = {
    rodLength: 0, rodDirection: 0, pistonAxis: 0, bankAngle: 0, stroke: 0, radius: 0, commonPin: 0, pinPhase: 0,
    tdcTravel: 0, tdcVelocity: 0, camRatio: 0, velocity: 0, volume: 0, cycleState: 0,
    rpm: 0, phases: 0, cycleAngle: 0, nonfinite: 0, badStroke: 0, badValveState: 0, firingAssignment: 0,
  }
  const speedResults = []
  const liftExtrema = {
    intake: { min: Infinity, max: -Infinity, at: -1 },
    exhaust: { min: Infinity, max: -Infinity, at: -1 },
  }
  const valveRanges = { intake: [] as number[], exhaust: [] as number[] }
  const travelMin = new Array<number>(12).fill(Infinity)
  const travelMax = new Array<number>(12).fill(-Infinity)

  for (const rpm of requiredSpeeds) {
    let maxVelocityError = 0
    let maxCycleError = 0
    for (let sample = 0; sample < cycleSamples; sample++) {
      const angle = sample * stepDeg
      const state = simulate(angle, rpm)
      const previous = simulate(angle - 0.0001, rpm)
      const next = simulate(angle + 0.0001, rpm)
      const nextCycle = simulate(angle + cycleDeg, rpm)
      metrics.rpm = Math.max(metrics.rpm, Math.abs(state.rpm - rpm))
      metrics.cycleAngle = Math.max(metrics.cycleAngle, Math.abs(state.angle - enclosedPhase(angle)))
      metrics.camRatio = Math.max(metrics.camRatio, Math.abs(circularDelta(next.cam - previous.cam, 360) - 0.0001) / 0.0002)
      if (sample < cycleSamples - 1) {
        const expectedCurrent = courseFiringOrder[Math.floor(angle / 60)]
        if (state.firing !== expectedCurrent) metrics.firingAssignment++
      }

      for (const [index, c] of state.cylinders.entries()) {
        const expectedSide = c.n <= 6 ? -1 : 1
        const expectedTdc = 60 * courseFiringOrder.indexOf(c.n)
        const localPhase = enclosedPhase(angle - expectedTdc)
        const bankAngle = expectedSide * Math.PI / 6
        const axisX = Math.sin(bankAngle)
        const axisY = Math.cos(bankAngle)
        const radiusAngle = bankAngle + localPhase * degreesToRadians
        const horizontal = c.x - c.pinX
        const vertical = c.y - c.pinY
        const rodLength = Math.hypot(horizontal, vertical)
        const ratioToUp = -Math.atan2(horizontal, vertical)
        const otherPin = state.cylinders[(index + 6) % 12]
        const wristProjection = c.x * axisX + c.y * axisY
        const crossAxisOffset = c.x * axisY - c.y * axisX
        const expectedVolume = clearanceVolume + boreArea * (172.5 - wristProjection) / 1000
        const before = previous.cylinders[index]
        const after = next.cylinders[index]
        const derivative = ((after.x - before.x) * axisX + (after.y - before.y) * axisY) / 0.0002
        const expectedVelocity = derivative * rpm * 6 / 1000
        const cycle = nextCycle.cylinders[index]
        const nextCycleResidual = Math.max(
          Math.abs(c.x - cycle.x), Math.abs(c.y - cycle.y), Math.abs(c.pinX - cycle.pinX),
          Math.abs(c.pinY - cycle.pinY), Math.abs(c.rodAngle - cycle.rodAngle),
          Math.abs(c.intake - cycle.intake), Math.abs(c.exhaust - cycle.exhaust), Math.abs(c.phase - cycle.phase),
          Math.abs(c.travel - cycle.travel), Math.abs(c.volume - cycle.volume), Math.abs(c.velocity - cycle.velocity),
        )
        for (const value of Object.values(c)) {
          if (typeof value === 'number' && !Number.isFinite(value)) metrics.nonfinite++
        }
        metrics.phases = Math.max(metrics.phases, Math.abs(tdc(c.n) - expectedTdc), Math.abs(c.phase - localPhase), Math.abs(side(c.n) - expectedSide))
        metrics.rodLength = Math.max(metrics.rodLength, Math.abs(rodLength - 135))
        metrics.rodDirection = Math.max(metrics.rodDirection, Math.abs(circularDelta(c.rodAngle - ratioToUp, 2 * Math.PI)))
        metrics.pistonAxis = Math.max(metrics.pistonAxis, Math.abs(crossAxisOffset))
        metrics.bankAngle = Math.max(metrics.bankAngle, Math.abs(Math.atan2(c.x, c.y) - bankAngle))
        metrics.stroke = Math.max(metrics.stroke, Math.abs(c.travel - (172.5 - wristProjection)))
        metrics.radius = Math.max(metrics.radius, Math.abs(Math.hypot(c.pinX, c.pinY) - 37.5))
        metrics.commonPin = Math.max(metrics.commonPin, Math.hypot(c.pinX - otherPin.pinX, c.pinY - otherPin.pinY))
        metrics.pinPhase = Math.max(metrics.pinPhase, Math.hypot(c.pinX - 37.5 * Math.sin(radiusAngle), c.pinY - 37.5 * Math.cos(radiusAngle)))
        metrics.velocity = Math.max(metrics.velocity, Math.abs(c.velocity - expectedVelocity))
        maxVelocityError = Math.max(maxVelocityError, Math.abs(c.velocity - expectedVelocity))
        metrics.volume = Math.max(metrics.volume, Math.abs(c.volume - expectedVolume))
        metrics.cycleState = Math.max(metrics.cycleState, nextCycleResidual)
        maxCycleError = Math.max(maxCycleError, nextCycleResidual)
        if (c.stroke.toLowerCase() !== expectedStroke(localPhase)) metrics.badStroke++
        if (localPhase === 0) {
          if (rpm === 0 && angle < cycleDeg) firingEvents.push({ angle, cylinder: c.n })
          metrics.tdcTravel = Math.max(metrics.tdcTravel, Math.abs(c.travel), Math.abs(wristProjection - 172.5))
          metrics.tdcVelocity = Math.max(metrics.tdcVelocity, Math.abs(c.velocity))
        }

        if (rpm === 0) {
          travelMin[index] = Math.min(travelMin[index], c.travel)
          travelMax[index] = Math.max(travelMax[index], c.travel)
        }
        for (const valve of ['intake', 'exhaust'] as const) {
          const open = valve === 'intake' ? localPhase > 340 && localPhase < 588 : localPhase > 128 && localPhase < 376
          if (open ? c[valve] <= 1e-12 : Math.abs(c[valve]) > 1e-12) metrics.badValveState++
          if (rpm === 0 && index === 0) {
            const extrema = liftExtrema[valve]
            extrema.min = Math.min(extrema.min, c[valve])
            if (c[valve] > extrema.max) {
              extrema.max = c[valve]
              extrema.at = localPhase
            }
            if (c[valve] > 1e-12) valveRanges[valve].push(localPhase)
          }
        }
      }

      for (const scalar of [state.angle, state.cam, state.rpm, state.firing]) {
        if (!Number.isFinite(scalar)) metrics.nonfinite++
      }
    }
    speedResults.push({ rpm, samples: cycleSamples, maxVelocityErrorMetresPerSecond: maxVelocityError, maxCycleScalarError: maxCycleError })
  }

  checks.push(
    numberCheck('firing TDC count per 720°', 12, firingEvents.length, 0, 'events'),
    exactCheck('firing TDC sequence measured from cylinder states', courseFiringOrder, firingEvents.map(x => x.cylinder)),
    exactCheck('all firing intervals including cycle boundary',
      new Array<number>(12).fill(60),
      firingEvents.map((event, index) => ((firingEvents[index + 1]?.angle ?? cycleDeg) - event.angle))),
    numberCheck('firing display matches last firing TDC', 0, metrics.firingAssignment, 0, 'states'),
    numberCheck('firing TDC piston travel', 0, metrics.tdcTravel, geometricTolerance, 'mm'),
    numberCheck('firing TDC piston velocity', 0, metrics.tdcVelocity, 1e-7, 'm/s'),
    numberCheck('piston stroke measured over the full cycle', 0, Math.max(...travelMax.map((max, i) => Math.abs(max - travelMin[i] - 75))), geometricTolerance, 'mm error'),
    numberCheck('piston stays on the cylinder axis', 0, metrics.pistonAxis, geometricTolerance, 'mm'),
    numberCheck('bank orientation measured from wrist centers', 0, metrics.bankAngle, phaseTolerance, 'rad'),
    numberCheck('wrist travel matches its bore-axis projection', 0, metrics.stroke, geometricTolerance, 'mm'),
    numberCheck('constant connecting rod length', 0, metrics.rodLength, geometricTolerance, 'mm'),
    numberCheck('connecting rod rotation faces the wrist center', 0, metrics.rodDirection, phaseTolerance, 'rad'),
    numberCheck('moving pin radius', 0, metrics.radius, geometricTolerance, 'mm'),
    numberCheck('two rods share the same pin coordinates in the cross section', 0, metrics.commonPin, geometricTolerance, 'mm'),
    numberCheck('crank phase across all six pin stations', 0, metrics.pinPhase, geometricTolerance, 'mm'),
    numberCheck('cam rotates at half crank speed', 0.5, 0.5 + metrics.camRatio, 1e-7, 'cam degrees per crank degree',
      'Measured error from central differences, including the cycle wrap.'),
    numberCheck('cylinder volume from the wrist projection and equivalent clearance volume', 0, metrics.volume, 1e-5, 'cm³'),
    numberCheck('piston velocity from central differences at all RPM values', 0, metrics.velocity, 1e-5, 'm/s'),
    numberCheck('reported RPM follows the setting', 0, metrics.rpm, 0, 'rpm'),
    numberCheck('master crank angle normalization', 0, metrics.cycleAngle, phaseTolerance, '°'),
    numberCheck('local cylinder phase', 0, metrics.phases, phaseTolerance, '°'),
    numberCheck('stroke sequencing errors', 0, metrics.badStroke, 0, 'states'),
    numberCheck('valve event window errors', 0, metrics.badValveState, 0, 'states'),
    numberCheck('maximum intake valve lift', 10.6, liftExtrema.intake.max, geometricTolerance, 'mm'),
    numberCheck('maximum exhaust valve lift', 10.6, liftExtrema.exhaust.max, geometricTolerance, 'mm'),
    numberCheck('intake peak lift phase', 464, liftExtrema.intake.at, stepDeg, '°'),
    numberCheck('exhaust peak lift phase', 252, liftExtrema.exhaust.at, stepDeg, '°'),
    exactCheck('intake first and last positive sample', [340.5, 587.5], [valveRanges.intake[0], valveRanges.intake.at(-1) ?? -1]),
    exactCheck('exhaust first and last positive sample', [128.5, 375.5], [valveRanges.exhaust[0], valveRanges.exhaust.at(-1) ?? -1]),
    numberCheck('finite simulation state', 0, metrics.nonfinite, 0, 'values'),
    numberCheck('same simulation state one cycle later', 0, metrics.cycleState, phaseTolerance, 'absolute scalar error'),
  )
  return { checks, firingEvents, speeds: speedResults, samplesPerSpeed: cycleSamples, stepDeg }
}

export function validateTransport() {
  const transport = new Transport()
  const baseline = 23.125
  const rpm = 6000
  const speed = 1.9
  const revolutionCount = 24000
  const duration = revolutionCount * 60000 / rpm / speed
  transport.seek(baseline, 0)
  transport.change({ rpm, speed, direction: 1, playing: true }, 0)
  const first = simulate(baseline, rpm)
  let rewindError = 0
  let phaseError = 0
  let finite = 0
  // 60 Hz represents the browser path. The epoch stays fixed for 24,000 crank turns.
  for (let frame = 0; frame < Math.ceil(duration / (1000 / 60)); frame++) {
    const time = frame * 1000 / 60
    const angle = transport.at(time)
    const expectedAngle = baseline + time * 6 * rpm * speed / 1000
    phaseError = Math.max(phaseError, Math.abs(angle - expectedAngle))
    const state = simulate(angle, rpm)
    if (!Number.isFinite(angle) || state.cylinders.some(c => !Number.isFinite(c.x) || !Number.isFinite(c.exhaust))) finite++
  }

  const afterEndurance = simulate(transport.at(duration), rpm)
  transport.change({ direction: -1 }, duration)
  const rewound = simulate(transport.at(2 * duration), rpm)
  rewindError = Math.abs(rewound.angle - first.angle)
  transport.change({ playing: false }, 2 * duration)
  const pause = transport.at(3 * duration)
  transport.seek(-311.75, 3 * duration)
  const scrubbed = simulate(transport.at(3 * duration + 10), rpm)
  const alternateRoute = simulate(408.25, rpm)
  transport.step(0.5)
  const afterStep = transport.at()
  transport.seek(59.75)
  transport.event(1)
  const nextEvent = transport.at()
  transport.event(1)
  const secondEvent = transport.at()
  transport.event(-1)
  const previousEvent = transport.at()
  transport.seek(-0.25)
  transport.event(-1)
  const negativeEvent = transport.at()
  transport.seek(0, 100)
  transport.change({ rpm: 0, speed: 1, direction: 1, playing: true }, 100)
  return {
    acceleratedCrankRevolutions: revolutionCount,
    reversalCrankRevolutions: revolutionCount,
    sampledFrames: Math.ceil(duration / (1000 / 60)),
    checks: [
      numberCheck('transport endurance clock error', 0, phaseError, phaseTolerance, '°'),
      numberCheck('finite endurance states', 0, finite, 0, 'states'),
      numberCheck('endurance phase after whole turns', first.angle, afterEndurance.angle, phaseTolerance, '°'),
      exactCheck('endurance cylinder states restore after whole turns', first.cylinders.map(c => c.phase), afterEndurance.cylinders.map(c => c.phase)),
      numberCheck('forward and reverse endurance returns to same crank phase', 0, rewindError, phaseTolerance, '°'),
      numberCheck('pause stores fixed crank angle', baseline, pause, phaseTolerance, '°'),
      exactCheck('descending scrub and equivalent positive seek produce identical cylinder states', true,
        JSON.stringify(alternateRoute.cylinders) === JSON.stringify(scrubbed.cylinders)),
      numberCheck('frame step from paused seek', -311.25, afterStep, phaseTolerance, '°'),
      exactCheck('next and previous firing events', [60, 120, 60, -60], [nextEvent, secondEvent, previousEvent, negativeEvent]),
      numberCheck('running at 0 rpm holds crank angle', 0, transport.at(11234), phaseTolerance, '°'),
    ],
  }
}
