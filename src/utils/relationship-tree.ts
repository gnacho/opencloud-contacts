/**
 * Layout of the family tree drawn from the prm relationship graph.
 *
 * The layout is **deterministic**: nodes are placed by their distance from the
 * contact in view and, within a row, in a fixed order. A force-directed
 * simulation settles somewhere different on every open, which makes a tree
 * useless as a reference - the user cannot learn where anybody is, and two
 * screenshots of the same family never match.
 *
 * Rows are "steps away from this contact", not generations: the graph walks
 * family and romantic links breadth first, and a step can go up, down or
 * sideways. Calling the rows generations would be a lie the picture tells.
 */

import type { GraphEdge, GraphNode, RelationshipGraph } from '../types/prm'

export interface LaidOutNode extends GraphNode {
  /** Display name, resolved by the caller from the address book. */
  label: string
  x: number
  y: number
  /** The contact the tree is centred on. */
  root: boolean
}

export interface LaidOutEdge extends GraphEdge {
  x1: number
  y1: number
  x2: number
  y2: number
}

export interface TreeLayout {
  nodes: LaidOutNode[]
  edges: LaidOutEdge[]
  width: number
  height: number
}

/** Geometry, in the SVG user units the viewBox is expressed in. */
const NODE_SPACING = 160
const ROW_HEIGHT = 110
const MARGIN_X = 90
const MARGIN_Y = 50

/**
 * Place the graph's nodes and edges.
 *
 * `nameOf` resolves a UID to a display name; the graph carries UIDs only,
 * because the names are already in the vCards the app holds. A UID that
 * resolves to nothing keeps a readable fallback instead of an empty label: a
 * nameless circle is indistinguishable from a rendering bug.
 */
export function layoutGraph(
  graph: RelationshipGraph | null,
  nameOf: (uid: string) => string,
  fallback: string
): TreeLayout {
  if (!graph || graph.nodes.length === 0) {
    return { nodes: [], edges: [], width: 0, height: 0 }
  }

  const rows = new Map<number, GraphNode[]>()
  for (const node of graph.nodes) {
    const row = rows.get(node.depth) ?? []
    row.push(node)
    rows.set(node.depth, row)
  }

  const labelled = new Map<string, string>()
  const label = (node: GraphNode): string => {
    // A node with no vCard carries the name the relationship was recorded
    // with, which is the only name it will ever have.
    const name = node.name || nameOf(node.contact)
    return name || fallback
  }

  const widest = Math.max(...[...rows.values()].map((row) => row.length))
  const width = Math.max(widest - 1, 0) * NODE_SPACING + MARGIN_X * 2
  const depths = [...rows.keys()].sort((a, b) => a - b)
  const height = (depths.length - 1) * ROW_HEIGHT + MARGIN_Y * 2

  const nodes: LaidOutNode[] = []
  const positions = new Map<string, { x: number; y: number }>()

  for (const depth of depths) {
    // Sorted by label and then by UID: two people with the same name must
    // still land in the same place every time the tree is opened.
    const row = (rows.get(depth) ?? []).slice().sort((a, b) => {
      const byLabel = label(a).localeCompare(label(b))
      return byLabel !== 0 ? byLabel : a.contact.localeCompare(b.contact)
    })
    const y = MARGIN_Y + depths.indexOf(depth) * ROW_HEIGHT
    const span = (row.length - 1) * NODE_SPACING
    const startX = width / 2 - span / 2

    row.forEach((node, index) => {
      const x = startX + index * NODE_SPACING
      positions.set(node.contact, { x, y })
      labelled.set(node.contact, label(node))
      nodes.push({
        ...node,
        label: label(node),
        x,
        y,
        root: node.contact === graph.root
      })
    })
  }

  const edges: LaidOutEdge[] = []
  for (const edge of graph.edges) {
    const from = positions.get(edge.from)
    const to = positions.get(edge.to)
    // An edge to a node the walk did not return cannot be drawn. The backend
    // does not emit those, so dropping it silently here is the right failure:
    // half a line pointing off the canvas explains nothing.
    if (!from || !to) continue
    edges.push({ ...edge, x1: from.x, y1: from.y, x2: to.x, y2: to.y })
  }

  return { nodes, edges, width, height }
}
