import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { parseArgs } from 'node:util'
import {
  Accessor, Document, Format, getBounds, GLB_BUFFER, NodeIO,
  type Mesh as GltfMesh, type Node as GltfNode, type vec3,
} from '@gltf-transform/core'
import {
  Box3, DoubleSide, Mesh, MeshStandardMaterial, Vector3,
  type BufferGeometry, type Object3D,
} from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import type { Assembly, Part } from '../src/assembly'
import { materialName } from '../src/materials'
import { buildModel } from '../src/model'
import { simulate } from '../src/simulation'

const millimetersToMeters = 0.001
const boundsTolerance = 1e-6
const placementsTolerance = 1e-6
const modelDirectory = new URL('../public/models/', import.meta.url)
const reportDirectory = new URL('../reports/', import.meta.url)
const { values: options } = parseArgs({ options: { 'khronos-validator': { type: 'string' } } })

type KhronosValidator = {
  validateBytes(bytes: Uint8Array, options: { uri: string }): Promise<{
    validatorVersion: string
    issues: { numErrors: number; numWarnings: number; numInfos: number; numHints: number; messages: unknown[] }
  }>
}

const externalValidator: KhronosValidator | undefined = options['khronos-validator']
  ? createRequire(import.meta.url)(options['khronos-validator'])
  : undefined

function partMetadata(part: Part) {
  return {
    id: part.id,
    system: part.system,
    material: materialName(part.material),
    purpose: part.purpose,
    status: part.status,
    ...(part.parentId === undefined ? {} : { parentId: part.parentId }),
    ...(part.dimensions === undefined ? {} : { dimensions: part.dimensions }),
    ...(part.relation === undefined ? {} : { relation: part.relation }),
    ...(part.cylinder === undefined ? {} : { cylinder: part.cylinder }),
    ...(part.bank === undefined ? {} : { bank: part.bank }),
    ...(part.detail === undefined ? {} : { detail: part.detail }),
  }
}

function drawSpan(geometry: BufferGeometry) {
  const position = geometry.getAttribute('position')
  assert(position?.itemSize === 3, 'Mesh requires 3D vertex positions')
  const size = geometry.index?.count ?? position.count
  const start = geometry.drawRange.start
  const end = Math.min(start + geometry.drawRange.count, size)
  assert(start >= 0 && start < end && (end - start) % 3 === 0, 'Invalid triangle draw range')
  return [start, end]
}

function vectorResidual(a: ArrayLike<number>, b: ArrayLike<number>) {
  let max = 0
  assert.equal(a.length, b.length)
  for (let i = 0; i < a.length; i++) {
    assert(Number.isFinite(a[i]) && Number.isFinite(b[i]), 'Non-finite transform or bound')
    max = Math.max(max, Math.abs(a[i] - b[i]))
  }
  return max
}

