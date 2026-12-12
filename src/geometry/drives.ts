import {
  BufferGeometry, CylinderGeometry, ExtrudeGeometry, Float32BufferAttribute, LatheGeometry,
  Path, Shape, Vector2, Vector3,
  type Group, type Object3D,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Assembly, Mat, V } from '../assembly';
import { RAD } from '../spec';
import { ACCESSORY_WHEELS, beltLayouts, timingLayout, wheelAngle, wrap, type TrackLayout, type Wheel } from './drivePaths';

type XY = [number, number];
type ProfilePoint = [radius: number, z: number];
const TAU = Math.PI * 2;

function roundedShape(points: XY[], radius: number) {
  const shape = new Shape();
  for (let i = 0; i < points.length; i++) {
    const [px, py] = points[(i + points.length - 1) % points.length];
    const [x, y] = points[i];
    const [nx, ny] = points[(i + 1) % points.length];
    const a = Math.hypot(px - x, py - y);
    const b = Math.hypot(nx - x, ny - y);
    const t = Math.min(radius, a * 0.42, b * 0.42);
    const fromX = x + (px - x) * t / a;
    const fromY = y + (py - y) * t / a;
    if (i === 0) shape.moveTo(fromX, fromY);
    else shape.lineTo(fromX, fromY);
    shape.quadraticCurveTo(x, y, x + (nx - x) * t / b, y + (ny - y) * t / b);
  }
  shape.closePath();
  return shape;
}

function hole(shape: Shape, x: number, y: number, radius: number) {
  const path = new Path();
  path.absarc(x, y, radius, 0, TAU, true);
  shape.holes.push(path);
}

function extrusion(shape: Shape, depth: number, bevel: number, curveSegments = 10, bevelSegments = 2) {
  return new ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments,
    curveSegments,
  });
}

function plate(a: Assembly, part: Object3D, shape: Shape, mat: Mat, depth: number, z: number, bevel: number) {
  return a.mesh(part, extrusion(shape, depth, bevel), mat, [0, 0, z]);
}

function radialProfile(a: Assembly, parent: Object3D, mat: Mat, points: ProfilePoint[], pos: V, segments = 56) {
  const profile = points.map(([r, z]) => new Vector2(r, z));
  profile.push(profile[0].clone());
  const geo = new LatheGeometry(profile, segments).rotateX(Math.PI / 2);
  return a.mesh(parent, geo, mat, pos);
}

function boltCircle(a: Assembly, parent: Object3D, count: number, radius: number, z: number, r: number, phase = 0) {
  for (let i = 0; i < count; i++) {
    const angle = phase + i * TAU / count;
    a.bolt(parent, [Math.cos(angle) * radius, Math.sin(angle) * radius, z], r, 'z');
  }
}

function polarShape(samples: Array<[number, number]>) {
  const shape = new Shape();
  samples.forEach(([angle, radius], i) => {
    const x = radius * Math.cos(angle);
    const y = radius * Math.sin(angle);
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  });
  shape.closePath();
  return shape;
}

/** Pitch-root pockets and rounded tooth shoulders on a single, bored plate. */
function sprocketProfile(radius: number, teeth: number, zero: number, shaftRadius: number, bored: boolean) {
  const samples: Array<[number, number]> = [];
  const tooth = TAU / teeth;
  const pocketRadius = 3.55;
  for (let t = 0; t < teeth; t++) {
    for (let i = 0; i < 16; i++) {
      const step = i / 16;
      const offset = Math.min(step, 1 - step) * tooth;
      // Recess each pocket by the intersection of a circle at roller pitch radius with a radial ray.
      const perpendicular = radius * Math.sin(offset);
      const baseline = radius * Math.cos(offset);
      const r = perpendicular < pocketRadius
        ? baseline - Math.sqrt(pocketRadius ** 2 - perpendicular ** 2)
        : radius + 1.85 * Math.sin((step - 0.25) * Math.PI * 2) ** 2;
      samples.push([zero + (t + step) * tooth, r]);
    }
  }
  const shape = polarShape(samples);
  hole(shape, 0, 0, shaftRadius);
  if (bored) {
    for (let i = 0; i < 6; i++) {
      const angle = i * TAU / 6;
      hole(shape, Math.cos(angle) * 29, Math.sin(angle) * 29, 3.8);
    }
  }
  return shape;
}

function buildTimingSprockets(a: Assembly, layout: ReturnType<typeof timingLayout>) {
  layout.sprockets.forEach((wheel, i) => {
    const isCam = i > 0;
    const part = a.part('timing', wheel.name, 'steel', isCam
      ? 'Drives the overhead camshaft at half crankshaft speed.'
      : 'Pulls the simplex chain and drives the two overhead camshafts.',
    [isCam ? Math.sign(wheel.x) * 44 : 0, isCam ? 36 : -17, 132], {
      bank: isCam ? Math.sign(wheel.x) : undefined,
      dimensions: `${wheel.teeth} estimated teeth · Ø${(wheel.radius * 2).toFixed(2)} mm pitch`,
      status: 'Estimated geometry · documented ratio',
      relation: isCam ? 'Camshaft, single-row chain' : 'Crankshaft nose, single-row chain',
    });
    part.position.set(wheel.x, wheel.y, layout.z);
    const shaftRadius = isCam ? 13 : 20.1;
    plate(a, part, sprocketProfile(wheel.radius, wheel.teeth, wheel.pocketZero, shaftRadius, isCam),
      'steel', 4.65, -2.325, 0.095);
    a.ring(part, 'polished', isCam ? 21 : 24, shaftRadius, 6, [0, 0, 0], 'z', 36, 0.42);
    if (isCam) boltCircle(a, part, 6, 29, 1.3, 4.5);
    a.drive(({ totalAngle }) => {
      part.rotation.z = -(totalAngle * RAD * layout.sprockets[0].teeth / wheel.teeth) % TAU;
    });
  });
}

function linkPlate(pitch: number, thickness: number) {
  const shape = new Shape();
  const radius = 4.15;
  shape.moveTo(0, radius);
  shape.quadraticCurveTo(pitch / 2, 2.2, pitch, radius);
  shape.absarc(pitch, 0, radius, Math.PI / 2, -Math.PI / 2, true);
  shape.quadraticCurveTo(pitch / 2, -2.2, 0, -radius);
  shape.absarc(0, 0, radius, -Math.PI / 2, -Math.PI * 1.5, true);
  shape.closePath();
  hole(shape, 0, 0, 1.65);
  hole(shape, pitch, 0, 1.65);
  return extrusion(shape, thickness, 0.055, 4, 1);
}

