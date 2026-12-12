import {
  BufferGeometry, DynamicDrawUsage, Group, InstancedMesh, Material, Matrix4, Mesh, Plane, Raycaster,
  type Intersection, type Object3D,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Assembly, Part } from './assembly';

interface Source {
  mesh: Mesh;
  ancestors: Object3D[];
  flags: number;
  order: number;
  layers: number;
  material: Mesh['material'];
  geometry: BufferGeometry;
}

interface Solo {
  source: Mesh;
  target: Mesh;
}

interface Instances {
  sources: Mesh[];
  target: InstancedMesh;
  matrix: Float32Array;
}

interface Merge {
  sources: Mesh[];
  target: Mesh;
  localMatrices: Matrix4[];
  parent: Object3D;
}

function isVisible(mesh: Mesh) {
  if (Array.isArray(mesh.material)) return mesh.material.some(material => material.visible && material.opacity > 0);
  return mesh.material.visible && mesh.material.opacity > 0;
}

function meshFlags(source: Source) {
  const mesh = source.mesh;
  const visible = isVisible(mesh) && source.ancestors.every(node => node.visible);
  return Number(visible) | (Number(mesh.castShadow) << 1) | (Number(mesh.receiveShadow) << 2)
    | (Number(mesh.frustumCulled) << 3)
    | (Number(!Array.isArray(mesh.material) && mesh.material.transparent) << 4);
}

function renderKey(mesh: Mesh, material: Material) {
  return [
    material.uuid, mesh.castShadow, mesh.receiveShadow, mesh.renderOrder, mesh.layers.mask, mesh.frustumCulled,
  ].join(':');
}

function mirrorFlags(target: Mesh, mesh: Mesh) {
  target.castShadow = mesh.castShadow;
  target.receiveShadow = mesh.receiveShadow;
  target.renderOrder = mesh.renderOrder;
  target.layers.mask = mesh.layers.mask;
  target.frustumCulled = mesh.frustumCulled;
}

function freezeWorld(mesh: Mesh) {
  mesh.matrixAutoUpdate = false;
  mesh.matrixWorldAutoUpdate = false;
}

function supportsBatch(mesh: Mesh): mesh is Mesh<BufferGeometry, Material> {
  const { geometry, material } = mesh;
  return !Array.isArray(material)
    && !material.transparent
    && !material.userData.preserveMeshSpace
    && mesh.matrixWorld.determinant() > 0
    && Object.keys(geometry.morphAttributes).length === 0
    && geometry.drawRange.start === 0
    && geometry.drawRange.count === Infinity
    && mesh.userData.feature !== 'valve-spring';
}

function mergeKey(mesh: Mesh) {
  const format = Object.keys(mesh.geometry.attributes).sort().map(name => {
    const attribute = mesh.geometry.getAttribute(name);
    return [name, attribute.itemSize, attribute.array.constructor.name, attribute.normalized].join('-');
  }).join(',');
  return [mesh.parent?.id, mesh.geometry.index === null, format].join(':');
}

function mergeSiblings(meshes: Mesh[]) {
  const copies = meshes.map(mesh => mesh.geometry.clone().applyMatrix4(mesh.matrix));
  const merged = mergeGeometries(copies);
  for (const copy of copies) copy.dispose();
  return merged;
}

/** Render geometry can be regrouped while the assembly retains every selection and motion datum. */
export class Display {
  readonly root = new Group();
  private readonly sources: Source[];
  private solos: Solo[] = [];
  private instances: Instances[] = [];
  private merges: Merge[] = [];
  private visibleSources: Mesh[] = [];
  private readonly owners = new WeakMap<Object3D, Part | undefined>();
  private readonly noMerge = new WeakSet<Mesh>();
  private readonly hits: Intersection[] = [];

  constructor(assembly: Assembly) {
    this.root.name = 'M70 display';
    this.sources = [];
    assembly.root.traverse(object => {
      if (!(object instanceof Mesh)) return;
      const owner = assembly.owner(object);
      const ancestors: Object3D[] = [];
      for (let node: Object3D | null = object; node; node = node.parent) ancestors.push(node);
      this.sources.push({
        mesh: object, ancestors, flags: 0, order: 0, layers: 0, material: object.material, geometry: object.geometry,
      });
      this.owners.set(object, owner);
    });
    this.refresh();
  }