function geometryWriter(document: Document) {
  const buffer = document.createBuffer('Mesh data')
  const accessors = new Map<BufferGeometry, {
    position: Accessor
    normal: Accessor
    indices: Accessor
    skippedTriangles: number
  }>()
  const meshes = new Map<BufferGeometry, Map<MeshStandardMaterial, GltfMesh>>()
  const materials = new Map<MeshStandardMaterial, ReturnType<Document['createMaterial']>>()

  function geometry(source: BufferGeometry) {
    const cached = accessors.get(source)
    if (cached) return cached
    const position = source.getAttribute('position')
    const normal = source.getAttribute('normal')
    assert(normal?.itemSize === 3 && normal.count === position.count, 'Missing matching vertex normals')
    const [start, end] = drawSpan(source)
    const coordinates: number[] = []
    const normals: number[] = []
    const drawIndices: number[] = []
    const signatures = new Map<string, number>()
    const corner = [new Vector3(), new Vector3(), new Vector3()]
    const faceNormal = new Vector3()
    const edge = new Vector3()
    const direction = new Vector3()
    const triangle = [0, 0, 0]
    let skippedTriangles = 0

    for (let i = start; i < end; i += 3) {
      for (let j = 0; j < 3; j++) {
        const index = source.index?.getX(i + j) ?? i + j
        assert(Number.isInteger(index) && index >= 0 && index < position.count, 'Vertex index out of range')
        const point = corner[j].fromBufferAttribute(position, index)
        assert(Number.isFinite(point.x + point.y + point.z), 'Non-finite vertex positions')
        triangle[j] = index
      }
      const [a, b, c] = corner
      faceNormal.subVectors(b, a).cross(edge.subVectors(c, a))
      if (faceNormal.lengthSq() === 0) {
        skippedTriangles++
        continue
      }
      faceNormal.normalize()

      for (let j = 0; j < 3; j++) {
        const point = corner[j]
        direction.fromBufferAttribute(normal, triangle[j])
        assert(Number.isFinite(direction.x + direction.y + direction.z), 'Non-finite vertex normals')
        if (direction.lengthSq() === 0) direction.copy(faceNormal)
        direction.normalize()
        const key = [point.x, point.y, point.z, direction.x, direction.y, direction.z].join(',')
        let index = signatures.get(key)
        if (index === undefined) {
          index = coordinates.length / 3
          signatures.set(key, index)
          coordinates.push(point.x * millimetersToMeters, point.y * millimetersToMeters, point.z * millimetersToMeters)
          normals.push(direction.x, direction.y, direction.z)
        }
        drawIndices.push(index)
      }
    }
    assert(drawIndices.length > 0, 'Mesh has no usable triangles')
    const indexData = coordinates.length / 3 > 65535 ? Uint32Array.from(drawIndices) : Uint16Array.from(drawIndices)
    const output = {
      position: document.createAccessor().setBuffer(buffer).setType('VEC3').setArray(Float32Array.from(coordinates)),
      normal: document.createAccessor().setBuffer(buffer).setType('VEC3').setArray(Float32Array.from(normals)),
      indices: document.createAccessor().setBuffer(buffer).setType('SCALAR').setArray(indexData),
      skippedTriangles,
    }
    accessors.set(source, output)
    return output
  }

  function material(source: MeshStandardMaterial) {
    const cached = materials.get(source)
    if (cached) return cached
    assert(!source.map && !source.normalMap && !source.roughnessMap && !source.metalnessMap,
      'Mapped materials require texture export')
    const output = document.createMaterial(source.name)
      .setBaseColorFactor([source.color.r, source.color.g, source.color.b, source.opacity])
      .setMetallicFactor(source.metalness)
      .setRoughnessFactor(source.roughness)
      .setEmissiveFactor([
        source.emissive.r * source.emissiveIntensity,
        source.emissive.g * source.emissiveIntensity,
        source.emissive.b * source.emissiveIntensity,
      ])
      .setDoubleSided(source.side === DoubleSide)
    if (source.alphaTest > 0) output.setAlphaMode('MASK').setAlphaCutoff(source.alphaTest)
    else if (source.transparent) output.setAlphaMode('BLEND')
    materials.set(source, output)
    return output
  }

  function mesh(source: Mesh) {
    const surface = source.material
    assert(surface instanceof MeshStandardMaterial, 'Expected a single physically based material per source mesh')
    let variants = meshes.get(source.geometry)
    if (!variants) {
      variants = new Map()
      meshes.set(source.geometry, variants)
    }
    const cached = variants.get(surface)
    if (cached) return cached
    const { position, normal, indices } = geometry(source.geometry)
    const primitive = document.createPrimitive()
      .setAttribute('POSITION', position)
      .setAttribute('NORMAL', normal)
      .setIndices(indices)
      .setMaterial(material(surface))
    const output = document.createMesh().addPrimitive(primitive)
    variants.set(surface, output)
    return output
  }

  return {
    mesh,
    uniqueGeometries: () => accessors.size,
    degenerateTriangles: () => [...accessors.values()].reduce((sum, g) => sum + g.skippedTriangles, 0),
  }
}

