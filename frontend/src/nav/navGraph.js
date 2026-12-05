// The walking graph, the same one simulation/city/navgraph.py uses. Only the scripted
// NPCs need it in the browser; once the server drives the NPCs it will send their paths.

export class NavGraph {
  constructor(layout) {
    this.nodes = layout.nav_nodes;
    this.adj = new Map(this.nodes.map((n) => [n.id, []]));
    for (const e of layout.nav_edges) {
      this.adj.get(e.a).push({ to: e.b, w: e.length });
      this.adj.get(e.b).push({ to: e.a, w: e.length });
    }
  }

  nearest(x, z) {
    let best = null, bd = Infinity;
    for (const n of this.nodes) {
      const d = (n.x - x) ** 2 + (n.z - z) ** 2;
      if (d < bd) { bd = d; best = n.id; }
    }
    return best;
  }

  /** A* shortest path, returns a list of node ids. */
  path(start, goal) {
    const h = (id) => Math.hypot(this.nodes[id].x - this.nodes[goal].x, this.nodes[id].z - this.nodes[goal].z);
    const g = new Map([[start, 0]]);
    const came = new Map();
    const open = new Set([start]);
    const f = new Map([[start, h(start)]]);
    while (open.size) {
      let cur = null, cf = Infinity;
      for (const id of open) if (f.get(id) < cf) { cf = f.get(id); cur = id; }
      if (cur === goal) {
        const out = [cur];
        while (came.has(out[0])) out.unshift(came.get(out[0]));
        return out;
      }
      open.delete(cur);
      for (const { to, w } of this.adj.get(cur)) {
        const ng = g.get(cur) + w;
        if (ng < (g.get(to) ?? Infinity)) {
          came.set(to, cur);
          g.set(to, ng);
          f.set(to, ng + h(to));
          open.add(to);
        }
      }
    }
    return [start];
  }
}
