import { D, RAD } from '../spec';

export interface TrackPoint {
  x: number;
  y: number;
  heading: number;
}

interface TrackSegment {
  length: number;
  sample(distance: number): TrackPoint;
}

export interface Wheel {
  x: number;
  y: number;
  /** Positive for a driven wheel. Negative for a reverse wrap over the belt's back. */
  radius: number;
  name: string;
}

interface SpanEnd {
  x: number;
  y: number;
  radial: number;
}

const TAU = Math.PI * 2;
export const wrap = (value: number, period: number) => ((value % period) + period) % period;

/** A straight common tangent between two signed pulley pitch circles. */
function tangent(from: Wheel, to: Wheel): [SpanEnd, SpanEnd] {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const span = Math.hypot(dx, dy);
  const difference = to.radius - from.radius;
  if (Math.abs(difference) >= span) {
    throw new RangeError(`Pitch circles for ${from.name} and ${to.name} have no common tangent`);
  }
  const direction = Math.atan2(dy, dx) + Math.asin(difference / span);
  const normal = direction + Math.PI / 2;
  const end = (wheel: Wheel): SpanEnd => ({
    x: wheel.x + wheel.radius * Math.cos(normal),
    y: wheel.y + wheel.radius * Math.sin(normal),
    radial: normal + (wheel.radius < 0 ? Math.PI : 0),
  });
  return [end(from), end(to)];
}

function pulleyArc(wheel: Wheel, start: number, end: number): TrackSegment {
  const sign = Math.sign(wheel.radius);
  const radius = Math.abs(wheel.radius);
  return {
    length: radius * wrap((start - end) * sign, TAU),
    sample(distance) {
      const angle = start - (distance / radius) * sign;
      return {
        x: wheel.x + radius * Math.cos(angle),
        y: wheel.y + radius * Math.sin(angle),
        heading: angle - sign * Math.PI / 2,
      };
    },
  };
}

function upperBound(sorted: number[], value: number) {
  let lo = 0;
  let hi = sorted.length - 1;
  while (hi - lo > 1) {
    const mid = (hi + lo) >> 1;
    if (sorted[mid] <= value) lo = mid;
    else hi = mid;
  }
  return lo;
}

function spanSegment(start: SpanEnd, end: SpanEnd, inward: number): TrackSegment {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const length = Math.hypot(dx, dy);
  const xNormal = dy / length;
  const yNormal = -dx / length;
  if (inward === 0) {
    const heading = Math.atan2(dy, dx);
    return {
      length,
      sample(distance) {
        return { x: start.x + distance * dx / length, y: start.y + distance * dy / length, heading };
      },
    };
  }

  // The sprung shoe pulls the chain inward with tangency at the two pitch circles.
  const evaluate = (t: number): TrackPoint => {
    const bow = inward * Math.sin(Math.PI * t) ** 2;
    const bowDerivative = inward * Math.PI * Math.sin(TAU * t);
    return {
      x: start.x + t * dx + bow * xNormal,
      y: start.y + t * dy + bow * yNormal,
      heading: Math.atan2(dy + bowDerivative * yNormal, dx + bowDerivative * xNormal),
    };
  };
  const segments = 192;
  const lengths = [0];
  let previous = evaluate(0);
  for (let i = 1; i <= segments; i++) {
    const next = evaluate(i / segments);
    lengths.push(lengths[i - 1] + Math.hypot(next.x - previous.x, next.y - previous.y));
    previous = next;
  }
  return {
    length: lengths[segments],
    sample(distance) {
      const i = upperBound(lengths, distance);
      const local = (distance - lengths[i]) / (lengths[i + 1] - lengths[i]);
      return evaluate((i + local) / segments);
    },
  };
}

export interface TrackLayout {
  totalLength: number;
  arcStart: number[];
  arcEnd: number[];
  entryAngle: number[];
  sample(distance: number): TrackPoint;
}