function buildTimingChain(a: Assembly, layout: ReturnType<typeof timingLayout>) {
  const chain = a.part('timing', 'Simplex timing chain', 'steel',
    'Transmits crankshaft rotation to both overhead cams through alternating inner and outer roller links.',
    [0, -10, 158], {
      dimensions: `${layout.count} modeled links · ${layout.pitch} mm nominal pitch`,
      status: 'Estimated dimensions · documented simplex chain',
      relation: 'Crankshaft sprocket, camshaft sprockets, three guide shoes',
    });
  chain.position.z = layout.z;
  const plateMesh = linkPlate(layout.pitch, 1.28);
  const doublePlate = (outboard: number) => mergeGeometries([
    plateMesh.clone().translate(0, 0, outboard),
    plateMesh.clone().translate(0, 0, -outboard - 1.28),
  ]);
  const outerPlate = doublePlate(4.38);
  const innerPlate = doublePlate(2.95);
  plateMesh.dispose();
  const pin = mergeGeometries([
    new CylinderGeometry(2.95, 2.95, 5.7, 14).rotateX(Math.PI / 2),
    new CylinderGeometry(1.6, 1.6, 11.65, 12).rotateX(Math.PI / 2),
  ]);
  const links = Array.from({ length: layout.count }, (_, index) => {
    const outside = index % 2 === 0;
    const part = a.part('timing', `Timing chain link ${String(index + 1).padStart(3, '0')}`,
      'steel', outside ? 'Outer plates retain the roller pins.' : 'Inner plates support the bush and free-turning roller.',
      [0, 0, 0], { parent: chain, dimensions: `${layout.pitch} mm pitch (estimated)`, detail: true });
    a.mesh(part, outside ? outerPlate : innerPlate, outside ? 'polished' : 'dark');
    a.mesh(part, pin, 'steel');
    return part;
  });
  const samples = new Array<ReturnType<TrackLayout['sample']>>(links.length);
  a.drive(({ totalAngle }) => {
    const travel = wrap(totalAngle * (layout.sprockets[0].teeth * layout.pitch / 360), layout.totalLength);
    for (let i = 0; i < links.length; i++) samples[i] = layout.path.sample(i * layout.pitch + travel);
    links.forEach((part, i) => {
      const p = samples[i];
      const q = samples[(i + 1) % links.length];
      const dx = q.x - p.x;
      const dy = q.y - p.y;
      part.position.set(p.x, p.y, 0);
      part.rotation.z = Math.atan2(dy, dx);
      part.scale.x = Math.hypot(dx, dy) / layout.pitch;
    });
  });
}

function offsetPoint(path: TrackLayout, distance: number, offset: number): XY {
  const p = path.sample(distance);
  return [p.x - Math.sin(p.heading) * offset, p.y + Math.cos(p.heading) * offset];
}

function guideContour(path: TrackLayout, start: number, end: number, contact: number, thickness: number) {
  const count = 15;
  const coordinates: XY[] = [];
  for (let i = 0; i <= count; i++) coordinates.push(offsetPoint(path, start + (end - start) * i / count, contact));
  for (let i = count; i >= 0; i--) coordinates.push(offsetPoint(path, start + (end - start) * i / count, contact + thickness));
  return roundedShape(coordinates, 1.2);
}

function buildTimingGuides(a: Assembly, layout: ReturnType<typeof timingLayout>) {
  const { path, z } = layout;
  const guides = [
    { name: 'Pivoting timing chain guide', begin: path.arcEnd[0] + 14, end: path.arcStart[1] - 22, sign: 1 },
    { name: 'Upper timing chain bridge guide', begin: path.arcEnd[1] + 35, end: path.arcStart[2] - 35, sign: -1 },
    { name: 'Fixed timing chain guide', begin: path.arcEnd[2] + 11, end: path.totalLength - 19, sign: 1 },
  ];
  guides.forEach(({ name, begin, end, sign }, index) => {
    const shoe = a.part('timing', name, 'plastic',
      index === 0 ? 'Coated shoe takes up slack from the adjustable side of the chain.'
        : 'Supports the timing chain and suppresses oscillation between sprockets.', [0, 15, 115],
      { relation: 'Simplex timing chain and cast timing case' });
    plate(a, shoe, guideContour(path, begin, end, 5.4 * sign, 3.52 * sign), 'plastic', 14, z - 7, 0.55);
    plate(a, shoe, guideContour(path, begin + 4, end - 4, 8.65 * sign, 6.5 * sign), 'iron', 8, z - 5, 0.6);
    const boltLocations = index === 0 ? [0.11] : [0.15, 0.50, 0.86];
    for (const fraction of boltLocations) {
      const [x, y] = offsetPoint(path, begin + (end - begin) * fraction, 17 * sign);
      a.ring(shoe, 'cast', 9.5, 3.4, 10, [x, y, z - 2], 'z', 20, 0.7);
      a.bolt(shoe, [x, y, z + 3], 4.4, 'z');
    }
  });
  const tensioner = a.part('timing', 'Timing chain tensioner', 'steel',
    'Applies preload through a spring-loaded plunger on the curved chain shoe.', [-115, 0, 105],
    { relation: 'Pivoting timing chain guide' });
  const [x, y] = offsetPoint(path, guides[0].begin + (guides[0].end - guides[0].begin) * 0.48, 14);
  const housing = a.group(tensioner, [x - 34, y - 7, z], [0, 0, -Math.PI / 2 + 0.2]);
  a.ring(housing, 'machined', 11, 6.05, 35, [0, 0, 0], 'y', 30, 1);
  a.cyl(housing, 'steel', 11, 10, [0, -20, 0], 'y', 6);
  a.ring(housing, 'copper', 12.3, 8, 1.5, [0, -14.5, 0], 'y', 24);
  a.cyl(housing, 'polished', 5.9, 21, [0, 23, 0], 'y', 24);
  a.cyl(housing, 'dark', 6.1, 3, [0, 34, 0], 'y', 24, 4);
}

