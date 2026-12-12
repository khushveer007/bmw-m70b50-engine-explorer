import { D, RAD, tdc } from './spec'
import { cylinder, type State, type Stroke } from './simulation'
import './telemetry.css'

const cycle = 720
const plot = { width: 300, height: 122, left: 32, right: 268, top: 12, bottom: 96 }
const scales = {
  travel: { label: 'Piston travel', units: 'mm', maximum: D.stroke },
  intake: { label: 'Intake lift', units: 'mm', maximum: D.lift },
  exhaust: { label: 'Exhaust lift', units: 'mm', maximum: D.lift },
} as const
type Series = keyof typeof scales

const strokes: Record<Stroke, string> = { Power: 'PWR', Exhaust: 'EXH', Intake: 'INT', Compression: 'CMP' }
const seriesNames = Object.keys(scales) as Series[]
const plotX = (angle: number) => plot.left + angle / cycle * (plot.right - plot.left)
const plotY = (value: number, maximum: number) => plot.bottom - value / maximum * (plot.bottom - plot.top)
const displayNumber = (value: number, digits: number) => (Math.abs(value) < 0.5 * 10 ** -digits ? 0 : value).toFixed(digits)
const padCylinder = (number: number) => String(number).padStart(2, '0')

function axisMarkup() {
  const levels = [0, 1 / 3, 2 / 3, 1].map(part => {
    const y = plotY(part, 1)
    return `<text x="24" y="${y}" text-anchor="end" dominant-baseline="middle">${(part * D.stroke).toFixed(0)}</text>
      <line x1="${plot.left}" x2="${plot.right}" y1="${y}" y2="${y}"/>
      <text x="276" y="${y}" dominant-baseline="middle">${displayNumber(part * D.lift, part === 0 ? 0 : 1)}</text>`
  }).join('')
  const ticks = [0, 180, 360, 540, 720].map(angle => {
    const x = plotX(angle)
    return `<line x1="${x}" x2="${x}" y1="${plot.top}" y2="${plot.bottom}"/>
      <text x="${x}" y="115" text-anchor="middle">${angle}°</text>`
  }).join('')
  return `<g class="tele-grid">${levels}${ticks}</g>`
}

function graphMarkup() {
  return `<div class="tele-graph-seek" tabindex="0" role="slider" aria-label="Seek crankshaft angle"
      aria-valuemin="0" aria-valuemax="${cycle}" aria-valuenow="0" title="Seek by clicking or dragging the graph">
    <svg class="tele-chart" viewBox="0 0 ${plot.width} ${plot.height}" aria-hidden="true" focusable="false">
      ${axisMarkup()}
      ${seriesNames.map(name => `<path class="tele-curve tele-${name}" data-curve="${name}" />`).join('')}
      <g class="tele-marker">
        <line x1="0" x2="0" y1="${plot.top}" y2="${plot.bottom}"/>
        ${seriesNames.map(name => `<circle class="tele-${name}" data-dot="${name}" r="2.5" />`).join('')}
      </g>
    </svg>
  </div>
  <div class="tele-legend">
    ${seriesNames.map(name => `<span class="tele-${name}"><i></i>${scales[name].label}</span>`).join('')}
  </div>
  <div class="tele-chart-note">Travel · left axis <span>Valve lift · right axis</span></div>`
}

function cylinderButtons(start: number) {
  return Array.from({ length: 6 }, (_, index) => {
    const number = start + index
    return `<button type="button" class="tele-cylinder" data-cylinder="${number}" aria-pressed="false">
      <span class="tele-cylinder-number">${padCylinder(number)}</span>
      <span class="tele-cylinder-stroke"></span>
      <i aria-hidden="true"></i>
    </button>`
  }).join('')
}

function readout(label: string, key: string, unit = '', description = '') {
  return `<div class="tele-readout">
    <dt${description ? ` title="${description}"` : ''}>${label}</dt>
    <dd><span data-value="${key}"></span>${unit ? `<small>${unit}</small>` : ''}</dd>
  </div>`
}

export class Telemetry {
  private readonly panel: HTMLElement
  private readonly graph: HTMLDivElement
  private readonly marker: SVGGElement
  private readonly values: Record<string, HTMLElement>
  private readonly curves: Record<Series, SVGPathElement>
  private readonly dots: Record<Series, SVGCircleElement>
  private readonly cylinders: HTMLButtonElement[]
  private readonly firingEvents: HTMLButtonElement[]
  private readonly strokeLabel: HTMLElement
  private selected = 0
  private angle = 0

