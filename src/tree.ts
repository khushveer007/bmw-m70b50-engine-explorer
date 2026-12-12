import {
  Box, ChevronDown, ChevronRight, Eye, EyeOff, Focus, RotateCcw, ScanLine, Search, X,
  createElement, type IconNode,
} from 'lucide'
import { Box3, Matrix4, Mesh, Vector3, type Material, type Object3D } from 'three'
import type { Assembly, Part, System } from './assembly'
import { materialName } from './materials'
import './tree.css'

type Actions = {
  select: (part: Part) => void
  isolate: (part: Part) => void
  focus: (part: Part) => void
  toggle: (part: Part) => void
  toggleSystem: (system: System) => void
  restore: () => void
}

const systemNames: Record<System, string> = {
  block: 'Crankcase and main bearings',
  crank: 'Crankshaft and drive plate',
  rods: 'Connecting rods',
  pistons: 'Pistons and rings',
  heads: 'Cylinder heads',
  cams: 'Camshafts',
  valves: 'Valves and rocker arms',
  timing: 'Timing drive',
  covers: 'Covers and trim',
  intake: 'Intake system',
  fuel: 'Fuel system',
  exhaust: 'Exhaust manifolds',
  sump: 'Sump and lubrication',
  accessories: 'Accessories and belts',
  ignition: 'Ignition and wiring',
  cooling: 'Cooling circuit',
}

const emptyParts: readonly Part[] = []
const partNumber = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1, useGrouping: false })
const counts = new Intl.NumberFormat('en-US')

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  content?: string,
) {
  const node = document.createElement(tag)
  node.className = className
  if (content !== undefined) node.textContent = content
  return node
}

function icon(symbol: IconNode, size = 15) {
  const node = createElement(symbol, {
    width: String(size),
    height: String(size),
    'stroke-width': '1.55',
    'aria-hidden': 'true',
    focusable: 'false',
  })
  node.classList.add('tree-icon')
  return node
}

function button(className: string, label: string, handler: () => void, symbol?: IconNode, text?: string) {
  const node = element('button', className)
  node.type = 'button'
  node.setAttribute('aria-label', label)
  node.title = label
  if (symbol) node.append(icon(symbol))
  if (text) node.append(element('span', 'tree-button-text', text))
  node.addEventListener('click', handler)
  return node
}

function searchText(value: string) {
  return value.toLocaleLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[–—]/g, '-')
}

function modeledDimensions(assembly: Assembly) {
  // Automatic envelopes are measured on the initial assembled pose, in each part's axes.
  assembly.root.updateMatrixWorld(true)
  const results = new Map<string, string>()
  const partBounds = new Box3()
  const scratch = new Box3()
  const inverse = new Matrix4()
  const local = new Matrix4()
  const span = new Vector3()

  for (const part of assembly.parts) {
    if (part.dimensions) continue
    partBounds.makeEmpty()
    inverse.copy(part.object.matrixWorld).invert()
    function expand(object: Object3D, includeChildParts: boolean) {
      if (!includeChildParts && object !== part.object && object.userData.partIndex !== undefined) return
      if (object instanceof Mesh) {
        if (!object.geometry.boundingBox) object.geometry.computeBoundingBox()
        const bounds = object.geometry.boundingBox
        if (bounds && !bounds.isEmpty()) {
          local.multiplyMatrices(inverse, object.matrixWorld)
          partBounds.union(scratch.copy(bounds).applyMatrix4(local))
        }
      }
      for (const child of object.children) expand(child, includeChildParts)
    }
    expand(part.object, false)
    if (partBounds.isEmpty()) expand(part.object, true)
    if (!partBounds.isEmpty()) {
      const sizes = partBounds.getSize(span).toArray().map(value => partNumber.format(value))
      results.set(part.id, `${sizes.join(' × ')} mm`)
    }
  }
  return results
}

export class Tree {
  private readonly parts = new Map<string, Part>()
  private readonly children = new Map<string, Part[]>()
  private readonly roots = new Map<System, Part[]>()
  private readonly systemCounts = new Map<System, number>()
  private readonly index = new Map<string, string>()
  private readonly fallbackDimensions: Map<string, string>
  private readonly materialLabels = new Map<Material, string>()
  private readonly openSystems = new Set<System>()
  private readonly openParts = new Set<string>()
  private readonly searchExpansion = new Map<string, boolean>()
  private readonly list = element('ul', 'tree-list')
  private readonly search = element('input', 'tree-search-input')
  private readonly summary = element('span', 'tree-result-count')
  private readonly empty = element('p', 'tree-empty', 'No components match your search.')
  private readonly restore: HTMLButtonElement
  private readonly clear: HTMLButtonElement
  private selected: Part | undefined
  private isolated: Part | undefined
  private hidden = new Set<string>()
  private hiddenSystems = new Set<System>()