const CASE_PERIMETER: XY[] = [
  [-105, -53], [105, -53], [97, 25], [98, 101], [158, 211], [205, 240], [203, 269],
  [148, 281], [112, 256], [74, 222], [42, 220], [30, 240], [-59, 240],
  [-82, 220], [-111, 223], [-149, 270], [-193, 268], [-212, 232], [-152, 171],
  [-103, 66], [-92, 4],
];
const CASE_BOLTS: XY[] = [
  [-88, -40], [88, -40], [-80, 11], [85, 24], [-86, 69], [87, 91],
  [-110, 116], [111, 132], [-131, 158], [134, 176], [-163, 208], [160, 212],
  [-181, 235], [187, 246], [-140, 244], [146, 249], [-92, 207], [76, 207],
  [-53, 225], [11, 225],
];

function rib(a: Assembly, parent: Object3D, start: XY, end: XY, width: number, height: number, z: number, mat: Mat = 'cast') {
  const dx = end[0] - start[0];
  const dy = end[1] - start[1];
  const yaw = Math.atan2(dy, dx);
  a.box(parent, mat, [Math.hypot(dx, dy), width, height],
    [(start[0] + end[0]) / 2, (start[1] + end[1]) / 2, z], Math.min(width * 0.25, 2), [0, 0, yaw]);
}

function casePlate(path: XY[], boltPositions: XY[]) {
  const shape = roundedShape(path, 14);
  hole(shape, 0, 0, 27.75);
  hole(shape, 48, 116, 33.4);
  for (const [x, y] of boltPositions) hole(shape, x, y, 3.4);
  return shape;
}

function buildTimingCase(a: Assembly) {
  const seal = a.part('covers', 'Lower timing case gasket', 'gasket',
    'Seals the perimeter and oil drain returns at the front end of the crankcase.', [0, 0, 118]);
  plate(a, seal, casePlate(CASE_PERIMETER, CASE_BOLTS), 'gasket', 1.2, 290.3, 0);
  const backing = a.part('covers', 'Timing case back casting', 'cast',
    'Locates the timing case, chain guide pins and crankshaft seal.', [0, 0, 109], {
      relation: 'Crankcase timing face and lower timing cover',
    });
  plate(a, backing, casePlate(CASE_PERIMETER, CASE_BOLTS), 'cast', 5.9, 292, 1.1);
  const cover = a.part('covers', 'Lower timing chain cover', 'cast',
    'Encloses the oil-wetted chain and supports the integrated coolant pump housing.', [0, -16, 210],
    { relation: 'Timing case gasket, crankshaft oil seal and water pump' });
  plate(a, cover, casePlate(CASE_PERIMETER, CASE_BOLTS), 'cast', 8, 324, 1.95);
  for (const [x, y] of CASE_BOLTS) {
    if (Math.hypot(x, y) > 104) {
      a.ring(cover, 'cast', 7.8, 3.45, 4.7, [x, y, 333.6], 'z', 24, 0.6);
      a.bolt(cover, [x, y, 336], 4.6, 'z');
    } else {
      const screw = a.part('covers', 'Flush timing case screw', 'steel',
        'Clamps the case without projecting into the vibration damper envelope.', [0, 0, 24],
        { parent: cover, detail: true });
      a.ring(screw, 'steel', 5.6, 2.4, 2.25, [x, y, 333.5], 'z', 24, 0.45);
      a.cyl(screw, 'dark', 2.42, 0.65, [x, y, 333.25], 'z', 6);
    }
  }
  for (const [start, end] of [
    [[-91, -37], [-37, -14]], [[91, -37], [39, -13]], [[-80, 11], [-37, 3]],
    [[-83, 66], [-39, 32]], [[-39, 32], [-38, 92]], [[-105, 116], [-43, 120]],
    [[-128, 158], [-46, 172]], [[-162, 208], [-66, 185]], [[-66, 185], [-46, 224]],
    [[142, 177], [83, 147]], [[168, 213], [86, 187]], [[95, 47], [72, 75]],
    [[16, 29], [36, 78]], [[-20, 29], [-29, 125]], [[-29, 125], [3, 160]],
  ] as [XY, XY][]) rib(a, cover, start, end, 5.7, 4.8, 334);
  const frontSeal = a.part('covers', 'Crankshaft front radial seal', 'rubber',
    'Keeps timing-case oil inside while the crankshaft hub rotates.', [0, 0, 27],
    { parent: cover, dimensions: 'Ø56 mm housing · Ø40 mm radial lip (estimated)' });
  a.ring(frontSeal, 'machined', 31, 26.5, 9.3, [0, 0, 328.6], 'z', 44, 1.2);
  a.ring(frontSeal, 'rubber', 27.7, 20.3, 6.3, [0, 0, 329], 'z', 48, 0.55);
  a.torus(frontSeal, 'dark', 20.8, 0.65, [0, 0, 332.25], 'z', 44);

  const upperOutline: XY[] = [
    [-61, -44], [-29, -67], [27, -61], [55, -41], [65, 0], [58, 44],
    [22, 63], [-27, 64], [-53, 43], [-67, 2],
  ];
  for (const side of [-1, 1]) {
    const upper = a.part('covers', `Upper timing cover · ${side < 0 ? '1–6' : '7–12'}`, 'cast',
      'Seals the upper chain cavity and locates the camshaft-driven distributor.', [side * 59, 43, 196],
      { bank: side, relation: 'Camshaft sprocket and ignition distributor' });
    upper.position.set(side * 160, 277.128, 0);
    const outline = roundedShape(upperOutline.map(([x, y]) => [x * side, y]), 13);
    const bolts = [[-51, -33], [-47, 36], [43, 42], [51, -29]];
    hole(outline, 0, 0, 15);
    for (const [x, y] of bolts) hole(outline, x, y, 3.3);
    plate(a, upper, outline, 'cast', 9.5, 325.8, 2.1);
    a.ring(upper, 'aluminum', 51, 16, 4.2, [0, 0, 338], 'z', 48, 1.65);
    a.ring(upper, 'dark', 18.4, 14.1, 4.8, [0, 0, 340], 'z', 32, 0.5);
    for (const [x, y] of bolts) {
      a.ring(upper, 'cast', 8, 3.6, 4, [x, y, 338], 'z', 20, 0.7);
      a.bolt(upper, [x, y, 340], 4.3, 'z');
    }
    for (const angle of [0.75, 2.4, 3.3, 4.55, 5.5]) {
      rib(a, upper, [Math.cos(angle) * 40, Math.sin(angle) * 40],
        [Math.cos(angle) * 58, Math.sin(angle) * 58], 4.25, 4.4, 339, 'aluminum');
    }
  }
  const bridge = a.part('covers', 'Upper chain cover bridge', 'plastic',
    'Stiffens the cover assembly and routes the forward ignition loom across the front banks.',
    [0, 32, 203], { relation: 'Upper timing covers and spark plug leads' });
  const bridgeProfile = roundedShape([
    [-128, 300], [-96, 314], [-73, 322], [-49, 322], [-30, 340], [34, 340], [52, 324],
    [88, 324], [136, 306], [114, 290], [50, 293], [26, 288], [-21, 288], [-45, 297], [-95, 293],
  ], 9);
  for (const x of [-84, -33, 38, 93]) hole(bridgeProfile, x, x === -84 || x === 93 ? 306 : 313, 3.25);
  plate(a, bridge, bridgeProfile, 'plastic', 9, 330, 2.4);
  for (const x of [-84, -33, 38, 93]) a.bolt(bridge, [x, x === -84 || x === 93 ? 306 : 313, 341], 4.2, 'z');
}

