const $ = s => document.querySelector(s);
const money = v => v == null ? '?' : '$' + Math.round(v).toLocaleString();
const secs = s => s == null ? '?' : s < 60 ? (+s.toFixed(1)) + 's' : Math.floor(s / 60) + 'm ' + String(Math.round(s % 60)).padStart(2, '0') + 's';
const link = n => '#item/' + encodeURIComponent(n);
const tipEl = Object.assign(document.createElement('div'), { id: 'tip', hidden: true });
tipEl.setAttribute('role', 'tooltip');
document.body.append(tipEl);
function showTip(el) {
  if (!el) { tipEl.hidden = true; return; }
  tipEl.textContent = el.dataset.tip; tipEl.hidden = false;
  const r = el.getBoundingClientRect(), w = tipEl.offsetWidth, h = tipEl.offsetHeight;
  tipEl.style.left = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), innerWidth - w - 8) + 'px';
  tipEl.style.top = (r.top - h - 10 < 0 ? r.bottom + 10 : r.top - h - 10) + 'px';
}
document.addEventListener('mouseover', e => showTip(e.target.closest('[data-tip]')));
document.addEventListener('focusin', e => showTip(e.target.closest('[data-tip]')));
document.addEventListener('keydown', e => { if (e.key === 'Escape') tipEl.hidden = true; });
addEventListener('scroll', () => { tipEl.hidden = true; }, true);
const list = a => a.length < 2 ? a.join('') : a.length === 2 ? a.join(' and ') : a.slice(0, -1).join(', ') + ', and ' + a.at(-1);

