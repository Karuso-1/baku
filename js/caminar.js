// Caminatas: se apuntan a mano o subiendo una captura de pantalla de otra app (Strava, Samsung Health…).
//
// Se guardan en el día: day.walks = [{ id, min, km, steps?, appKcal?, kcal, src: 'captura'|'mano', t }]
// kcal = calorías NETAS que calcula Baku (lo que gastas de más por caminar, sin contar lo que gastarías
// igualmente en reposo), con tu peso del momento. Las de la otra app (appKcal) solo se enseñan.
//
// Cuánto se suma a lo que puedes comer: settings.walkBonus = 0 (nada) · 0.5 (la mitad) · 1 (todo)
import { html, icon, esc, sheet, toast, $, $$ } from './ui.js';
import { fmt } from './plan.js';
import { getSettings, saveSettings, dayGet, dayPut, uid, weekStartOf, weekDays, parse } from './store.js';
import { db, getProfile } from './db.js';

export const BONUS_DEFAULT = 0.5;
const BONUS = [[0, 'Nada'], [0.5, 'La mitad'], [1, 'Todo']];
const SHORT = ['D', 'L', 'M', 'X', 'J', 'V', 'S'];

// ---------- Cálculo ----------
// MET de caminar según la velocidad (Compendio de Actividades Físicas, 2024)
const MET = [[3.2, 2.8], [4.0, 3.0], [4.8, 3.5], [5.6, 4.3], [6.4, 5.0], [7.2, 7.0], [8.0, 8.3]];
export function walkMet(kmh) {
  if (!(kmh > 0)) return 3.5;
  if (kmh <= MET[0][0]) return MET[0][1];
  for (let i = 1; i < MET.length; i++) {
    const [x1, y1] = MET[i];
    const [x0, y0] = MET[i - 1];
    if (kmh <= x1) return y0 + ((kmh - x0) / (x1 - x0)) * (y1 - y0);
  }
  return MET[MET.length - 1][1];
}
// Longitud del paso andando: más o menos el 41,5 % de la altura
export const stepKm = (heightCm) => ((heightCm || 170) * 0.415) / 100000;

// Completa lo que falte y calcula las calorías netas
export function walkFill({ min, km, steps }, profile) {
  let est = null;
  if (!(km > 0) && steps > 0) { km = Math.round(steps * stepKm(profile.height) * 100) / 100; est = 'km'; }
  if (!(min > 0) && km > 0) { min = Math.round((km / 5) * 60); est = 'min'; }
  if (!(min > 0)) return null;
  const kmh = km > 0 ? km / (min / 60) : 4.8;
  const met = walkMet(Math.min(kmh, 9));
  const kcal = Math.round((met - 1) * (profile.weight || 75) * (min / 60));
  return { min, km: km > 0 ? km : null, kmh, kcal, est };
}

export const dayWalkKcal = (day) => (day.walks || []).reduce((s, w) => s + (w.kcal || 0), 0);
// Lo que se suma hoy a tu objetivo
export const walkBonus = (day, settings) => Math.round(dayWalkKcal(day) * (settings.walkBonus ?? BONUS_DEFAULT));

const timeTxt = (min) => (min >= 60 ? `${Math.floor(min / 60)} h ${String(Math.round(min % 60)).padStart(2, '0')} min` : `${Math.round(min)} min`);
const paceTxt = (w) => { if (!(w.km > 0)) return ''; const p = w.min / w.km; return `${Math.floor(p)}:${String(Math.round((p % 1) * 60)).padStart(2, '0')} /km`; };
const walkLine = (w) => [timeTxt(w.min), w.km ? `${fmt(w.km, 2)} km` : '', w.steps ? `${fmt(w.steps)} pasos` : ''].filter(Boolean).join(' · ');