  /** Call after changing viewport visibility, highlighting, clipping mode or shadow masking. */
  refresh() {
    this.releaseTargets();
    const repeats = new Map<string, Mesh[]>();
    this.visibleSources = [];
    for (const source of this.sources) {
      const { mesh } = source;
      source.flags = meshFlags(source);
      source.order = mesh.renderOrder;
      source.layers = mesh.layers.mask;
      source.material = mesh.material;
      source.geometry = mesh.geometry;
      if (!(source.flags & 1)) continue;
      this.visibleSources.push(mesh);
      if (!supportsBatch(mesh)) {
        this.addSolo(mesh);
        continue;
      }
      const key = [mesh.geometry.id, renderKey(mesh, mesh.material)].join(':');
      const batch = repeats.get(key);
      if (batch) batch.push(mesh);
      else repeats.set(key, [mesh]);
    }

    const unique = new Map<string, Mesh[]>();
    for (const group of repeats.values()) {
      if (group.length > 2) {
        this.addInstances(group);
        continue;
      }
      for (const mesh of group) {
        if (this.noMerge.has(mesh) || !mesh.parent || Array.isArray(mesh.material)) {
          this.addSolo(mesh);
          continue;
        }
        const key = [mergeKey(mesh), renderKey(mesh, mesh.material)].join(':');
        const siblings = unique.get(key);
        if (siblings) siblings.push(mesh);
        else unique.set(key, [mesh]);
      }
    }
    for (const siblings of unique.values()) {
      if (siblings.length >= 2 && this.addMerge(siblings)) continue;
      for (const mesh of siblings) this.addSolo(mesh);
    }
    this.copyMatrices();
  }

  /** Read current poses and attributes from the updated editable assembly. */
  sync() {
    for (const source of this.sources) {
      const { mesh } = source;
      if (source.flags !== meshFlags(source) || source.order !== mesh.renderOrder || source.layers !== mesh.layers.mask
        || source.material !== mesh.material || source.geometry !== mesh.geometry) {
        this.refresh();
        return;
      }
    }
    let invalidateMerge = false;
    for (const { sources, localMatrices } of this.merges) {
      for (let i = 0; i < sources.length; i++) {
        if (sources[i].matrix.equals(localMatrices[i])) continue;
        this.noMerge.add(sources[i]);
        invalidateMerge = true;
      }
    }
    if (invalidateMerge) this.refresh();
    else this.copyMatrices();
  }

  pick(raycaster: Raycaster, planes: Plane[] = [], applies: (part: Part) => boolean = () => true): Part | undefined {
    this.hits.length = 0;
    raycaster.intersectObjects(this.visibleSources, false, this.hits);
    for (const hit of this.hits) {
      const owner = this.owners.get(hit.object);
      if (owner && planes.length && applies(owner) && planes.some(plane => plane.distanceToPoint(hit.point) < -1e-7)) continue;
      if (owner) return owner;
    }
  }

  dispose() {
    this.releaseTargets();
    this.visibleSources = [];
    this.hits.length = 0;
  }

  private addSolo(source: Mesh) {
    const target = new Mesh(source.geometry, source.material);
    freezeWorld(target);
    mirrorFlags(target, source);
    this.root.add(target);
    this.solos.push({ source, target });
  }

  private addInstances(sources: Mesh[]) {
    const first = sources[0];
    const target = new InstancedMesh(first.geometry, first.material, sources.length);
    target.instanceMatrix.setUsage(DynamicDrawUsage);
    freezeWorld(target);
    mirrorFlags(target, first);
    this.root.add(target);
    const matrix = new Float32Array(sources.length * 16);
    matrix.fill(NaN);
    this.instances.push({ sources, target, matrix });
  }

  private addMerge(sources: Mesh[]) {
    const geometry = mergeSiblings(sources);
    if (!geometry) return false;
    const source = sources[0];
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    const target = new Mesh(geometry, source.material);
    freezeWorld(target);
    mirrorFlags(target, source);
    this.root.add(target);
    this.merges.push({
      sources, target, parent: source.parent!,
      localMatrices: sources.map(mesh => mesh.matrix.clone()),
    });
    return true;
  }

  private copyMatrices() {
    for (const { source, target } of this.solos) target.matrixWorld.copy(source.matrixWorld);
    for (const { target, parent } of this.merges) target.matrixWorld.copy(parent.matrixWorld);
    for (const { sources, target, matrix } of this.instances) {
      let changed = false;
      for (let i = 0; i < sources.length; i++) {
        const elements = sources[i].matrixWorld.elements;
        for (let j = 0; j < 16; j++) {
          const value = Math.fround(elements[j]);
          const index = i * 16 + j;
          if (value === matrix[index]) continue;
          matrix[index] = value;
          changed = true;
        }
      }
      if (!changed) continue;
      target.instanceMatrix.array.set(matrix);
      target.instanceMatrix.needsUpdate = true;
      if (target.frustumCulled) target.computeBoundingSphere();
    }
  }

  private releaseTargets() {
    for (const { target } of this.instances) target.dispose();
    for (const { target } of this.merges) target.geometry.dispose();
    this.root.clear();
    this.solos = [];
    this.instances = [];
    this.merges = [];
  }
}