const BELT_RIB_PITCH = 3.56;
const BELT_RIB_DEPTH = 2.35;
const BELT_RIB_HALF_WIDTH = BELT_RIB_DEPTH * Math.tan(20 * RAD);
const BELT_BACK = 1.5;
const BELT_LAND = -1.1;

function beltSection(ribs: number): Array<[normal: number, z: number]> {
  const halfSpan = ribs * BELT_RIB_PITCH / 2;
  const contour: Array<[number, number]> = [
    [BELT_LAND, -halfSpan], [BELT_BACK - 0.4, -halfSpan], [BELT_BACK, -halfSpan + 0.5],
    [BELT_BACK, halfSpan - 0.5], [BELT_BACK - 0.4, halfSpan], [BELT_LAND, halfSpan],
  ];
  for (let i = ribs - 1; i >= 0; i--) {
    const offset = (i + 0.5) * BELT_RIB_PITCH - halfSpan;
    contour.push([BELT_LAND, offset + BELT_RIB_HALF_WIDTH + 0.23],
      [BELT_LAND - BELT_RIB_DEPTH, offset + 0.23],
      [BELT_LAND - BELT_RIB_DEPTH, offset - 0.23],
      [BELT_LAND, offset - BELT_RIB_HALF_WIDTH - 0.23]);
  }
  return contour;
}

function sweepBelt(path: TrackLayout, z: number, ribs: number, start = 0, end = path.totalLength, segments = 226) {
  const contour = beltSection(ribs);
  const points: number[] = [];
  const indices: number[] = [];
  const width = contour.length;
  for (let i = 0; i <= segments; i++) {
    const point = path.sample(start + (end - start) * (i / segments));
    const sin = Math.sin(point.heading);
    const cos = Math.cos(point.heading);
    for (const [offset, axial] of contour) points.push(point.x - sin * offset, point.y + cos * offset, z + axial);
  }
  for (let i = 0; i < segments; i++) {
    for (let j = 0; j < width; j++) {
      const vertex = i * width + j;
      const around = i * width + ((j + 1) % width);
      indices.push(vertex, around, vertex + width, around, around + width, vertex + width);
    }
  }
  const mesh = new BufferGeometry();
  mesh.setAttribute('position', new Float32BufferAttribute(points, 3));
  mesh.setIndex(indices);
  mesh.computeVertexNormals();
  return mesh;
}

/** Groove pitch and the mating rib contour share a single set of dimensions. */
function beltPulley(a: Assembly, wheel: Wheel, driveRadius: number, z: number, ribs: number) {
  const flat = wheel.radius < 0;
  const outerRadius = Math.abs(wheel.radius) - (flat ? BELT_BACK + 0.19 : -BELT_LAND + 0.12);
  const halfWidth = ribs * BELT_RIB_PITCH / 2 + 1.42;
  const hubRadius = wheel.name.startsWith('Crank') ? 17.55 : 7;
  const part = a.part('accessories', wheel.name, 'dark',
    flat ? 'Applies tension by running against the unprofiled back of the belt.' : 'Transfers motion at the modeled pulley pitch radius.',
    [0, 0, 75], {
      dimensions: `Ø${Math.abs(wheel.radius) * 2} mm effective · ${(driveRadius / wheel.radius).toFixed(3)} × crank speed`,
      status: 'Estimated dimensions and speed ratio',
      relation: 'V-ribbed accessory belt',
    });
  part.position.set(wheel.x, wheel.y, z);
  const points: ProfilePoint[] = [
    [hubRadius, -halfWidth], [outerRadius - 3, -halfWidth], [outerRadius - 0.8, -halfWidth + 0.45],
    [outerRadius, -halfWidth + 1.4],
  ];
  if (!flat) {
    for (let i = 0; i < ribs; i++) {
      const groove = (i + 0.5) * BELT_RIB_PITCH - ribs * BELT_RIB_PITCH / 2;
      points.push([outerRadius, groove - BELT_RIB_HALF_WIDTH - 0.3],
        [outerRadius - BELT_RIB_DEPTH, groove - 0.3], [outerRadius - BELT_RIB_DEPTH, groove + 0.3],
        [outerRadius, groove + BELT_RIB_HALF_WIDTH + 0.3]);
    }
  }
  points.push([outerRadius, halfWidth - 1.4], [outerRadius - 0.8, halfWidth - 0.45],
    [outerRadius - 3, halfWidth], [outerRadius - 7, halfWidth], [outerRadius - 9, halfWidth - 2.1],
    [hubRadius + 8, halfWidth - 2.1], [hubRadius + 6, halfWidth + 0.25], [hubRadius, halfWidth + 0.25]);
  radialProfile(a, part, flat ? 'iron' : 'dark', points, [0, 0, 0], 64);
  const face = halfWidth + 0.7;
  if (flat) {
    a.ring(part, 'polished', 14.5, 6.8, 3, [0, 0, face - 1.9], 'z', 36, 0.55);
    a.torus(part, 'black', 20.6, 1, [0, 0, face - 2.4], 'z', 40);
    for (let i = 0; i < 8; i++) {
      const angle = i * TAU / 8;
      a.box(part, 'iron', [9, 2.6, 2.2], [24 * Math.cos(angle), 24 * Math.sin(angle), face - 2],
        0.65, [0, 0, angle]);
    }
    a.bolt(part, [0, 0, face], 8.6, 'z');
  } else {
    a.ring(part, 'machined', outerRadius - 9, hubRadius, 3.4, [0, 0, face - 1.9], 'z', 48, 0.3);
    a.ring(part, 'dark', outerRadius - 13, hubRadius + 4.2, 1.5, [0, 0, face - 0.25], 'z', 48, 0.28);
    a.ring(part, 'polished', hubRadius + 6, hubRadius, 3.5, [0, 0, face + 0.15], 'z', 36, 0.6);
  }
  a.drive(({ totalAngle }) => { part.rotation.z = wheelAngle(totalAngle, wheel, driveRadius); });
  return part;
}