// ---------- Tarjeta de Hoy ----------
export async function walkWeek(date, settings) {
  const days = weekDays(weekStartOf(date, settings.weekStart));
  const rows = await Promise.all(days.map((d) => db.get('days', d)));
  return days.map((d, i) => {
    const w = rows[i]?.walks || [];
    return { date: d, n: w.length, min: w.reduce((s, x) => s + x.min, 0), km: w.reduce((s, x) => s + (x.km || 0), 0), kcal: w.reduce((s, x) => s + (x.kcal || 0), 0) };
  });
}

export function walkCard(day, week, settings, date) {
  const walks = day.walks || [];
  const tot = week.reduce((a, d) => ({ n: a.n + d.n, min: a.min + d.min, km: a.km + d.km, kcal: a.kcal + d.kcal }), { n: 0, min: 0, km: 0, kcal: 0 });
  const bonus = walkBonus(day, settings);
  const max = Math.max(30, ...week.map((d) => d.min));
  const bars = week.map((d) => {
    const isToday = d.date === date;
    const h = d.min ? Math.max(5, (d.min / max) * 30) : 3;
    return `<span class="col" style="align-items:center;gap:3px;flex:1"><span style="height:32px;display:flex;align-items:flex-end"><span style="width:12px;height:${h}px;border-radius:4px;background:${d.min ? 'var(--salvia)' : 'rgba(242,234,219,0.2)'}"></span></span><span class="small" style="color:${isToday ? '#fff' : 'var(--apagado)'};font-weight:${isToday ? 600 : 400}">${SHORT[parse(d.date).getDay()]}</span></span>`;
  }).join('');

  return html`<section class="glass card" style="gap:10px;padding:12px 14px">
    <div class="between"><span class="col"><h2 class="h2">Caminar</h2>
      <span class="muted small num">${tot.n ? `Esta semana: ${timeTxt(tot.min)}${tot.km ? ` · ${fmt(tot.km, 1)} km` : ''}` : 'Apunta tus paseos y verás tu semana'}</span></span>
      <button class="btn small" id="walkAdd" style="width:auto;height:34px;padding:0 12px;font-size:12px;gap:4px">${icon('plus', 14, 2.4)} Añadir</button></div>
    ${walks.length ? html`<div class="col" style="gap:0">${walks.map((w) => html`<button class="list-row" data-walk="${w.id}" style="background:none;border-left:0;border-right:0;border-bottom:0;color:#fff;text-align:left;width:100%;padding-left:0;padding-right:0">
        <span style="width:32px;height:32px;border-radius:999px;background:rgba(156,199,175,0.18);color:var(--salvia);display:flex;align-items:center;justify-content:center;flex:none">${icon('steps', 16, 1.9)}</span>
        <span class="col grow" style="min-width:0"><span class="num" style="font-size:14px;font-weight:600">${walkLine(w)}</span>
          <span class="muted small num">${[paceTxt(w), `${fmt(w.kcal)} kcal gastadas`].filter(Boolean).join(' · ')}</span></span>
        <span style="color:var(--apagado);display:flex">${icon('chev', 14, 2.2)}</span></button>`).join('')}</div>
      ${bonus ? html`<span class="muted small num">+${fmt(bonus)} kcal más para comer hoy</span>` : ''}` : ''}
    ${tot.n ? html`<div style="display:flex;gap:4px">${bars}</div>` : ''}
  </section>`;
}

export function bindWalkCard(app, date, rerender) {
  $('#walkAdd', app)?.addEventListener('click', () => walkSheet(date, null, rerender));
  $$('[data-walk]', app).forEach((b) => b.addEventListener('click', () => walkSheet(date, b.dataset.walk, rerender)));
}

