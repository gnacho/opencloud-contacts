import { describe, it, expect } from 'vitest'
import { layoutGraph } from './relationship-tree'
import type { RelationshipGraph } from '../types/prm'

const NAMES: Record<string, string> = {
  'uid-root': 'Ana',
  'uid-a': 'Bruno',
  'uid-b': 'Carla',
  'uid-c': 'Diego'
}

const nameOf = (uid: string) => NAMES[uid] ?? ''

function graph(partial: Partial<RelationshipGraph> = {}): RelationshipGraph {
  return {
    root: 'uid-root',
    depth: 2,
    truncated: false,
    nodes: [
      { contact: 'uid-root', depth: 0 },
      { contact: 'uid-a', depth: 1 },
      { contact: 'uid-b', depth: 1 },
      { contact: 'uid-c', depth: 2 }
    ],
    edges: [
      { from: 'uid-root', to: 'uid-a', type: 'child', id: 1 },
      { from: 'uid-root', to: 'uid-b', type: 'child', id: 2 },
      { from: 'uid-a', to: 'uid-c', type: 'child', id: 3 }
    ],
    ...partial
  }
}

describe('layoutGraph', () => {
  it('places each node on the row of its distance from the contact', () => {
    const out = layoutGraph(graph(), nameOf, 'Unknown')
    const byUid = new Map(out.nodes.map((n) => [n.contact, n]))

    expect(byUid.get('uid-root')?.y).toBeLessThan(byUid.get('uid-a')!.y)
    expect(byUid.get('uid-a')?.y).toBe(byUid.get('uid-b')!.y)
    expect(byUid.get('uid-c')?.y).toBeGreaterThan(byUid.get('uid-a')!.y)
    expect(byUid.get('uid-root')?.root).toBe(true)
    expect(byUid.get('uid-a')?.root).toBe(false)
  })

  /**
   * The reason this layout is hand rolled instead of simulated: a tree that
   * settles somewhere different on every open cannot be learnt or compared.
   */
  it('is deterministic, whatever order the backend sends the nodes in', () => {
    const forward = layoutGraph(graph(), nameOf, 'Unknown')
    const shuffled = layoutGraph(
      graph({
        nodes: [...graph().nodes].reverse(),
        edges: [...graph().edges].reverse()
      }),
      nameOf,
      'Unknown'
    )
    const positions = (layout: ReturnType<typeof layoutGraph>) =>
      [...layout.nodes]
        .sort((a, b) => a.contact.localeCompare(b.contact))
        .map((n) => `${n.contact}:${n.x},${n.y}`)

    expect(positions(shuffled)).toEqual(positions(forward))
    expect(shuffled.width).toBe(forward.width)
    expect(shuffled.height).toBe(forward.height)
  })

  it('centres each row, so a wide row and a narrow one share an axis', () => {
    const out = layoutGraph(graph(), nameOf, 'Unknown')
    const row1 = out.nodes.filter((n) => n.depth === 1)
    const middleOfRow1 = (row1[0].x + row1[1].x) / 2
    const root = out.nodes.find((n) => n.contact === 'uid-root')!
    expect(root.x).toBeCloseTo(middleOfRow1)
  })

  it('anchors every edge on the nodes it joins', () => {
    const out = layoutGraph(graph(), nameOf, 'Unknown')
    const byUid = new Map(out.nodes.map((n) => [n.contact, n]))
    expect(out.edges).toHaveLength(3)
    for (const edge of out.edges) {
      expect(edge.x1).toBe(byUid.get(edge.from)!.x)
      expect(edge.y1).toBe(byUid.get(edge.from)!.y)
      expect(edge.x2).toBe(byUid.get(edge.to)!.x)
      expect(edge.y2).toBe(byUid.get(edge.to)!.y)
    }
  })

  it('drops an edge whose node was not returned rather than drawing it nowhere', () => {
    const out = layoutGraph(
      graph({ edges: [{ from: 'uid-root', to: 'uid-missing', type: 'child', id: 9 }] }),
      nameOf,
      'Unknown'
    )
    expect(out.edges).toEqual([])
  })

  it('labels a node from the address book, from the graph, or with the fallback', () => {
    const out = layoutGraph(
      graph({
        nodes: [
          { contact: 'uid-root', depth: 0 },
          { contact: 'rel:12', name: 'Grandma Rose', depth: 1 },
          { contact: 'uid-gone', depth: 1 }
        ],
        edges: []
      }),
      nameOf,
      'Unknown contact'
    )
    const labels = new Map(out.nodes.map((n) => [n.contact, n.label]))
    expect(labels.get('uid-root')).toBe('Ana')
    // An end with no vCard carries the only name it will ever have.
    expect(labels.get('rel:12')).toBe('Grandma Rose')
    // A nameless circle is indistinguishable from a rendering bug.
    expect(labels.get('uid-gone')).toBe('Unknown contact')
  })

  it('has nothing to draw for an empty or absent graph', () => {
    expect(layoutGraph(null, nameOf, 'Unknown')).toEqual({
      nodes: [],
      edges: [],
      width: 0,
      height: 0
    })
    expect(layoutGraph(graph({ nodes: [], edges: [] }), nameOf, 'Unknown').nodes).toEqual([])
  })

  it('gives a lone contact a canvas of its own', () => {
    const out = layoutGraph(
      graph({ nodes: [{ contact: 'uid-root', depth: 0 }], edges: [] }),
      nameOf,
      'Unknown'
    )
    expect(out.nodes).toHaveLength(1)
    expect(out.width).toBeGreaterThan(0)
    expect(out.height).toBeGreaterThan(0)
  })
})