  constructor(
    host: HTMLElement,
    private readonly inspector: HTMLElement,
    private readonly assembly: Assembly,
    private readonly actions: Actions,
  ) {
    host.classList.add('tree-explorer')
    inspector.classList.add('tree-inspector')
    for (const part of assembly.parts) this.parts.set(part.id, part)
    for (const part of assembly.parts) {
      const parent = part.parentId ? this.parts.get(part.parentId) : undefined
      if (parent?.system === part.system) {
        const siblings = this.children.get(parent.id) ?? []
        siblings.push(part)
        this.children.set(parent.id, siblings)
      } else {
        const roots = this.roots.get(part.system) ?? []
        roots.push(part)
        this.roots.set(part.system, roots)
      }
      this.systemCounts.set(part.system, (this.systemCounts.get(part.system) ?? 0) + 1)
      const loc = part.cylinder !== undefined ? `cylinder ${part.cylinder}` : ''
      this.index.set(part.id, searchText([part.name, part.id, systemNames[part.system], loc].join(' ')))
    }
    this.fallbackDimensions = modeledDimensions(assembly)
    for (const key of Object.keys(assembly.materials) as Part['material'][]) {
      this.materialLabels.set(assembly.materials[key], materialName(key))
    }

    this.search.type = 'search'
    this.search.placeholder = 'Find a component…'
    this.search.setAttribute('aria-label', 'Search components')
    this.search.spellcheck = false
    this.search.autocomplete = 'off'
    this.search.addEventListener('input', () => {
      this.searchExpansion.clear()
      this.renderList()
    })
    const resetSearch = () => {
      if (!this.search.value) return
      this.search.value = ''
      this.searchExpansion.clear()
      this.renderList()
      this.search.focus()
    }
    this.search.addEventListener('keydown', event => {
      if (event.key === 'Escape' && this.search.value) {
        event.stopPropagation()
        resetSearch()
      }
    })
    this.clear = button('tree-icon-button tree-search-clear', 'Clear search', resetSearch, X)
    this.restore = button('tree-text-button', 'Restore assembly visibility', () => actions.restore(), RotateCcw, 'Restore')

    const searchBox = element('div', 'tree-search')
    searchBox.append(icon(Search), this.search, this.clear)
    this.summary.setAttribute('aria-live', 'polite')
    const controls = element('div', 'tree-controls')
    controls.append(this.summary, this.restore)
    const header = element('div', 'tree-controls-wrap')
    header.append(searchBox, controls)
    this.list.setAttribute('aria-label', 'Assembly systems')
    host.replaceChildren(header, this.list, this.empty)
    this.renderList()
    this.renderInspector()
  }

  update(selected: Part | undefined, hidden: Set<string>, systems: Set<System>, isolated: Part | undefined) {
    if (selected && this.selected?.id !== selected.id) {
      this.openSystems.add(selected.system)
      let ancestor = this.parent(selected)
      while (ancestor?.system === selected.system) {
        this.openParts.add(ancestor.id)
        ancestor = this.parent(ancestor)
      }
    }
    this.selected = selected
    this.hidden = hidden
    this.hiddenSystems = systems
    this.isolated = isolated
    this.renderList()
    this.renderInspector()
  }

  private parent(part: Part) {
    return part.parentId ? this.parts.get(part.parentId) : undefined
  }

  private hiddenAncestor(part: Part): Part | undefined {
    let parent = this.parent(part)
    while (parent) {
      if (this.hidden.has(parent.id) || this.hiddenSystems.has(parent.system)) return parent
      parent = this.parent(parent)
    }
  }

  private belongsTo(part: Part, ancestor: Part) {
    let current: Part | undefined = part
    while (current) {
      if (current.id === ancestor.id) return true
      current = this.parent(current)
    }
    return false
  }

  private visibility(part: Part) {
    if (this.hidden.has(part.id)) return 'Hidden'
    const ancestor = this.hiddenAncestor(part)
    if (ancestor) return `Hidden with ${ancestor.name}`
    if (this.hiddenSystems.has(part.system)) return `Hidden with ${systemNames[part.system]}`
    if (this.isolated && !this.belongsTo(part, this.isolated)) return 'Outside isolation'
    return 'Visible'
  }

  private retainFocus(host: HTMLElement, render: () => void) {
    const active = document.activeElement
    const focusKey = active instanceof HTMLElement && host.contains(active) ? active.dataset.treeKey : undefined
    render()
    if (focusKey) host.querySelector<HTMLElement>(`[data-tree-key="${focusKey}"]`)?.focus({ preventScroll: true })
  }