function buildDamper(a: Assembly) {
  const damping = a.part('accessories', 'Crankshaft vibration damper', 'iron',
    'Couples a circumferential inertia ring to the crank hub through bonded elastomer to reduce torsional vibration.',
    [0, -23, 126], { dimensions: 'Ø178 mm modeled inertia ring', relation: 'Crankshaft hub and paired belt pulleys' });
  radialProfile(a, damping, 'iron', [[17.55, -1.7], [27.4, -1.7], [39, 1.9], [52, 2.2], [74, 2.2],
    [78, 2.4], [78, 7], [71, 7], [56, 6], [41, 7], [36, 12], [17.55, 14]], [0, 0, 337.4]);
  a.ring(damping, 'rubber', 83, 77.9, 5.5, [0, 0, 342.4], 'z', 96, 0.5);
  a.ring(damping, 'steel', 89, 82.9, 5.4, [0, 0, 342.4], 'z', 96, 0.73);
  a.ring(damping, 'machined', 35.7, 17.55, 7.5, [0, 0, 348], 'z', 40, 0.75);
  const tone = a.part('accessories', 'Crankshaft position trigger wheel', 'dark',
    'Its missing teeth provide a phase reference as the rim passes the stationary crank sensors.',
    [0, 0, 43], { parent: damping, dimensions: 'Ø185 mm modeled tip circle · 60–2 pattern (estimated)' });
  const toneSamples: Array<[number, number]> = [];
  for (let i = 0; i < 60; i++) {
    for (const [fraction, radius] of [[0, 88.95], [0.23, 88.95], [0.32, 92.5], [0.68, 92.5],
      [0.77, 88.95], [0.95, 88.95]]) {
      toneSamples.push([(i + fraction) * TAU / 60, i < 58 ? radius : 88.95]);
    }
  }
  const ring = polarShape(toneSamples);
  hole(ring, 0, 0, 87.8);
  plate(a, tone, ring, 'dark', 5.0, 339.75, 0.25);
  a.drive(({ totalAngle }) => { damping.rotation.z = -totalAngle * RAD % TAU; });
  const sensor = a.part('ignition', 'Crankshaft position pickups', 'plastic',
    'Reads the crank wheel tooth pattern for the pair of Motronic control systems.', [48, 30, 125],
    { relation: 'Crankshaft trigger wheel', status: 'Estimated package coordinates' });
  for (const offset of [-6, 6]) {
    a.box(sensor, 'aluminum', [13, 12, 7.5], [96, 38 + offset, 339], 1.6, [0, 0, 0.37]);
    a.box(sensor, 'plastic', [19, 9, 8], [105, 41 + offset, 341], 2, [0, 0, 0.37]);
  }
  a.tube(sensor, 'rubber', [[105, 40, 340], [122, 59, 340], [128, 105, 332], [111, 156, 332]], 2.2, 17, 8);
}

function buildBelt(a: Assembly, layout: ReturnType<typeof beltLayouts>[number], index: number) {
  const belt = a.part('accessories', layout.name, 'rubber',
    'K-profile poly-V belt transfers crankshaft motion between the drive grooves and the reverse-wrap tensioner.',
    [0, -30, 240 + index * 38], {
      dimensions: `${layout.path.totalLength.toFixed(1)} mm modeled pitch length · ${layout.ribs} illustrated ribs · 40° rib angle`,
      status: 'Estimated dimensions · verified belt profile',
      relation: layout.wheels.map(wheel => wheel.name).join(', '),
    });
  a.mesh(belt, sweepBelt(layout.path, layout.z, layout.ribs), 'rubber');
  // A small molded seam on the smooth back is a visible witness of the belt's path in slow motion.
  const seam = a.box(belt, 'gasket', [1.15, 0.075, layout.ribs * BELT_RIB_PITCH - 1.5], [0, 0, 0], 0.16);
  a.drive(({ totalAngle }) => {
    const pose = layout.path.sample(totalAngle * RAD * layout.driveRadius + layout.path.totalLength * 0.49);
    seam.position.set(pose.x - Math.sin(pose.heading) * 1.5, pose.y + Math.cos(pose.heading) * 1.5, layout.z);
    seam.rotation.z = pose.heading;
  });
  const pulleys = layout.wheels.map(wheel => beltPulley(a, wheel, layout.driveRadius, layout.z, layout.ribs));
  const crank = pulleys[0];
  a.ring(crank, 'steel', 27, 17.55, 8, [0, 0, 9], 'z', 48, 0.7);
  if (index === 1) {
    a.cyl(crank, 'machined', 39, 6, [0, 0, 12.9], 'z', 48);
    a.ring(crank, 'polished', 24, 11, 3.2, [0, 0, 17.1], 'z', 40, 0.4);
    a.bolt(crank, [0, 0, 18.2], 14, 'z');
    boltCircle(a, crank, 8, 30.5, 15.9, 4.1, TAU / 16);
  }
  return pulleys;
}

