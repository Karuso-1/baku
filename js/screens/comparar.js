// Comparar dos alimentos: por 100 g o por ración, fila a fila, con un resumen pensado para tu objetivo.
import { html, icon, sheet, $, $$, toast, esc } from '../ui.js';
import { fmt } from '../plan.js';
import { maps, foodNutr, foodPut, searchSort, uid } from '../store.js';
import { conflicts, tagsOf } from '../diet.js';

// Si sales al escáner, se recuerda qué hueco estabas rellenando (10 minutos como mucho)
const KEY = 'baku-cmp-al';
export function cmpPending() {
  try {
    const c = JSON.parse(sessionStorage.getItem(KEY) || 'null');
    return c && Date.now() - c.t < 10 * 60000 ? c : null;
  } catch { return null; }
}
// El escáner llama aquí al guardar un producto: vuelve a la comparación con él puesto
export function cmpResume(foodId) {
  const c = cmpPending();
  if (!c) return false;
  sessionStorage.removeItem(KEY);
  const ids = { a: c.a, b: c.b, [c.slot]: foodId };
  location.hash = cmpHref(ids.a, ids.b);
  return true;
}
export const cmpHref = (a, b) => `#/despensa/comparar?${new URLSearchParams(Object.entries({ a, b }).filter(([, v]) => v)).toString()}`;

const hasSat = (f) => f.sat !== undefined && f.sat !== null && f.sat !== '';
const hasSal = (f) => f.sal !== undefined && f.sal !== null && f.sal !== '';
const portionOf = (f) => (f.portions || []).find((p) => p.default) || (f.portions || [])[0] || null;

// [clave, nombre, unidad, qué es mejor: -1 menos, 1 más, 0 neutro]
const ROWS = [
  ['kcal', 'Calorías', 'kcal', -1],
  ['p', 'Proteína', 'g', 1],
  ['h', 'Hidratos', 'g', 0],
  ['g', 'Grasas', 'g', -1],
  ['s', 'Saturadas', 'g', -1],
  ['fi', 'Fibra', 'g', 1],
  ['sal', 'Sal', 'g', -1],
];