fetch('data/game.json').then(r => r.json()).then(g => {
  const { machines: M, items: I, ingredients: ING, shop: SHOP } = g;
  const units = n => I[n]?.sell?.units ?? 1;
  const slices = n => I[n]?.sell?.slices ?? 1;
  const isBig = n => I[n]?.sell?.slot === 'big';
  const SIM_H = 24, CUST_H = 3600 / SHOP.customer_s;
  const QUAL = Object.entries(g.quality), PLAIN = 1 - QUAL.reduce((s, [, q]) => s + q.chance, 0);
  const Q = PLAIN + QUAL.reduce((s, [, q]) => s + q.chance * q.mult, 0);
  console.assert(Math.abs(Q - 1.261) < 1e-9, 'quality multiplier should be 1.261 with the 3-star odds');
  const caps = { ...Object.fromEntries(Object.entries(M).map(([k, m]) => [k, m.count * 3600])), prep: 3600, you: 3600, cust: 3600 };
  const loadShare = m => { const n = m.batch || 1; return (1 + (m.extra_item_time ?? 1) * (n - 1)) / n; };
  const workOf = it => { const m = M[it.machine]; return (it.time_s || 0) * loadShare(m) / (m.speed || 1); };
  const ovhOf = it => { const m = M[it.machine]; return m.overhead_s / (m.batch || 1); };
  const VERB = { mixer: 'Mix', oven: 'Bake', assembler: 'Assemble' };
  const MNAME = { mixer: 'Mixer', oven: 'Oven', assembler: 'Assembler', you: 'You', cust: 'Customers' };

  const newAcc = () => ({ touch: 0, cost: 0, sec: {}, work: {}, ovh: {}, ings: new Set(), missing: new Set() });
  function walk(n, mult, acc) {
    if (ING[n]) { acc.cost += mult * ING[n].cost; acc.ings.add(n); if (ING[n].prep_s) acc.sec.prep = (acc.sec.prep || 0) + mult * ING[n].prep_s; return; }
    console.log(n);
    const it = I[n], k = it.machine, w = mult * workOf(it), o = mult * ovhOf(it);
    console.log(it);
    if (it.time_s == null) acc.missing.add(n);
    acc.work[k] = (acc.work[k] || 0) + w; acc.ovh[k] = (acc.ovh[k] || 0) + o; acc.sec[k] = (acc.sec[k] || 0) + w + o; acc.sec.you = (acc.sec.you || 0) + o; acc.touch += mult / (M[k].batch || 1);
    for (const [c, q] of Object.entries(it.inputs)) walk(c, mult * q / units(c), acc);
  }

  function jobs(n, k, J) {
    const ids = [];
    for (let i = 0; i < k; i++) {
      const deps = [];
      for (const [c, q] of Object.entries(I[n].inputs)) if (I[c]) deps.push(...jobs(c, Math.ceil(q / units(c) - 1e-9), J));
      J.push({ item: n, m: I[n].machine, deps }); ids.push(J.length - 1);
    }
    return ids;
  }
  function wallTime(name, add) {
    const J = [], [root] = jobs(name, 1, J);
    const mix = J[root].deps.find(d => J[d].m === 'mixer') ?? root;
    for (const [c, q] of Object.entries(add)) if (I[c]) J[mix].deps.push(...jobs(c, q, J));
    let you = 0;
    const fin = J.map(() => null), free = Object.fromEntries(Object.entries(M).map(([k, m]) => [k, Array(m.count).fill(0)]));
    for (let left = J.length; left > 0;) {
      let best = null;
      J.forEach((j, i) => {
        if (fin[i] != null || j.deps.some(d => fin[d] == null)) return;
        const fa = free[j.m], inst = fa.indexOf(Math.min(...fa)), start = Math.max(you, ...j.deps.map(d => fin[d]), fa[inst]);
        if (!best || start < best.start) best = { i, inst, start };
      });
      const j = J[best.i], m = M[j.m], fa = free[j.m];
      const same = J.map((_, i) => i).filter(i => fin[i] == null && J[i].item === j.item && J[i].deps.every(d => fin[d] != null && fin[d] <= best.start));
      const idle = fa.filter(t => t <= best.start).length;
      const n = Math.min(m.batch || 1, Math.ceil(same.length / Math.max(idle, 1)));
      const dur = (I[j.item].time_s || 0) * (1 + (m.extra_item_time ?? 1) * (n - 1)) / (m.speed || 1) + m.overhead_s;
      same.slice(0, n).forEach(i => { fin[i] = best.start + dur; left--; });
      fa[best.inst] = best.start + dur; you = best.start + m.overhead_s;
    }
    return fin[root];
  }

  const rows = [];
  for (const [name, it] of Object.entries(I)) {
    if (!it.sell) continue;
    const opts = [[null, it.sell.unit_price, {}], ...Object.entries(it.variants || {}).map(([v, d]) => [v, d.unit_price, d.add])];
    for (const [variant, price, add] of opts) {
      const acc = newAcc();
      walk(name, 1, acc);
      for (const [k, q] of Object.entries(add)) walk(k, q, acc);
      acc.sec.cust = it.sell.units * slices(name) * SHOP.customer_s;
      const revenue = price == null ? null : price * it.sell.units * Q;
      const profit = revenue == null ? null : revenue - acc.cost;
      const timed = acc.missing.size === 0;
      let perH = null;
      if (timed) for (const [k, s] of Object.entries(acc.sec)) { const r = caps[k] / s; if (s > 0 && (perH == null || r < perH)) perH = r; }
      rows.push({
        name, variant, key: variant ? `${name} (${variant})` : name, tier: it.tier, units: it.sell.units, feeds: it.sell.units * slices(name), price, revenue,
        cost: acc.cost, profit, margin: profit == null || !revenue ? null : profit / revenue,
        sec: acc.sec, work: acc.work, ovh: acc.ovh, ings: acc.ings,
        oven: acc.sec.oven || 0, you: acc.sec.you || 0, touch: acc.touch, asm: acc.sec.assembler || 0, mixer: acc.sec.mixer || 0,
        total: timed ? wallTime(name, add) : null, perH,
        planH: timed && profit != null ? profit * perH : null,
        ovenMin: timed && profit != null && acc.sec.oven ? profit / (acc.sec.oven / 60) : null,
      });
    }
  }
  for (const r of rows) r.profitH = r.planH != null ? simulate([{ r, x: r.perH }]).perH : null;
  const base = Object.fromEntries(rows.filter(r => !r.variant).map(r => [r.name, r]));

  console.assert(!Object.values(I).some(it => it.sell && it.machine === 'mixer'), 'a recipe sells off the mixer: plans() needs triples again');
  function plans(ok) {
    const use = (r, k) => r.sec[k] || 0;
    const byUse = new Map();
    for (const r of rows) if (r.profitH != null && r.profit > 0 && [...r.ings].every(ok)) {
      const sig = Object.keys(caps).map(k => use(r, k).toFixed(3)).join();
      if (!byUse.has(sig) || byUse.get(sig).profit < r.profit) byUse.set(sig, r);
    }
    const cand = [...byUse.values()], res = Object.keys(caps).filter(k => cand.some(r => use(r, k)));
    const det = m => m[0][0] * m[1][1] - m[0][1] * m[1][0];
    const best = new Map();
    const pad = { sec: {}, profit: 0, key: '' };
    const list = cand.length >= 2 ? cand : [...cand, pad].slice(0, 2);
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const t = [list[i], list[j]];
      const lim = [...res.map(r => [t.map(c => use(c, r)), caps[r]]), [[1, 0], 0], [[0, 1], 0]];
      for (let p = 0; p < lim.length; p++) for (let q = p + 1; q < lim.length; q++) {
        const A = [lim[p][0], lim[q][0]], b = [lim[p][1], lim[q][1]], d = det(A);
        if (Math.abs(d) < 1e-9) continue;
        const x = [0, 1].map(c => det(A.map((row, ri) => row.map((v, ci) => ci === c ? b[ri] : v))) / d);
        if (x.some(v => v < -1e-9) || lim.slice(0, res.length).some(([a, c]) => a[0] * x[0] + a[1] * x[1] > c * (1 + 1e-9))) continue;
        const parts = t.map((r, n) => ({ r, x: x[n] })).filter(e => e.x > 1e-6 && e.r !== pad);
        const val = parts.reduce((v, e) => v + e.r.profit * e.x, 0), key = parts.map(e => e.r.key).sort().join('|');
        const per = m => parts.filter(e => I[e.r.name].machine === m).length;
        if (parts.length && per('oven') <= 1 && per('assembler') <= 1 && (!best.has(key) || best.get(key).val < val)) best.set(key, { parts, val });
      }
    }
    const LP_SIM_TOP = 15;
    return [...best.values()].sort((a, b) => b.val - a.val).slice(0, LP_SIM_TOP).map(c => ({
      ...c,
      use: res.filter(k => k !== 'you').map(k => { const u = c.parts.reduce((v, e) => v + (e.r.sec[k] || 0) * e.x, 0) / caps[k]; return u > 0.005 ? `${MNAME[k] || k} ${Math.round(u * 100)}%` : ''; }).filter(Boolean).join(', '),
      sim: simulate(c.parts),
    })).sort((a, b) => b.sim.perH - a.sim.perH).slice(0, 5);
  }
  console.assert(plans(n => n === 'Flour' || n === 'Milk' || n === 'Butter' || n === 'Egg').length > 0, 'plans() found nothing for basic ingredients');

  function simulate(plan, hours = SIM_H, seed = 1) {
    const SI = { ...I }, roots = {}, rate = {}, AHEAD = 600;
    const un = n => roots[n]?.units ?? units(n.split('|')[0]);
    for (const { r } of plan) {
      const root = { ...I[r.name], inputs: { ...I[r.name].inputs } }, ad = r.variant ? I[r.name].variants[r.variant].add : {};
      const mix = Object.keys(root.inputs).find(c => I[c]?.machine === 'mixer');
      if (Object.keys(ad).length && mix) {
        const per = units(mix) / root.inputs[mix], k = `${mix}|${r.variant}`;
        SI[k] = { ...I[mix], inputs: { ...I[mix].inputs, ...Object.fromEntries(Object.entries(ad).map(([c, q]) => [c, q * per])) } };
        root.inputs[k] = root.inputs[mix]; delete root.inputs[mix];
      } else Object.assign(root.inputs, ad);
      SI[r.key] = root; roots[r.key] = r;
    }
    const need = (n, per) => { rate[n] = (rate[n] || 0) + per; for (const [c, q] of Object.entries(SI[n].inputs)) if (SI[c]) need(c, per * q / un(c)); };
    for (const { r, x } of plan) need(r.key, x);

    const reserve = {};
    for (const n of Object.keys(rate)) for (const [c, q] of Object.entries(SI[n].inputs)) if (roots[c]) reserve[c] = (reserve[c] || 0) + (M[SI[n].machine].batch || 1) * q;
    const inv = {}, done = {}, busy = {}, sold = {}, events = [];
    const free = Object.fromEntries(Object.entries(M).map(([k, m]) => [k, Array(m.count).fill(0)]));
    const WARM = 3600;
    const shelf = { case: Array(SHOP.case).fill(null), small: Array(SHOP.stand_small).fill(null), big: Array(SHOP.stand_big).fill(null) };
    const fill = () => { for (const n in roots) while ((inv[n] || 0) - (reserve[n] || 0) >= 1 - 1e-9) {
      const i = shelf.case.indexOf(null), row = i >= 0 ? shelf.case : shelf[isBig(roots[n].name) ? 'big' : 'small'], j = i >= 0 ? i : row.indexOf(null);
      if (j < 0) break;
      row[j] = { n, slicesLeft: slices(roots[n].name) }; inv[n]--;
    } };
    let rng = seed >>> 0;
    const rand = () => { rng = (rng + 0x6D2B79F5) >>> 0; let z = rng; z = Math.imul(z ^ z >>> 15, z | 1); z ^= z + Math.imul(z ^ z >>> 7, z | 61); return ((z ^ z >>> 14) >>> 0) / 4294967296; };
    const buy = () => {
      let pool = shelf.case.filter(Boolean);
      if (!pool.length) pool = [...shelf.small, ...shelf.big].filter(Boolean);
      if (!pool.length) return false;
      const sl = pool[Math.floor(rand() * pool.length)], r = roots[sl.n];
      cash += r.revenue / (r.units * slices(r.name)); sold[sl.n] = (sold[sl.n] || 0) + 1;
      if (--sl.slicesLeft === 0) for (const row of Object.values(shelf)) { const j = row.indexOf(sl); if (j >= 0) row[j] = null; }
      return true;
    };
    const restock = () => { fill(); while (waiting && buy()) { waiting--; fill(); } };
    const customer = () => { if (!buy() && waiting < SHOP.line) waiting++; restock(); };
    let t = 0, cash = 0, yourTime = 0, loads = 0, at = null, waiting = 0, nextC = 0;
    while (t < WARM + hours * 3600) {
      if (!at && t >= WARM) { at = { cash, yourTime, loads, sold: { ...sold } }; }
      events.sort((a, b) => a.t - b.t);
      while (Math.min(events.length ? events[0].t : Infinity, nextC) <= t) {
        if (!events.length || nextC < events[0].t) { customer(); nextC += SHOP.customer_s; continue; }
        const e = events.shift();
        busy[e.n] -= e.k; done[e.n] = (done[e.n] || 0) + e.k;
        inv[e.n] = (inv[e.n] || 0) + e.k * un(e.n);
        if (roots[e.n]) restock();
      }
      let pick = null;
      for (const n of Object.keys(rate)) {
        const it = SI[n], m = M[it.machine], inst = free[it.machine].findIndex(f => f <= t), k = m.batch || 1;
        if (inst < 0 || Object.entries(it.inputs).some(([c, q]) => SI[c] && (inv[c] || 0) < k * q)) continue;
        const pace = ((done[n] || 0) + (busy[n] || 0)) / rate[n] * 3600;
        if (pace <= t + AHEAD && (!pick || pace < pick.pace)) pick = { n, k, inst, pace };
      }
      if (!pick) { t = Math.min(events.length ? events[0].t : Infinity, nextC); continue; }
      const { n, k, inst } = pick, it = SI[n], m = M[it.machine];
      for (const [c, q] of Object.entries(it.inputs)) if (SI[c]) inv[c] -= k * q; else cash -= k * q * ING[c].cost;
      const dur = (it.time_s || 0) * (1 + (m.extra_item_time ?? 1) * (k - 1)) / (m.speed || 1) + m.overhead_s;
      free[it.machine][inst] = t + dur; busy[n] = (busy[n] || 0) + k; events.push({ t: t + dur, n, k });
      t += m.overhead_s; yourTime += m.overhead_s; loads++;
    }
    for (const n in sold) sold[n] -= at.sold[n] || 0;
    const served = Object.values(sold).reduce((a, b) => a + b, 0) / hours;
    return { perH: (cash - at.cash) / hours, sold, served, busy: (yourTime - at.yourTime) / (hours * 3600), touchH: (loads - at.loads) / hours };
  }

  { const r = k => rows.find(x => x.key === k);
    if (r('Cream Puff') && r('Choux Puff')) console.assert(simulate([{ r: r('Cream Puff'), x: 10 }, { r: r('Choux Puff'), x: 5 }], 2).sold['Cream Puff'] > 0, 'simulate() sold every Choux Puff and starved Cream Puff'); }
  const SIM_TIP = 'Profit per hour when the plan is played out on your machines, with you doing all the loading. Whenever you are free, you load whatever is furthest behind. Finished items go on display, and a customer buys one random item every ' + SHOP.customer_s + ' seconds. The first hour fills the machines and is not counted; this is the next ' + SIM_H + ' hours.';
  const rar = n => ING[n].rarity || 'common';
  const PLAN_SETS = [
    ['All ingredients', () => true],
    ['Common and Rare (without Anko)', n => ['common', 'rare'].includes(rar(n)) && n !== 'Anko'],
    ['Common and Rare (with Anko), plus Matcha Powder, Matcha Leaf, Orange, and Pear', n => ['common', 'rare'].includes(rar(n)) || ['Matcha Powder', 'Matcha Leaf', 'Orange', 'Pear'].includes(n)],
  ];
  const loadState = k => { try { return JSON.parse(localStorage.getItem(k)) || {}; } catch { return {}; } };
  const saveState = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v, (_, x) => x instanceof Set ? [...x] : x)); } catch {} };
  let planCache;
  const plansFor = () => planCache ??= PLAN_SETS.map(([title, ok]) => [title, plans(ok)]);

  const MIX_PICS = ['Almond Batter', 'Flaky Dough', 'Whipped Peaks', 'Custard', 'Batter', 'Dough'];
  const pic = n => { const b = n.replace(/^\[Age \d+\] /, ''); return I[n]?.machine === 'mixer' ? MIX_PICS.find(s => b.endsWith(s)) ?? b : b; };
  const plate = (n, cls = '') => I[n] || ING[n]
    ? `<span class="plate ${cls}"><img src="assets/${encodeURIComponent(pic(n))}.png" alt="" onerror="const p=this.parentNode;p.classList.add('dough');p.textContent='${n[0]}'"></span>`
    : `<span class="plate dough ${cls}" aria-hidden="true">${n[0]}</span>`;
  const MTIP = {
    oven: () => { const m = M.oven; return `We assume level ${m.level} ovens, which hold up to ${m.batch} of the same item. Items in one oven bake one after another, but each extra item adds only ${m.extra_item_time * 100}% of one item's time, so a full oven of ${m.batch} takes ${1 + m.extra_item_time * (m.batch - 1)}× one item. Times here are real time: ovens run ${m.speed}× faster than the game's labels.`; },
    assembler: () => { const m = M.assembler; return `The assembler holds up to ${m.batch} of the same item. We assume the same rule as the oven: each extra item adds ${m.extra_item_time * 100}% of one item's time, so a full load of ${m.batch} takes ${1 + m.extra_item_time * (m.batch - 1)}× one item.`; },
  };
  const mchip = m => MTIP[m] ? `<span class="m m-${m} tipped" tabindex="0" data-tip="${MTIP[m]()}">${MNAME[m]}</span>` : `<span class="m m-${m}">${MNAME[m] || m}</span>`;
  const ovhTip = k => { const m = M[k], per = m.overhead_s / (m.batch || 1);
    return `Loading the ${MNAME[k].toLowerCase()} takes ${secs(m.overhead_s)} every time you start it` + ((m.batch || 1) > 1 ? `. A full load of ${m.batch} shares that, so it adds ${secs(per)} per item` : '') + `. It's listed apart because it's the same for every recipe: it's the cost of starting the machine, not of this recipe.`; };
  const loadTip = k => `Loading the ${MNAME[k].toLowerCase()} takes ${secs(M[k].overhead_s)} every time you start it, however many items are in it. It's listed apart because it's the same for every recipe: it's the cost of starting the machine, not of this recipe.`;
  const tm = (w, o, k, load) => !w && !o ? '<span class="mute">–</span>' : `${secs(w)}${o ? ` <span class="ovh" tabindex="0" data-tip="${load ? loadTip(k) : ovhTip(k)}">+ ${secs(o)}</span>` : ''}`;
  const perLoad = it => M[it.machine].batch || 1;
  const mixLines = (n, parent, q) => parent
    ? Math.ceil((M[I[parent].machine].batch || 1) * q / units(n) - 1e-9)
    : Math.max(...Object.values(M).map(x => x.batch || 1));
  const loadTime = (it, n, lines = mixLines(n)) => {
    const m = M[it.machine], b = perLoad(it), u = units(n), makes = k => ` <span>makes ${k * u}</span>`;
    if (it.time_s == null) return '?';
    if (b === 1) return Array.from({ length: lines }, (_, i) => `<span class="fill">${tm((i + 1) * workOf(it), (i + 1) * m.overhead_s, it.machine, true)} <span>makes ${(i + 1) * u}</span></span>`).join('');
    return Array.from({ length: b }, (_, i) => `<span class="fill">${tm(it.time_s * (1 + (m.extra_item_time ?? 1) * i) / (m.speed || 1), m.overhead_s, it.machine, true)}${makes(i + 1)}</span>`).join('');
  };
  const pct = x => Math.round(x * 100) + '%';
  const counts = Object.entries(M).map(([k, m]) => `${m.count > 1 ? m.count + ' ' : 'your '}${MNAME[k].toLowerCase()}${m.count > 1 ? 's' : ''}`);
  const TOTAL_TIP = `Real time to make one batch from scratch. ${list(counts).replace(/^./, c => c.toUpperCase())} work at the same time, so this is shorter than adding up every step.`;
  const shown = Object.keys(I);
  const findable = [...shown, ...Object.keys(ING)].sort();
  console.assert(findable.includes('Flour') && findable.includes('Bread Loaf') && findable.includes('Panettone'), 'search should list every recipe and ingredient');
  let findHits = [], findAt = 0;
  const rank = (q, name) => {
    const s = name.toLowerCase();
    if (!q) return 1;
    const at = s.indexOf(q);
    if (at >= 0) return 2000 - at + (s === q ? 100 : s.startsWith(q) ? 40 : 0);
    let i = 0, score = 0, streak = 0;
    for (const c of q) {
      if (c === ' ') { streak = 0; continue; }
      const j = s.indexOf(c, i);
      if (j < 0) return 0;
      streak = j === i ? streak + 2 : (j === 0 || s[j - 1] === ' ' ? 3 : 1);
      score += streak; i = j + 1;
    }
    return score;
  };
  const fuzzy = (q, name) => {
    const hit = rank(q, name);
    if (hit || q.length < 4) return hit;
    let best = 0;
    for (let i = 0; i < q.length; i++) best = Math.max(best, rank(q.slice(0, i) + q.slice(i + 1), name));
    return best ? best - 1 : 0;
  };
  console.assert(fuzzy('lpm', 'Lattice Peony Mooncake') > 0 && fuzzy('floru', 'Flour') > 0 && fuzzy('zzz', 'Flour') === 0 && fuzzy('flour', 'Flour') > fuzzy('flour', 'Almond Flour'), 'fuzzy search');
  const hideFind = () => { $('#findlist').hidden = true; $('#findq').setAttribute('aria-expanded', 'false'); $('#findq').removeAttribute('aria-activedescendant'); };
  const goFind = n => { hideFind(); $('#findq').value = ''; $('#findx').hidden = true; location.hash = link(n).slice(1); };
  const drawFind = () => {
    const q = $('#findq').value.trim().toLowerCase();
    $('#findx').hidden = !q;
    findHits = findable.map(n => [fuzzy(q, n), n]).filter(([s]) => s).sort((a, b) => b[0] - a[0] || a[1].localeCompare(b[1])).map(([, n]) => n);
    findAt = Math.min(findAt, Math.max(findHits.length - 1, 0));
    $('#findlist').innerHTML = findHits.length
      ? findHits.map((n, i) => `<li role="option" id="find-${i}" data-n="${n}" aria-selected="${i === findAt}">${plate(n)}${n}</li>`).join('')
      : '<li class="none">Nothing matches.</li>';
    $('#findlist').hidden = false;
    $('#findq').setAttribute('aria-expanded', 'true');
    if (findHits.length) $('#findq').setAttribute('aria-activedescendant', `find-${findAt}`);
    $('#findlist [aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  };
  $('#find').onsubmit = e => { e.preventDefault(); const q = $('#findq').value.trim().toLowerCase(); const hit = findHits[findAt] || findable.find(n => n.toLowerCase() === q) || findable.find(n => n.toLowerCase().includes(q)); if (hit) goFind(hit); };
  $('#findq').oninput = () => { findAt = 0; drawFind(); };
  $('#findx').onclick = () => { $('#findq').value = ''; findAt = 0; drawFind(); $('#findq').focus(); };
  $('#findq').addEventListener('focus', drawFind);
  $('#findq').onkeydown = e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if ($('#findlist').hidden) drawFind(); else { findAt = (findAt + (e.key === 'ArrowDown' ? 1 : findHits.length - 1)) % Math.max(findHits.length, 1); drawFind(); } }
    if (e.key === 'Escape') { hideFind(); $('#findq').blur(); }
  };
  $('#findlist').onmousedown = e => { const n = e.target.closest('[data-n]')?.dataset.n; if (n) { e.preventDefault(); goFind(n); } };
  document.addEventListener('click', e => { if (!e.target.closest('.find')) hideFind(); });
  document.addEventListener('keydown', e => {
    if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.target.closest('input, textarea, select, [contenteditable]')) return;
    e.preventDefault(); $('#findq').focus(); drawFind();
  });

  const TIERS = ['Easy', 'Advanced', 'Hard', 'Very Hard', 'Masterpiece', 'Sourdough', 'Winter'];
  function recipes() {
    const inputs = n => I[n].sell ? '' : `<span class="ins">${Object.keys(I[n].inputs).map(c => `<img src="assets/${encodeURIComponent(pic(c))}.png" alt="${c}" title="${c}" onerror="this.replaceWith('${c[0]}')">`).join('')}</span>`;
    const shelf = names => `<div class="shelf">${names.map(n => `<a href="${link(n)}">${plate(n)}<b>${n}</b>${inputs(n)}${base[n]?.profitH != null ? `<small>${money(base[n].profitH)}/h</small>` : ''}</a>`).join('')}</div>`;
    const sold = shown.filter(n => I[n].sell);
    return `<h1>Recipes</h1>
      <p class="lede">Every recipe in Build a Bakery</p>
      ${TIERS.map(t => { const ns = sold.filter(n => I[n].tier === t); return ns.length ? `<h2>${t}</h2>${shelf(ns)}` : ''; }).join('')}
      <h2>Doughs, batters, and fillings</h2>
      <p class="lede" style="margin:-6px 0 16px">These can't be sold. They're steps on the way to something that can.</p>
      ${shelf(shown.filter(n => !I[n].sell).sort())}
      <h2>Ingredients</h2>
      ${RARITY.map(r => { const ns = Object.keys(ING).filter(n => rar(n) === r).sort((a, b) => /Starter$/.test(a) - /Starter$/.test(b) || ING[a].cost - ING[b].cost || a.localeCompare(b, undefined, { numeric: true }));
        return ns.length ? `<h3>${r[0].toUpperCase() + r.slice(1)}</h3><div class="shelf">${ns.map(n => `<a href="${link(n)}">${plate(n)}<b>${n}</b><small>${money(ING[n].cost)}</small></a>`).join('')}</div>` : ''; }).join('')}`;
  }

  function tree(n, qty, root, parent) {
    if (ING[n]) return `<div class="branch"><a class="ing" href="${link(n)}"><img src="assets/${encodeURIComponent(pic(n))}.png" alt="" onerror="this.remove()">${qty !== 1 ? `<b class="qty">${qty}×</b>` : ''}${n}<span>${money(ING[n].cost)}${ING[n].cost_derived ? '?' : ''}</span></a></div>`;
    const it = I[n], kids = Object.entries(it.inputs).map(([k, q]) => tree(k, q, false, n)).join('');
    return `<div class="branch"><div class="kids">${kids}</div>
      <div class="card${root ? ' root' : ''}">${plate(n)}<div><b>${qty !== 1 ? `<span class="qty">${qty}×</span>` : ''}${root ? n : `<a href="${link(n)}">${n}</a>`}</b>
      <div class="sub">${mchip(it.machine)}<span class="fills">${loadTime(it, n, mixLines(n, parent, qty))}</span></div></div></div></div>`;
  }
  function steps(n) {
    const order = [], count = {}, lines = {};
    (function go(k, mult, parent, q) {
      if (ING[k]) return;
      for (const [c, cq] of Object.entries(I[k].inputs)) go(c, mult * cq / units(c), k, cq);
      if (!(k in count)) order.push(k);
      lines[k] = Math.max(lines[k] || 0, mixLines(k, parent, q));
      count[k] = (count[k] || 0) + mult;
    })(n, 1);
    return order.map(k => {
      const it = I[k], b = +count[k].toFixed(2);
      const ins = Object.entries(it.inputs).map(([c, q]) => (q > 1 ? q + ' ' : '') + c);
      return `<li><div class="step"><span>${mchip(it.machine)}${VERB[it.machine]} ${list(ins)} into ${k}${b !== 1 ? `, ${b} times` : ''}</span><span class="mute fills">${loadTime(it, k, lines[k])}</span></div></li>`;
    }).join('');
  }
  const usedList = (ks, empty) => ks.length ? [['Baked goods', ks.filter(k => I[k].sell)], ['Doughs, batters, and fillings', ks.filter(k => !I[k].sell)]].filter(([, g]) => g.length)
    .map(([h, g]) => `<h3>${h}</h3><div class="used">${g.map(k => `<a href="${link(k)}">${plate(k)}${k}</a>`).join('')}</div>`).join('') : `<p class="mute">${empty}</p>`;
  function item(n) {
    if (ING[n]) {
      const usedIn = shown.filter(k => { const acc = newAcc(); walk(k, 1, acc); return acc.ings.has(n); });
      return `<div class="head">${plate(n, 'big')}<div>
        <h1>${n}</h1>
        <div class="chips"><span class="chip">${rar(n)[0].toUpperCase() + rar(n).slice(1)}</span></div>
      </div></div>
      <dl class="facts"><div><dt>Cost</dt><dd>${money(ING[n].cost)}${ING[n].cost_derived ? '?' : ''}</dd></div><div><dt>Used in</dt><dd>${usedIn.length}</dd></div></dl>
      <h2>Used in</h2>${usedList(usedIn, 'Nothing on the site uses this yet.')}`;
    }
    const it = I[n];
    if (!it) return `<h1>Not in the book</h1><p class="lede">There's no recipe called “${n}”. Try the search box, or <a href="#">browse all recipes</a>.</p>`;
    const r = base[n], acc = newAcc();
    walk(n, 1, acc);
    const usedIn = shown.filter(k => I[k].inputs[n]);
    const facts = it.sell ? [
      ['Profit per hour', money(r.profitH), 'made', `Simulated: making only this for ${SIM_H} hours, with you loading every machine and customers buying off the shelves. The plan's upper bound is ${money(r.planH)}.`],
      ['Profit per batch', money(r.profit), 'made', 'Profit from one batch, after quality bonuses.'],
      ['Sale price', money(r.revenue), '', 'Sale price of one batch, after quality bonuses.'],
      ['Base price', `${money(it.sell.unit_price)}${it.sell.units > 1 ? ` × ${it.sell.units}` : ''}`, '', 'Sale price of one item, before quality bonuses.'],
      ['Ingredients cost', money(acc.cost)],
      ['Time for one batch', secs(r.total), '', `Time to create one batch in a level ${M.oven.level} oven and a level ${M.assembler.level} assembler (if applicable), assuming not baking or assembling three batches at a time.`],
    ] : [['Ingredients cost', money(acc.cost)], ['Time in the ' + MNAME[it.machine].toLowerCase(), `<span class="fills">${loadTime(it, n)}</span>`], ['Used in', `${usedIn.length} recipe${usedIn.length === 1 ? '' : 's'}`]];
    const variants = it.variants ? `<h2>Flavors</h2><img class="sheet" src="assets/${encodeURIComponent(n + ' (Variations)')}.png" alt="${n} flavors" onerror="this.remove()">
      <ul class="vlist">${Object.entries(it.variants).map(([v, d]) => `<li><span>${v} <span class="mute">${d.rarity}</span></span><b>${d.unit_price == null ? '<span class="mute">price unknown</span>' : money(d.unit_price) + ' each'}</b></li>`).join('')}</ul>` : '';
    return `<div class="head">${plate(n, 'big')}<div>
        <h1>${n}</h1>
        <div class="chips">${it.tier ? `<span class="chip">${it.tier}</span>` : '<span class="chip">Not sold</span>'}${mchip(it.machine)}${it.sell?.units > 1 ? `<span class="chip">Makes ${it.sell.units}</span>` : ''}${it.sell ? [isBig(n) ? 'Big slot' : 'Small slot', ...(it.sell.units < 2 ? [`${slices(n)} piece${slices(n) > 1 ? 's' : ''}`] : [])].map(t => `<span class="chip${it.sell.slot_unsure ? ' tipped" tabindex="0" data-tip="Not confirmed in game yet. The numbers use this guess.' : ''}">${t}${it.sell.slot_unsure ? ' ?' : ''}</span>`).join('') : ''}</div>
      </div></div>
      <dl class="facts">${facts.map(([k, v, c, tip]) => `<div><dt>${tip ? `<span class="tipped" tabindex="0" data-tip="${tip}">${k}</span>` : k}</dt><dd class="${c || ''}">${v}</dd></div>`).join('')}</dl>
      <h2>How it's made</h2>
      <div class="line-wrap">${tree(n, 1, true)}</div>
      <div class="two">
        <div><h2>Steps</h2><ol class="steps">${steps(n)}</ol></div>
        <div>${variants}<h2>Used in</h2>${usedList(usedIn, 'Nothing. This one goes straight to the counter.')}</div>
      </div>`;
  }

  const COLS = [
    { k: 'key', label: 'Recipe', align: 'l' },
    { k: 'tier', label: 'Tier', align: 'l' },
    { k: 'profitH', label: 'Profit/h', f: money, cls: 'pos', tip: `Simulated: making only this recipe for ${SIM_H} hours, with you loading every machine and customers buying off the shelves.` },
    { k: 'profit', label: 'Profit', f: money, tip: 'Profit per batch after quality bonuses.' },
    { k: 'margin', label: 'Margin', f: v => v == null ? '?' : Math.round(v * 100) + '%', tip: 'Profit as a share of revenue, after quality bonuses.' },
    { k: 'revenue', label: 'Revenue', f: money, tip: `Revenue per batch after quality bonuses: Base price × Makes × ${Q.toFixed(3)}. See the FAQ.` },
    { k: 'cost', label: 'Cost', f: money, tip: 'Ingredient cost per batch.' },
    { k: 'units', label: 'Makes' },
    { k: 'feeds', label: 'Feeds', tip: 'How many customers one batch sells to. Each piece goes to one customer; a cake or pie goes to 8, one slice each.' },
    { k: 'price', label: 'Base price', f: money, tip: 'Base sale price of one, before quality bonuses.' },
    { k: 'perH', label: 'Batches/h', f: v => v == null ? '?' : v.toFixed(1) },
    { k: 'ovenMin', label: 'Profit per oven-min', f: money },
    { k: 'total', label: 'Total time', f: secs, tip: TOTAL_TIP },
    { k: 'mixer', label: 'Mixer', f: (v, r) => tm(r.work.mixer, r.ovh.mixer, 'mixer') },
    { k: 'oven', label: 'Oven', f: (v, r) => tm(r.work.oven, r.ovh.oven, 'oven') },
    { k: 'asm', label: 'Assembler', f: (v, r) => tm(r.work.assembler, r.ovh.assembler, 'assembler') },
    { k: 'you', label: 'Your time', f: secs, tip: 'Time you spend loading machines for one batch. You can only load one machine at a time.' },
    { k: 'touch', label: 'Touches', f: v => +v.toFixed(2), tip: 'How many times you load a machine for one batch, with full loads.' },
  ];
  const col = k => COLS.find(c => c.k === k);

  const VIEW_KEY = 'bakery-minmax.ledger-columns', MOVABLE = COLS.slice(1).map(c => c.k);
  const defaultView = () => ({ order: [...MOVABLE], hidden: [] });
  let view = (() => {
    try {
      const v = JSON.parse(localStorage.getItem(VIEW_KEY));
      const order = v.order.filter(k => MOVABLE.includes(k));
      const insertMissingBesideDefaultNeighbor = saved => {
        MOVABLE.forEach((k, i) => { if (!saved.includes(k)) saved.splice(i ? saved.indexOf(MOVABLE[i - 1]) + 1 : 0, 0, k); });
        return saved;
      };
      return { order: insertMissingBesideDefaultNeighbor(order), hidden: v.hidden.filter(k => MOVABLE.includes(k)) };
    } catch { return defaultView(); }
  })();
  const saveView = () => saveState(VIEW_KEY, view);
  const shownCols = () => [COLS[0], ...view.order.filter(k => !view.hidden.includes(k)).map(col)];

  const RARITY = ['common', 'rare', 'epic', 'legendary'];
  const USED_INGS = [...new Set(rows.flatMap(r => [...r.ings]))];
  const LDEF = () => ({ sort: 'profitH', asc: false, q: '', tier: [], asm: [], size: [], variants: false, off: new Set() });
  const LKEY = 'bakery-minmax.ledger-filters';
  const MULTI = [
    ['tier', 'Tier', 'All tiers', TIERS.map(t => [t, t])],
    ['asm', 'Machines', 'Any machines', [['yes', 'Uses assembler'], ['no', 'No assembler']]],
    ['size', 'Display size', 'Any size', [['small', 'Small slot'], ['big1', 'Big slot, 1 piece'], ['big3', 'Big slot, 3 piece'], ['big4', 'Big slot, 4 piece'], ['big6', 'Big slot, 6 pieces'], ['big8', 'Big slot, 8 pieces']]],
  ];
  const sizeOf = n => isBig(n) ? 'big' + slices(n) : 'small';
  const multiLabel = ([k, name, all, opts]) => L[k].length === 0 ? all : L[k].length === 1 ? opts.find(o => o[0] === L[k][0])[1] : `${name} (${L[k].length})`;
  let L = (s => ({ ...LDEF(), ...s, ...Object.fromEntries(MULTI.map(([k, , , opts]) => [k, Array.isArray(s[k]) ? s[k].filter(v => opts.some(o => o[0] === v)) : []])), off: new Set((s.off || []).filter(n => USED_INGS.includes(n))) }))(loadState(LKEY));
  const ICON_FILTER = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 4h14l-5.5 6.5V16l-3 1.5v-7z"/></svg>';
  const ICON_COLS = '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="3" y="4" width="4" height="12" rx="1"/><rect x="8.5" y="4" width="4" height="12" rx="1"/><rect x="14" y="4" width="3" height="12" rx="1"/></svg>';

  function ledger() {
    return `<h1>Ledger</h1>
      <p class="lede">Every number you could want for every recipe</p>
      <div class="controls">
        <span class="qbox"><input id="lq" placeholder="Filter recipes" aria-label="Filter recipes" value="${L.q}"><button type="button" class="clear" id="lqx"${L.q ? '' : ' hidden'} aria-label="Clear filter">×</button></span>
        ${MULTI.map(([k, name, , opts]) => `<div class="popwrap"><button class="tool" id="m-${k}" aria-expanded="false" aria-controls="p-${k}" aria-label="${name}"><span></span></button>
          <div class="pop left" id="p-${k}" data-k="${k}" hidden><p class="pop-h">${name}</p><p class="pop-sub">Tick none to show all.</p><fieldset>${opts.map(([v, t]) => `<label><input type="checkbox" value="${v}"${L[k].includes(v) ? ' checked' : ''}> ${t}</label>`).join('')}</fieldset></div></div>`).join('')}
        <label><input type="checkbox" id="lv"${L.variants ? ' checked' : ''}> Show flavors</label>
        <div class="tools">
          <div class="popwrap"><button class="tool" id="fbtn" aria-expanded="false" aria-controls="fpop">${ICON_FILTER}<span id="flabel"></span></button>
            <div class="pop" id="fpop" hidden></div></div>
          <div class="popwrap"><button class="tool" id="vbtn" aria-expanded="false" aria-controls="vpop">${ICON_COLS}Columns</button>
            <div class="pop" id="vpop" hidden></div></div>
          <button class="tool plain" id="lreset">Reset</button>
        </div>
      </div>
      <div class="scroll"><table><thead id="lh"></thead><tbody id="lb"></tbody></table></div>`;
  }

  const every = n => n > 0 ? `every ${secs(3600 / n)}` : '';
  function planView() {
    return `<h1>Minmax</h1>
      <p class="lede">You, four ovens, and your assembler baking optimally.<br>You and your machines will be as busy as possible to make the most money.</p>
      <div id="plans"></div>`;
  }
  function planTables() {
    $('#plans').innerHTML = plansFor().map(([title, set]) => `<h3>${title}</h3>
      <div class="scroll" style="max-height:none"><table class="combo"><thead><tr><th class="l">Hourly yield</th><th data-tip="${SIM_TIP}">${SIM_H}-hour simulation</th><th data-tip="The best this mix could ever do, if every load were full and nothing ever waited.">Planned profit/h</th><th data-tip="Customers served per hour, out of the ${CUST_H} who come in. The rest found the shelves empty.">Customers</th><th data-tip="Share of the ${SIM_H}-hour run you spent loading machines.">Your time</th><th data-tip="How many times an hour you loaded a machine in the ${SIM_H}-hour run.">Touches</th><th class="l">Machines busy</th></tr></thead><tbody>
      ${set.map(c => `<tr><td>${c.parts.map(e => `<span class="part"><a href="${link(e.r.name)}">${e.r.key}</a> ×${e.x.toFixed(1)}</span>`).join('')}</td><td class="pos">${money(c.sim.perH)} <span class="mute">${Math.round(c.sim.perH / c.val * 100)}%</span></td><td>${money(c.val)}</td><td>${Math.round(c.sim.served)}/h <span class="mute">${Math.round(c.sim.served / CUST_H * 100)}%</span></td><td>${Math.round(c.sim.busy * 100)}% <span class="mute">${Math.round(c.sim.busy * 60)} min/h</span></td><td>${Math.round(c.sim.touchH)}/h <span class="mute">${every(c.sim.touchH)}</span></td><td class="l mute">${c.use}</td></tr>`).join('') || '<tr><td colspan="7" class="mute">Nothing fits.</td></tr>'}
      </tbody></table></div>`).join('');
  }

  function ledgerTable() {
    saveState(LKEY, L);
    const cs = shownCols();
    $('#lh').innerHTML = '<tr>' + cs.map(c => {
      const on = c.k === L.sort;
      return `<th data-k="${c.k}" tabindex="0" class="${c.align === 'l' ? 'l' : ''}"${on ? ` aria-sort="${L.asc ? 'ascending' : 'descending'}"` : ''}${c.tip ? ` data-tip="${c.tip}"` : ''}>${c.label}<span class="arrow" aria-hidden="true">${on ? (L.asc ? '↑' : '↓') : ''}</span></th>`;
    }).join('') + '</tr>';
    const q = L.q.toLowerCase();
    const vis = rows.filter(r => (L.variants || !r.variant) && (!L.tier.length || L.tier.includes(r.tier)) && (!L.asm.length || L.asm.includes(r.asm > 0 ? 'yes' : 'no')) && (!L.size.length || L.size.includes(sizeOf(r.name))) && r.key.toLowerCase().includes(q) && ![...r.ings].some(i => L.off.has(i)));
    const k = L.sort, known = vis.filter(r => r[k] != null).sort((a, b) => (a[k] > b[k] ? 1 : a[k] < b[k] ? -1 : 0) * (L.asc ? 1 : -1));
    $('#lb').innerHTML = [...known, ...vis.filter(r => r[k] == null)].map(r => '<tr>' + cs.map(c => {
      if (c.k === 'key') return `<td class="l ${r.variant ? 'var' : 'name'}">${plate(r.name)}<a href="${link(r.name)}">${r.key}</a></td>`;
      return `<td class="${c.align === 'l' ? 'l ' : ''}${c.cls || ''}">${c.f ? c.f(r[c.k], r) : r[c.k] ?? '?'}</td>`;
    }).join('') + '</tr>').join('') || `<tr><td colspan="${cs.length}" class="l mute">No recipe matches. Select more ingredients, or press Reset.</td></tr>`;
    $('#flabel').textContent = L.off.size ? `Ingredients (${L.off.size} off)` : 'Ingredients';
    $('#fbtn').classList.toggle('active', L.off.size > 0);
    for (const m of MULTI) { $(`#m-${m[0]} span`).textContent = multiLabel(m); $(`#m-${m[0]}`).classList.toggle('active', L[m[0]].length > 0); }
  }

  const tierIngs = r => USED_INGS.filter(n => rar(n) === r);
  const tierLabel = r => tierIngs(r).some(n => L.off.has(n)) ? 'Select all' : 'Clear all';
  const syncFilter = () => {
    $('#fpop').querySelectorAll('input').forEach(i => { i.checked = !L.off.has(i.value); });
    $('#fpop').querySelectorAll('.tierbtn').forEach(b => { b.textContent = tierLabel(b.dataset.tier); });
    ledgerTable();
  };
  function filterPanel() {
    const groups = RARITY.map(r => [r, tierIngs(r).sort()]).filter(([, ns]) => ns.length);
    $('#fpop').innerHTML = `<p class="pop-h">Only show recipes made entirely from:</p>
      <div class="pop-actions"><button type="button" data-set="all">Select all</button><button type="button" data-set="none">Clear all</button></div>
      ${groups.map(([r, ns]) => `<fieldset><legend>${r[0].toUpperCase() + r.slice(1)} <button type="button" class="tierbtn" data-tier="${r}">${tierLabel(r)}</button></legend>${ns.map(n => `<label><input type="checkbox" value="${n}"${L.off.has(n) ? '' : ' checked'}> ${n}<span class="mute">${money(ING[n].cost)}</span></label>`).join('')}</fieldset>`).join('')}`;
  }

  function viewPanel() {
    $('#vpop').innerHTML = `<p class="pop-h">Columns</p><p class="pop-sub">Drag to reorder, untick to hide.</p>
      <ul class="vcols"><li class="fixed"><span class="handle" aria-hidden="true"></span><label><input type="checkbox" checked disabled> Recipe</label></li>
      ${view.order.map(k => `<li draggable="true" data-k="${k}"><button type="button" class="handle" aria-label="Move ${col(k).label}: use the up and down arrow keys">⠿</button><label><input type="checkbox" value="${k}"${view.hidden.includes(k) ? '' : ' checked'}> ${col(k).label}</label></li>`).join('')}</ul>
      <div class="pop-actions"><button type="button" id="vreset">Reset columns</button></div>`;
  }

  function bindLedger() {
    filterPanel(); viewPanel(); ledgerTable();
    $('#lq').oninput = e => { L.q = e.target.value; $('#lqx').hidden = !L.q; ledgerTable(); };
    $('#lqx').onclick = () => { L.q = ''; $('#lq').value = ''; $('#lqx').hidden = true; ledgerTable(); $('#lq').focus(); };
    for (const [k] of MULTI) $(`#p-${k}`).onchange = e => { L[k] = [...$(`#p-${k}`).querySelectorAll('input:checked')].map(i => i.value); ledgerTable(); };
    $('#lv').onchange = e => { L.variants = e.target.checked; ledgerTable(); };
    const sortBy = k => { L.asc = k === L.sort ? !L.asc : typeof rows[0][k] === 'string'; L.sort = k; ledgerTable(); };
    $('#lh').onclick = e => { const k = e.target.closest('th')?.dataset.k; if (k) sortBy(k); };
    $('#lh').onkeydown = e => { const k = e.target.closest('th')?.dataset.k; if (k && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); sortBy(k); $(`#lh th[data-k="${k}"]`).focus(); } };
    $('#lreset').onclick = () => { L = LDEF(); route(); };

    const pops = [...MULTI.map(([k]) => [`#m-${k}`, `#p-${k}`]), ['#fbtn', '#fpop'], ['#vbtn', '#vpop']];
    const close = () => pops.forEach(([b, p]) => { if ($(p)) { $(p).hidden = true; $(b).setAttribute('aria-expanded', 'false'); } });
    pops.forEach(([b, p]) => $(b).onclick = e => { e.stopPropagation(); const open = $(p).hidden; close(); if (open) { $(p).hidden = false; $(b).setAttribute('aria-expanded', 'true'); } });
    document.onclick = e => { if (!e.target.closest('.popwrap')) close(); };
    document.onkeydown = e => { if (e.key === 'Escape') { const b = pops.find(([, p]) => $(p) && !$(p).hidden)?.[0]; close(); b && $(b).focus(); } };

    $('#fpop').onchange = e => { const n = e.target.value; e.target.checked ? L.off.delete(n) : L.off.add(n); syncFilter(); };
    $('#fpop').onclick = e => {
      const { set, tier } = e.target.dataset;
      if (tier) {
        const ns = tierIngs(tier), on = ns.some(n => L.off.has(n));
        ns.forEach(n => on ? L.off.delete(n) : L.off.add(n));
      } else if (set) L.off = new Set(set === 'none' ? USED_INGS : []);
      else return;
      syncFilter();
    };

    const vpop = $('#vpop');
    const commit = () => { saveView(); ledgerTable(); };
    vpop.onchange = e => { const k = e.target.value; view.hidden = e.target.checked ? view.hidden.filter(x => x !== k) : [...view.hidden, k]; commit(); };
    vpop.onclick = e => { if (e.target.id === 'vreset') { view = defaultView(); viewPanel(); commit(); } };
    let drag = null;
    vpop.ondragstart = e => { drag = e.target.closest('li[data-k]'); drag?.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; };
    vpop.ondragover = e => {
      const over = e.target.closest('li[data-k]'); if (!drag || !over || over === drag) return;
      e.preventDefault();
      const r = over.getBoundingClientRect();
      over.parentNode.insertBefore(drag, e.clientY < r.top + r.height / 2 ? over : over.nextSibling);
    };
    vpop.ondragend = () => { drag?.classList.remove('dragging'); drag = null; view.order = [...vpop.querySelectorAll('li[data-k]')].map(li => li.dataset.k); commit(); };
    vpop.onkeydown = e => {
      const li = e.target.closest('.handle') && e.target.closest('li[data-k]'); if (!li || !['ArrowUp', 'ArrowDown'].includes(e.key)) return;
      e.preventDefault();
      const i = view.order.indexOf(li.dataset.k), j = i + (e.key === 'ArrowUp' ? -1 : 1);
      if (j < 0 || j >= view.order.length) return;
      [view.order[i], view.order[j]] = [view.order[j], view.order[i]];
      viewPanel(); commit(); vpop.querySelector(`li[data-k="${li.dataset.k}"] .handle`).focus();
    };
  }

  const rlink = n => `<a href="${link(n)}">${n}</a>`;
  const FAQ = [['Optimization', [
    ['How does Minmax pick a plan?',
     `Each recipe uses a fixed amount of mixer, oven, assembler, and player time per batch, plus customers: a batch of ${SHOP.customer_s}-second customer visits to sell it (see Selling). For every admissible combination of recipes, the page solves a <a href="https://en.wikipedia.org/wiki/Linear_programming" target="_blank" rel="noopener">linear program</a> (LP) that maximizes hourly profit subject to resource capacity constraints. Batch rates are continuous because we’re optimizing long-run throughput.
      <br><br>Let:<ul>
        <li>\\(S\\) be the set of selected recipes.</li>
        <li>\\(x_r \\geq 0\\) be the production rate of recipe \\(r\\), in batches per hour.</li>
        <li>\\(\\pi_r\\) be the profit per batch of recipe \\(r\\).</li>
        <li>\\(a_{kr}\\) be the seconds recipe \\(r\\) uses on resource \\(k\\) per batch.</li>
      </ul>The problem is
      \\[ \\begin{aligned} \\max_{x \\geq 0}\\quad & \\pi^\\top x \\\\ \\text{subject to}\\quad & Ax \\leq c, \\end{aligned} \\]
      where the capacity vector, in seconds per hour, is
      \\[ c = \\begin{pmatrix} 3600 \\\\ 14400 \\\\ 3600 \\\\ 3600 \\\\ 3600 \\end{pmatrix} \\]
      for one mixer, four ovens, one assembler, one player, and the customer stream.
      <br><br>By the <a href="https://en.wikipedia.org/wiki/Fundamental_theorem_of_linear_programming" target="_blank" rel="noopener">fundamental theorem of linear programming</a>, an optimum sits at a vertex of the feasible polytope. Each plan has at most two recipes, so for each pair the solver enumerates the at most \\(\\binom{7}{2} = 21\\) candidate vertices, choosing two linearly independent constraints out of five resource limits and two non-negativity constraints to make tight, solves each system with <a href="https://en.wikipedia.org/wiki/Cramer%27s_rule" target="_blank" rel="noopener">Cramer’s rule</a>, rejects infeasible points, and keeps the most profitable vertex. With five resources and a handful of recipes, exhaustive enumeration is cheap.
      <br><br>A plan may use at most one oven recipe and one assembler recipe. That restriction is arbitrary: it trades potentially marginal gains in profit for less micromanagement.`],
    ['Why is the planned profit an upper bound?',
     `<b>Proposition.</b> The LP optimum is an upper bound on the long-run hourly profit of any schedule that uses only the recipes in \\(S\\).
      <br><br><b>Proof.</b> Take any schedule with long-run average production rates \\(\\bar{x}\\). Full loads use the least machine and player time per item, so conservation of resource time gives \\[ A\\bar{x} \\leq c. \\] So \\(\\bar{x}\\) is feasible for the LP, and by optimality of \\(x^*\\), \\[ \\pi^\\top \\bar{x} \\leq \\pi^\\top x^*. \\] \\(\\square\\)
      <br><br>The LP is therefore a <a href="https://en.wikipedia.org/wiki/Linear_programming_relaxation" target="_blank" rel="noopener">continuous relaxation</a> of the real scheduling problem. It counts total resource use but ignores timing dependencies, whole loads, and contention for resources. A schedule that mixes in a recipe outside \\(S\\) isn’t covered by the bound and could beat it.`],
    ['Can you actually reach the planned profit?',
     `Not necessarily. A feasible point of the relaxation doesn’t guarantee a schedule that attains it. Production in Build a Bakery is a discrete scheduling problem with machine loads that can’t be interrupted, whole batches, intermediate products that must finish before finished ones, a single player who does all the loading, and machines that starve or sit idle.
      <h4>Example: ${rlink('Banana Bread')}: 91%, waiting on you</h4>
      ${rlink('Banana Bread')} sells a whole loaf to each customer, so the plan wants about 328 loaves an hour. That means loading a machine about every 9 seconds. When several machines need you at once, ovens sit idle, and the simulation only makes 300 loaves an hour. The line of ${SHOP.line} stays full, so the other 60 customers an hour leave without buying.
      <h4>Example: ${rlink('Strawberry Shortcake')} + ${rlink('Tiramisu')}: 100%</h4>
      Here customers are the limit, not you or the ovens: every one of the ${CUST_H} an hour buys a slice. Which slice they pick is random, but with the shelves always full that barely matters, and different random seeds land within 0.1% of each other.`],
    ['Why simulate customer behavior?',
     `Customer purchasing introduces stochasticity into an otherwise deterministic scheduling problem. Although the LP accounts for aggregate customer demand, it does not model the distribution of purchases across different display items, or the timing of sales relative to production.
      <br><br>These dynamics are state-dependent: each purchase changes the inventory available to subsequent customers, and the resulting inventory composition determines which products sell next. Finished goods wait in back stock of max 256 items (effectively infinite for all practical purposes) so display capacity never prevents a machine from being unloaded.
      <br><br>Rather than derive an analytical characterization of this coupled stochastic system, we estimate its performance through discrete-event simulation. This allows us to evaluate the interaction between production scheduling, display inventory, and stochastic customer demand under a specified scheduling policy.
      <br><br>See <a href="#faq" onclick="event.preventDefault(); document.getElementById('faq-sold').scrollIntoView({ behavior: 'smooth' })">How are baked goods sold?</a> for more details.`],
    ['Could a smarter schedule beat these numbers?',
     `Almost certainly. Other scheduling rules such as:<ul>
        <li>deliberately partially loading a machine (e.g. starting an oven with only 2 batches inside instead of 3)</li>
        <li>removing an item from the display case/stand before its sold and replacing it with a better-selling item</li>
      </ul>This site doesn’t try to solve the scheduling problem exactly. The goal is to find profitable, practical plans without too much micromanagement for someone trying to have fun on Roblox.`],
  ]], ['Selling', [
    ['How do Tasty, Golden, and Glistening sales affect the numbers?',
     `This site assumes <b>every item is 3-star</b>. For 3-star baked goods, a sale comes out ${list(QUAL.map(([k, q]) => `${k} (×${q.mult}) ${pct(q.chance)}`))} of the time, and plain (×1) the other ${pct(PLAIN)}. So the expected price multiplier on a sale is
      \\[ \\begin{aligned} \\mathbb{E}[\\text{multiplier}] &= ${PLAIN.toFixed(2)} \\times 1 + ${QUAL.map(([, q]) => `${q.chance.toFixed(2)} \\times ${q.mult}`).join(' + ')} \\\\ &= ${PLAIN.toFixed(2)} + ${QUAL.map(([, q]) => (q.chance * q.mult).toFixed(3)).join(' + ')} \\\\ &= ${+Q.toFixed(3)} \\end{aligned} \\]
      Profit is \\(${+Q.toFixed(3)}\\,R - C\\), where \\(R\\) is the base revenue and \\(C\\) is the ingredient cost. If items aren't three stars, the ranking moves: without the boost to revenue, lower-cost recipes are favored.`],
    ['How are baked goods sold?',
     `Nothing sells the moment it comes out of the oven. Every item goes on display first:<ul>
        <li>The <b>display case</b> has ${SHOP.case} spots. Any item fits in any spot.</li>
        <li>The <b>display stand</b> has ${SHOP.stand_small} small spots and ${SHOP.stand_big} big spots. Small items only go in small spots, and big items only in big spots.</li>
      </ul>A customer comes in about every ${SHOP.customer_s} seconds (based on personal observation, n=27) and buys exactly one thing: a random filled spot, each equally likely. They always buy from the case, and only look at the stand when the case is empty. If both are empty, the customer lingers in line until something goes on display. Up to ${SHOP.line} customers can wait in line; anyone after that leaves, and that sale is gone.
      <br><br>Each piece of a batch is its own item. A ${rlink('Brownie')} batch makes ${units('Brownie')} pieces, so it fills ${units('Brownie')} small spots, and each piece sells to one customer and frees its spot.
      <br><br>Cakes and pies are big and are sold by the slice. A ${rlink('Pound Cake')} takes one spot and feeds 8 customers, each paying an eighth of its price. Its spot only frees up after the 8th slice. Loaves of bread are small, and a loaf is consumed by one customer.`],
  ]], ['Future', [
    ['Todo list items',
     `<ol>
        ${(u => u.length ? `<li>Items with uncertain display sizes. These still use a guess (marked “?” on their page): ${list(u.map(n => `${rlink(n)} (${slices(n) > 1 ? slices(n) + ' slices' : isBig(n) ? 'big' : 'small'})`))}.</li>` : '')(Object.keys(I).filter(n => I[n].sell?.slot_unsure))}
        <li>Holiday events.</li>
        <li>Customers who arrive as a parent and child, which is two sales. Low priority, because the effect is probably negligible.</li>
      </ol>`],
    ['I have a question or an idea. Where do I send it?',
     `Post it <a href="https://github.com/kai-wei-mo/roblox-build-a-bakery-wiki/issues/new" target="_blank" rel="noopener">here</a>. You’ll need a free GitHub account. Give it a short title, write what you’re thinking, and press “Create”.`],
  ]]];
  function faq() {
    return `<h1>FAQ</h1>
      <p class="lede">Frequently asked questions.</p>
      ${FAQ.map(([group, qs]) => `<h2 class="faqh">${group}</h2>${qs.map(([q, a]) => `<section class="faq"${q === 'How are baked goods sold?' ? ' id="faq-sold"' : ''}><h3>${q}</h3><div>${a}</div></section>`).join('')}`).join('')}`;
  }

  function route() {
    const h = decodeURIComponent(location.hash.slice(1));
    const view = h.startsWith('item/') ? 'item' : ['ledger', 'plans', 'faq'].includes(h) ? h : 'recipes';
    $('#view').innerHTML = view === 'item' ? item(h.slice(5)) : view === 'ledger' ? ledger() : view === 'plans' ? planView() : view === 'faq' ? faq() : recipes();
    if (view === 'ledger') bindLedger();
    if (view === 'plans') planTables();
    if (view === 'faq') window.renderMathInElement?.($('#view'));
    document.querySelectorAll('.bar nav a').forEach(a => a.dataset.v === (view === 'item' ? 'recipes' : view) ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
    document.title = (view === 'item' ? h.slice(5) + ' — ' : ({ ledger: 'Ledger — ', plans: 'Minmax — ', faq: 'FAQ — ' })[view] ?? '') + 'Build a Bakery Minmax';
    window.scrollTo(0, 0);
  }
  window.onhashchange = route;
  route();
});
