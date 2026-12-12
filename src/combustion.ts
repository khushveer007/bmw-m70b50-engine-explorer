import {
  BoxGeometry, CatmullRomCurve3, Color, DynamicDrawUsage, Group, InstancedMesh, Mesh,
  MeshBasicMaterial, Object3D, ShaderMaterial, SphereGeometry, TubeGeometry, Vector3,
} from 'three'
import type { V } from './assembly'
import { gasketTop, headPort, headPortCenterline, plugTerminal, valveDatum } from './geometry/heads'
import { exhaustPath, runnerPath } from './geometry/induction'
import { pistonBowlCenter, pistonBowlProfile } from './geometry/rotating'
import { D, RAD, cylZ, side, wrap } from './spec'
import type { Cylinder, State } from './simulation'

const radialLimit = D.bore / 2 - 0.62
const valveMargin = 0.32
const gasSamples = 40
const particleCount = 52
const cycleLength = 720
const sparkLifetime = 4.5
const yAxis = new Vector3(0, 1, 0)
const inletColor = 0x86b0bc
const exhaustColor = 0x8c6f62

function shaderNumber(value: number) {
  return value.toFixed(5)
}

const bowlMask = pistonBowlProfile.slice(1).reverse().map(([radius, depth], index) => {
  const [outerRadius, outerDepth] = pistonBowlProfile[pistonBowlProfile.length - 2 - index]
  return `if (bowlRadius < ${shaderNumber(outerRadius)}) return mix(${shaderNumber(depth)}, ${shaderNumber(outerDepth)}, clamp((bowlRadius - ${shaderNumber(radius)}) / ${shaderNumber(outerRadius - radius)}, 0.0, 1.0));`
}).join('\n')

const gasVertex = /* glsl */ `
  uniform float uLow;
  uniform float uHigh;
  varying vec3 vEntry;
  varying vec3 vEye;

  void main() {
    vEntry = vec3(position.x, mix(uLow, uHigh, position.y + 0.5), position.z);
    vec3 relativeEye = cameraPosition - modelMatrix[3].xyz;
    vEye = vec3(dot(relativeEye, modelMatrix[0].xyz),
                dot(relativeEye, modelMatrix[1].xyz),
                dot(relativeEye, modelMatrix[2].xyz));
    gl_Position = projectionMatrix * modelViewMatrix * vec4(vEntry, 1.0);
  }
`

