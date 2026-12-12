import { Box3, Vector3, type Mesh } from 'three'
import { ExtendedTriangle, MeshBVH, SAH } from 'three-mesh-bvh'
import type { BufferGeometry } from 'three'

type Geometry = BufferGeometry & { boundsTree?: MeshBVH }
type Node = { bounds: Box3, children: Node[], offset: number, count: number }
type Tree = { bvh: MeshBVH & { resolveTriangleIndex(index: number): number }, roots: Node[] }
type Bounds = { stamp: number, box: Box3 }
type TimedTriangle = { stamp: number, triangle: ExtendedTriangle, bounds: Box3 }

const trees = new WeakMap<Geometry, Tree>()
const meshBounds = new WeakMap<Mesh, Map<Node, Bounds>>()
const meshTriangles = new WeakMap<Mesh, Map<number, TimedTriangle>>()
const nearestPoint = new Vector3()
const candidatePoint = new Vector3()

export function treeFor(geometry: Geometry) {
  if (geometry.boundsTree) return geometry.boundsTree
  geometry.boundsTree = new MeshBVH(geometry, { strategy: SAH, maxLeafTris: 4, indirect: true })
  return geometry.boundsTree
}

function nodeTree(geometry: Geometry) {
  const cached = trees.get(geometry)
  if (cached) return cached
  const bvh = treeFor(geometry)
  const roots: Node[] = []
  const rootCount = MeshBVH.serialize(bvh, { cloneBuffers: false }).roots.length
  for (let i = 0; i < rootCount; i++) {
    const stack: Node[] = []
    bvh.traverse((depth, leaf, buffer, offset, count) => {
      const data = new Float32Array(buffer)
      const node: Node = {
        bounds: new Box3(new Vector3(data[0], data[1], data[2]), new Vector3(data[3], data[4], data[5])),
        children: [],
        offset: leaf ? offset : 0,
        count: leaf ? count : 0,
      }
      if (depth === 0) roots.push(node)
      else stack[depth - 1].children.push(node)
      stack[depth] = node
    }, i)
  }
  const tree = { bvh: bvh as Tree['bvh'], roots }
  trees.set(geometry, tree)
  return tree
}

function worldBounds(mesh: Mesh, node: Node, stamp: number) {
  let local = meshBounds.get(mesh)
  if (!local) meshBounds.set(mesh, local = new Map())
  let record = local.get(node)
  if (!record) local.set(node, record = { stamp: NaN, box: new Box3() })
  if (record.stamp !== stamp) {
    record.stamp = stamp
    record.box.copy(node.bounds).applyMatrix4(mesh.matrixWorld)
  }
  return record.box
}

function worldTriangle(mesh: Mesh, tree: Tree, i: number, stamp: number) {
  let local = meshTriangles.get(mesh)
  if (!local) meshTriangles.set(mesh, local = new Map())
  let record = local.get(i)
  if (!record) local.set(i, record = { stamp: NaN, triangle: new ExtendedTriangle(), bounds: new Box3() })
  if (record.stamp === stamp) return record
  record.stamp = stamp
  const pos = tree.bvh.geometry.getAttribute('position')
  const index = tree.bvh.geometry.index
  const offset = 3 * tree.bvh.resolveTriangleIndex(i)
  const { a, b, c } = record.triangle
  a.fromBufferAttribute(pos, index ? index.getX(offset) : offset).applyMatrix4(mesh.matrixWorld)
  b.fromBufferAttribute(pos, index ? index.getX(offset + 1) : offset + 1).applyMatrix4(mesh.matrixWorld)
  c.fromBufferAttribute(pos, index ? index.getX(offset + 2) : offset + 2).applyMatrix4(mesh.matrixWorld)
  record.triangle.needsUpdate = true
  record.bounds.makeEmpty().expandByPoint(a).expandByPoint(b).expandByPoint(c)
  return record
}

function volume(box: Box3) {
  return (box.max.x - box.min.x) * (box.max.y - box.min.y) * (box.max.z - box.min.z)
}

function clearanceSq(a: Box3, b: Box3) {
  const dx = Math.max(0, a.min.x - b.max.x, b.min.x - a.max.x)
  const dy = Math.max(0, a.min.y - b.max.y, b.min.y - a.max.y)
  const dz = Math.max(0, a.min.z - b.max.z, b.min.z - a.max.z)
  return dx * dx + dy * dy + dz * dz
}

export function meshDistance(a: Mesh, b: Mesh, aStamp: number, bStamp: number, radius: number, tolerance: number) {
  const treeA = nodeTree(a.geometry)
  const treeB = nodeTree(b.geometry)
  let distanceSq = radius * radius
  let found = false
  function test(nodeA: Node, nodeB: Node) {
    const boxA = worldBounds(a, nodeA, aStamp)
    const boxB = worldBounds(b, nodeB, bStamp)
    if (clearanceSq(boxA, boxB) >= distanceSq) return false
    if (nodeA.count && nodeB.count) {
      for (let i = nodeA.offset; i < nodeA.offset + nodeA.count; i++) {
        const left = worldTriangle(a, treeA, i, aStamp)
        if (clearanceSq(left.bounds, boxB) >= distanceSq) continue
        for (let j = nodeB.offset; j < nodeB.offset + nodeB.count; j++) {
          const right = worldTriangle(b, treeB, j, bStamp)
          if (clearanceSq(left.bounds, right.bounds) >= distanceSq) continue
          const gap = (left.triangle as ExtendedTriangle & { distanceToTriangle(triangle: ExtendedTriangle, point: Vector3): number }).distanceToTriangle(right.triangle, candidatePoint)
          if (gap * gap < distanceSq) {
            distanceSq = gap * gap
            found = true
            nearestPoint.copy(candidatePoint)
          }
          if (gap <= tolerance) return true
        }
      }
    } else if (!nodeB.count && (nodeA.count || volume(boxA) < volume(boxB))) {
      for (const child of nodeB.children) if (test(nodeA, child)) return true
    } else {
      for (const child of nodeA.children) if (test(child, nodeB)) return true
    }
    return false
  }
  search: for (const aRoot of treeA.roots) {
    for (const bRoot of treeB.roots) if (test(aRoot, bRoot)) break search
  }
  return found ? { distance: Math.sqrt(distanceSq), point: nearestPoint } : null
}

/** Recurrence tests for search cutoffs, crossing faces, and transformed mesh bounds. */
export function testMeshDistances(meshFactory: () => Mesh) {
  const a = meshFactory()
  const b = meshFactory()
  const compare = (position: number, range: number) => {
    a.updateMatrixWorld(true)
    b.position.set(position, 0, 0)
    b.updateMatrixWorld(true)
    return meshDistance(a, b, 0, position, range, 1e-8)?.distance ?? null
  }
  return {
    nominalGap: compare(2.25, 0.5),
    belowSearchCutoff: compare(2.25, 0.1),
    faceCrossing: compare(1.5, 0.1),
  }
}