function springAndDamper(a: Assembly, upper: XY, lower: XY, z: number, name: string) {
  const bracket = a.part('accessories', name, 'cast',
    'Preloads the pulley through a pivoting cast lever and a small hydraulic damper.', [0, -40, 105],
    { relation: 'Poly-V belt tensioner' });
  const [lx, ly] = lower;
  const [ux, uy] = upper;
  const dx = ux - lx;
  const dy = uy - ly;
  const height = Math.hypot(dx, dy);
  const arm = a.group(bracket, [lx, ly, z], [0, 0, Math.atan2(-dx, dy)]);
  a.cyl(arm, 'iron', 13, 17, [0, height * 0.33, 0], 'y', 28, 11.7);
  a.cyl(arm, 'dark', 11.8, 13, [0, height * 0.51, 0], 'y', 28, 9.5);
  a.cyl(arm, 'polished', 5.3, height * 0.34, [0, height * 0.74, 0], 'y', 20);
  for (const y of [0, height]) {
    a.ring(arm, 'dark', 10.2, 4.3, 10.5, [0, y, 0], 'z', 24, 0.65);
    a.bolt(arm, [0, y, 5.25], 6.6, 'z');
  }
  const outline = roundedShape([[lx - 21, ly - 12], [lx + 24, ly - 18], [lx + 32, ly - 8],
    [lx + 29, ly + 6], [lx - 26, ly + 10]], 8);
  hole(outline, lx, ly, 4.4);
  hole(outline, lx + 21, ly - 7, 4.4);
  plate(a, bracket, outline, 'cast', 8, z - 12, 1.55);
  a.bolt(bracket, [lx + 21, ly - 7, z - 3], 6.4, 'z');
}

function mountArm(a: Assembly, parent: Object3D, start: V, end: V, width: number) {
  const from = new Vector3(...start);
  const to = new Vector3(...end);
  const midpoint = from.clone().add(to).multiplyScalar(0.5);
  const casting = a.box(parent, 'cast', [width, from.distanceTo(to) + 13, width * 0.62],
    [midpoint.x, midpoint.y, midpoint.z], Math.min(4.6, width * 0.24));
  casting.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), to.sub(from).normalize());
}

function buildWaterPump(a: Assembly, pulley: Group) {
  const { x, y } = ACCESSORY_WHEELS.water;
  const housing = a.part('accessories', 'Water pump and thermostat housing', 'cast',
    'The integrated centrifugal coolant pump circulates coolant through the crankcase. The upper cavity houses the thermostatic valve.',
    [65, 18, 145], {
      status: 'Estimated geometry · documented topology',
      relation: 'Lower timing case and coolant hoses',
    });
  const waterFlange = roundedShape([
    [-9, 112], [-1, 139], [-39, 145], [-52, 172], [-40, 199], [-8, 210], [32, 206],
    [66, 199], [85, 172], [79, 149], [104, 125], [100, 100], [81, 83], [60, 70], [27, 68], [2, 76],
  ], 13);
  hole(waterFlange, x, y, 36.5);
  hole(waterFlange, -12, 171, 31.5);
  const bolts: XY[] = [[2, 107], [12, 80], [63, 77], [90, 102], [90, 127],
    [64, 159], [63, 190], [14, 199], [-34, 188], [-30, 150]];
  for (const [px, py] of bolts) hole(waterFlange, px, py, 3.65);
  plate(a, housing, waterFlange, 'cast', 7.5, 320.5, 1.65);
  for (const [px, py] of bolts) {
    a.ring(housing, 'aluminum', 7.25, 3.7, 4.2, [px, py, 329.1], 'z', 24, 0.55);
    a.bolt(housing, [px, py, 331.1], 4.7, 'z');
  }
  radialProfile(a, housing, 'cast', [[36.6, -14], [49, -14], [49, -2], [43, 7], [31, 8],
    [26, 3], [16.5, 3], [16.5, -6], [36.6, -6]], [x, y, 330], 52);
  a.ring(housing, 'machined', 30, 14.6, 4, [x, y, 337], 'z', 40, 0.65);
  a.ring(housing, 'rubber', 17, 11.59, 3, [x, y, 338.5], 'z', 36);
  const cap = a.part('cooling', 'Thermostat neck and outlet head', 'cast',
    'Provides the thermostat bypass and the upper and lower radiator hose connections.', [-32, 22, 100],
    { parent: housing, relation: '80 °C thermostat opening temperature in BMW training material' });
  radialProfile(a, cap, 'cast', [[29.8, -10], [35, -10], [37, -1], [34, 7], [25, 11],
    [3, 11], [3, 3], [28, 3]], [-11, 171, 331], 48);
  a.cyl(cap, 'aluminum', 18, 4, [-11, 171, 343], 'z', 40);
  a.tube(cap, 'cast', [[-37, 171, 333], [-60, 165, 334], [-79, 160, 339], [-99, 155, 344]], 17.9, 20, 20);
  a.tube(cap, 'cast', [[28, 181, 331], [55, 187, 333], [73, 186, 337], [96, 177, 342]], 18, 18, 20);
  for (const sign of [-1, 1]) {
    const neck = a.group(cap, [sign < 0 ? -101 : 96, sign < 0 ? 155 : 177, sign < 0 ? 344 : 342],
      [0, sign * -0.19, sign * -0.2]);
    a.ring(neck, 'aluminum', 17.8, 14.15, 13, [sign * 4, 0, 0], 'x', 40, 0.8);
    for (const dx of [1.9, 6.6, 10.8]) a.torus(neck, 'aluminum', 17.3, 0.85, [sign * dx, 0, 0], 'x', 36);
  }
  const impeller = a.part('accessories', 'Water pump shaft and impeller', 'steel',
    'The pulley-driven shaft spins a curved-vane impeller in the pump volute.', [0, 0, 42],
    { parent: pulley, relation: 'Water pump pulley' });
  a.cyl(impeller, 'polished', 11.5, 63, [0, 0, -21], 'z', 28);
  a.cyl(impeller, 'steel', 33, 3.5, [0, 0, -46.5], 'z', 48);
  for (let i = 0; i < 8; i++) {
    const angle = i * TAU / 8;
    const shape = roundedShape([[13, 0], [24, 2], [32, 10], [29, 12], [22, 7], [12, 4]], 1.4);
    const vane = plate(a, impeller, shape, 'steel', 8, -44, 0.35);
    vane.rotation.z = angle;
  }
  const clutch = a.part('accessories', 'Viscous fan coupling hub', 'aluminum',
    'Locates the viscous radiator-fan coupling on the coolant pump shaft.', [0, -12, 82],
    { parent: pulley, status: 'Estimated geometry · coupling only' });
  a.cyl(clutch, 'machined', 17, 11, [0, 0, 12.8], 'z', 32);
  radialProfile(a, clutch, 'aluminum', [[6, 17], [20, 17], [25, 21], [25, 27],
    [22, 29], [22, 33], [26, 34], [25, 38], [6, 39]], [0, 0, 0], 44);
  for (let i = 0; i < 14; i++) {
    const angle = i * TAU / 14;
    a.box(clutch, 'aluminum', [11.5, 2.25, 4.5],
      [18.5 * Math.cos(angle), 18.5 * Math.sin(angle), 40], 0.65, [0, 0, angle]);
  }
  a.bolt(clutch, [0, 0, 41.6], 7.8, 'z');
  boltCircle(a, pulley, 4, 26, 10.5, 3.8, Math.PI / 4);
}