// ---------- Hoja para añadir o editar ----------
export async function walkSheet(date, walkId, onDone) {
  const [profile, settings, day] = await Promise.all([getProfile(), getSettings(), dayGet(date)]);
  const old = walkId ? (day.walks || []).find((w) => w.id === walkId) : null;
  const f = { min: old?.min ?? '', km: old?.km ?? '', steps: old?.steps ?? '', appKcal: old?.appKcal ?? '', src: old?.src || 'mano' };
  let bonus = settings.walkBonus ?? BONUS_DEFAULT;
  let reading = false;

  const n = (v) => { const x = parseFloat(String(v).replace(',', '.')); return x > 0 ? x : null; };
  const val = (root, id) => $(id, root).value.trim();

  const preview = (root) => {
    const r = walkFill({ min: n(val(root, '#wMin')), km: n(val(root, '#wKm')), steps: parseInt(val(root, '#wSteps').replace(/\D/g, ''), 10) || null }, profile);
    const box = $('#wRes', root);
    if (!r) { box.innerHTML = '<span class="muted small">Pon al menos el tiempo, los km o los pasos.</span>'; return null; }
    const app = n(val(root, '#wApp'));
    box.innerHTML = html`<div class="between"><span class="muted small">Gastas caminando</span><span class="num" style="font-size:18px;font-weight:600">${fmt(r.kcal)} <span class="unit">kcal</span></span></div>
      <span class="muted small num" style="line-height:1.4">${r.est === 'km' ? `Unos ${fmt(r.km, 2)} km por tus pasos. ` : r.est === 'min' ? `Unos ${r.min} min a paso normal. ` : ''}${r.km ? `A ${fmt(r.kmh, 1)} km/h. ` : ''}Calculado con tu peso, solo lo que gastas de más por caminar.${app ? ` La otra app dice ${fmt(app)}: suelen contar también lo que gastarías sin moverte.` : ''}</span>`;
    return r;
  };

  const body = html`<div class="col" style="gap:14px" id="wBody">
    <button class="glass flat row" id="wShot" style="gap:12px;padding:12px 14px;border-radius:16px;color:#fff;text-align:left;border:1px solid rgba(255,255,255,0.18)">
      <span style="width:36px;height:36px;border-radius:999px;background:rgba(242,234,219,0.14);color:var(--crema);display:flex;align-items:center;justify-content:center;flex:none">${icon('image', 18, 1.9)}</span>
      <span class="col grow"><span style="font-size:14px;font-weight:600" id="wShotT">Rellenar con una captura</span>
        <span class="muted small" id="wShotS">De Strava, Samsung Health, Google Fit… Se lee en tu móvil, no se guarda.</span></span></button>
    <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px">
      <div class="field"><label for="wMin">Tiempo (min)</label><input id="wMin" class="input glass flat num" inputmode="numeric" placeholder="45" value="${esc(f.min)}"></div>
      <div class="field"><label for="wKm">Distancia (km)</label><input id="wKm" class="input glass flat num" inputmode="decimal" placeholder="3,5" value="${f.km === '' ? '' : String(f.km).replace('.', ',')}"></div>
      <div class="field"><label for="wSteps">Pasos <span class="muted">(opcional)</span></label><input id="wSteps" class="input glass flat num" inputmode="numeric" placeholder="5.000" value="${esc(f.steps)}"></div>
      <div class="field"><label for="wApp">Kcal de la app <span class="muted">(opc.)</span></label><input id="wApp" class="input glass flat num" inputmode="numeric" placeholder="—" value="${esc(f.appKcal)}"></div>
    </div>
    <div class="glass flat col" id="wRes" style="gap:4px;border-radius:16px;padding:10px 14px"></div>
    <div class="col" style="gap:6px"><span class="label">Cuánto sumar a lo que puedes comer</span>
      <div class="row" style="gap:6px">${BONUS.map(([v, l]) => `<button class="chip-s" data-bonus="${v}" aria-pressed="${v === bonus}">${l}${v === BONUS_DEFAULT ? ' (recomendado)' : ''}</button>`).join('')}</div>
      <span class="muted small" style="line-height:1.4">Lo que gastas caminando se suele calcular por arriba. Sumar la mitad es lo más seguro para seguir bajando. Vale para todas tus caminatas.</span></div>
    <button class="btn" id="wSave">${old ? 'Guardar cambios' : 'Guardar caminata'}</button>
    ${old ? '<button class="link" id="wDel" style="align-self:center;padding:4px 8px;color:var(--oxido-claro)">Borrar esta caminata</button>' : ''}
  </div>`;

  sheet(old ? 'Caminata' : 'Añadir caminata', body, {
    onMount: (api) => {
      const root = api.el;
      preview(root);
      $$('input', root).forEach((i) => i.addEventListener('input', () => preview(root)));
      $$('[data-bonus]', root).forEach((b) => b.addEventListener('click', () => {
        bonus = +b.dataset.bonus;
        $$('[data-bonus]', root).forEach((x) => x.setAttribute('aria-pressed', String(+x.dataset.bonus === bonus)));
      }));

      $('#wShot', root).addEventListener('click', () => {
        if (reading) return;
        const input = document.createElement('input');
        input.type = 'file'; input.accept = 'image/*';
        input.onchange = async () => {
          const file = input.files[0];
          if (!file) return;
          reading = true;
          const t = $('#wShotT', root), s = $('#wShotS', root);
          t.textContent = 'Leyendo la captura…';
          s.textContent = 'La primera vez tarda un poco más (descarga el lector, unos 6 MB).';
          try {
            const { readScreenshot } = await import('./caminar-leer.js');
            const r = await readScreenshot(file, (m) => {
              if (m.status === 'recognizing text') s.textContent = `Leyendo… ${Math.round(m.progress * 100)} %`;
              else if (/load|download/i.test(m.status)) s.textContent = 'Preparando el lector…';
            });
            const got = [];
            if (r.min) { $('#wMin', root).value = r.min; got.push('tiempo'); }
            if (r.km) { $('#wKm', root).value = String(r.km).replace('.', ','); got.push('km'); }
            if (r.steps) { $('#wSteps', root).value = fmt(r.steps); got.push('pasos'); }
            if (r.kcal) { $('#wApp', root).value = r.kcal; got.push('kcal'); }
            f.src = 'captura';
            preview(root);
            t.textContent = got.length ? 'Captura leída' : 'No he encontrado los datos';
            s.textContent = got.length ? `He rellenado: ${got.join(', ')}. Revísalo antes de guardar.` : 'Prueba con otra captura donde se vean bien los números, o ponlos a mano.';
          } catch (e) {
            console.error(e);
            t.textContent = 'No se ha podido leer';
            s.textContent = navigator.onLine ? 'Prueba otra vez o ponlo a mano.' : 'La primera vez hace falta conexión para descargar el lector.';
          }
          reading = false;
        };
        input.click();
      });

      $('#wSave', root).addEventListener('click', async () => {
        const r = preview(root);
        if (!r) { toast('Pon al menos el tiempo, los km o los pasos.'); return; }
        const steps = parseInt(val(root, '#wSteps').replace(/\D/g, ''), 10) || null;
        const appKcal = n(val(root, '#wApp'));
        const d = await dayGet(date);
        const w = { id: old?.id || uid(), min: r.min, km: r.km, kcal: r.kcal, src: f.src, t: old?.t || Date.now() };
        if (steps) w.steps = steps;
        if (appKcal) w.appKcal = Math.round(appKcal);
        d.walks = [...(d.walks || []).filter((x) => x.id !== w.id), w].sort((a, b) => a.t - b.t);
        await dayPut(d);
        if (bonus !== (settings.walkBonus ?? BONUS_DEFAULT)) await saveSettings({ walkBonus: bonus });
        api.close();
        const extra = Math.round(r.kcal * bonus);
        toast(extra ? `Caminata guardada: +${fmt(extra)} kcal para comer hoy` : 'Caminata guardada');
        if (navigator.vibrate) navigator.vibrate(8);
        onDone && onDone();
      });

      $('#wDel', root)?.addEventListener('click', async () => {
        const d = await dayGet(date);
        d.walks = (d.walks || []).filter((x) => x.id !== old.id);
        await dayPut(d);
        api.close();
        toast('Caminata borrada');
        onDone && onDone();
      });
    },
  });
}