export async function compararAlimentos(app, profile, params) {
  app.className = 'full';
  const m = await maps();
  const ids = { a: params.get('a'), b: params.get('b') };
  if (ids.a && !m.foods[ids.a]) ids.a = null;
  if (ids.b && !m.foods[ids.b]) ids.b = null;
  const A = ids.a && m.foods[ids.a], B = ids.b && m.foods[ids.b];
  let mode = sessionStorage.getItem('baku-cmp-modo') || 'racion';

  const go = (a, b) => location.replace(cmpHref(a, b));

  const slot = (k, f) => {
    if (!f) {
      return `<button class="glass card" data-pick="${k}" style="flex:1;min-width:0;align-items:center;justify-content:center;gap:6px;min-height:112px;border-style:dashed;color:var(--crema);font:inherit">
        ${icon('plus', 20, 2.2)}<span style="font-size:13px;font-weight:500">Elegir alimento</span></button>`;
    }
    const bad = conflicts(tagsOf([f]), m.diet).length;
    return `<div class="glass card" style="flex:1;min-width:0;gap:4px;padding:12px">
      <a href="#/alimento/${f.id}" style="color:#fff;text-decoration:none;font-size:14px;font-weight:600;line-height:1.25;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden">${esc(f.name)}</a>
      <span class="muted small ellipsis">${esc(f.brand || f.cat)}</span>
      ${bad ? '<span class="small" style="color:var(--oxido-claro)">No encaja con tu dieta</span>' : ''}
      <span class="spacer"></span>
      <button class="link" data-pick="${k}" style="font-size:12px;align-self:flex-start;display:flex;gap:4px;align-items:center">${icon('swap', 12, 2)}Cambiar</button></div>`;
  };

  // Gramos con los que se compara cada lado
  const gramsOf = (f) => (mode === 'racion' && portionOf(f) ? portionOf(f).g : 100);
  const nutr = (f) => {
    const g = gramsOf(f);
    const n = foodNutr(f, g);
    return { ...n, s: hasSat(f) ? n.s : null, sal: hasSal(f) ? (+f.sal * g) / 100 : null };
  };

  let table = '', summary = '';
  if (A && B) {
    const na = nutr(A), nb = nutr(B);
    const dec = (v, u) => (u === 'kcal' ? fmt(v) : fmt(v, v < 10 && v % 1 ? 1 : 0));
    const lines = ROWS.filter(([k]) => na[k] != null && nb[k] != null).map(([k, l, u, better]) => {
      const a = na[k], b = nb[k];
      const big = Math.max(a, b);
      // Empate si la diferencia es pequeña: menos del 8 % o casi nada en gramos
      const tie = !better || big === 0 || Math.abs(a - b) / big < 0.08 || (u === 'g' && Math.abs(a - b) < (k === 'sal' ? 0.1 : 0.5)) || (u === 'kcal' && Math.abs(a - b) < 5);
      const win = tie ? null : (better > 0 ? a > b : a < b) ? 'a' : 'b';
      const cell = (side, v) => `<span class="num" style="font-size:15px;font-weight:${win === side ? 700 : 500};color:${win && win !== side ? 'var(--apagado)' : '#fff'};display:flex;align-items:center;gap:5px;justify-content:${side === 'a' ? 'flex-start' : 'flex-end'}">
        ${side === 'b' && win === 'b' ? '<span class="cmp-dot"></span>' : ''}${dec(v, u)} <span class="unit">${u}</span>${side === 'a' && win === 'a' ? '<span class="cmp-dot"></span>' : ''}</span>`;
      return `<div class="list-row" style="display:grid;grid-template-columns:1fr auto 1fr;gap:8px">${cell('a', a)}<span class="muted small" style="text-align:center;min-width:70px">${l}</span>${cell('b', b)}</div>`;
    }).join('');
    const sub = (f) => (mode === 'racion' && portionOf(f) ? `${esc(portionOf(f).name)} · ${portionOf(f).g} g` : '100 g');
    table = html`<section class="glass card" style="gap:0;padding:10px 14px 6px">
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;padding-bottom:4px"><span class="muted small num">${sub(A)}</span><span class="muted small num" style="text-align:right">${sub(B)}</span></div>
      ${lines}</section>
      ${(!hasSal(A) || !hasSal(B)) ? `<p class="muted small" style="padding:0 6px;line-height:1.4">La sal solo sale si los dos la tienen. Los productos escaneados la traen de Open Food Facts.</p>` : ''}`;
    summary = verdict(A, B, profile);
  }

  app.innerHTML = html`<div class="screen">
    <div class="row" style="gap:12px"><button class="icon-btn glass flat" id="back" aria-label="Volver">${icon('back', 18, 2)}</button><h1 style="font-size:20px;font-weight:600">Comparar</h1></div>
    <div class="row" style="gap:8px;align-items:stretch">${slot('a', A)}
      <button class="icon-btn glass flat" id="flip" aria-label="Darles la vuelta" style="align-self:center;flex:none;width:34px;height:34px" ${A && B ? '' : 'disabled'}>${icon('swap', 14, 2)}</button>
      ${slot('b', B)}</div>
    ${A && B ? html`<div class="seg glass flat" role="radiogroup" aria-label="Cantidad" style="height:42px">
      <button role="radio" data-mode="racion" aria-checked="${mode === 'racion'}" style="font-size:13px">Por ración</button>
      <button role="radio" data-mode="100" aria-checked="${mode === '100'}" style="font-size:13px">Por 100 g</button></div>
      ${summary}${table}` : `<p class="muted" style="font-size:13px;line-height:1.4;padding:0 6px">Elige ${A || B ? 'otro alimento' : 'dos alimentos'} de tu despensa, de Open Food Facts o escaneando el código de barras. Para fiambres y productos de marca, lo mejor es escanear los dos paquetes: entre marcas cambia mucho, sobre todo la sal.</p>`}
  </div>`;

  $('#back', app).addEventListener('click', () => history.back());
  $('#flip', app)?.addEventListener('click', () => go(ids.b, ids.a));
  $$('[data-mode]', app).forEach((b) => b.addEventListener('click', () => {
    mode = b.dataset.mode; sessionStorage.setItem('baku-cmp-modo', mode);
    compararAlimentos(app, profile, params);
  }));
  $$('[data-pick]', app).forEach((b) => b.addEventListener('click', () => pickFood(m, ids, b.dataset.pick, (id) => {
    const next = { ...ids, [b.dataset.pick]: id };
    if (next.a && next.a === next.b) return toast('Elige uno distinto');
    go(next.a, next.b);
  })));
}