const gasFragment = /* glsl */ `
  uniform float uLow;
  uniform float uHigh;
  uniform float uCrown;
  uniform float uPhase;
  uniform float uSinceSpark;
  uniform float uIntake;
  uniform vec2 uBowlCenter;
  uniform vec3 uSparkKernel;
  uniform vec3 uPlug;
  uniform vec3 uPlugAxis;
  uniform vec3 uInletFace;
  uniform vec3 uInletAxis;
  uniform vec3 uOutletFace;
  uniform vec3 uOutletAxis;
  uniform vec3 uIntakeColor;
  uniform vec3 uFlameColor;
  uniform vec3 uCoreColor;
  uniform vec3 uExhaustColor;
  varying vec3 vEntry;
  varying vec3 vEye;

  const float bore = ${shaderNumber(radialLimit)};
  const float gasket = ${shaderNumber(gasketTop)};

  float dishDepth(float bowlRadius) {
    ${bowlMask}
    return 0.0;
  }

  // The lower chamber envelope remains within the cast chamber's shared radius.
  float headRadius(float y) {
    float h = max(0.0, y - gasket);
    if (h < 1.0) return bore;
    if (h < 3.75) return mix(bore, 39.9, (h - 1.0) / 2.75);
    return mix(39.9, 35.5, (h - 3.75) / 2.25);
  }

  // The obstruction slightly overestimates the poppet and stem surfaces.
  bool insideValve(vec3 p, vec3 face, vec3 axis, float r) {
    vec3 q = p - face;
    float along = dot(q, axis);
    float radial = length(q - along * axis);
    float radius = r + ${shaderNumber(valveMargin)};
    if (along < -0.32 || along > 100.0) return false;
    if (along < 1.25) return radial < radius;
    if (along < 3.9) return radial < mix(radius, r - 2.0, (along - 1.25) / 2.65);
    if (along < 6.35) return radial < mix(r - 2.0, 9.6, (along - 3.9) / 2.45);
    if (along < 10.5) return radial < mix(9.6, 5.1, (along - 6.35) / 4.15);
    return radial < 4.2;
  }

  float boundaryWeight(vec3 p) {
    float depth = dishDepth(length(p.xz - uBowlCenter));
    float distanceAboveCrown = p.y - (uCrown - depth + 0.2);
    float distanceFromWall = headRadius(p.y) - length(p.xz);
    if (distanceAboveCrown <= 0.0 || distanceFromWall <= 0.0) return 0.0;
    if (insideValve(p, uInletFace, uInletAxis, ${shaderNumber(D.intake / 2)})) return 0.0;
    if (insideValve(p, uOutletFace, uOutletAxis, ${shaderNumber(D.exhaust / 2)})) return 0.0;
    vec3 plugDelta = p - uPlug;
    float plugAlong = dot(plugDelta, uPlugAxis);
    if (plugAlong > -2.1 && length(plugDelta - plugAlong * uPlugAxis) < 6.7) return 0.0;
    return smoothstep(0.0, 1.35, distanceAboveCrown) * smoothstep(0.0, 2.65, distanceFromWall);
  }

  float turbulence(vec3 p, float t) {
    vec3 q = p * 0.112;
    return 0.6 + 0.19 * sin(q.x + q.y * 0.76 + t) * sin(q.z * 0.90 - q.y * 0.71 - 1.4 * t)
               + 0.13 * sin(q.y * 2.17 + q.z * 2.9 + q.x * 0.39 - t)
               + 0.07 * sin(q.x * 4.89 - q.z * 4.23 + q.y * 5.19 + t);
  }

  void main() {
    vec3 ray = normalize(vEntry - vEye);
    vec3 directions = step(vec3(0.0), ray);
    vec3 safeRay = (directions * 2.0 - 1.0) * max(vec3(1e-5), abs(ray));
    vec3 exits = mix(vec3(-bore, uLow, -bore), vec3(bore, uHigh, bore), directions);
    vec3 distances = max(vec3(0.0), (exits - vEntry) / safeRay);
    float pathLength = min(distances.x, min(distances.y, distances.z));
    if (pathLength < 0.05) discard;
    float stride = pathLength / ${gasSamples}.0;
    vec4 sum = vec4(0.0);

    float fuelFill = smoothstep(357.0, 534.0, uPhase);
    float compressed = smoothstep(544.0, 700.0, uPhase);
    float exhaust = 1.0 - smoothstep(210.0, 365.0, uPhase);
    float fire = 1.0 - smoothstep(62.0, 145.0, uSinceSpark);
    float flameRadius = mix(1.2, 100.0, pow(clamp(uSinceSpark / 64.0, 0.0, 1.0), 0.85));
    float idleSeed = fract(dot(gl_FragCoord.xy, vec2(0.7548777, 0.5698403)));
    for (int i = 0; i < ${gasSamples}; i++) {
      vec3 p = vEntry + (float(i) + idleSeed) * stride * ray;
      float mask = boundaryWeight(p);
      if (mask < 1e-4) continue;
      float swirl = turbulence(p, min(uPhase, 719.9) * 0.019);
      vec3 color = mix(uIntakeColor, uExhaustColor, exhaust);
      float density = 0.0018 + fuelFill * 0.0031 + compressed * 0.027 + exhaust * 0.0026;
      density *= mix(0.65, 1.12, swirl);
      float injet = exp(-length(p.xz - uInletFace.xz) * 0.075)
                  * exp(-max(0.0, uInletFace.y - p.y) * 0.041) * uIntake;
      density += 0.019 * injet;

      float propagation = length((p - uSparkKernel) * vec3(1.0, 1.24, 1.0)) + (swirl - 0.6) * min(22.0, flameRadius * 0.44);
      float brush = exp(-abs(flameRadius - propagation) / max(1.45, flameRadius * 0.11));
      float burned = (1.0 - smoothstep(-2.2, 4.4, propagation - flameRadius)) * fire;
      float flame = brush * fire;
      vec3 heated = mix(uFlameColor, uCoreColor, clamp(flame * 0.78, 0.0, 1.0));
      color = mix(color, heated, max(burned * 0.71, flame));
      density += (burned * 0.029 + flame * 0.065) * (0.67 + swirl * 0.72);
      float edge = smoothstep(0.0, 1.3, uHigh - p.y);
      float alpha = 1.0 - exp(-density * mask * edge * stride);
      sum.rgb += (1.0 - sum.a) * alpha * color;
      sum.a += (1.0 - sum.a) * alpha;
      if (sum.a > 0.93) break;
    }
    if (sum.a < 0.006) discard;
    gl_FragColor = vec4(sum.rgb / max(sum.a, 0.0001), sum.a * 0.86);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

function gasMaterial() {
  return new ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: {
      uLow: { value: 0 }, uHigh: { value: 0 }, uCrown: { value: 0 },
      uPhase: { value: 0 }, uSinceSpark: { value: 0 }, uIntake: { value: 0 },
      uBowlCenter: { value: [0, 0] }, uSparkKernel: { value: new Vector3() }, uPlug: { value: new Vector3() },
      uPlugAxis: { value: new Vector3() }, uInletFace: { value: new Vector3() },
      uInletAxis: { value: new Vector3() }, uOutletFace: { value: new Vector3() }, uOutletAxis: { value: new Vector3() },
      uIntakeColor: { value: new Color(inletColor) }, uFlameColor: { value: new Color(0xf58d37).multiplyScalar(1.35) },
      uCoreColor: { value: new Color(0xffe1ad).multiplyScalar(1.67) },
      uExhaustColor: { value: new Color(exhaustColor) },
    },
    vertexShader: gasVertex, fragmentShader: gasFragment,
  })
}

const orientedValveFace = (n: number, intake: boolean, movement: number) => {
  const datum = valveDatum(n, intake)
  const axis = new Vector3(...datum.axis)
  const face = new Vector3(...datum.face).addScaledVector(axis, -movement)
  face.z -= cylZ(n)
  return { face, axis }
}

function gasTrail(color: number) {
  const geometry = new SphereGeometry(1, 7, 5)
  const material = new MeshBasicMaterial({
    color, transparent: true, opacity: 0, depthWrite: false,
  })
  const mesh = new InstancedMesh(geometry, material, particleCount)
  mesh.frustumCulled = false
  mesh.instanceMatrix.setUsage(DynamicDrawUsage)
  mesh.renderOrder = 22
  return mesh
}

function setTrail(
  mesh: ReturnType<typeof gasTrail>, path: CatmullRomCurve3, progression: number,
  lift: number, radius: number, direction: number, particleRange: readonly [number, number] = [0.007, 0.993],
  throatClearance = 0,
) {
  mesh.visible = lift > 0.09
  if (!mesh.visible) return
  const gate = Math.min(1, lift / 5.4)
  mesh.material.opacity = 0.18 + gate * 0.49
  const transform = new Object3D()
  const forward = new Vector3()
  const sideways = new Vector3()
  const other = new Vector3()
  const progressionAt = progression / (direction > 0 ? 217 : 193)
  for (let i = 0; i < particleCount; i++) {
    const coordinate = ((i * 0.61803398875 + progressionAt * direction) % 1 + 1) % 1
    const u = particleRange[0] * (1 - coordinate) + particleRange[1] * coordinate
    path.getPointAt(u, transform.position)
    transform.position.z += throatClearance * Math.max(0, 1 - u / 0.45)
    path.getTangentAt(u, forward)
    sideways.crossVectors(forward, yAxis)
    if (sideways.lengthSq() < 0.001) sideways.crossVectors(forward, new Vector3(1, 0, 0))
    sideways.normalize()
    other.crossVectors(forward, sideways).normalize()
    const angle = i * 2.39996323 + 5 * u
    const spread = radius * (0.2 + 0.79 * (((i + 1) * 0.754877666) % 1))
    transform.position.addScaledVector(sideways, Math.cos(angle) * spread)
      .addScaledVector(other, Math.sin(angle) * spread)
    const taper = Math.min(1, coordinate * 16, (1 - coordinate) * 16)
    const scale = (0.57 + 0.83 * ((i * 0.115019) % 1)) * taper
    transform.scale.setScalar(scale)
    transform.updateMatrix()
    mesh.setMatrixAt(i, transform.matrix)
  }
  mesh.instanceMatrix.needsUpdate = true
}

function route(points: V[]) {
  return new CatmullRomCurve3(points.map(point => new Vector3(...point)))
}

function portDuct(n: number, intake: boolean) {
  const station = cylZ(n)
  const points = headPortCenterline(n, intake).map(([x, y, z]): V => [x, y, z - station])
  const curve = route(points)
  const exit = Math.abs(headPort(n, intake)[0]) - 1
  const sample = new Vector3()
  let a = 0
  let b = 1
  for (let i = 0; i < 15; i++) {
    const u = (a + b) / 2
    if (Math.abs(curve.getPointAt(u, sample).x) < exit) a = u
    else b = u
  }
  return { curve, range: [0.08, a] as const }
}

function makeSpark() {
  const arc = new CatmullRomCurve3([
    new Vector3(0.36, -0.53, 0.02), new Vector3(0.48, -0.72, -0.11),
    new Vector3(0.44, -0.92, 0.03), new Vector3(0.64, -1.07, -0.09),
    new Vector3(0.77, -1.34, 0.02),
  ])
  const geometry = new TubeGeometry(arc, 13, 0.095, 6, false)
  const material = new MeshBasicMaterial({
    color: new Color(0xe4ebff).multiplyScalar(2.8), transparent: true, opacity: 0.95, depthWrite: false,
  })
  const mesh = new Mesh(geometry, material)
  mesh.renderOrder = 27
  return mesh
}

/** Geometric effect bounds in bank-local millimeters. */
export function combustionPose(cylinder: Cylinder) {
  const crown = D.rod + D.r - cylinder.travel + D.crown
  const sinceSpark = wrap(cylinder.phase + D.advance, cycleLength)
  return {
    crown,
    low: crown - pistonBowlProfile.at(-1)![1],
    // A deliberately conservative subset of the machined chamber.
    high: gasketTop + 6.0,
    sinceSpark,
    spark: sinceSpark < sparkLifetime,
  }
}

export class Combustion {
  readonly root = new Group()
  private readonly chamber = new Group()
  private readonly gas = new Mesh(new BoxGeometry(radialLimit * 2, 1, radialLimit * 2), gasMaterial())
  private readonly inletStream = gasTrail(inletColor)
  private readonly outletStream = gasTrail(exhaustColor)
  private readonly inletDuct = gasTrail(inletColor)
  private readonly outletDuct = gasTrail(exhaustColor)
  private readonly spark = makeSpark()
  private readonly paths = new Map<number, ReturnType<Combustion['createPaths']>>()
  private cylinder = 0

  constructor() {
    this.root.name = 'Illustrative cylinder gas'
    this.root.visible = false
    this.chamber.name = 'Selected cylinder chamber'
    this.gas.name = 'Cavity gas volume'
    this.spark.name = 'Spark arc'
    this.inletStream.name = 'Intake runner flow'
    this.outletStream.name = 'Exhaust branch flow'
    this.inletDuct.name = 'Intake port flow'
    this.outletDuct.name = 'Exhaust port flow'
    this.root.add(this.chamber, this.inletStream, this.outletStream)
    this.chamber.add(this.gas, this.spark, this.inletDuct, this.outletDuct)
    this.gas.frustumCulled = false
    this.gas.renderOrder = 24
  }

  update(state: State, enabled: boolean, n: number) {
    const cylinder = state.cylinders[n - 1]
    this.root.visible = enabled && !!cylinder
    if (!this.root.visible) return
    if (n !== this.cylinder) this.useCylinder(n)
    const gas = combustionPose(cylinder)
    const uniforms = this.gas.material.uniforms
    uniforms.uLow.value = gas.low
    uniforms.uHigh.value = gas.high
    uniforms.uCrown.value = gas.crown
    uniforms.uSinceSpark.value = gas.sinceSpark
    uniforms.uPhase.value = cylinder.phase
    uniforms.uIntake.value = cylinder.intake / D.lift
    const inlet = orientedValveFace(n, true, cylinder.intake)
    const outlet = orientedValveFace(n, false, cylinder.exhaust)
    uniforms.uInletFace.value.copy(inlet.face)
    uniforms.uInletAxis.value.copy(inlet.axis)
    uniforms.uOutletFace.value.copy(outlet.face)
    uniforms.uOutletAxis.value.copy(outlet.axis)

    const paths = this.paths.get(n)!
    setTrail(this.inletStream, paths.intake, cylinder.phase, cylinder.intake, 8.0, -1)
    setTrail(this.outletStream, paths.exhaust, cylinder.phase, cylinder.exhaust, 7.0, 1)
    setTrail(this.inletDuct, paths.inletDuct.curve, cylinder.phase + 17, cylinder.intake, 2.2, -1, paths.inletDuct.range, 8.6)
    setTrail(this.outletDuct, paths.outletDuct.curve, cylinder.phase + 23, cylinder.exhaust, 2.2, 1, paths.outletDuct.range, 8.6)
    this.spark.visible = gas.spark
    this.spark.material.opacity = 0.96 * Math.max(0, 1 - (gas.sinceSpark / sparkLifetime) ** 2)
  }

  dispose() {
    for (const mesh of [this.gas, this.inletStream, this.outletStream, this.inletDuct, this.outletDuct, this.spark]) {
      mesh.geometry.dispose()
      mesh.material.dispose()
      if (mesh instanceof InstancedMesh) mesh.dispose()
    }
    this.paths.clear()
    this.root.clear()
  }

  private createPaths(n: number) {
    return {
      intake: route(runnerPath(n)),
      exhaust: route(exhaustPath(n)),
      inletDuct: portDuct(n, true),
      outletDuct: portDuct(n, false),
    }
  }

  private useCylinder(n: number) {
    this.cylinder = n
    if (!this.paths.has(n)) this.paths.set(n, this.createPaths(n))
    const bank = side(n)
    this.chamber.position.z = cylZ(n)
    this.chamber.rotation.z = -bank * D.bank * RAD
    const uniforms = this.gas.material.uniforms
    uniforms.uBowlCenter.value = pistonBowlCenter(bank)
    const tip = new Vector3(bank * 15, D.deck + 7.5, -bank * 23)
    const axis = new Vector3(...plugTerminal(n)).sub(new Vector3(0, 0, cylZ(n))).sub(tip).normalize()
    this.spark.position.copy(tip)
    this.spark.quaternion.setFromUnitVectors(yAxis, axis)
    uniforms.uPlug.value.copy(tip)
    uniforms.uPlugAxis.value.copy(axis)
    uniforms.uSparkKernel.value.copy(tip).addScaledVector(axis, -4.9)
  }
}