  constructor(host: HTMLElement, selectCylinder: (n: number) => void, seek: (angle: number) => void) {
    this.panel = document.createElement('div')
    this.panel.className = 'tele-panel'
    this.panel.innerHTML = `
      <section class="tele-section tele-overview" aria-label="Engine state">
        <dl class="tele-summary">
          ${readout('Engine speed', 'rpm', 'RPM')}
          ${readout('Crank angle', 'crank', '°')}
          ${readout('Cam angle', 'cam', '°')}
          ${readout('Last TDC', 'firing')}
        </dl>
      </section>
      <section class="tele-section">
        <div class="tele-section-heading"><h3>Cylinder banks</h3><span>Front to rear</span></div>
        <div class="tele-bank"><span>Right bank</span><div>${cylinderButtons(1)}</div></div>
        <div class="tele-bank"><span>Left bank</span><div>${cylinderButtons(7)}</div></div>
        <div class="tele-stroke-key">
          ${Object.keys(strokes).map(stroke => `<span data-stroke="${stroke}"><i></i>${stroke}</span>`).join('')}
        </div>
      </section>
      <section class="tele-section">
        <div class="tele-section-heading">
          <h3 data-value="selected">Cylinder 01</h3><span class="tele-selected-stroke"></span>
        </div>
        <dl class="tele-measures">
          ${readout('Piston from TDC', 'travel', 'mm')}
          ${readout('Piston velocity', 'velocity', 'm/s', 'Positive toward the cylinder head')}
          ${readout('Rod inclination', 'rod', '°', 'Relative to the cylinder axis. Positive counterclockwise from the front.')}
          ${readout('Cylinder volume', 'volume', 'cm³', 'Swept volume at the current position plus equivalent clearance volume')}
          ${readout('Intake valve lift', 'intake', 'mm')}
          ${readout('Exhaust valve lift', 'exhaust', 'mm')}
        </dl>
      </section>
      <section class="tele-section">
        <div class="tele-section-heading"><h3>Motion profile</h3><span>mm vs. crank angle</span></div>
        ${graphMarkup()}
      </section>
      <section class="tele-section">
        <div class="tele-section-heading"><h3>Firing sequence</h3><span>Firing TDC</span></div>
        <div class="tele-firing">
          ${D.fire.map(number => `<button type="button" class="tele-firing-event" data-event="${number}"
            aria-label="Seek cylinder ${number} firing TDC at ${tdc(number)} degrees">
            <strong>${padCylinder(number)}</strong><small>${tdc(number)}°</small>
          </button>`).join('')}
        </div>
      </section>`
    host.append(this.panel)

    this.graph = this.panel.querySelector<HTMLDivElement>('.tele-graph-seek')!
    this.marker = this.panel.querySelector<SVGGElement>('.tele-marker')!
    this.strokeLabel = this.panel.querySelector<HTMLElement>('.tele-selected-stroke')!
    this.values = Object.fromEntries(Array.from(this.panel.querySelectorAll<HTMLElement>('[data-value]'),
      element => [element.dataset.value!, element]))
    this.curves = Object.fromEntries(seriesNames.map(name =>
      [name, this.graph.querySelector<SVGPathElement>(`[data-curve="${name}"]`)!])) as typeof this.curves
    this.dots = Object.fromEntries(seriesNames.map(name =>
      [name, this.graph.querySelector<SVGCircleElement>(`[data-dot="${name}"]`)!])) as typeof this.dots
    this.cylinders = Array.from(this.panel.querySelectorAll<HTMLButtonElement>('.tele-cylinder'))
    this.firingEvents = Array.from(this.panel.querySelectorAll<HTMLButtonElement>('.tele-firing-event'))

    for (const button of this.cylinders) button.addEventListener('click', () => selectCylinder(Number(button.dataset.cylinder)))
    for (const button of this.firingEvents) button.addEventListener('click', () => {
      seek(tdc(Number(button.dataset.event)))
    })

    const limitAngle = (angle: number) => Math.max(0, Math.min(cycle, angle))
    const seekPointer = (event: PointerEvent) => {
      const bounds = this.graph.getBoundingClientRect()
      const x = (event.clientX - bounds.left) / bounds.width * plot.width
      const angle = limitAngle((x - plot.left) * cycle / (plot.right - plot.left))
      seek(Math.round(angle * 2) / 2)
    }
    this.graph.addEventListener('pointerdown', event => {
      if (event.button !== 0) return
      this.graph.setPointerCapture(event.pointerId)
      seekPointer(event)
    })
    this.graph.addEventListener('pointermove', event => {
      if (this.graph.hasPointerCapture(event.pointerId)) seekPointer(event)
    })
    this.graph.addEventListener('keydown', event => {
      const increment = event.shiftKey ? 10 : 0.5
      const angles: Record<string, number> = {
        ArrowLeft: this.angle - increment,
        ArrowDown: this.angle - increment,
        ArrowRight: this.angle + increment,
        ArrowUp: this.angle + increment,
        PageDown: this.angle - 60,
        PageUp: this.angle + 60,
        Home: 0,
        End: cycle,
      }
      const next = angles[event.key]
      if (next === undefined) return
      event.preventDefault()
      event.stopPropagation()
      seek(limitAngle(next))
    })
  }