// Resumen en una o dos frases. Con objetivo de perder peso, primero la proteína por calorías.
function verdict(A, B, profile) {
  const out = [];
  const name = (f) => `<strong style="font-weight:600">${esc(short(f.name))}</strong>`;
  const per100 = (f) => (f.kcal > 0 ? (f.p / f.kcal) * 100 : 0);
  const pa = per100(A), pb = per100(B);
  if (Math.abs(pa - pb) >= 1 && Math.max(A.p, B.p) >= 3) {
    const [w, d] = pa > pb ? [A, pa - pb] : [B, pb - pa];
    out.push([profile.goal === 'perder' ? 0 : 1, `${name(w)} te da ${fmt(d, d < 10 ? 1 : 0)} g más de proteína por cada 100 kcal.`]);
  }
  const dk = Math.abs(A.kcal - B.kcal);
  if (dk >= 10 && dk / Math.max(A.kcal, B.kcal) >= 0.08) {
    const [w, l] = A.kcal < B.kcal ? [A, B] : [B, A];
    const pct = Math.round((dk / l.kcal) * 100);
    out.push([profile.goal === 'ganar' ? 2 : 1, `${name(w)} tiene ${pct} % menos calorías (${fmt(dk)} kcal menos por 100 g).`]);
  }
  if (hasSal(A) && hasSal(B) && Math.max(+A.sal, +B.sal) >= 0.2) {
    const [w, l] = +A.sal < +B.sal ? [A, B] : [B, A];
    const r = +w.sal / +l.sal;
    if (r <= 0.85) out.push([0.5, `${name(w)} lleva ${r <= 0.55 ? 'la mitad de sal o menos' : `un ${Math.round((1 - r) * 100)} % menos de sal`}.`]);
  }
  if (hasSat(A) && hasSat(B) && Math.abs(A.sat - B.sat) >= 1.5) {
    const w = +A.sat < +B.sat ? A : B;
    out.push([2, `${name(w)} tiene menos grasa saturada.`]);
  }
  const lines = out.sort((x, y) => x[0] - y[0]).slice(0, 3).map(([, t]) => `<p style="font-size:14px;line-height:1.4">${t}</p>`).join('');
  return html`<section class="glass card" style="gap:6px"><span class="muted small">En resumen</span>
    ${lines || '<p style="font-size:14px;line-height:1.4">Son casi iguales. Quédate con el que más te guste o el que mejor te siente.</p>'}</section>`;
}
const short = (n) => (n.length > 34 ? n.slice(0, 32).trim() + '…' : n);