/** Source bound calculated independently in the original millimeter coordinate frame. */
function sourceBounds(root: Object3D) {
  const bounds = new Box3()
  const point = new Vector3()
  root.traverse(object => {
    if (!(object instanceof Mesh)) return
    const source: BufferGeometry = object.geometry
    const position = source.getAttribute('position')
    const [start, end] = drawSpan(source)
    for (let i = start; i < end; i++) {
      point.fromBufferAttribute(position, source.index?.getX(i) ?? i).applyMatrix4(object.matrixWorld)
      bounds.expandByPoint(point)
    }
  })
  return { min: bounds.min.multiplyScalar(millimetersToMeters).toArray(), max: bounds.max.multiplyScalar(millimetersToMeters).toArray() }
}

function sourceWorldMatrix(object: Object3D) {
  const e = object.matrixWorld.toArray()
  for (const i of [12, 13, 14]) e[i] *= millimetersToMeters
  return e
}

function compareAccessors(original: Document, imported: Document) {
  const expected = original.getRoot().listAccessors()
  const loaded = imported.getRoot().listAccessors()
  assert.equal(expected.length, loaded.length, 'Accessor sharing changed')
  const signature = (accessor: Accessor) => {
    const array = accessor.getArray()
    assert(array, 'Geometry accessor has no data')
    const digest = createHash('sha256').update(Buffer.from(array.buffer, array.byteOffset, array.byteLength)).digest('hex')
    return [accessor.getType(), accessor.getComponentType(), accessor.getNormalized(), array.length, digest].join('/')
  }
  assert.deepEqual(expected.map(signature).sort(), loaded.map(signature).sort(),
    'Geometry accessor data changed during serialization')
  return expected.length
}

function comparePrimitive(sourceMesh: GltfMesh, loadedMesh: GltfMesh) {
  const original = sourceMesh.listPrimitives()[0]
  const imported = loadedMesh.listPrimitives()[0]
  const attributes = [
    [original.getAttribute('POSITION'), imported.getAttribute('POSITION')],
    [original.getAttribute('NORMAL'), imported.getAttribute('NORMAL')],
    [original.getIndices(), imported.getIndices()],
  ]
  for (const [source, target] of attributes) {
    const a = source?.getArray()
    const b = target?.getArray()
    assert(a && b, 'Geometry accessor has no data')
    assert.equal(a.constructor, b.constructor)
    assert(Buffer.from(a.buffer, a.byteOffset, a.byteLength).equals(Buffer.from(b.buffer, b.byteOffset, b.byteLength)),
      'Geometry accessor data changed during serialization')
  }
}