function annularSector(outer: number, inner: number, span: number) {
  const shape = new Shape();
  shape.moveTo(inner, 0);
  shape.lineTo(outer, 0);
  shape.absarc(0, 0, outer, 0, span, false);
  shape.lineTo(inner * Math.cos(span), inner * Math.sin(span));
  shape.absarc(0, 0, inner, span, 0, true);
  shape.closePath();
  return shape;
}

function alternatorEnd(a: Assembly, shell: Object3D, position: number, front: boolean) {
  a.ring(shell, 'cast', 61, 52.5, 7, [0, 0, position], 'z', 56, 1.3);
  a.ring(shell, 'aluminum', front ? 24 : 28, 11.2, 7.8, [0, 0, position + 0.25], 'z', 48, 1.2);
  const web = roundedShape([[19, -7.1], [34, -8], [56, -4.6], [56, 3], [41, 4.1], [25, 8.7]], 2.8);
  const geometry = extrusion(web, 7.75, 1);
  for (let i = 0; i < 8; i++) {
    const angle = i * TAU / 8;
    a.mesh(shell, geometry, 'cast', [0, 0, position - 3.9], [0, 0, angle]);
  }
}

function buildAlternator(a: Assembly, pulley: Group) {
  const { x, y } = ACCESSORY_WHEELS.alt;
  const body = a.part('accessories', 'Alternator housing', 'cast',
    'Supports the rotor through two ventilated aluminum end frames and locates the stator.', [125, 3, 52],
    { dimensions: 'Ø122 mm modeled end-frame envelope', relation: 'Alternator pulley and fan' });
  body.position.set(x, y, 0);
  alternatorEnd(a, body, 354, true);
  alternatorEnd(a, body, 266, false);
  a.ring(body, 'dark', 57, 53, 38.6, [0, 0, 310], 'z', 72, 0.45);
  for (const pz of [293.5, 297.4, 302, 306.6, 311.2, 315.8, 320.4, 325]) {
    a.torus(body, 'iron', 56.95, 0.45, [0, 0, pz], 'z', 52);
  }
  const cage = extrusion(annularSector(59.25, 53.5, 0.32), 22, 0.65, 6);
  for (const pz of [272, 329.5]) {
    for (let i = 0; i < 11; i++) a.mesh(body, cage, 'cast', [0, 0, pz], [0, 0, i * TAU / 11 + 0.18]);
  }
  const stator = a.part('accessories', 'Alternator stator windings', 'copper',
    'The rotor field induces alternating current in the copper stator phases.', [0, 2, 84], { parent: body });
  a.ring(stator, 'dark', 53.6, 46, 63, [0, 0, 310], 'z', 48, 0.65);
  const coils = [];
  for (let i = 0; i < 36; i++) {
    const angle = i * TAU / 36;
    coils.push(new CylinderGeometry(1.75, 1.75, 72, 7).rotateX(Math.PI / 2)
      .translate(47.5 * Math.cos(angle), 47.5 * Math.sin(angle), 310));
  }
  const windings = mergeGeometries(coils);
  for (const coil of coils) coil.dispose();
  a.mesh(stator, windings, 'copper');
  a.torus(stator, 'copper', 48.9, 2.3, [0, 0, 346], 'z', 48);
  a.torus(stator, 'copper', 48.9, 2.3, [0, 0, 274], 'z', 48);
  const regulator = a.part('accessories', 'Alternator terminal and regulator enclosure', 'plastic',
    'Protects the rectifier connection and voltage regulator at the alternator rear.', [18, 14, -54],
    { parent: body });
  a.box(regulator, 'plastic', [44, 38, 25], [-17, -19, 254], 7);
  a.ring(regulator, 'copper', 9, 3.6, 3.8, [-28, -30, 240], 'z', 24);
  a.bolt(regulator, [-28, -30, 238], 5.4, 'z', -1);
  for (const dir of [-1, 1]) {
    const endX = dir * 56;
    a.box(body, 'cast', [27, 24, 24], [endX, dir * -36, 287], 5, [0, 0, dir * 0.36]);
    a.bolt(body, [endX, dir * -36, 301], 7.2, 'z');
    mountArm(a, body, [endX, dir * -36, 281], [-94, dir * -27, 240 - dir * 21], 23);
  }
  const rotating = a.part('accessories', 'Alternator rotor and cooling fan', 'steel',
    'Rotates the wound field inside the stator and ventilates the assembly.', [8, 0, 60],
    { parent: pulley });
  a.cyl(rotating, 'polished', 10.9, 130, [0, 0, -48], 'z', 28);
  a.ring(rotating, 'iron', 43, 11, 51, [0, 0, -70], 'z', 48, 1.6);
  const fanBlade = extrusion(roundedShape([[19, 0], [43, 3], [58, 9], [57, 14], [44, 11], [19, 5]], 2.2),
    1.7, 0.25, 7);
  a.ring(rotating, 'brushed', 27, 10.9, 2.2, [0, 0, -18], 'z', 48);
  for (let i = 0; i < 11; i++) a.mesh(rotating, fanBlade, 'brushed', [0, 0, -18.8], [0, 0, i * TAU / 11]);
  a.bolt(pulley, [0, 0, 11.9], 8.6, 'z');
}