// Hoja para elegir: tu despensa primero, y si escribes 3 letras, también Open Food Facts
function pickFood(m, ids, slotKey, onPick) {
  const other = ids[slotKey === 'a' ? 'b' : 'a'];
  const base = Object.values(m.foods).filter((f) => f.id !== other)
    .sort((a, b) => (a.hidden ? 1 : 0) - (b.hidden ? 1 : 0) || (b.liked ? 1 : 0) - (a.liked ? 1 : 0) || a.name.localeCompare(b.name));
  // Por defecto, los de la misma categoría que el otro (para comparar pollo con pavo, no con fresas)
  const ref = other && m.foods[other];
  sheet('Elegir alimento', html`
    <label class="search glass flat">${icon('search', 16, 2)}<input id="q" type="search" placeholder="Buscar (pavo, lonchas, yogur…)" aria-label="Buscar alimento" autocomplete="off"></label>
    <button class="btn small ghost" id="scan">${icon('scan', 16)}Escanear el código de barras</button>
    <div id="res" class="col"></div><div id="off"></div>`, {
    onMount: ({ el, close }) => {
      const res = $('#res', el), off = $('#off', el);
      let seq = 0, timer;
      const row = (f) => `<button class="list-row" data-id="${f.id}" style="background:none;border-left:0;border-right:0;border-bottom:0;color:#fff;text-align:left;width:100%"><span class="col grow" style="min-width:0"><span class="ellipsis" style="font-size:14px;font-weight:500">${esc(f.name)}</span><span class="muted small num ellipsis">${esc(f.brand || f.cat)} · ${fmt(f.kcal)} kcal / 100 g</span></span>${icon('chev', 14, 2)}</button>`;
      const render = (q) => {
        const list = q ? searchSort(base, q).slice(0, 30) : (ref ? base.filter((f) => f.cat === ref.cat) : base).slice(0, 30);
        res.innerHTML = (!q && ref ? `<span class="muted small" style="padding:6px 0 2px">${esc(ref.cat)} de tu despensa</span>` : '')
          + (list.map(row).join('') || '<p class="muted small" style="text-align:center;padding:10px">No está en tu despensa.</p>');
        $$('[data-id]', res).forEach((b) => b.addEventListener('click', () => { close(); onPick(b.dataset.id); }));
        clearTimeout(timer);
        const s = ++seq;
        if (q.length < 3) { off.innerHTML = ''; return; }
        off.innerHTML = '<p class="muted small" style="text-align:center;padding:8px">Buscando en Open Food Facts…</p>';
        timer = setTimeout(async () => {
          try {
            const { offSearch } = await import('./despensa.js');
            const found = await offSearch(q);
            if (s !== seq) return;
            off.innerHTML = found.length ? `<h2 class="h2" style="padding:12px 0 2px">En Open Food Facts</h2>` + found.map((p, i) => `<button class="list-row" data-off="${i}" style="background:none;border-left:0;border-right:0;border-bottom:0;color:#fff;text-align:left;width:100%"><span class="col grow" style="min-width:0"><span class="ellipsis" style="font-size:14px;font-weight:500">${esc(p.name)}</span><span class="muted small num ellipsis">${esc(p.brand || 'Sin marca')} · ${fmt(p.kcal)} kcal / 100 g</span></span>${icon('plus', 16, 2.2)}</button>`).join('')
              : '<p class="muted small" style="text-align:center;padding:8px">Nada en Open Food Facts con ese nombre.</p>';
            $$('[data-off]', off).forEach((b) => b.addEventListener('click', async () => {
              const p = found[+b.dataset.off];
              // Se guarda en la despensa (si ya lo tenías por el código de barras, se usa ese)
              const have = p.barcode && Object.values(m.foods).find((f) => f.barcode === p.barcode);
              const food = have || { id: uid(), ...p, liked: false, hidden: false };
              if (!have) await foodPut(food);
              close(); onPick(food.id);
              if (!have) setTimeout(() => toast('Guardado en tu despensa'), 250);
            }));
          } catch (_) { if (s === seq) off.innerHTML = '<p class="muted small" style="text-align:center;padding:8px">Sin conexión: solo tu despensa.</p>'; }
        }, 400);
      };
      $('#q', el).addEventListener('input', (e) => render(e.target.value.trim()));
      $('#scan', el).addEventListener('click', () => {
        sessionStorage.setItem(KEY, JSON.stringify({ ...ids, slot: slotKey, t: Date.now() }));
        location.hash = '#/escaner';
      });
      render('');
    },
  });
}
