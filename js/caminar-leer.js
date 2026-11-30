// Leer una captura de pantalla de una caminata (Strava, Samsung Health, Google Fit…).
// Todo pasa en el móvil: el texto se saca con Tesseract (OCR) y la imagen no sale de aquí.
// Saca lo que encuentre: tiempo, km, pasos y calorías de la app. Lo que falte se completa a mano.

const num = (s) => parseFloat(String(s).replace(',', '.'));
// 6.532 / 6,532 / 6 532 → 6532 (separador de miles)
const int = (s) => parseInt(String(s).replace(/[.,\s](?=\d{3}\b)/g, ''), 10);

// Tiempos: 1:02:13 · 38:05 · 1 h 5 min · 1h05m · 52 min · 52m 13s
const RE_HMS = /\b(\d{1,2}):(\d{2}):(\d{2})\b/;
const RE_MS = /\b(\d{1,3}):(\d{2})\b(?!\s*\/|:)/;
const RE_HM = /\b(\d{1,2})\s*h(?:oras?|rs?)?\.?\s*(\d{1,2})\s*(?:min|m)\b/i;
const RE_H = /\b(\d{1,2})\s*h(?:oras?|rs?)?\b(?!\s*\d)/i;
const RE_MIN = /\b(\d{1,3})\s*min(?:utos?|s)?\.?(?:\s*(\d{1,2})\s*s\b)?|\b(\d{1,3})m\s*(\d{1,2})s\b/i;

function timeIn(line, { allowMS = true } = {}) {
  let m;
  if ((m = line.match(RE_HMS))) return +m[1] * 60 + +m[2] + +m[3] / 60;
  if ((m = line.match(RE_HM))) return +m[1] * 60 + +m[2];
  if (allowMS && (m = line.match(RE_MS))) return +m[1] + +m[2] / 60;
  if ((m = line.match(RE_MIN))) return m[1] ? +m[1] + (m[2] ? +m[2] / 60 : 0) : +m[3] + +m[4] / 60;
  if ((m = line.match(RE_H))) return +m[1] * 60;
  return null;
}

const RE_KM = /(\d+(?:[.,]\d+)?)\s*km\b(?!\s*\/\s*h)/i;
const RE_STEPS = /(\d{1,3}(?:[.,\s]\d{3})+|\d+)\s*(?:pasos|steps)\b/i;
const RE_KCAL = /(\d{1,3}(?:[.,]\d{3})+|\d+)\s*(?:k\s?cal|cal(?:or[ií]as)?)\b/i;

// Busca en la línea de la etiqueta (después de ella) y en las dos siguientes.
// Con dos columnas (Strava: «Calorías   Pasos» y debajo «268   5.912») la etiqueta de la derecha
// se queda con el último valor de la línea de abajo y la de la izquierda con el primero.
function near(lines, labelRe, pick) {
  for (let i = 0; i < lines.length; i++) {
    const at = lines[i].search(labelRe);
    if (at < 0) continue;
    const label = lines[i].match(labelRe)[0];
    const after = lines[i].slice(at + label.length);
    const right = at > 0 && at + label.length / 2 > lines[i].length / 2;
    const first = pick(after);
    if (first !== null && first !== undefined && !Number.isNaN(first) && after.trim().length < 18) return first;
    for (const l of [lines[i + 1] || '', lines[i + 2] || '']) {
      const parts = l.split(/\s{2,}|\t/).length > 1 ? l.split(/\s{2,}|\t/) : splitValues(l);
      const order = right ? [...parts].reverse() : parts;
      for (const part of order) {
        const v = pick(part);
        if (v !== null && v !== undefined && !Number.isNaN(v)) return v;
      }
    }
  }
  return null;
}
// «268 5.912» → ['268', '5.912'] · «4,27 km 10:41 /km» → ['4,27 km', '10:41 /km']
function splitValues(l) {
  return l.match(/\d[\d.,:]*(?:\s?(?:km\/h|km|\/\s?km|kcal|cal|pasos|steps|min|h|m|s|ppm|lpm|bpm|%)\b|\s?\/\s?km)?/gi) || [l];
}