  private drawCurves(selected: number) {
    const samples = Array.from({ length: 361 }, (_, index) => cylinder(index * 2, selected))
    for (const name of seriesNames) {
      const d = samples.map((sample, index) => {
        const x = plotX(index * 2).toFixed(2)
        const y = plotY(sample[name], scales[name].maximum).toFixed(2)
        return `${index === 0 ? 'M' : 'L'}${x},${y}`
      }).join('')
      this.curves[name].setAttribute('d', d)
    }
  }

  update(state: State, n: number) {
    const current = state.cylinders[n - 1] ?? state.cylinders[0]
    if (!current) return
    const selected = current.n
    if (selected !== this.selected) {
      this.drawCurves(selected)
      this.selected = selected
      this.values.selected.textContent = `Cylinder ${padCylinder(selected)}`
    }

    const values = {
      rpm: displayNumber(state.rpm, 0),
      crank: displayNumber(state.angle, 1),
      cam: displayNumber(state.cam, 1),
      firing: padCylinder(state.firing),
      travel: displayNumber(current.travel, 2),
      velocity: displayNumber(current.velocity, 2),
      rod: displayNumber(current.rodAngle / RAD + current.side * D.bank, 2),
      volume: displayNumber(current.volume, 2),
      intake: displayNumber(current.intake, 2),
      exhaust: displayNumber(current.exhaust, 2),
    }
    for (const [key, value] of Object.entries(values)) {
      if (this.values[key].textContent !== value) this.values[key].textContent = value
    }
    if (this.strokeLabel.dataset.stroke !== current.stroke) {
      this.strokeLabel.dataset.stroke = current.stroke
      this.strokeLabel.textContent = current.stroke
    }

    this.angle = state.angle
    const markerX = plotX(this.angle)
    this.marker.setAttribute('transform', `translate(${markerX.toFixed(2)} 0)`)
    this.graph.setAttribute('aria-valuenow', values.crank)
    this.graph.setAttribute('aria-valuetext', `${values.crank} degrees`)
    for (const name of seriesNames) this.dots[name].setAttribute('cy', plotY(current[name], scales[name].maximum).toFixed(2))

    for (const [index, button] of this.cylinders.entries()) {
      const motion = state.cylinders[index]
      const selectedStatus = String(motion.n === selected)
      if (button.getAttribute('aria-pressed') !== selectedStatus) button.setAttribute('aria-pressed', selectedStatus)
      if (button.dataset.stroke !== motion.stroke) {
        button.dataset.stroke = motion.stroke
        button.querySelector<HTMLElement>('.tele-cylinder-stroke')!.textContent = strokes[motion.stroke]
        button.title = `Cylinder ${motion.n} · ${motion.stroke}`
        button.setAttribute('aria-label', `Cylinder ${motion.n}, ${motion.stroke} stroke`)
      }
      button.style.setProperty('--tele-progress', String((motion.phase % 180) / 180))
    }
    for (const [index, button] of this.firingEvents.entries()) {
      const isCurrent = D.fire[index] === state.firing
      if (isCurrent && !button.hasAttribute('aria-current')) button.setAttribute('aria-current', 'step')
      if (!isCurrent && button.hasAttribute('aria-current')) button.removeAttribute('aria-current')
    }
  }
}