function buildCompressor(a: Assembly, pulley: Group) {
  const { x, y } = ACCESSORY_WHEELS.ac;
  const compressor = a.part('accessories', 'A/C compressor', 'cast',
    'Supports the refrigerant compressor and its switchable magnetic clutch.', [-138, -7, 45],
    { dimensions: 'Ø107 mm estimated housing', relation: 'A/C belt and clutch pulley' });
  compressor.position.set(x, y, 0);
  radialProfile(a, compressor, 'cast', [[25, 241], [43, 241], [52, 249], [53.5, 267],
    [52, 298], [53.5, 321], [48, 331], [33, 332], [22, 325], [25, 304]], [0, 0, 0], 52);
  a.ring(compressor, 'machined', 55, 29, 6, [0, 0, 256], 'z', 48, 0.9);
  a.ring(compressor, 'aluminum', 55, 29, 4, [0, 0, 320], 'z', 48, 0.65);
  a.ring(compressor, 'gasket', 53.6, 49.5, 2.1, [0, 0, 312], 'z', 48);
  for (let i = 0; i < 9; i++) {
    const angle = i * TAU / 9 + 0.45;
    a.box(compressor, 'cast', [9.2, 8.8, 58],
      [50 * Math.cos(angle), 50 * Math.sin(angle), 288], 1.8, [0, 0, angle]);
  }
  for (const [bx, by] of [[-32, -45], [32, -45], [34, 43], [-32, 44]]) {
    a.ring(compressor, 'cast', 14, 6.4, 57, [bx, by, 283], 'z', 26, 1.4);
    a.bolt(compressor, [bx, by, 312], 8, 'z');
  }
  mountArm(a, compressor, [31, 44, 277], [87, 62, 252], 31);
  mountArm(a, compressor, [33, -46, 275], [98, -38, 235], 27);
  a.bolt(compressor, [83, 61, 265], 8.4, 'z');
  a.bolt(compressor, [92, -38, 246], 8.4, 'z');
  const port = a.part('accessories', 'A/C refrigerant manifold', 'aluminum',
    'Provides high- and low-pressure refrigerant connections on the compressor housing.', [-24, 35, 30],
    { parent: compressor, relation: 'A/C compressor body' });
  a.box(port, 'cast', [60, 17, 36], [0, 53, 272], 3.1);
  for (const dx of [-18, 17]) {
    const radius = dx < 0 ? 11 : 8.3;
    a.cyl(port, 'machined', radius + 1.1, 5, [dx, 64, 273], 'y', 6);
    a.ring(port, 'machined', radius, radius - 2.65, 20, [dx, 75, 273], 'y', 26, 1.2);
    a.torus(port, 'iron', radius - 0.1, 0.55, [dx, 81, 273], 'y', 24);
  }
  a.bolt(port, [0, 62, 275], 5, 'y');
  const clutch = a.part('accessories', 'A/C magnetic clutch face', 'iron',
    'The belt pulley carries the illustrated clutch face in the engaged operating state.', [0, 0, 48],
    { parent: pulley, status: 'Estimated geometry · engaged clutch' });
  a.cyl(clutch, 'dark', 42, 3.6, [0, 0, 11], 'z', 64);
  a.ring(clutch, 'brushed', 37, 29, 2.6, [0, 0, 13.3], 'z', 48, 0.42);
  a.ring(clutch, 'machined', 23.5, 11, 4.3, [0, 0, 13.5], 'z', 42, 0.55);
  a.bolt(clutch, [0, 0, 16.2], 8.2, 'z');
  boltCircle(a, clutch, 3, 31.8, 14.7, 4.7);
}

function buildTandemPump(a: Assembly, pulley: Group) {
  const { x, y } = ACCESSORY_WHEELS.tandem;
  const pump = a.part('accessories', 'Tandem hydraulic pump', 'cast',
    'Supplies the power steering and hydraulic assist circuits through two stages on a common shaft.', [130, -24, 59],
    { relation: 'Hydraulic pump pulley and accessory bracket' });
  pump.position.set(x, y, 0);
  radialProfile(a, pump, 'cast', [[12, 254], [30, 254], [38, 260], [38, 290], [35, 296], [42, 301],
    [42, 328], [35, 335], [25, 340], [13, 337], [13, 289]], [0, 0, 0], 42);
  a.ring(pump, 'iron', 38, 19, 4, [0, 0, 291], 'z', 44, 0.5);
  a.ring(pump, 'dark', 43, 17, 2.1, [0, 0, 317.7], 'z', 48);
  a.ring(pump, 'brushed', 20.5, 10.9, 13.7, [0, 0, 342], 'z', 32, 0.6);
  a.cyl(pump, 'steel', 10.8, 36, [0, 0, 357], 'z', 30);
  for (const s of [-1, 1]) {
    a.ring(pump, 'cast', 13, 5.8, 25, [s * 34, 23, 316], 'z', 24, 0.8);
    a.bolt(pump, [s * 34, 23, 329], 7.6, 'z');
    mountArm(a, pump, [s * 34, 23, 309], [-79, 58 + s * 12, 251], 23);
    const fluid = a.group(pump, [s * 24, 38, 275 - s * 6], [0, 0, -s * 0.45]);
    a.cyl(fluid, 'machined', 11, 7, [0, 0, 0], 'y', 6);
    a.ring(fluid, 'brass', 9.2, 6.1, 18, [0, 10, 0], 'y', 24, 0.5);
  }
  a.cyl(pulley, 'dark', 32.8, 4.4, [0, 0, 11.6], 'z', 44);
  a.bolt(pulley, [0, 0, 14.1], 11.1, 'z');
  boltCircle(a, pulley, 3, 24, 14.4, 5.5, Math.PI / 2);
}

export function buildDrives(a: Assembly) {
  const timing = timingLayout();
  buildTimingCase(a);
  buildTimingSprockets(a, timing);
  buildTimingChain(a, timing);
  buildTimingGuides(a, timing);
  buildDamper(a);
  const belts = beltLayouts();
  const [, , compressor, water] = buildBelt(a, belts[0], 0);
  const [, , alternator, tandem] = buildBelt(a, belts[1], 1);
  buildWaterPump(a, water);
  buildCompressor(a, compressor);
  buildAlternator(a, alternator);
  buildTandemPump(a, tandem);
  springAndDamper(a, [-121, -17], [-144, -82], 337, 'Coolant and A/C belt tensioner actuator');
  springAndDamper(a, [154, 103], [121, 35], 357, 'Alternator and hydraulic belt tensioner actuator');
}