function compareRoundTrip(
  assembly: Assembly, imported: Document, originals: Object3D[], input: Document,
) {
  const root = imported.getRoot()
  const scene = root.getDefaultScene()
  assert(scene && scene.listChildren().length === 1, 'Expected one engine root')
  const nodes = root.listNodes()
  const meshNodes = nodes.filter(node => node.getMesh())
  const partNodes = nodes.filter(node => typeof node.getExtras().id === 'string')
  const partIds = new Map(partNodes.map(node => [node.getExtras().id, node]))
  assert.equal(nodes.length, originals.length, 'Node count changed')
  assert.equal(partNodes.length, assembly.parts.length, 'Part coverage changed')
  assert.equal(partIds.size, partNodes.length, 'Part IDs must be unique')
  const partExpected = new Map(assembly.parts.map(part => [part.object, part]))
  const meshExpected = originals.filter(object => object instanceof Mesh)
  assert.equal(meshNodes.length, meshExpected.length, 'Mesh reference coverage changed')

  const loadedFrom = new Map<Object3D, GltfNode>()
  const inputNodes = input.getRoot().listNodes()
  const originalNodes = new Map(originals.map((object, i) => [object, inputNodes[i]]))
  const seenMeshes = new Map<GltfMesh, GltfMesh>()
  let maximumMatrixResidual = 0
  function compare(object: Object3D, node: GltfNode) {
    loadedFrom.set(object, node)
    const residual = vectorResidual(sourceWorldMatrix(object), node.getWorldMatrix())
    maximumMatrixResidual = Math.max(maximumMatrixResidual, residual)
    assert(residual <= placementsTolerance, `World matrix changed for ${object.name || object.uuid}`)
    const part = partExpected.get(object as Part['object'])
    if (part) {
      assert.equal(partIds.get(part.id), node, `Part ID changed for ${part.name}`)
      assert.equal(node.getName(), part.name)
      assert.deepEqual(node.getExtras(), partMetadata(part), `Metadata changed for ${part.id}`)
      let ancestor = node.getParentNode()
      while (ancestor && !ancestor.getExtras().id) ancestor = ancestor.getParentNode()
      assert.equal(ancestor?.getExtras().id, part.parentId, `Parent part changed for ${part.id}`)
    }
    if (object instanceof Mesh) {
      const fromMesh = originalNodes.get(object)?.getMesh()
      const intoMesh = node.getMesh()
      assert(fromMesh && intoMesh, 'Mesh node lost its primitive')
      const previous = seenMeshes.get(fromMesh)
      if (previous) assert.equal(previous, intoMesh, 'Mesh sharing changed')
      else {
        seenMeshes.set(fromMesh, intoMesh)
        comparePrimitive(fromMesh, intoMesh)
      }
      const importedMaterial = intoMesh.listPrimitives()[0].getMaterial()
      const sourceMaterial = object.material
      assert(importedMaterial && sourceMaterial instanceof MeshStandardMaterial)
      assert.equal(importedMaterial.getName(), sourceMaterial.name)
      const expectedColor = [...sourceMaterial.color.toArray(), sourceMaterial.opacity]
      assert(vectorResidual(importedMaterial.getBaseColorFactor(), expectedColor) <= 1e-7, 'Base color changed')
      assert(Math.abs(importedMaterial.getMetallicFactor() - sourceMaterial.metalness) <= 1e-7, 'Metalness changed')
      assert(Math.abs(importedMaterial.getRoughnessFactor() - sourceMaterial.roughness) <= 1e-7, 'Roughness changed')
    }
    const children = node.listChildren()
    assert.equal(children.length, object.children.length, 'Child count changed')
    object.children.forEach((child, index) => compare(child, children[index]))
  }

  compare(assembly.root, scene.listChildren()[0])
  assert.equal(loadedFrom.size, originals.length)
  const expected = sourceBounds(assembly.root)
  const measured = getBounds(scene)
  const boundResidual = Math.max(vectorResidual(expected.min, measured.min), vectorResidual(expected.max, measured.max))
  assert(boundResidual <= boundsTolerance, 'World dimensions changed')
  for (let i = 0; i < 3; i++) assert(measured.max[i] > measured.min[i], 'Axis span must be positive')
  assert.equal(root.listMeshes().length, input.getRoot().listMeshes().length, 'Mesh sharing changed')
  const accessors = compareAccessors(input, imported)
  assert.equal(root.listMaterials().length, input.getRoot().listMaterials().length, 'Material sharing changed')
  assert.equal(root.listBuffers().length, 1)
  assert.equal(root.listTextures().length, 0)

  let trianglesPerInstance = 0
  for (const node of meshNodes) {
    const primitive = node.getMesh()!.listPrimitives()[0]
    const positions = primitive.getAttribute('POSITION')
    const normals = primitive.getAttribute('NORMAL')
    const indices = primitive.getIndices()
    assert(positions && normals && indices && positions.getCount() === normals.getCount())
    assert(indices.getCount() % 3 === 0)
    trianglesPerInstance += indices.getCount() / 3
  }
  const systems: Record<string, number> = {}
  for (const part of assembly.parts) systems[part.system] = (systems[part.system] ?? 0) + 1
  const partsWithGeometry = new Set<string>()
  const partsWithDirectGeometry = new Set<string>()
  for (const node of meshNodes) {
    let ancestor = node.getParentNode()
    let firstPart = true
    while (ancestor) {
      const id = ancestor.getExtras().id
      if (typeof id === 'string') {
        if (firstPart) partsWithDirectGeometry.add(id)
        partsWithGeometry.add(id)
        firstPart = false
      }
      ancestor = ancestor.getParentNode()
    }
  }

  return {
    status: 'passed',
    parts: partNodes.length,
    partsBySystem: systems,
    partsWithGeometry: partsWithGeometry.size,
    partsWithDirectGeometry: partsWithDirectGeometry.size,
    partsWithoutGeometry: partNodes.filter(node => !partsWithGeometry.has(String(node.getExtras().id))).map(node => ({
      id: node.getExtras().id, name: node.getName(),
    })),
    nodes: nodes.length,
    meshInstances: meshNodes.length,
    uniqueMeshes: root.listMeshes().length,
    accessors,
    materials: root.listMaterials().length,
    expandedTriangleCount: trianglesPerInstance,
    dimensions: {
      sourceBoundingBoxMeters: expected,
      importedBoundingBoxMeters: measured,
      importedSpansMeters: measured.max.map((value, i) => value - measured.min[i]),
      maximumErrorMeters: boundResidual,
      toleranceMeters: boundsTolerance,
    },
    placements: { maximumWorldMatrixError: maximumMatrixResidual, tolerance: placementsTolerance },
  }
}

