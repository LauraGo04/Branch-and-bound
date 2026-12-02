/* Branch-and-Bound core logic (no external libraries).
 *
 * Problem:  max 8x1 + 11x2
 *           s.t. 5x1 + 7x2 <= 40
 *                4x1 + 2x2 <= 24
 *                x1, x2 >= 0 and integer
 *
 * LP relaxations are solved exactly for two variables by vertex enumeration:
 * an LP optimum (if one exists) is always attained at a corner of the feasible
 * polygon, so we intersect every pair of constraint lines, keep the feasible
 * intersections and take the one with the best objective value.
 */
(function (root) {
  'use strict';

  const EPS = 1e-9;      // numerical zero
  const FEAS = 1e-7;     // feasibility tolerance
  const INT_TOL = 1e-6;  // "is this value an integer?" tolerance

  const PROBLEM = {
    names: ['x₁', 'x₂'],
    c: [8, 11],
    cons: [
      { a: [5, 7], b: 40 },
      { a: [4, 2], b: 24 },
    ],
  };

  const clean = v => (Math.abs(v - Math.round(v)) < EPS ? Math.round(v) : v);
  const isInt = v => Math.abs(v - Math.round(v)) < INT_TOL;

  // Original constraints + the box bounds added by branching.
  function allConstraints(cons, bounds) {
    const L = cons.map(k => ({ a: k.a, b: k.b }));
    L.push({ a: [-1, 0], b: -bounds.lo[0] });
    L.push({ a: [0, -1], b: -bounds.lo[1] });
    if (isFinite(bounds.hi[0])) L.push({ a: [1, 0], b: bounds.hi[0] });
    if (isFinite(bounds.hi[1])) L.push({ a: [0, 1], b: bounds.hi[1] });
    return L;
  }

  // Corner points of the feasible polygon.
  function vertices(cons, bounds) {
    const L = allConstraints(cons, bounds);
    const pts = [];
    for (let i = 0; i < L.length; i++) {
      for (let j = i + 1; j < L.length; j++) {
        const [p1, q1] = L[i].a, [p2, q2] = L[j].a;
        const det = p1 * q2 - p2 * q1;
        if (Math.abs(det) < EPS) continue; // parallel lines
        const x = (L[i].b * q2 - L[j].b * q1) / det;
        const y = (p1 * L[j].b - p2 * L[i].b) / det;
        if (!L.every(k => k.a[0] * x + k.a[1] * y <= k.b + FEAS)) continue;
        if (pts.some(p => Math.hypot(p[0] - x, p[1] - y) < 1e-7)) continue;
        pts.push([x, y]);
      }
    }
    return pts;
  }

  // Solve max c.x over the polygon. Returns {status, x, z}.
  function solveLP(c, cons, bounds) {
    const pts = vertices(cons, bounds);
    if (!pts.length) return { status: 'infeasible' };
    let best = null, bestZ = -Infinity;
    for (const p of pts) {
      const z = c[0] * p[0] + c[1] * p[1];
      if (z > bestZ + EPS) { bestZ = z; best = p; }
    }
    return { status: 'optimal', x: best.map(clean), z: clean(bestZ) };
  }

  // Order vertices counter-clockwise (for drawing the region).
  function polygon(cons, bounds) {
    const pts = vertices(cons, bounds);
    if (pts.length < 3) return pts;
    const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
    const cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
    return pts.sort((p, q) => Math.atan2(p[1] - cy, p[0] - cx) - Math.atan2(q[1] - cy, q[0] - cx));
  }

  // Independent check by exhaustive enumeration (used only to verify the result).
  function bruteForce(problem, maxVal) {
    maxVal = maxVal || 60;
    let best = null;
    for (let a = 0; a <= maxVal; a++) {
      for (let b = 0; b <= maxVal; b++) {
        if (!problem.cons.every(k => k.a[0] * a + k.a[1] * b <= k.b)) continue;
        const z = problem.c[0] * a + problem.c[1] * b;
        if (!best || z > best.z) best = { x: [a, b], z };
      }
    }
    return best;
  }

  class BranchAndBound {
    /**
     * opts.strategy:   'best' (best-bound first) | 'dfs' | 'bfs'
     * opts.branchRule: 'fractional' (most fractional variable) | 'lowest' (lowest index)
     */
    constructor(problem, opts) {
      this.problem = problem;
      this.opts = Object.assign({ strategy: 'best', branchRule: 'fractional' }, opts || {});
      this.reset();
    }

    reset() {
      this.nodes = [];
      this.open = [];
      this.incumbent = null;   // the node holding the best integer solution
      this.explored = 0;       // nodes whose LP was solved
      this.prunedCount = 0;
      this.done = false;
      this.stepNo = 0;
      const root = this.makeNode(null, { lo: [0, 0], hi: [Infinity, Infinity] }, 'Root (LP relaxation)', Infinity);
      this.open.push(root);
    }

    makeNode(parent, bounds, label, parentBound) {
      const n = {
        id: this.nodes.length + 1,
        parent: parent ? parent.id : null,
        children: [],
        depth: parent ? parent.depth + 1 : 0,
        bounds,
        label,                // branching decision that created the node
        parentBound,          // upper bound inherited from the parent
        status: 'open',       // open | branched | integer | incumbent | optimal | pruned | infeasible
        lp: null,
        order: null,          // when it was processed
        reason: '',
      };
      this.nodes.push(n);
      if (parent) parent.children.push(n);
      return n;
    }

    pick() {
      const s = this.opts.strategy;
      let idx = 0;
      if (s === 'dfs') idx = this.open.length - 1;
      else if (s === 'bfs') idx = 0;
      else {
        for (let i = 1; i < this.open.length; i++) {
          if (this.open[i].parentBound > this.open[idx].parentBound + EPS) idx = i;
        }
      }
      return this.open.splice(idx, 1)[0];
    }

    chooseBranchVar(x) {
      const frac = [];
      for (let j = 0; j < x.length; j++) if (!isInt(x[j])) frac.push(j);
      if (this.opts.branchRule === 'lowest') return frac[0];
      let best = frac[0], bestScore = -1;
      for (const j of frac) {
        const f = x[j] - Math.floor(x[j]);
        const score = Math.min(f, 1 - f);
        if (score > bestScore + EPS) { bestScore = score; best = j; }
      }
      return best;
    }

    // Process ONE node. Returns {node, messages} or null if already finished.
    step() {
      if (this.done) return null;
      const P = this.problem, N = P.names;
      const msgs = [];
      const f = v => (isInt(v) ? String(Math.round(v)) : v.toFixed(3));
      let node = null;

      // Select the next node; discard any whose inherited bound can no longer win.
      while (this.open.length) {
        const cand = this.pick();
        if (this.incumbent && cand.parentBound <= this.incumbent.lp.z + EPS) {
          cand.status = 'pruned';
          cand.reason = `Parent's bound ${f(cand.parentBound)} ≤ incumbent ${f(this.incumbent.lp.z)}; cannot improve, so its LP was never solved.`;
          cand.order = ++this.stepNo;
          this.prunedCount++;
          msgs.push(`Node #${cand.id} (${cand.label}) pruned without solving: parent bound ${f(cand.parentBound)} ≤ incumbent ${f(this.incumbent.lp.z)}.`);
          node = cand;
          continue;
        }
        node = cand;
        break;
      }
      if (!node || node.status === 'pruned') {
        this.finish(msgs);
        return { node, messages: msgs };
      }

      node.order = ++this.stepNo;
      msgs.push(`Node #${node.id}${node.parent ? ' (' + node.label + ')' : ' (root)'}: solving LP relaxation…`);
      const lp = solveLP(P.c, P.cons, node.bounds);
      this.explored++;
      node.lp = lp;

      if (lp.status === 'infeasible') {
        node.status = 'infeasible';
        node.reason = 'The added bounds leave no feasible point.';
        this.prunedCount++;
        msgs.push(`LP is infeasible → node pruned (infeasibility).`);
      } else {
        msgs.push(`LP optimum: (${N[0]}, ${N[1]}) = (${f(lp.x[0])}, ${f(lp.x[1])}), z = ${f(lp.z)}.`);
        if (this.incumbent && lp.z <= this.incumbent.lp.z + EPS) {
          node.status = 'pruned';
          node.reason = `LP bound ${f(lp.z)} ≤ incumbent ${f(this.incumbent.lp.z)}; no integer point here can beat the incumbent.`;
          this.prunedCount++;
          msgs.push(`Bound ${f(lp.z)} ≤ incumbent ${f(this.incumbent.lp.z)} → node pruned (bounding).`);
        } else if (lp.x.every(isInt)) {
          const old = this.incumbent;
          if (old) old.status = 'integer';
          node.status = 'incumbent';
          this.incumbent = node;
          node.reason = old
            ? `Integer-feasible and better than the previous incumbent (${f(old.lp.z)}).`
            : 'First integer-feasible solution found.';
          msgs.push(`Integer solution! z = ${f(lp.z)} → new incumbent (lower bound = ${f(lp.z)}).`);
        } else {
          const j = this.chooseBranchVar(lp.x);
          const fl = Math.floor(lp.x[j] + INT_TOL), ce = fl + 1;
          const hiB = { lo: node.bounds.lo.slice(), hi: node.bounds.hi.slice() };
          const loB = { lo: node.bounds.lo.slice(), hi: node.bounds.hi.slice() };
          hiB.hi[j] = fl;   // left child: x_j <= floor
          loB.lo[j] = ce;   // right child: x_j >= ceil
          const left = this.makeNode(node, hiB, `${N[j]} ≤ ${fl}`, lp.z);
          const right = this.makeNode(node, loB, `${N[j]} ≥ ${ce}`, lp.z);
          node.status = 'branched';
          node.branchVar = j;
          node.reason = `${N[j]} = ${f(lp.x[j])} is fractional, so we branch into ${left.label} and ${right.label}.`;
          // DFS uses a stack: push so the left child is explored first.
          if (this.opts.strategy === 'dfs') this.open.push(right, left);
          else this.open.push(left, right);
          msgs.push(`${N[j]} = ${f(lp.x[j])} is fractional → branch: #${left.id} (${left.label}) and #${right.id} (${right.label}).`);
        }
      }

      if (!this.open.length) this.finish(msgs);
      return { node, messages: msgs };
    }

    finish(msgs) {
      this.done = true;
      if (this.incumbent) {
        this.incumbent.status = 'optimal';
        if (msgs) msgs.push(`No open nodes remain → incumbent is optimal: z* = ${this.incumbent.lp.z}.`);
      } else if (msgs) {
        msgs.push('No open nodes remain and no integer solution was found: the integer program is infeasible.');
      }
    }

    runAll() {
      let guard = 10000;
      while (!this.done && guard--) this.step();
    }

    pathTo(node) {
      const path = [];
      for (let n = node; n; n = n.parent ? this.nodes[n.parent - 1] : null) path.unshift(n);
      return path;
    }
  }

  const api = { PROBLEM, solveLP, vertices, polygon, bruteForce, isInt, BranchAndBound };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BB = api;
})(typeof window !== 'undefined' ? window : this);