  private renderList() {
    const query = searchText(this.search.value.trim())
    const tests = query.split(/\s+/).filter(Boolean).map(term => {
      if (/^\d+$/.test(term)) {
        const number = new RegExp(`(?:^|[^0-9])${term}(?:[^0-9]|$)`)
        return (indexed: string) => number.test(indexed)
      }
      return (indexed: string) => indexed.includes(term)
    })
    const matches = new Set<string>()
    const exact = new Set<string>()
    if (query) {
      for (const part of this.assembly.parts) {
        const indexed = this.index.get(part.id) ?? ''
        if (!tests.every(test => test(indexed))) continue
        exact.add(part.id)
        let current: Part | undefined = part
        while (current?.system === part.system) {
          matches.add(current.id)
          current = this.parent(current)
        }
      }
    }
    const isSearching = query.length > 0
    this.summary.textContent = isSearching
      ? `${counts.format(exact.size)} ${exact.size === 1 ? 'match' : 'matches'}`
      : `${counts.format(this.parts.size)} components`
    this.clear.hidden = !isSearching
    this.restore.hidden = this.hidden.size + this.hiddenSystems.size === 0 && !this.isolated
    this.empty.hidden = !isSearching || exact.size > 0

    this.retainFocus(this.list, () => {
      const rows = document.createDocumentFragment()
      const filter = (parts: readonly Part[]) => isSearching ? parts.filter(part => matches.has(part.id)) : parts
      for (const system of Object.keys(systemNames) as System[]) {
        const roots = filter(this.roots.get(system) ?? emptyParts)
        if (roots.length === 0) continue
        const open = (isSearching ? this.searchExpansion.get(system) ?? true : this.openSystems.has(system))
        const hidden = this.hiddenSystems.has(system)
        const group = element('li', 'tree-system')
        const row = element('div', 'tree-system-row')
        row.classList.toggle('tree-muted', hidden)
        const name = systemNames[system]
        const disclosure = button('tree-disclosure', `${open ? 'Collapse' : 'Expand'} ${name}`, () => {
          if (isSearching) this.searchExpansion.set(system, !open)
          else if (open) this.openSystems.delete(system)
          else this.openSystems.add(system)
          this.renderList()
        }, open ? ChevronDown : ChevronRight, name)
        disclosure.dataset.treeKey = `system-${system}`
        disclosure.setAttribute('aria-expanded', String(open))
        row.append(disclosure)
        row.append(element('span', 'tree-system-count', String(this.systemCounts.get(system) ?? 0)))
        const toggle = button('tree-icon-button', `${hidden ? 'Show' : 'Hide'} ${name}`,
          () => this.actions.toggleSystem(system), hidden ? EyeOff : Eye)
        toggle.dataset.treeKey = `toggle-system-${system}`
        row.append(toggle)
        group.append(row)
        if (open) {
          const list = element('ul', 'tree-children')
          for (const part of roots) list.append(this.partRow(part, 0, filter, isSearching, exact))
          group.append(list)
        }
        rows.append(group)
      }
      this.list.replaceChildren(rows)
    })
  }

  private partRow(
    part: Part,
    depth: number,
    filter: (parts: readonly Part[]) => readonly Part[],
    searching: boolean,
    exact: Set<string>,
  ): HTMLLIElement {
    const content = element('li', 'tree-part')
    const row = element('div', 'tree-part-row')
    row.style.setProperty('--tree-depth', String(depth))
    const visible = this.visibility(part)
    row.classList.toggle('tree-muted', visible !== 'Visible' || (searching && !exact.has(part.id)))
    row.classList.toggle('tree-selected', this.selected?.id === part.id)
    const descendants = filter(this.children.get(part.id) ?? emptyParts)
    const open = searching ? this.searchExpansion.get(part.id) ?? true : this.openParts.has(part.id)
    if (descendants.length) {
      const expand = button('tree-icon-button tree-branch-button', `${open ? 'Collapse' : 'Expand'} ${part.name}`, () => {
        if (searching) this.searchExpansion.set(part.id, !open)
        else if (open) this.openParts.delete(part.id)
        else this.openParts.add(part.id)
        this.renderList()
      }, open ? ChevronDown : ChevronRight)
      expand.dataset.treeKey = `branch-${part.id}`
      expand.setAttribute('aria-expanded', String(open))
      row.append(expand)
    } else {
      row.append(element('span', 'tree-branch-space'))
    }

    const choose = button('tree-name', `Inspect ${part.name}`, () => this.actions.select(part), undefined, part.name)
    choose.dataset.treeKey = `select-${part.id}`
    choose.title = part.name
    if (this.selected?.id === part.id) choose.setAttribute('aria-current', 'true')
    row.append(choose)
    const explicitlyHidden = this.hidden.has(part.id)
    const toggle = button('tree-icon-button tree-part-eye', `${explicitlyHidden ? 'Show' : 'Hide'} ${part.name}`,
      () => this.actions.toggle(part), visible === 'Visible' ? Eye : EyeOff)
    toggle.dataset.treeKey = `toggle-${part.id}`
    toggle.title = explicitlyHidden || visible === 'Visible' ? toggle.title : `${toggle.title} · ${visible}`
    row.append(toggle)
    content.append(row)
    if (open && descendants.length) {
      const childList = element('ul', 'tree-children')
      for (const descendant of descendants) childList.append(this.partRow(descendant, depth + 1, filter, searching, exact))
      content.append(childList)
    }
    return content
  }