// The JSON writer omits transforms within 1e-5 of identity. Keep the exact
// small scale changes on chain links and positions in the metric scene.
async function writeExactBinary(io: NodeIO, document: Document) {
  const { json, resources } = await io.writeJSON(document, { format: Format.GLB })
  assert(json.nodes && resources[GLB_BUFFER])
  document.getRoot().listNodes().forEach((node, i) => {
    const definition = json.nodes![i]
    const translation = node.getTranslation()
    const rotation = node.getRotation()
    const scale = node.getScale()
    if (translation.some(value => value !== 0)) definition.translation = translation
    if (rotation.some((value, component) => value !== (component === 3 ? 1 : 0))) definition.rotation = rotation
    if (scale.some(value => value !== 1)) definition.scale = scale
  })

  const chunk = (payload: Uint8Array, type: string, padding: number) => {
    const length = Math.ceil(payload.byteLength / 4) * 4
    const bytes = Buffer.alloc(8 + length, padding)
    bytes.writeUInt32LE(length, 0)
    bytes.write(type, 4, 4, 'ascii')
    bytes.set(payload, 8)
    return bytes
  }
  const jsonChunk = chunk(Buffer.from(JSON.stringify(json)), 'JSON', 0x20)
  const binChunk = chunk(resources[GLB_BUFFER], 'BIN\0', 0x00)
  const header = Buffer.alloc(12)
  header.write('glTF', 0, 4, 'ascii')
  header.writeUInt32LE(2, 4)
  header.writeUInt32LE(header.byteLength + jsonChunk.byteLength + binChunk.byteLength, 8)
  return Buffer.concat([header, jsonChunk, binChunk])
}

async function checkThreeLoader(bytes: Uint8Array, expectedParts: number, expectedMeshes: number) {
  const content = Uint8Array.from(bytes)
  const { scene } = await new GLTFLoader().parseAsync(content.buffer, '')
  const parts = new Set<string>()
  const meshes: Mesh[] = []
  scene.traverse(object => {
    if (typeof object.userData.id === 'string') parts.add(object.userData.id)
    if (object instanceof Mesh) meshes.push(object)
  })
  assert.equal(parts.size, expectedParts, 'Three.js importer changed part coverage')
  assert.equal(meshes.length, expectedMeshes, 'Three.js importer changed mesh coverage')
  return { status: 'passed', parts: parts.size, meshInstances: meshes.length }
}

