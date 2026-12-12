import { DoubleSide, Matrix4, Ray, Vector3 } from 'three'
import type { BufferGeometry, Mesh } from 'three'
import { treeFor } from './mesh-distance'

type Node = {
  point: Vector3
  id: number
  neighbors: Set<number>
}

const topologyCache = new WeakMap<BufferGeometry, ReturnType<typeof surfaceTopology>>()
const edgeKey = (a: number, b: number) => a < b ? `${a},${b}` : `${b},${a}`

function surfaceTopology(geometry: BufferGeometry) {
  const position = geometry.getAttribute('position')
  const index = geometry.getIndex()
  const coordinateMap = new Map<string, Node>()
  const nodes: Node[] = []
  const positions: Node[] = []
  for (let i = 0; i < position.count; i++) {
    const p = new Vector3().fromBufferAttribute(position, i)
    // Merge float-identical seams and common indexed/duplicated shading vertices.
    const key = [p.x, p.y, p.z].map(value => Math.round(value * 100000)).join(',')
    let node = coordinateMap.get(key)
    if (!node) {
      node = { point: p, id: nodes.length, neighbors: new Set() }
      nodes.push(node)
      coordinateMap.set(key, node)
    }
    positions.push(node)
  }
  const edges = new Map<string, number>()
  const length = index ? index.count : position.count
  for (let i = 0; i < length; i += 3) {
    const a = positions[index ? index.getX(i) : i]
    const b = positions[index ? index.getX(i + 1) : i + 1]
    const c = positions[index ? index.getX(i + 2) : i + 2]
    if (a === b || b === c || c === a) continue
    for (const [one, two] of [[a, b], [b, c], [c, a]]) {
      const key = edgeKey(one.id, two.id)
      edges.set(key, (edges.get(key) ?? 0) + 1)
      one.neighbors.add(two.id)
      two.neighbors.add(one.id)
    }
  }
  const seen = new Set<number>()
  const representatives: Vector3[] = []
  for (const node of nodes) {
    if (!node.neighbors.size || seen.has(node.id)) continue
    representatives.push(node.point)
    seen.add(node.id)
    const stack = [node.id]
    while (stack.length) {
      const current = stack.pop()!
      for (const neighbor of nodes[current].neighbors) {
        if (!seen.has(neighbor)) {
          seen.add(neighbor)
          stack.push(neighbor)
        }
      }
    }
  }
  const closed = edges.size > 0 && [...edges.values()].every(count => count === 2)
  return { closed, representatives }
}

function topology(geometry: BufferGeometry) {
  let record = topologyCache.get(geometry)
  if (!record) topologyCache.set(geometry, record = surfaceTopology(geometry))
  return record
}

const inverse = new Matrix4()
const world = new Vector3()
const ray = new Ray()
const directions = [
  new Vector3(1, 0.273893, 0.49863).normalize(),
  new Vector3(-0.31285, 1, -0.69778).normalize(),
  new Vector3(0.22118, -0.58287, 1).normalize(),
]

export function containsSurfaceComponent(container: Mesh, sample: Mesh) {
  if (!topology(container.geometry).closed) return { tested: false }
  const outer = treeFor(container.geometry)
  inverse.copy(container.matrixWorld).invert()
  for (const point of topology(sample.geometry).representatives) {
    world.copy(point).applyMatrix4(sample.matrixWorld)
    ray.origin.copy(world).applyMatrix4(inverse)
    if (!container.geometry.boundingBox?.containsPoint(ray.origin)) continue
    let insideVotes = 0
    for (const direction of directions) {
      ray.direction.copy(direction)
      const intersections = outer.raycast(ray, DoubleSide, 0.000001).map(hit => hit.distance).sort((a, b) => a - b)
      let distinct = 0
      let previous = -1
      for (const distance of intersections) {
        if (distance - previous <= 0.000001) continue
        distinct++
        previous = distance
      }
      if (distinct % 2) insideVotes++
    }
    if (insideVotes >= 2) return { tested: true, contactPoint: world.toArray() }
  }
  return { tested: true }
}