export function trackLayout(wheels: Wheel[], curvedSpan = -1, bow = 0): TrackLayout {
  const spans = wheels.map((wheel, index) => tangent(wheel, wheels[(index + 1) % wheels.length]));
  const stops = [0];
  const sections: TrackSegment[] = [];
  const arcStart: number[] = [];
  const arcEnd: number[] = [];
  const entryAngle: number[] = [];
  for (let i = 0; i < wheels.length; i++) {
    const enter = spans[(i + wheels.length - 1) % wheels.length][1];
    const [leave, arrival] = spans[i];
    const arc = pulleyArc(wheels[i], enter.radial, leave.radial);
    arcStart.push(stops[stops.length - 1]);
    entryAngle.push(enter.radial);
    sections.push(arc);
    stops.push(stops[stops.length - 1] + arc.length);
    arcEnd.push(stops[stops.length - 1]);
    const span = spanSegment(leave, arrival, i === curvedSpan ? bow : 0);
    sections.push(span);
    stops.push(stops[stops.length - 1] + span.length);
  }
  const totalLength = stops[stops.length - 1];
  return {
    totalLength,
    arcStart,
    arcEnd,
    entryAngle,
    sample(distance) {
      const local = wrap(distance, totalLength);
      const section = upperBound(stops, local);
      return sections[section].sample(local - stops[section]);
    },
  };
}

export function timingLayout() {
  const pitch = 9.525;
  const toothCounts = [19, 38, 38];
  // Arc-equivalent pitch-circle approximation around round sprockets.
  const pitchRadius = toothCounts.map(teeth => pitch * teeth / TAU);
  const camX = D.cam * Math.sin(D.bank * RAD);
  const camY = D.cam * Math.cos(D.bank * RAD);
  const wheels: Wheel[] = [
    { x: 0, y: 0, radius: pitchRadius[0], name: 'Crankshaft timing sprocket' },
    { x: -camX, y: camY, radius: pitchRadius[1], name: 'Camshaft sprocket · 1–6' },
    { x: camX, y: camY, radius: pitchRadius[2], name: 'Camshaft sprocket · 7–12' },
  ];
  const slackSpan = 0;
  const nominal = trackLayout(wheels);
  // An even number is required for alternating inner and outer link plates.
  const count = 2 * Math.ceil((nominal.totalLength + 2) / (2 * pitch));
  let lo = 0;
  let hi = 90;
  for (let i = 0; i < 40; i++) {
    const mid = (hi + lo) / 2;
    if (trackLayout(wheels, slackSpan, mid).totalLength < count * pitch) lo = mid;
    else hi = mid;
  }
  const bow = (hi + lo) / 2;
  const path = trackLayout(wheels, slackSpan, bow);
  const sprockets = wheels.map((wheel, i) => ({
    ...wheel,
    teeth: toothCounts[i],
    pocketZero: wrap(path.entryAngle[i] + path.arcStart[i] / wheel.radius, TAU / toothCounts[i]),
  }));
  return { path, totalLength: path.totalLength, pitch, count, sprockets, bow, z: D.timingZ };
}

export const ACCESSORY_WHEELS = {
  crankFront: { x: 0, y: 0, radius: 64, name: 'Crank belt pulley · front' },
  crankRear: { x: 0, y: 0, radius: 64, name: 'Crank belt pulley · rear' },
  water: { x: 48, y: 116, radius: 49, name: 'Water pump pulley' },
  ac: { x: -212, y: 0, radius: 53, name: 'A/C compressor pulley' },
  alt: { x: 219, y: 26, radius: 29, name: 'Alternator pulley' },
  tandem: { x: 173, y: -111, radius: 54, name: 'Hydraulic pump pulley' },
  leftIdler: { x: -113, y: 14, radius: -34, name: 'A/C belt tensioner pulley' },
  rightIdler: { x: 111, y: -5, radius: -35, name: 'Alternator belt tensioner pulley' },
} satisfies Record<string, Wheel>;

export function beltLayouts() {
  const w = ACCESSORY_WHEELS;
  // The forward belt leaves a clear span between the rear belt and timing cover.
  const drives = [
    {
      name: 'Coolant pump and A/C belt', z: 354, ribs: 5,
      wheels: [w.crankRear, w.leftIdler, w.ac, w.water],
    },
    {
      name: 'Alternator and hydraulic pump belt', z: 380, ribs: 5,
      wheels: [w.crankFront, w.rightIdler, w.alt, w.tandem],
    },
  ];
  return drives.map(drive => ({
    ...drive,
    path: trackLayout(drive.wheels),
    driveRadius: drive.wheels[0].radius,
  }));
}

export function wheelAngle(crankDegrees: number, wheel: Wheel, driveRadius: number) {
  return -(crankDegrees * RAD * driveRadius / wheel.radius) % TAU;
}
