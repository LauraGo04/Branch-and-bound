/* UI for the Branch-and-Bound explorer. All algorithm logic lives in bb.js. */
(function () {
  'use strict';
  const { PROBLEM, solveLP, polygon, bruteForce, BranchAndBound } = window.BB;
  const $ = id => document.getElementById(id);
  const N = PROBLEM.names;
  const fmt = v => (Math.abs(v - Math.round(v)) < 1e-9 ? String(Math.round(v)) : v.toFixed(3));
  const sub = (i) => `x<sub>${i + 1}</sub>`;

  const STATUS = {
    open:       { label: 'unsolved',       color: '#eef0f5', border: '#55607a' },
    branched:   { label: 'branched',       color: '#fff4cc', border: '#55607a' },
    integer:    { label: 'integer',        color: '#d6f3dc', border: '#55607a' },
    incumbent:  { label: 'integer ★ best', color: '#a8e6b5', border: '#1f8f3d' },
    optimal:    { label: 'OPTIMAL ★',      color: '#5fcf7d', border: '#0e6b27' },
    pruned:     { label: 'pruned (bound)', color: '#ffd9cf', border: '#c0502f' },
    infeasible: { label: 'pruned (infeas.)', color: '#e3d4e8', border: '#7d4f8a' },
  };

  let bb, selectedId = null, currentId = null, timer = null;

  /* ---------- static sections ---------- */
  function renderProblem() {
    const term = (c, i, first) => `${first ? '' : (c >= 0 ? ' + ' : ' − ')}${first ? c : Math.abs(c)}${sub(i)}`;
    const lin = a => term(a[0], 0, true) + term(a[1], 1, false);
    $('problem').innerHTML = `
      <div class="math">
        <span class="lbl">Maximize</span>
        &nbsp;&nbsp;z = ${lin(PROBLEM.c)}
        <span class="lbl">Subject to</span>
        ${PROBLEM.cons.map(k => `&nbsp;&nbsp;${lin(k.a)} ≤ ${k.b}`).join('<br>')}<br>
        &nbsp;&nbsp;${sub(0)}, ${sub(1)} ≥ 0 and integer
      </div>`;
    const lp = solveLP(PROBLEM.c, PROBLEM.cons, { lo: [0, 0], hi: [Infinity, Infinity] });
    $('relaxation').innerHTML = `
      <p class="muted" style="margin-top:0">Same problem with the integer requirement dropped. Its optimum is an <b>upper bound</b> on the integer optimum.</p>
      <dl class="kv">
        <dt>${sub(0)}</dt><dd>${lp.x[0].toFixed(4)}</dd>
        <dt>${sub(1)}</dt><dd>${lp.x[1].toFixed(4)}</dd>
        <dt>z (LP bound)</dt><dd>${lp.z.toFixed(4)}</dd>
      </dl>`;
    $('legend').innerHTML = Object.values(STATUS)
      .map(s => `<span><i style="background:${s.color};border-color:${s.border}"></i>${s.label}</span>`).join('');
  }

  /* ---------- search tree ---------- */
  const NW = 150, NH = 64, GX = 172, GY = 112, PAD = 24;

  function layout() {
    let leaf = 0, maxDepth = 0;
    (function rec(n) {
      maxDepth = Math.max(maxDepth, n.depth);
      if (!n.children.length) n.px = leaf++;
      else {
        n.children.forEach(rec);
        n.px = (n.children[0].px + n.children[n.children.length - 1].px) / 2;
      }
    })(bb.nodes[0]);
    return { leaves: Math.max(leaf, 1), maxDepth };
  }

  function renderTree() {
    const { leaves, maxDepth } = layout();
    const W = PAD * 2 + (leaves - 1) * GX + NW;
    const H = PAD * 2 + maxDepth * GY + NH;
    const X = n => PAD + n.px * GX;
    const Y = n => PAD + n.depth * GY;
    let edges = '', nodes = '';

    for (const n of bb.nodes) {
      if (n.parent) {
        const p = bb.nodes[n.parent - 1];
        const x1 = X(p) + NW / 2, y1 = Y(p) + NH, x2 = X(n) + NW / 2, y2 = Y(n);
        edges += `<path class="edge" d="M${x1},${y1} C${x1},${(y1 + y2) / 2} ${x2},${(y1 + y2) / 2} ${x2},${y2}"/>`;
        edges += `<text class="edgeLabel" x="${(x1 + x2) / 2}" y="${(y1 + y2) / 2 + 4}" text-anchor="middle">${n.label}</text>`;
      }
    }
    for (const n of bb.nodes) {
      const st = STATUS[n.status];
      let l2 = '', l3 = '';
      if (n.lp && n.lp.status === 'optimal') {
        l2 = `z = ${fmt(n.lp.z)}`;
        l3 = `(${fmt(n.lp.x[0])}, ${fmt(n.lp.x[1])})`;
      } else if (n.lp) { l2 = 'infeasible'; l3 = 'no feasible point'; }
      else if (n.status === 'pruned') { l2 = `bound ≤ ${fmt(n.parentBound)}`; l3 = 'LP not solved'; }
      else { l2 = n.parentBound === Infinity ? 'not yet solved' : `parent z = ${fmt(n.parentBound)}`; l3 = ''; }
      const cls = `node s-${n.status}${n.id === currentId ? ' current' : ''}${n.id === selectedId ? ' sel' : ''}`;
      nodes += `<g class="${cls}" data-id="${n.id}" transform="translate(${X(n)},${Y(n)})">
        <rect width="${NW}" height="${NH}"/>
        <text class="t1" x="${NW / 2}" y="17" text-anchor="middle">#${n.id} · ${st.label}</text>
        <text class="t2" x="${NW / 2}" y="37" text-anchor="middle">${l2}</text>
        <text class="t3" x="${NW / 2}" y="54" text-anchor="middle">${l3}</text>
      </g>`;
    }
    const svg = $('tree');
    svg.setAttribute('width', W); svg.setAttribute('height', H);
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.innerHTML = edges + nodes;
  }

  /* ---------- feasible region plot ---------- */
  const XMAX = 8.5, YMAX = 7, OX = 48, OY = 330, PW = 350, PH = 290;
  const px = x => OX + (x / XMAX) * PW;
  const py = y => OY - (y / YMAX) * PH;
  const polyStr = pts => pts.map(p => `${px(p[0]).toFixed(1)},${py(p[1]).toFixed(1)}`).join(' ');

  function renderRegion() {
    const open = { lo: [0, 0], hi: [Infinity, Infinity] };
    const base = polygon(PROBLEM.cons, open);
    const node = selectedId ? bb.nodes[selectedId - 1] : null;
    let s = `<defs><clipPath id="clip"><rect x="${OX}" y="${OY - PH}" width="${PW}" height="${PH}"/></clipPath></defs>`;

    for (let i = 0; i <= 8; i++) s += `<line x1="${px(i)}" y1="${OY}" x2="${px(i)}" y2="${OY - PH}" stroke="#e6e9f1"/><text x="${px(i)}" y="${OY + 14}" text-anchor="middle">${i}</text>`;
    for (let j = 0; j <= 7; j++) s += `<line x1="${OX}" y1="${py(j)}" x2="${OX + PW}" y2="${py(j)}" stroke="#e6e9f1"/><text x="${OX - 8}" y="${py(j) + 4}" text-anchor="end">${j}</text>`;
    s += `<text x="${OX + PW / 2}" y="${OY + 30}" text-anchor="middle" font-weight="700">x₁</text>`;
    s += `<text x="12" y="${OY - PH / 2}" text-anchor="middle" font-weight="700">x₂</text>`;

    s += `<polygon points="${polyStr(base)}" fill="#cfdcff" fill-opacity=".55" stroke="#2f5bea" stroke-width="1.5"/>`;

    if (node) {
      const sub = polygon(PROBLEM.cons, node.bounds);
      if (sub.length >= 3) s += `<polygon points="${polyStr(sub)}" fill="#ffb03a" fill-opacity=".55" stroke="#c77700" stroke-width="2"/>`;
      else if (sub.length) s += sub.map(p => `<circle cx="${px(p[0])}" cy="${py(p[1])}" r="5" fill="#c77700"/>`).join('');
    }

    // constraint lines
    s += '<g clip-path="url(#clip)">';
    for (const k of PROBLEM.cons) {
      s += `<line x1="${px(0)}" y1="${py(k.b / k.a[1])}" x2="${px(k.b / k.a[0])}" y2="${py(0)}" stroke="#2f5bea" stroke-width="1.2" stroke-dasharray="5 3"/>`;
    }
    // objective line through the selected node's LP solution
    if (node && node.lp && node.lp.status === 'optimal') {
      const z = node.lp.z, c = PROBLEM.c;
      s += `<line x1="${px(0)}" y1="${py(z / c[1])}" x2="${px(XMAX)}" y2="${py((z - c[0] * XMAX) / c[1])}" stroke="#b3261e" stroke-width="1.4" stroke-dasharray="2 3"/>`;
    }
    s += '</g>';

    // integer points
    for (let i = 0; i <= 8; i++) for (let j = 0; j <= 7; j++) {
      const feas = PROBLEM.cons.every(k => k.a[0] * i + k.a[1] * j <= k.b);
      s += `<circle cx="${px(i)}" cy="${py(j)}" r="${feas ? 3 : 2}" fill="${feas ? '#1c2333' : 'none'}" stroke="${feas ? 'none' : '#b5bccd'}"/>`;
    }
    // incumbent
    if (bb.incumbent) {
      const x = bb.incumbent.lp.x;
      s += `<text x="${px(x[0])}" y="${py(x[1]) + 6}" text-anchor="middle" font-size="20" style="fill:#0e8a30;font-size:20px">★</text>`;
    }
    // LP solution of selected node
    if (node && node.lp && node.lp.status === 'optimal') {
      const x = node.lp.x;
      s += `<circle cx="${px(x[0])}" cy="${py(x[1])}" r="6" fill="#b3261e" stroke="#fff" stroke-width="1.5"/>`;
      s += `<text x="${px(x[0]) + 9}" y="${py(x[1]) - 8}" style="fill:#b3261e;font-weight:700">(${fmt(x[0])}, ${fmt(x[1])})</text>`;
    }
    $('region').innerHTML = s;
    $('regionNote').innerHTML = 'Blue = original LP region · orange = selected node\'s region · ● integer feasible points · red dot = node LP optimum · dotted red line = objective at that optimum · green ★ = incumbent.';
  }

  /* ---------- node inspector ---------- */
  function renderDetail() {
    if (!selectedId) { $('detail').innerHTML = '<p class="muted">Click a node in the tree.</p>'; return; }
    const n = bb.nodes[selectedId - 1], st = STATUS[n.status];
    const path = bb.pathTo(n).filter(p => p.parent).map(p => `<li>${p.label}</li>`).join('') || '<li>none (root)</li>';
    let lp = '';
    if (n.lp && n.lp.status === 'optimal') {
      lp = `<dl class="kv"><dt>${sub(0)}</dt><dd>${n.lp.x[0].toFixed(4)}</dd><dt>${sub(1)}</dt><dd>${n.lp.x[1].toFixed(4)}</dd><dt>z (upper bound)</dt><dd>${n.lp.z.toFixed(4)}</dd></dl>`;
    } else if (n.lp) lp = '<p class="bad">LP infeasible</p>';
    else lp = '<p class="muted">LP not solved (yet).</p>';
    $('detail').innerHTML = `
      <h3>Node #${n.id}<span class="badge" style="background:${st.color};border-color:${st.border}">${st.label}</span></h3>
      <dl class="kv">
        <dt>Depth</dt><dd>${n.depth}</dd>
        <dt>Parent</dt><dd>${n.parent ? '#' + n.parent : '–'}</dd>
        <dt>Processed</dt><dd>${n.order ? 'step ' + n.order : 'not yet'}</dd>
      </dl>
      <b style="font-size:.9rem">Branching constraints on this path:</b><ul>${path}</ul>
      <b style="font-size:.9rem">LP relaxation:</b>${lp}
      ${n.reason ? `<div class="why">${n.reason}</div>` : ''}`;
  }

  /* ---------- results ---------- */
  function renderResults() {
    const inc = bb.incumbent;
    const maxDepth = Math.max(...bb.nodes.map(n => n.depth));
    let html = '';
    if (bb.done && inc) {
      const bf = bruteForce(PROBLEM);
      const ok = bf && Math.abs(bf.z - inc.lp.z) < 1e-9;
      html += `<div class="final"><b>Optimal integer solution</b>
        <dl class="kv"><dt>${sub(0)}*</dt><dd>${inc.lp.x[0]}</dd><dt>${sub(1)}*</dt><dd>${inc.lp.x[1]}</dd><dt>z*</dt><dd>${inc.lp.z}</dd></dl>
        <div class="note" style="margin-top:6px">${ok ? '✔ Matches exhaustive enumeration check.' : '⚠ Differs from exhaustive check!'}</div></div>`;
    } else if (bb.done) {
      html += '<div class="final"><b>No integer-feasible solution exists.</b></div>';
    } else {
      html += `<p class="muted" style="margin-top:0">Run the algorithm to completion to see the final answer.</p>
        <dl class="kv"><dt>Incumbent</dt><dd>${inc ? `z = ${inc.lp.z} at (${inc.lp.x[0]}, ${inc.lp.x[1]})` : 'none yet'}</dd>
        <dt>Open nodes</dt><dd>${bb.open.length}</dd></dl><hr style="border:0;border-top:1px solid var(--line)">`;
    }
    html += `<dl class="kv">
      <dt>Nodes explored (LPs solved)</dt><dd>${bb.explored}</dd>
      <dt>Nodes pruned</dt><dd>${bb.prunedCount}</dd>
      <dt>Nodes generated</dt><dd>${bb.nodes.length}</dd>
      <dt>Tree depth</dt><dd>${maxDepth}</dd></dl>`;
    $('results').innerHTML = html;
  }

  /* ---------- log ---------- */
  function logStep(res) {
    if (!res) return;
    const box = $('log');
    box.insertAdjacentHTML('beforeend', `<div class="hdr">Step ${bb.stepNo}</div>`);
    res.messages.forEach(m => box.insertAdjacentHTML('beforeend', `<div>${m}</div>`));
    box.scrollTop = box.scrollHeight;
  }

  /* ---------- wiring ---------- */
  function renderAll() {
    renderTree(); renderRegion(); renderDetail(); renderResults();
    const dis = bb.done;
    $('stepBtn').disabled = dis; $('allBtn').disabled = dis; $('playBtn').disabled = dis && !timer;
    $('playBtn').textContent = timer ? 'Pause' : 'Auto-play';
  }

  function doStep() {
    const res = bb.step();
    if (res) {
      logStep(res);
      if (res.node) { currentId = res.node.id; selectedId = res.node.id; }
    }
    if (bb.done) { stopPlay(); currentId = null; }
    renderAll();
  }

  function stopPlay() { if (timer) { clearInterval(timer); timer = null; } }
  function togglePlay() {
    if (timer) { stopPlay(); renderAll(); return; }
    const delay = 1100 - $('speed').value * 100;
    timer = setInterval(doStep, delay);
    renderAll();
  }

  function reset() {
    stopPlay();
    bb = new BranchAndBound(PROBLEM, { strategy: $('strategy').value, branchRule: $('branchRule').value });
    selectedId = 1; currentId = null;
    $('log').innerHTML = '<div class="hdr">Ready. Press “Step” to process the root node.</div>';
    renderAll();
  }

  $('stepBtn').onclick = doStep;
  $('playBtn').onclick = togglePlay;
  $('allBtn').onclick = () => {
    stopPlay();
    while (!bb.done) { const r = bb.step(); logStep(r); if (r && r.node) selectedId = r.node.id; }
    currentId = null; renderAll();
  };
  $('resetBtn').onclick = reset;
  $('strategy').onchange = reset;
  $('branchRule').onchange = reset;
  $('speed').oninput = () => { if (timer) { stopPlay(); togglePlay(); } };
  $('tree').addEventListener('click', e => {
    const g = e.target.closest('.node');
    if (!g) return;
    selectedId = +g.dataset.id;
    renderTree(); renderRegion(); renderDetail();
  });

  renderProblem();
  reset();
})();