  private materialDescription(part: Part) {
    const primary = materialName(part.material)
    const labels = new Set<string>([primary])
    function collect(object: Object3D, root: Object3D, materialLabels: Map<Material, string>) {
      if (object !== root && object.userData.partIndex !== undefined) return
      if (object instanceof Mesh) {
        const surfaces = Array.isArray(object.material) ? object.material : [object.material]
        for (const surface of surfaces) {
          const label = materialLabels.get(surface)
          if (label) labels.add(label)
        }
      }
      for (const child of object.children) collect(child, root, materialLabels)
    }
    collect(part.object, part.object, this.materialLabels)
    return [...labels].join(' · ')
  }

  private renderInspector() {
    this.retainFocus(this.inspector, () => this.replaceInspector())
  }

  private replaceInspector() {
    const part = this.selected
    if (!part) {
      const content = element('div', 'tree-inspector-empty')
      content.append(icon(Box, 22), element('p', 'tree-empty', 'Select an engine component to inspect it.'))
      this.inspector.replaceChildren(content)
      return
    }

    const header = element('div', 'tree-component-heading')
    const tag = element('div', 'tree-component-id', part.id)
    const title = element('h3', 'tree-component-title', part.name)
    const purpose = element('p', 'tree-purpose', part.purpose)
    header.append(tag, title, purpose)

    const toolbar = element('div', 'tree-part-actions')
    const focus = button('tree-action', 'Focus camera on component', () => this.actions.focus(part), Focus, 'Focus')
    focus.dataset.treeKey = 'focus'
    const isolation = this.isolated?.id === part.id
    const isolate = button('tree-action', isolation ? 'Exit isolation' : 'Isolate component',
      () => isolation ? this.actions.restore() : this.actions.isolate(part), ScanLine, isolation ? 'Restore' : 'Isolate')
    isolate.dataset.treeKey = 'isolate'
    isolate.setAttribute('aria-pressed', String(isolation))
    const hidden = this.hidden.has(part.id)
    const toggle = button('tree-action', hidden ? 'Show component' : 'Hide component', () => this.actions.toggle(part),
      hidden ? EyeOff : Eye, hidden ? 'Show' : 'Hide')
    toggle.dataset.treeKey = 'visibility'
    toolbar.append(focus, isolate, toggle)

    const fields = element('dl', 'tree-fields')
    const add = (label: string, value: string | HTMLElement, className = '') => {
      const data = element('dd', `tree-field-value ${className}`, typeof value === 'string' ? value : undefined)
      if (typeof value !== 'string') data.append(value)
      const group = element('div', 'tree-field')
      group.append(element('dt', 'tree-field-label', label), data)
      fields.append(group)
    }
    add('System', systemNames[part.system])
    add('Material', this.materialDescription(part))
    const dimensions = part.dimensions ?? this.fallbackDimensions.get(part.id)
    add(part.dimensions ? 'Dimensions' : 'Estimated envelope', dimensions ?? 'Unavailable', 'tree-numeric')
    add('Source status', part.status, 'tree-status')
    if (!part.dimensions && dimensions) add('Envelope basis', 'Local X × Y × Z bounds of the assembled model. Estimated.')
    if (part.bank !== undefined) add('Bank', part.bank < 0 ? 'Vehicle right · 1–6' : 'Vehicle left · 7–12')
    if (part.cylinder !== undefined) add('Cylinder', String(part.cylinder), 'tree-numeric')
    const parent = this.parent(part)
    if (parent) {
      const select = button('tree-inline-button', `Inspect ${parent.name}`, () => this.actions.select(parent),
        undefined, parent.name)
      select.dataset.treeKey = 'parent'
      add('Parent component', select)
    }
    if (part.relation) add('Related parts', part.relation)
    const visibility = this.visibility(part)
    if (visibility !== 'Visible') add('Visibility', visibility)

    this.inspector.replaceChildren(header, toolbar, fields)
  }
}