async function exportView(assembly: Assembly, view: 'assembled' | 'exploded', explosion: number) {
  assembly.update(simulate(0), explosion)
  const document = new Document()
  const scene = document.createScene(`BMW M70B50 · ${view}`).setExtras({
    source: 'Procedural BMW M70B50 E32 750i reconstruction',
    sourceLengthUnit: 'mm',
    lengthUnit: 'm',
    crankAngleDegrees: 0,
    explosion,
    coordinates: '+X vehicle left, +Y up, +Z forward',
  })
  document.getRoot().setDefaultScene(scene)
  const writer = geometryWriter(document)
  const partByObject = new Map<Object3D, Part>(assembly.parts.map(part => [part.object, part]))
  const originals: Object3D[] = []

  function visit(object: Object3D): GltfNode {
    originals.push(object)
    const node = document.createNode(object.name)
      .setTranslation(object.position.toArray().map(value => value * millimetersToMeters) as vec3)
      .setRotation(object.quaternion.toArray())
      .setScale(object.scale.toArray())
    if (object instanceof Mesh) node.setMesh(writer.mesh(object))
    const part = partByObject.get(object)
    if (part) node.setExtras(partMetadata(part))
    for (const child of object.children) node.addChild(visit(child))
    return node
  }

  scene.addChild(visit(assembly.root).setName('BMW M70B50 engine'))
  const io = new NodeIO()
  const bytes = await writeExactBinary(io, document)
  assert.equal(Buffer.from(bytes.subarray(0, 4)).toString(), 'glTF', 'Invalid GLB header magic')
  const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  assert.equal(header.getUint32(4, true), 2, 'Unexpected GLB version')
  assert.equal(header.getUint32(8, true), bytes.byteLength, 'Invalid GLB header length')
  const imported = await io.readBinary(bytes)
  const validation = compareRoundTrip(assembly, imported, originals, document)
  const threeJs = await checkThreeLoader(bytes, validation.parts, validation.meshInstances)
  const khronos = await externalValidator?.validateBytes(bytes, { uri: `${view}.glb` })
  if (khronos) assert.equal(khronos.issues.numErrors, 0, JSON.stringify(khronos.issues.messages.slice(0, 3)))
  return {
    path: `public/models/${view}.glb`,
    target: new URL(`${view}.glb`, modelDirectory),
    bytes,
    report: {
      path: `public/models/${view}.glb`,
      explosion,
      bytes: bytes.byteLength,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      uniqueGeometries: writer.uniqueGeometries(),
      omittedZeroAreaTrianglesInUniqueGeometries: writer.degenerateTriangles(),
      ...validation,
      threeJs,
      khronos: khronos ? {
        status: 'passed',
        version: khronos.validatorVersion,
        errors: khronos.issues.numErrors,
        warnings: khronos.issues.numWarnings,
        infos: khronos.issues.numInfos,
        hints: khronos.issues.numHints,
      } : { status: 'unavailable', detail: 'Run export with --khronos-validator followed by the installed gltf-validator module path.' },
    },
  }
}

await Promise.all([mkdir(modelDirectory, { recursive: true }), mkdir(reportDirectory, { recursive: true })])
const assembly = buildModel()
try {
  const assembled = await exportView(assembly, 'assembled', 0)
  const exploded = await exportView(assembly, 'exploded', 1)
  const assets = [assembled, exploded]
  assert.equal(assembled.report.parts, exploded.report.parts)
  assert.equal(assembled.report.meshInstances, exploded.report.meshInstances)
  assert.notDeepEqual(assembled.report.dimensions.importedBoundingBoxMeters, exploded.report.dimensions.importedBoundingBoxMeters)

  const report = {
    schemaVersion: 1,
    status: 'passed',
    lengthUnit: 'm',
    crankAngleDegrees: 0,
    content: 'Static pose snapshots of the procedural assembly. Interactive simulation and browser lighting are provided by the website.',
    validationMethod: 'Reimport both GLB byte streams, compare scene graph, per-part transforms, metadata, binary geometry, materials and world bounds against the procedural model.',
    assets: assets.map(asset => asset.report),
  }
  const outputs = [
    ...assets.map(asset => ({ target: asset.target, bytes: asset.bytes })),
    { target: new URL('export.json', reportDirectory), bytes: Buffer.from(JSON.stringify(report, null, 2) + '\n') },
  ].map(output => ({ ...output, temporary: new URL(`${output.target.href}.${process.pid}.tmp`) }))
  try {
    await Promise.all(outputs.map(output => writeFile(output.temporary, output.bytes)))
    for (const output of outputs) await rename(output.temporary, output.target)
  } finally {
    await Promise.all(outputs.map(output => rm(output.temporary, { force: true })))
  }
  for (const asset of assets) {
    console.log(`${asset.path} · ${(asset.bytes.byteLength / (1024 * 1024)).toFixed(2)} MiB · ${asset.report.parts} parts · verified`)
  }
} finally {
  assembly.dispose()
}