export function parseWalk(text) {
  const lines = String(text || '')
    .replace(/[   ]/g, ' ')
    .split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const all = lines.join('\n');
  const out = { min: null, km: null, steps: null, kcal: null };

  // Tiempo: primero junto a su etiqueta; si no, cualquier h:mm:ss; si no, mm:ss lejos de la barra de estado
  out.min = near(lines, /tiempo(?: en movimiento| total| activo)?|duraci[oó]n|minutos(?: de movimiento| activos)?|transcurrido|moving time|elapsed time|\btime\b/i, (l) => timeIn(l));
  if (out.min === null) {
    const hms = all.match(RE_HMS);
    if (hms) out.min = timeIn(hms[0]);
  }
  if (out.min === null) {
    // Sin etiqueta: se saltan la hora del móvil (primera línea), la hora de inicio y el ritmo
    lines.forEach((l, i) => {
      if (out.min !== null || (i === 0 && /^\d{1,2}:\d{2}\b/.test(l)) || /\/\s*km|ritmo|pace|a las|\b[ap]\.?\s?m\.?\b/i.test(l)) return;
      out.min = timeIn(l);
    });
  }

  // Distancia
  let m;
  out.km = near(lines, /distancia|distance/i, (l) => ((m = l.match(RE_KM)) ? num(m[1]) : /^\s*\d+[.,]\d+\s*$/.test(l) ? num(l) : null));
  if (out.km === null && (m = all.match(RE_KM))) out.km = num(m[1]);

  // Pasos
  if ((m = all.match(RE_STEPS))) out.steps = int(m[1]);
  else out.steps = near(lines, /\bpasos\b|\bsteps\b/i, (l) => ((m = l.match(/\b(\d{1,3}(?:[.,\s]\d{3})+|\d{3,6})\b/)) ? int(m[1]) : null));

  // Calorías de la app (solo de referencia)
  if ((m = all.match(RE_KCAL))) out.kcal = int(m[1]);
  else out.kcal = near(lines, /calor[ií]as|energ[ií]a|calories/i, (l) => ((m = l.match(/\b(\d{1,4})\b(?!\s*(?:m\b|km|\/|bpm|ppm|lpm|%|:|[.,]\d))/)) ? int(m[1]) : null));

  // Cifras imposibles para una caminata: mejor dejarlas vacías
  if (out.min !== null && (out.min < 1 || out.min > 600)) out.min = null;
  if (out.km !== null && (out.km <= 0 || out.km > 80)) out.km = null;
  if (out.steps !== null && (out.steps < 50 || out.steps > 100000)) out.steps = null;
  if (out.kcal !== null && (out.kcal < 5 || out.kcal > 5000)) out.kcal = null;
  if (out.min !== null) out.min = Math.round(out.min);
  if (out.km !== null) out.km = Math.round(out.km * 100) / 100;
  return out;
}

// ---------- OCR ----------
// Mejora la imagen: escala de grises, contraste y, si el fondo es oscuro (modo oscuro), la invierte
async function prepare(file) {
  const img = await createImageBitmap(file);
  const scale = Math.min(2, Math.max(1, 1400 / img.width));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, c.width, c.height);
  const d = ctx.getImageData(0, 0, c.width, c.height);
  const px = d.data;
  let sum = 0;
  for (let i = 0; i < px.length; i += 4) { const y = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]; px[i] = y; sum += y; }
  const dark = sum / (px.length / 4) < 120;
  for (let i = 0; i < px.length; i += 4) {
    let y = dark ? 255 - px[i] : px[i];
    y = Math.max(0, Math.min(255, (y - 128) * 1.35 + 128));
    px[i] = px[i + 1] = px[i + 2] = y;
  }
  ctx.putImageData(d, 0, 0);
  return c;
}

// El núcleo de Tesseract con SIMD va más rápido; los móviles muy viejos usan el normal
const SIMD = (() => { try { return WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11])); } catch (_) { return false; } })();

let workerP = null;
async function getWorker(onProgress) {
  if (!workerP) {
    workerP = (async () => {
      const base = new URL('./vendor/tesseract/', import.meta.url).href;
      const { createWorker } = (await import('./vendor/tesseract/tesseract.esm.min.js')).default;
      return createWorker('spa', 1, {
        workerPath: base + 'worker.min.js',
        corePath: base + (SIMD ? 'tesseract-core-simd-lstm.wasm.js' : 'tesseract-core-lstm.wasm.js'),
        langPath: base.replace(/\/$/, ''),
        workerBlobURL: false,
        logger: (msg) => progressFn && progressFn(msg),
      });
    })().catch((e) => { workerP = null; throw e; });
  }
  progressFn = onProgress;
  return workerP;
}
let progressFn = null;

export async function readScreenshot(file, onProgress) {
  const [canvas, worker] = await Promise.all([prepare(file), getWorker(onProgress)]);
  progressFn = onProgress;
  const { data } = await worker.recognize(canvas);
  return { text: data.text, ...parseWalk(data.text) };
}
