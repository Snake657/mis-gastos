'use strict';
// ═══════════════════════════════════════════════════════════════════════════
// 10. EMAE — Variación interanual mensual desde INDEC vía datos.gob.ar
// ═══════════════════════════════════════════════════════════════════════════
// Serie EMAE desestacionalizada nivel general, mensual base 2004=100, INDEC vía datos.gob.ar.
// Mostramos el índice en el gráfico y calculamos la variación interanual (% vs hace 12 meses) en cliente.
const EMAE_API = 'https://apis.datos.gob.ar/series/api/series/?ids=302.3_S_DESEST_NRAL_0_S_19&format=json&limit=500';
let emaeRaw = [];
async function loadEmae() {
  try {
    const r = await fetch(EMAE_API, { cache: 'no-store' });
    if (!r.ok) throw new Error('emae http ' + r.status);
    const j = await r.json();
    const rows = (j && j.data) || [];
    emaeRaw = rows
      .filter(([d, v]) => typeof v === 'number')
      .map(([d, v]) => ({
        fecha: d.length === 10 ? d : (d.slice(0,7) + '-15'),
        valor: +v.toFixed(2)
      }))
      .sort((a, b) => a.fecha.localeCompare(b.fecha));
  } catch (e) { emaeRaw = []; throw e; }
}
function renderEmae(range) {
  const data = sliceByRange('emae', emaeRaw, 'fecha', range);
  if (!data.length) return;
  const labels = data.map(d => fmtDateShort(d.fecha));
  const values = data.map(d => d.valor);
  const s = calcStats(data, d => d.valor);
  const last = data[data.length - 1];

  // Variación interanual: comparar con el valor de 12 meses atrás en TODA la serie
  let yoy = null;
  const lastIdx = emaeRaw.findIndex(d => d.fecha === last.fecha);
  if (lastIdx >= 12) {
    const prev = emaeRaw[lastIdx - 12];
    if (prev && prev.valor) yoy = ((last.valor / prev.valor) - 1) * 100;
  }

  setText('val-emae', fmtNum(last.valor));
  setText('meta-emae', `Último dato: ${fmtDate(last.fecha)} · índice base 2004=100, desestacionalizado`);
  const badge = $('badge-emae');
  if (yoy !== null) {
    badge.textContent = `${yoy >= 0 ? '+' : ''}${fmtNum(yoy)}% i.a.`;
    badge.className = `ind-badge ${badgeCls(yoy, true)}`;
  } else {
    badge.textContent = '—';
    badge.className = 'ind-badge badge-neu';
  }

  setText('stat-emae-max', fmtNum(s.max));
  setText('stat-emae-max-fecha', fmtDateShort(s.maxItem?.fecha));
  setText('stat-emae-min', fmtNum(s.min));
  setText('stat-emae-min-fecha', fmtDateShort(s.minItem?.fecha));

  $('load-emae').style.display = 'none';
  $('chart-emae').style.display = 'block';
  makeLineChart('chart-emae', labels, values, '#4ade80', true, '', false, dateTooltip(data));
}
async function initEmae() {
  try {
    await loadEmae();
    renderEmae(activeRange('rt-emae'));
    attachCustomRange('emae', [{r:"1A",label:"1A"},{r:"2A",label:"2A"},{r:"5A",label:"5A"}], renderEmae);
  } catch (e) {
    setText('load-emae', 'Temporalmente no disponible.');
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// 11. PBI PER CÁPITA USD — World Bank API, anual
// ═══════════════════════════════════════════════════════════════════════════
const PBIPC_API = 'https://api.worldbank.org/v2/country/AR/indicator/NY.GDP.PCAP.CD?format=json&per_page=200';
let pbipcRaw = [];
async function loadPbiPc() {
  try {
    const r = await fetch(PBIPC_API, { cache: 'no-store' });
    if (!r.ok) throw new Error('pbipc http ' + r.status);
    const j = await r.json();
    const items = (Array.isArray(j) && j[1]) ? j[1] : [];
    pbipcRaw = items
      .filter(it => it.value !== null && it.value !== undefined)
      .map(it => ({ fecha: it.date + '-12-31', valor: it.value }))
      .sort((a, b) => a.fecha.localeCompare(b.fecha));
  } catch (e) { pbipcRaw = []; throw e; }
}
function renderPbiPc(range) {
  const data = sliceByRange('pbipc', pbipcRaw, 'fecha', range);
  if (!data.length) return;
  const labels = data.map(d => d.fecha.slice(0,4));
  const values = data.map(d => d.valor);
  const s = calcStats(data, d => d.valor);
  const last = data[data.length - 1];
  const prev = data.length > 1 ? data[data.length - 2] : null;
  const diff = prev ? ((last.valor - prev.valor) / prev.valor * 100) : null;

  setText('val-pbipc', `USD ${fmtInt(last.valor)}`);
  // World Bank publica el dato anual con ~6 meses de delay (el de 2025 sale en jul-2026)
  setText('meta-pbipc', `Último dato: ${last.fecha.slice(0,4)} · USD corrientes · World Bank publica con ~6 meses de delay`);
  const badge = $('badge-pbipc');
  badge.textContent = diff !== null ? `${diff >= 0 ? '+' : ''}${fmtNum(diff)}% i.a.` : '—';
  badge.className = `ind-badge ${badgeCls(diff, true)}`;

  setText('stat-pbipc-max', `USD ${fmtInt(s.max)}`);
  setText('stat-pbipc-max-fecha', s.maxItem?.fecha?.slice(0,4) || '—');
  setText('stat-pbipc-min', `USD ${fmtInt(s.min)}`);
  setText('stat-pbipc-min-fecha', s.minItem?.fecha?.slice(0,4) || '—');

  $('load-pbipc').style.display = 'none';
  $('chart-pbipc').style.display = 'block';
  makeLineChart('chart-pbipc', labels, values, '#2dd4bf', true, '', false, dateTooltip(data));
}
async function initPbiPc() {
  try {
    await loadPbiPc();
    renderPbiPc(activeRange('rt-pbipc'));
    attachCustomRange('pbipc', [{r:"5A",label:"5A"},{r:"10A",label:"10A"},{r:"20A",label:"20A"}], renderPbiPc);
  } catch (e) {
    setText('load-pbipc', 'Temporalmente no disponible.');
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// 12. MERVAL en USD CCL — diario
//     Combina Merval ARS (estadisticasbcra.com) + CCL ARS (argentinadatos.com)
//     y calcula Merval/CCL en cliente. Si alguna fuente falla, no disponible.
// ═══════════════════════════════════════════════════════════════════════════
// Merval USD: un worker propio sirve el ^MERV de Yahoo Finance ya en USD
// (Yahoo lo expone en "USD spot" del peso). Si el worker no expone el endpoint
// /api/merval o falla, mostramos "no disponible".
const MERVAL_API = 'https://canuto-dolar.lenzimartin.workers.dev/api/merval';
const CCL_API = 'https://api.argentinadatos.com/v1/cotizaciones/dolares/contadoconliqui';
let mervalRaw = [];
function _normalizeSerie(j) {
  if (!Array.isArray(j)) return [];
  return j.map(it => {
    const fecha = it.fecha || it.f || it.date || it.d || it.timestamp;
    const valor = (typeof it.valor === 'number') ? it.valor :
                  (typeof it.v === 'number') ? it.v :
                  (typeof it.value === 'number') ? it.value :
                  (typeof it.venta === 'number') ? it.venta :
                  (typeof it.compra === 'number') ? it.compra : null;
    if (!fecha || valor === null) return null;
    return { fecha: String(fecha).slice(0,10), valor };
  }).filter(x => x !== null);
}
async function _fetchFirstOk(urls) {
  for (const url of urls) {
    try {
      const r = await fetch(url, { cache: 'no-store' });
      if (!r.ok) continue;
      const j = await r.json();
      const s = _normalizeSerie(j);
      if (s.length) return s;
    } catch (_) { /* try next */ }
  }
  return [];
}
async function loadMerval() {
  try {
    // Dual fetch: 'max' nos da serie larga mensual (~1996+) y '5y' nos da granularidad
    // diaria de los últimos 5 años. Combinamos: histórico mensual hasta 2021 + diario después.
    const [mervalMaxRes, mervalRecentRes, cclRes] = await Promise.all([
      fetch(MERVAL_API + '?range=max', { cache: 'no-store' }),
      fetch(MERVAL_API + '?range=5y', { cache: 'no-store' }),
      fetch(CCL_API, { cache: 'no-store' }),
    ]);
    if (!mervalMaxRes.ok) throw new Error('merval max http ' + mervalMaxRes.status);
    if (!cclRes.ok) throw new Error('ccl http ' + cclRes.status);

    const mervalMaxJson = await mervalMaxRes.json();
    const mervalRecentJson = mervalRecentRes.ok ? await mervalRecentRes.json() : [];
    const cclJson = await cclRes.json();

    const mervalMax = _normalizeSerie(mervalMaxJson);
    const mervalRecent = _normalizeSerie(mervalRecentJson);
    const ccl = _normalizeSerie(cclJson);
    if (!mervalMax.length || !ccl.length) throw new Error('merval/ccl empty');

    // Combinar: max (mensual) hasta 2020-12, recent (diario) desde 2021-01
    const cutoff = '2021-01-01';
    const merged = [
      ...mervalMax.filter(p => p.fecha < cutoff),
      ...mervalRecent.filter(p => p.fecha >= cutoff),
    ];
    // Si recent no devolvió nada, usar max completo
    const merval = merged.length > mervalMax.length / 2 ? merged : mervalMax;

    // Si el worker ya devuelve Merval EN USD (campo "moneda":"USD" o si los valores son chicos < 5000),
    // lo usamos directo. Si está en ARS, dividimos por CCL.
    const sample = merval[merval.length - 1].valor;
    const looksLikeUsd = sample < 10000; // Merval USD ronda 1000-3000, ARS ronda 1M-3M

    if (looksLikeUsd) {
      mervalRaw = merval.sort((a,b) => a.fecha.localeCompare(b.fecha));
    } else {
      const cclMap = new Map(ccl.map(c => [c.fecha, c.valor]));
      const cclSorted = ccl.slice().sort((a,b) => a.fecha.localeCompare(b.fecha));
      mervalRaw = merval
        .sort((a,b) => a.fecha.localeCompare(b.fecha))
        .map(m => {
          let cclVal = cclMap.get(m.fecha);
          if (!cclVal) {
            for (let i = cclSorted.length - 1; i >= 0; i--) {
              if (cclSorted[i].fecha <= m.fecha) { cclVal = cclSorted[i].valor; break; }
            }
          }
          return cclVal ? { fecha: m.fecha, valor: m.valor / cclVal } : null;
        })
        .filter(x => x !== null && isFinite(x.valor));
    }
  } catch (e) { mervalRaw = []; throw e; }
}
function renderMerval(range) {
  const data = sliceByRange('merval', mervalRaw, 'fecha', range);
  if (!data.length) return;
  const labels = data.map(d => fmtDateShort(d.fecha));
  const values = data.map(d => d.valor);
  const s = calcStats(data, d => d.valor);
  const last = data[data.length - 1];
  const prev = data.length > 1 ? data[data.length - 2] : null;
  const diff = prev ? ((last.valor - prev.valor) / prev.valor * 100) : null;

  setText('val-merval', `USD ${fmtNum(last.valor)}`);
  setText('meta-merval', `Último dato: ${fmtDate(last.fecha)} · Merval ARS / CCL`);
  const badge = $('badge-merval');
  badge.textContent = diff !== null ? `${diff >= 0 ? '+' : ''}${fmtNum(diff)}%` : '—';
  badge.className = `ind-badge ${badgeCls(diff, true)}`;

  setText('stat-merval-max', `USD ${fmtNum(s.max)}`);
  setText('stat-merval-max-fecha', fmtDateShort(s.maxItem?.fecha));
  setText('stat-merval-min', `USD ${fmtNum(s.min)}`);
  setText('stat-merval-min-fecha', fmtDateShort(s.minItem?.fecha));

  $('load-merval').style.display = 'none';
  $('chart-merval').style.display = 'block';
  makeLineChart('chart-merval', labels, values, '#a78bfa', true, '', false, dateTooltip(data));
}
async function initMerval() {
  try {
    await loadMerval();
    renderMerval(activeRange('rt-merval'));
    attachCustomRange('merval', [], renderMerval);
  } catch (e) {
    setText('load-merval', 'Temporalmente no disponible.');
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// 13. CCL REAL — Cotización CCL deflactada por IPC AR ("pesos de hoy")
//     Usa argentinadatos.com para CCL diario y para inflación AR mensual.
//     Para cada día del CCL: ccl_real(t) = ccl(t) × IPC_AR(hoy) / IPC_AR(t)
// ═══════════════════════════════════════════════════════════════════════════
let cclRealRaw = [];
async function loadCclReal() {
  try {
    const [cclRes, inflRes] = await Promise.all([
      fetch(CCL_API, { cache: 'no-store' }),
      fetch(AD + '/finanzas/indices/inflacion', { cache: 'no-store' }),
    ]);
    if (!cclRes.ok) throw new Error('ccl http ' + cclRes.status);
    if (!inflRes.ok) throw new Error('inflacion http ' + inflRes.status);

    const cclJson = await cclRes.json();
    const inflJson = await inflRes.json();

    // CCL diario: usamos venta
    const ccl = (cclJson || [])
      .filter(d => typeof d.venta === 'number' && d.fecha)
      .map(d => ({ fecha: String(d.fecha).slice(0, 10), valor: d.venta }))
      .sort((a, b) => a.fecha.localeCompare(b.fecha));

    // Inflación AR: variación mensual %. Acumulamos para tener un índice de IPC.
    const infl = (inflJson || [])
      .filter(d => typeof d.valor === 'number' && d.fecha)
      .sort((a, b) => a.fecha.localeCompare(b.fecha));
    const cumIpc = {};
    let acc = 1;
    for (const d of infl) {
      acc *= (1 + d.valor / 100);
      cumIpc[d.fecha.slice(0, 7)] = acc;
    }
    const mesesIpc = Object.keys(cumIpc).sort();
    if (!mesesIpc.length) throw new Error('no inflation data');
    const cumNow = cumIpc[mesesIpc[mesesIpc.length - 1]];

    // Deflactar el CCL al último mes con dato de inflación
    cclRealRaw = ccl.map(c => {
      const mesT = c.fecha.slice(0, 7);
      let ipcT = cumIpc[mesT];
      if (!ipcT) {
        // buscar el último mes <= mesT
        for (let i = mesesIpc.length - 1; i >= 0; i--) {
          if (mesesIpc[i] <= mesT) { ipcT = cumIpc[mesesIpc[i]]; break; }
        }
      }
      if (!ipcT) return null;
      return { fecha: c.fecha, valor: c.valor * cumNow / ipcT };
    }).filter(x => x !== null);
  } catch (e) { cclRealRaw = []; throw e; }
}

function renderCclReal(range) {
  const data = sliceByRange('cclreal', cclRealRaw, 'fecha', range);
  if (!data.length) return;
  const labels = data.map(d => fmtDateShort(d.fecha));
  const values = data.map(d => d.valor);
  const s = calcStats(data, d => d.valor);
  const last = data[data.length - 1];
  const prev = data.length > 1 ? data[data.length - 2] : null;
  const diff = prev ? ((last.valor - prev.valor) / prev.valor * 100) : null;

  setText('val-cclreal', '$' + fmtInt(last.valor));
  setText('meta-cclreal', `Último dato: ${fmtDate(last.fecha)} · CCL deflactado por IPC AR`);
  const badge = $('badge-cclreal');
  badge.textContent = diff !== null ? `${diff >= 0 ? '+' : ''}${fmtNum(diff)}%` : '—';
  badge.className = `ind-badge ${badgeCls(diff, true)}`;

  setText('stat-cclreal-max', '$' + fmtInt(s.max));
  setText('stat-cclreal-max-fecha', fmtDateShort(s.maxItem?.fecha));
  setText('stat-cclreal-min', '$' + fmtInt(s.min));
  setText('stat-cclreal-min-fecha', fmtDateShort(s.minItem?.fecha));

  $('load-cclreal').style.display = 'none';
  $('chart-cclreal').style.display = 'block';
  makeLineChart('chart-cclreal', labels, values, '#fbbf24', true, '', false, dateTooltip(data));
}

async function initCclReal() {
  try {
    await loadCclReal();
    renderCclReal(activeRange('rt-cclreal'));
    attachCustomRange('cclreal', [], renderCclReal);
  } catch (e) {
    setText('load-cclreal', 'Temporalmente no disponible.');
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// 14. TCR BILATERAL USA — CCL deflactado por inflación AR e inflación USA
//     Conceptualmente similar al ITCRM pero solo bilateral (USA, no canasta).
//     Marcadores verticales en cambios de gobierno argentino.
// ═══════════════════════════════════════════════════════════════════════════
const PRESIDENTES_AR = [
  { fecha: '1999-12-10', nombre: 'De la Rúa',         short: 'DLR', color: '#60a5fa' },
  { fecha: '2002-01-02', nombre: 'Duhalde',           short: 'ED',  color: '#94a3b8' },
  { fecha: '2003-05-25', nombre: 'N. Kirchner',       short: 'NK',  color: '#fbbf24' },
  { fecha: '2007-12-10', nombre: 'CFK',               short: 'CFK', color: '#a78bfa' },
  { fecha: '2015-12-10', nombre: 'Macri',             short: 'MM',  color: '#fb923c' },
  { fecha: '2019-12-10', nombre: 'A. Fernández',      short: 'AF',  color: '#22c55e' },
  { fecha: '2023-12-10', nombre: 'Milei',             short: 'JM',  color: '#a855f7' },
];

// Plugin Chart.js: dibuja líneas verticales + círculos con iniciales en
// los cambios de gobierno. Se activa solo si options.plugins.presMarkers existe.
const presidentMarkersPlugin = {
  id: 'presMarkers',
  afterDatasetsDraw(chart, args, opts) {
    if (!opts || !opts.dates || !opts.fechasFull) return;
    const { ctx, chartArea, scales } = chart;
    if (!chartArea || !scales.x) return;
    const fechas = opts.fechasFull;
    const xScale = scales.x;

    opts.dates.forEach(p => {
      // encontrar primer índice cuya fecha >= p.fecha
      let idx = fechas.findIndex(f => f >= p.fecha);
      if (idx < 0) return;
      const x = xScale.getPixelForValue(idx);
      if (x < chartArea.left || x > chartArea.right) return;

      ctx.save();
      // Línea vertical sutil
      ctx.strokeStyle = p.color + 'aa';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 4]);
      ctx.beginPath();
      ctx.moveTo(x, chartArea.top + 22);
      ctx.lineTo(x, chartArea.bottom);
      ctx.stroke();
      ctx.setLineDash([]);

      // Círculo con iniciales (arriba del chart)
      const cy = chartArea.top + 11;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(x, cy, 11, 0, 2 * Math.PI);
      ctx.fill();
      ctx.strokeStyle = 'rgba(15, 18, 28, 0.85)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = '#fff';
      ctx.font = '700 9px "IBM Plex Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(p.short, x, cy);

      ctx.restore();
    });
  }
};
Chart.register(presidentMarkersPlugin);

const WB_CPI_USA_API = 'https://api.worldbank.org/v2/country/US/indicator/FP.CPI.TOTL?format=json&date=1999:2030&per_page=100';
let tcrUsaRaw = [];

async function loadTcrUsa() {
  try {
    const [cclRes, inflRes, cpiRes] = await Promise.all([
      fetch(CCL_API, { cache: 'no-store' }),
      fetch(AD + '/finanzas/indices/inflacion', { cache: 'no-store' }),
      fetch(WB_CPI_USA_API, { cache: 'no-store' }),
    ]);
    if (!cclRes.ok || !inflRes.ok || !cpiRes.ok) throw new Error('source http error');

    const cclJson  = await cclRes.json();
    const inflJson = await inflRes.json();
    const cpiJson  = await cpiRes.json();

    // CCL diario (venta)
    const ccl = (cclJson || [])
      .filter(d => typeof d.venta === 'number' && d.fecha)
      .map(d => ({ fecha: String(d.fecha).slice(0, 10), valor: d.venta }))
      .sort((a, b) => a.fecha.localeCompare(b.fecha));

    // IPC AR mensual → acumulado
    const inflSorted = (inflJson || [])
      .filter(d => typeof d.valor === 'number' && d.fecha)
      .sort((a, b) => a.fecha.localeCompare(b.fecha));
    const cumIpcAr = {};
    let acc = 1;
    for (const d of inflSorted) {
      acc *= (1 + d.valor / 100);
      cumIpcAr[d.fecha.slice(0, 7)] = acc;
    }
    const mesesIpc = Object.keys(cumIpcAr).sort();

    // CPI USA anual (World Bank): { '2000': 100.0, '2001': 102.83, ... }
    const cpiUsaAnual = {};
    const wbItems = (Array.isArray(cpiJson) && cpiJson[1]) ? cpiJson[1] : [];
    wbItems.forEach(it => {
      if (it && it.value != null && it.date) cpiUsaAnual[it.date] = it.value;
    });
    const usaYears = Object.keys(cpiUsaAnual).map(Number).sort((a,b)=>a-b);
    if (!usaYears.length) throw new Error('no CPI USA data');
    const lastUsaYear = usaYears[usaYears.length - 1];
    const lastUsaVal = cpiUsaAnual[lastUsaYear];

    // Interpolar CPI USA para una fecha cualquiera (anual → mensual lineal)
    // Si el año no está, extrapolar al ~3% anual desde el último conocido.
    function getCpiUsa(fecha) {
      const y = parseInt(fecha.slice(0, 4), 10);
      const m = parseInt(fecha.slice(5, 7), 10);
      let v0 = cpiUsaAnual[y];
      let v1 = cpiUsaAnual[y + 1];
      if (v0 == null) v0 = lastUsaVal * Math.pow(1.03, y - lastUsaYear);
      if (v1 == null) v1 = v0 * 1.03;
      const t = (m - 1) / 12;
      return v0 + (v1 - v0) * t;
    }

    // Calcular TCR para cada punto, normalizar a base 100 = primer dato
    let baseTcr = null;
    const result = [];
    for (const c of ccl) {
      const mes = c.fecha.slice(0, 7);
      let ipcAr = cumIpcAr[mes];
      if (!ipcAr) {
        for (let i = mesesIpc.length - 1; i >= 0; i--) {
          if (mesesIpc[i] <= mes) { ipcAr = cumIpcAr[mesesIpc[i]]; break; }
        }
      }
      if (!ipcAr) continue;
      const cpiUsa = getCpiUsa(c.fecha);
      if (!cpiUsa) continue;
      const tcr = c.valor * cpiUsa / ipcAr;
      if (baseTcr === null) baseTcr = tcr;
      result.push({ fecha: c.fecha, valor: tcr / baseTcr * 100 });
    }
    tcrUsaRaw = result;
  } catch (e) { tcrUsaRaw = []; throw e; }
}

function renderTcrUsa(range) {
  const data = sliceByRange('tcrusa', tcrUsaRaw, 'fecha', range);
  if (!data.length) return;
  const labels = data.map(d => fmtDateShort(d.fecha));
  const values = data.map(d => d.valor);
  const fechas = data.map(d => d.fecha);  // pasamos las fechas raw al plugin
  const s = calcStats(data, d => d.valor);
  const last = data[data.length - 1];
  const prev = data.length > 1 ? data[data.length - 2] : null;
  const diff = prev ? ((last.valor - prev.valor) / prev.valor * 100) : null;

  setText('val-tcrusa', fmtNum(last.valor));
  setText('meta-tcrusa', `Último dato: ${fmtDate(last.fecha)} · CCL × CPI_USA / IPC_AR · base 100 = ${data[0].fecha.slice(0,7)}`);
  const badge = $('badge-tcrusa');
  badge.textContent = diff !== null ? `${diff >= 0 ? '+' : ''}${fmtNum(diff)}%` : '—';
  badge.className = `ind-badge ${badgeCls(diff, true)}`;

  setText('stat-tcrusa-max', fmtNum(s.max));
  setText('stat-tcrusa-max-fecha', fmtDateShort(s.maxItem?.fecha));
  setText('stat-tcrusa-min', fmtNum(s.min));
  setText('stat-tcrusa-min-fecha', fmtDateShort(s.minItem?.fecha));

  $('load-tcrusa').style.display = 'none';
  $('chart-tcrusa').style.display = 'block';

  // Render con plugin de presidentes
  const ctx = $('chart-tcrusa').getContext('2d');
  const existing = Chart.getChart('chart-tcrusa');
  if (existing) existing.destroy();

  const gradient = ctx.createLinearGradient(0, 0, 0, 280);
  gradient.addColorStop(0, '#fb923c33');
  gradient.addColorStop(1, '#fb923c00');

  new Chart(ctx, {
    type: 'line',
    data: {
      labels,
      datasets: [{
        data: values,
        borderColor: '#fb923c',
        borderWidth: 2,
        backgroundColor: gradient,
        fill: true,
        tension: 0.25,
        pointRadius: values.length > 60 ? 0 : 2,
        pointHoverRadius: 4,
        pointBackgroundColor: '#fb923c',
      }],
    },
    options: {
      ...CHART_OPTS_BASE,
      layout: { padding: { top: 32 } },  // espacio arriba para los círculos
      plugins: {
        ...CHART_OPTS_BASE.plugins,
        tooltip: {
          ...CHART_OPTS_BASE.plugins.tooltip,
          callbacks: {
            title: items => fmtDate(fechas[items[0].dataIndex]) || items[0].label,
            label: ctx => {
              const v = fmtNum(ctx.parsed.y);
              // detectar si la fecha cae bajo algún presidente
              const f = fechas[ctx.dataIndex];
              let pres = null;
              for (let i = PRESIDENTES_AR.length - 1; i >= 0; i--) {
                if (PRESIDENTES_AR[i].fecha <= f) { pres = PRESIDENTES_AR[i]; break; }
              }
              return ` ${v}` + (pres ? ` · ${pres.nombre}` : '');
            },
          },
        },
        presMarkers: {
          dates: PRESIDENTES_AR,
          fechasFull: fechas,
        },
      },
    },
  });
}

async function initTcrUsa() {
  try {
    await loadTcrUsa();
    renderTcrUsa(activeRange('rt-tcrusa'));
    attachCustomRange('tcrusa', [], renderTcrUsa);
  } catch (e) {
    setText('load-tcrusa', 'Temporalmente no disponible.');
  }
}


// ═══════════════════════════════════════════════════════════════════════════
// 2. DEUDA PÚBLICA — Stock total en USD, serie anual 1992-2018 + mensual 2019+
//    Datos cargados desde /deuda-publica/data.json (regenerados por
//    admin/deuda-publica/regenerar.py cuando sale un nuevo boletín de Finanzas).
// ═══════════════════════════════════════════════════════════════════════════
const DEUDAPUB_URL = '/deuda-publica/data.json';
let deudaPubData = []; // [{ fecha, valor, fuente, preliminar? }]

const PRESIDENTES_DEUDAPUB = [
  { key:'cm',  fecha:'1989-07-08', nombre:'Menem',         color:'#fde047' },
  { key:'fdr', fecha:'1999-12-10', nombre:'De la Rúa',     color:'#94a3b8' },
  { key:'ed',  fecha:'2002-01-02', nombre:'Duhalde',       color:'#a3e635' },
  { key:'nk',  fecha:'2003-05-25', nombre:'N. Kirchner',   color:'#60a5fa' },
  { key:'cfk', fecha:'2007-12-10', nombre:'CFK',           color:'#7dd3fc' },
  { key:'mm',  fecha:'2015-12-10', nombre:'Macri',         color:'#fbbf24' },
  { key:'af',  fecha:'2019-12-10', nombre:'A. Fernández',  color:'#1e40af' },
  { key:'jm',  fecha:'2023-12-10', nombre:'Milei',         color:'#a855f7' }
];
let _deudaPubPorPres = false;

function _dpubFmtUSD(v) {
  if (v >= 1_000_000) return 'US$ ' + (v/1_000_000).toFixed(2).replace('.',',') + ' bn';
  return 'US$ ' + Math.round(v).toLocaleString('es-AR') + ' M';
}
function _dpubFmtFecha(iso) {
  const p = iso.split('-').map(Number);
  const meses = ['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
  return meses[p[1]-1] + ' ' + p[0];
}
function _dpubPresidenteActual() {
  // El último presidente cuya fecha de inicio es <= hoy
  const hoy = new Date().toISOString().slice(0,10);
  let cur = null;
  for (const p of PRESIDENTES_DEUDAPUB) {
    if (p.fecha <= hoy) cur = p;
    else break;
  }
  return cur;
}
function _dpubPuntoCercano(fechaIso) {
  if (!deudaPubData.length) return null;
  const target = new Date(fechaIso + 'T12:00:00').getTime();
  let best = deudaPubData[0], bestDelta = Infinity;
  for (const d of deudaPubData) {
    const delta = Math.abs(new Date(d.fecha + 'T12:00:00').getTime() - target);
    if (delta < bestDelta) { bestDelta = delta; best = d; }
  }
  return best;
}

async function loadDeudaPub() {
  try {
    const r = await fetch(DEUDAPUB_URL, { cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json();
    deudaPubData = (j.datos || []).slice().sort((a,b) => a.fecha < b.fecha ? -1 : 1);
  } catch (e) { deudaPubData = []; throw e; }
}

function _dpubSlice(range) {
  if (!deudaPubData.length) return [];
  const last = deudaPubData[deudaPubData.length - 1];
  if (range === 'TODO') return deudaPubData.slice();
  if (range === 'CUSTOM') {
    const desde = $('dpub-desde').value;
    const hasta = $('dpub-hasta').value;
    if (!desde || !hasta) return deudaPubData.slice();
    return deudaPubData.filter(d => d.fecha >= desde && d.fecha <= hasta);
  }
  if (typeof range === 'string' && range.startsWith('PRES-')) {
    const k = range.slice(5);
    const idx = PRESIDENTES_DEUDAPUB.findIndex(p => p.key === k);
    if (idx < 0) return deudaPubData.slice();
    const desde = PRESIDENTES_DEUDAPUB[idx].fecha;
    const hasta = (idx + 1 < PRESIDENTES_DEUDAPUB.length) ? PRESIDENTES_DEUDAPUB[idx + 1].fecha : new Date().toISOString().slice(0,10);
    // Amplío 6 meses hacia atrás para que con datos anuales (pre-2019) capture el cierre del año previo a la inauguración
    const d = new Date(desde + 'T12:00:00'); d.setMonth(d.getMonth() - 6);
    const desdeAmp = d.toISOString().slice(0,10);
    return deudaPubData.filter(d => d.fecha >= desdeAmp && d.fecha <= hasta);
  }
  const m = /^(\d+)A$/.exec(range);
  if (m) {
    const n = parseInt(m[1], 10);
    const d = new Date(last.fecha + 'T12:00:00'); d.setFullYear(d.getFullYear() - n);
    const desde = d.toISOString().slice(0,10);
    return deudaPubData.filter(d => d.fecha >= desde);
  }
  return deudaPubData.slice();
}

function renderDeudaPub(range) {
  if (!deudaPubData.length) return;
  const slice = _dpubSlice(range);
  if (!slice.length) return;

  // Header (último valor)
  const last = deudaPubData[deudaPubData.length - 1];
  setText('val-deudapub', _dpubFmtUSD(last.valor));
  const prelim = last.preliminar ? ' · preliminar' : '';
  setText('meta-deudapub', `Último dato: ${_dpubFmtFecha(last.fecha)}${prelim}`);

  // Badge: var % vs mes anterior
  const prev = deudaPubData[deudaPubData.length - 2] || last;
  const dPrev = prev.valor ? ((last.valor - prev.valor) / prev.valor * 100) : 0;
  const badge = $('badge-deudapub');
  badge.textContent = (dPrev >= 0 ? '+' : '') + dPrev.toFixed(1).replace('.',',') + '%';
  badge.className = `ind-badge ${badgeCls(dPrev, false)}`;

  // Stat cards
  const dMes = last.valor - prev.valor;
  setText('stat-dpub-mes', `${dMes >= 0 ? '+' : ''}${Math.round(dMes).toLocaleString('es-AR')} M`);
  $('stat-dpub-mes').className = 'stat-val ' + (dMes > 0 ? 'pos' : dMes < 0 ? 'neg' : '');
  setText('stat-dpub-mes-sub', 'vs. ' + _dpubFmtFecha(prev.fecha));

  // 1 año atrás
  const ymd = last.fecha.split('-').map(Number);
  const fecha1y = `${ymd[0]-1}-${String(ymd[1]).padStart(2,'0')}-${String(ymd[2]).padStart(2,'0')}`;
  const hace1y = _dpubPuntoCercano(fecha1y);
  if (hace1y && hace1y.valor) {
    const d1y = last.valor - hace1y.valor;
    const d1yp = d1y / hace1y.valor * 100;
    setText('stat-dpub-1y', (d1yp >= 0 ? '+' : '') + d1yp.toFixed(1).replace('.',',') + '%');
    $('stat-dpub-1y').className = 'stat-val ' + (d1y > 0 ? 'pos' : d1y < 0 ? 'neg' : '');
    setText('stat-dpub-1y-sub', `${d1y >= 0 ? '+' : ''}${Math.round(d1y).toLocaleString('es-AR')} M`);
  }

  // Mandato actual
  const presActual = _dpubPresidenteActual();
  if (presActual) {
    const pIni = _dpubPuntoCercano(presActual.fecha);
    if (pIni && pIni.valor) {
      const dM = last.valor - pIni.valor;
      const dMp = dM / pIni.valor * 100;
      setText('stat-dpub-mandato', (dMp >= 0 ? '+' : '') + dMp.toFixed(1).replace('.',',') + '%');
      $('stat-dpub-mandato').className = 'stat-val ' + (dM > 0 ? 'pos' : dM < 0 ? 'neg' : '');
      setText('stat-dpub-mandato-sub', `${presActual.nombre} · ${dM >= 0 ? '+' : ''}${Math.round(dM).toLocaleString('es-AR')} M`);
    }
  }

  // Range stats banner
  _dpubRenderRangeStats(slice, range);

  // Chart
  $('load-deudapub').style.display = 'none';
  $('chart-deudapub').style.display = 'block';
  const labels = slice.map(d => _dpubFmtFecha(d.fecha));
  const ctx = $('chart-deudapub').getContext('2d');
  const existing = Chart.getChart('chart-deudapub');
  if (existing) existing.destroy();

  let datasets;
  if (!_deudaPubPorPres) {
    datasets = [{
      label: 'Deuda bruta',
      data: slice.map(d => d.valor),
      borderColor: '#ef4444',
      backgroundColor: 'rgba(239,68,68,0.10)',
      borderWidth: 2,
      pointRadius: slice.length > 60 ? 0 : 2,
      pointHoverRadius: 4,
      fill: true,
      tension: 0.15
    }];
  } else {
    datasets = PRESIDENTES_DEUDAPUB.map((p, i) => {
      const fin = (i + 1 < PRESIDENTES_DEUDAPUB.length) ? PRESIDENTES_DEUDAPUB[i + 1].fecha : '9999-12-31';
      return {
        label: p.nombre,
        data: slice.map(d => (d.fecha >= p.fecha && d.fecha < fin) ? d.valor : null),
        borderColor: p.color,
        backgroundColor: p.color + '33',
        borderWidth: 2.2,
        pointRadius: slice.length > 60 ? 0 : 2,
        pointHoverRadius: 4,
        fill: true,
        tension: 0.15,
        spanGaps: false
      };
    });
  }

  new Chart(ctx, {
    type: 'line',
    data: { labels, datasets },
    options: {
      responsive: true, maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: {
          display: _deudaPubPorPres,
          position: 'bottom',
          labels: { color: '#8b90a4', font: { family: 'IBM Plex Mono', size: 10 }, boxWidth: 10, boxHeight: 10, padding: 10 }
        },
        tooltip: {
          callbacks: {
            label: (c) => {
              if (c.parsed.y == null) return null;
              const punto = slice[c.dataIndex];
              const sufijo = punto && punto.preliminar ? ' (prelim)' : '';
              return c.dataset.label + ': US$ ' + Math.round(c.parsed.y).toLocaleString('es-AR') + ' M' + sufijo;
            }
          }
        }
      },
      scales: {
        x: { ticks: { color: '#545870', font: { family: 'IBM Plex Mono', size: 10 }, maxRotation: 0, autoSkip: true, maxTicksLimit: 10 }, grid: { color: '#1a1e28', drawTicks: false } },
        y: { ticks: { color: '#545870', font: { family: 'IBM Plex Mono', size: 10 }, callback: (v) => 'US$ ' + (v/1000).toFixed(0) + 'k M' }, grid: { color: '#1a1e28' }, beginAtZero: false }
      }
    }
  });
}

function _dpubRenderRangeStats(slice, range) {
  const el = $('range-stats-deudapub');
  if (!el || slice.length < 2) { if (el) el.style.display = 'none'; return; }
  const first = slice[0], last = slice[slice.length - 1];
  const dRange = last.valor - first.valor;
  const dRangePct = first.valor ? (dRange / first.valor * 100) : 0;
  const labelMap = {
    '1A':'Último año','2A':'Últimos 2 años','5A':'Últimos 5 años',
    '10A':'Últimos 10 años','20A':'Últimos 20 años',
    'TODO':'Histórico completo','CUSTOM':'Rango personalizado'
  };
  let label = labelMap[range] || 'Variación';
  let accent = '#ef4444';
  if (typeof range === 'string' && range.startsWith('PRES-')) {
    const p = PRESIDENTES_DEUDAPUB.find(x => x.key === range.slice(5));
    if (p) { label = `Mandato de ${p.nombre}`; accent = p.color; }
  }
  el.style.setProperty('--accent-color', accent);
  el.style.display = 'flex';
  const cls = dRange > 0 ? 'rs-pos' : dRange < 0 ? 'rs-neg' : 'rs-neu';
  const usdSign = dRange >= 0 ? '+' : '-';
  const pctFmt = (dRangePct >= 0 ? '+' : '') + dRangePct.toFixed(1).replace('.',',') + '%';
  el.innerHTML = `
    <span class="rs-label">${label}</span>
    <span class="rs-pct ${cls}">${pctFmt}</span>
    <span class="rs-amt">${usdSign}US$ ${Math.round(Math.abs(dRange)).toLocaleString('es-AR')} M</span>
    <span class="rs-period">${_dpubFmtFecha(first.fecha)} → ${_dpubFmtFecha(last.fecha)}</span>
  `;
}

function setupDeudaPubRangeTabs() {
  const presContainer = $('rt-deudapub-pres');
  if (presContainer && !presContainer.children.length) {
    PRESIDENTES_DEUDAPUB.forEach(p => {
      const btn = document.createElement('button');
      btn.className = 'range-tab pres-tab';
      btn.dataset.r = 'PRES-' + p.key;
      btn.textContent = p.nombre;
      btn.title = `Filtrar al período de ${p.nombre}`;
      btn.style.setProperty('--pres-color', p.color);
      presContainer.appendChild(btn);
    });
  }
  setupRangeTabs('rt-deudapub', r => {
    $('dpub-date-inputs').style.display = (r === 'CUSTOM') ? 'flex' : 'none';
    if (r !== 'CUSTOM') renderDeudaPub(r);
    else if ($('dpub-desde').value && $('dpub-hasta').value) renderDeudaPub('CUSTOM');
  });
  // Defaults custom
  if (deudaPubData.length) {
    const last = deudaPubData[deudaPubData.length - 1];
    const first = deudaPubData[0];
    $('dpub-desde').min = first.fecha; $('dpub-desde').max = last.fecha;
    $('dpub-hasta').min = first.fecha; $('dpub-hasta').max = last.fecha;
    const d = new Date(last.fecha + 'T12:00:00'); d.setFullYear(d.getFullYear() - 1);
    $('dpub-desde').value = d.toISOString().slice(0,10);
    $('dpub-hasta').value = last.fecha;
  }
  $('dpub-desde').addEventListener('change', () => { if (activeRange('rt-deudapub') === 'CUSTOM') renderDeudaPub('CUSTOM'); });
  $('dpub-hasta').addEventListener('change', () => { if (activeRange('rt-deudapub') === 'CUSTOM') renderDeudaPub('CUSTOM'); });
  // Toggle Presidentes
  const btnPres = $('btn-dpub-presidentes');
  if (btnPres) {
    btnPres.addEventListener('click', () => {
      _deudaPubPorPres = !_deudaPubPorPres;
      btnPres.classList.toggle('active', _deudaPubPorPres);
      renderDeudaPub(activeRange('rt-deudapub'));
    });
  }
}

async function initDeudaPub() {
  try {
    await loadDeudaPub();
    setupDeudaPubRangeTabs();
    renderDeudaPub(activeRange('rt-deudapub'));
  } catch (e) {
    setText('load-deudapub', 'No se pudieron cargar los datos: ' + e.message);
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// 12. PATENTAMIENTOS 0KM — Autos desde 2000, Motos desde 2007 (DNRPA)
//     Datos cargados desde /patentamientos/data.json (regenerado mensualmente
//     desde los CSV oficiales de datos.jus.gob.ar).
// ═══════════════════════════════════════════════════════════════════════════
const PATENT_URL = '/patentamientos/data.json';
let patentRaw = null;            // { autos: {YYYY-MM: n}, motos: {...} }
let _patentTipo = 'autos';       // tipo activo
let _patentVista = 'mensual';    // 'mensual' o 'anual'
let _patentPorPres = false;

const PRESIDENTES_PATENT = [
  { key:'fdr', fecha:'1999-12-10', nombre:'De la Rúa',     color:'#94a3b8' },
  { key:'ed',  fecha:'2002-01-02', nombre:'Duhalde',       color:'#a3e635' },
  { key:'nk',  fecha:'2003-05-25', nombre:'N. Kirchner',   color:'#60a5fa' },
  { key:'cfk', fecha:'2007-12-10', nombre:'CFK',           color:'#7dd3fc' },
  { key:'mm',  fecha:'2015-12-10', nombre:'Macri',         color:'#fbbf24' },
  { key:'af',  fecha:'2019-12-10', nombre:'A. Fernández',  color:'#1e40af' },
  { key:'jm',  fecha:'2023-12-10', nombre:'Milei',         color:'#a855f7' }
];

function _patentFmtFecha(ym) {
  const [y, m] = ym.split('-').map(Number);
  const meses = ['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
  return meses[m-1] + ' ' + y;
}
function _patentFmtUnidades(v) {
  if (v === null || v === undefined || isNaN(v)) return '—';
  return Math.round(v).toLocaleString('es-AR');
}
function _patentSerie() {
  if (!patentRaw) return [];
  const obj = patentRaw[_patentTipo] || {};
  return Object.entries(obj)
    .map(([ym, v]) => ({ fecha: ym + '-01', ym, valor: Number(v) }))
    .sort((a, b) => a.ym < b.ym ? -1 : 1);
}

// Agrega los meses de cada año en una serie anual.
// Recibe una serie mensual (o un slice de ella) y devuelve [{año, fecha, valor, parcial, meses}].
// `parcial: true` cuando ese año no tiene los 12 meses cargados en la serie completa.
function _patentAgrupaAnual(monthlyArr) {
  if (!monthlyArr || !monthlyArr.length) return [];
  const fullObj = (patentRaw && patentRaw[_patentTipo]) || {};
  const acc = {};
  for (const d of monthlyArr) {
    const año = d.ym.slice(0, 4);
    if (!acc[año]) acc[año] = { año, valor: 0, meses: 0 };
    acc[año].valor += d.valor;
    acc[año].meses += 1;
  }
  // Detectar parcialidad mirando la serie original completa, no el slice
  const conteoCompleto = {};
  for (const k of Object.keys(fullObj)) {
    const año = k.slice(0, 4);
    conteoCompleto[año] = (conteoCompleto[año] || 0) + 1;
  }
  return Object.values(acc)
    .map(o => ({
      año: o.año,
      ym: o.año,                    // para compatibilidad con renderers existentes
      fecha: o.año + '-01-01',      // pivot al 1° de enero del año
      valor: o.valor,
      meses: o.meses,
      parcial: (conteoCompleto[o.año] || 0) < 12
    }))
    .sort((a, b) => a.año < b.año ? -1 : 1);
}

async function loadPatent() {
  const r = await fetch(PATENT_URL, { cache: 'no-store' });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  patentRaw = await r.json();
}

function _patentSlice(range) {
  const data = _patentSerie();
  if (!data.length) return [];
  const last = data[data.length - 1];
  if (range === 'TODO') return data.slice();
  if (range === 'CUSTOM') {
    const desde = $('patent-desde').value;
    const hasta = $('patent-hasta').value;
    if (!desde || !hasta) return data.slice();
    return data.filter(d => d.fecha >= desde && d.fecha <= hasta);
  }
  if (typeof range === 'string' && range.startsWith('PRES-')) {
    const k = range.slice(5);
    const idx = PRESIDENTES_PATENT.findIndex(p => p.key === k);
    if (idx < 0) return data.slice();
    const desde = PRESIDENTES_PATENT[idx].fecha;
    const hasta = (idx + 1 < PRESIDENTES_PATENT.length) ? PRESIDENTES_PATENT[idx + 1].fecha : new Date().toISOString().slice(0,10);
    return data.filter(d => d.fecha >= desde && d.fecha <= hasta);
  }
  const mMonths = /^(\d+)M$/.exec(range);
  const mYears = /^(\d+)A$/.exec(range);
  const cut = new Date(last.fecha + 'T12:00:00');
  if (mMonths) cut.setMonth(cut.getMonth() - parseInt(mMonths[1], 10));
  else if (mYears) cut.setFullYear(cut.getFullYear() - parseInt(mYears[1], 10));
  else return data.slice();
  const desde = cut.toISOString().slice(0, 10);
  return data.filter(d => d.fecha >= desde);
}

function _patentRenderRangeStats(slice, range) {
  const el = $('range-stats-patent');
  if (!el || slice.length < 2) { if (el) el.style.display = 'none'; return; }
  const first = slice[0], last = slice[slice.length - 1];
  const total = slice.reduce((acc, d) => acc + d.valor, 0);
  const dRange = last.valor - first.valor;
  const dRangePct = first.valor ? (dRange / first.valor * 100) : 0;
  const labelMap = {
    '6M':'Últimos 6 meses','1A':'Último año','2A':'Últimos 2 años',
    '5A':'Últimos 5 años','10A':'Últimos 10 años',
    'TODO':'Histórico completo','CUSTOM':'Rango personalizado'
  };
  let label = labelMap[range] || 'Variación';
  let accent = '#fb923c';
  if (typeof range === 'string' && range.startsWith('PRES-')) {
    const p = PRESIDENTES_PATENT.find(x => x.key === range.slice(5));
    if (p) { label = `Mandato de ${p.nombre}`; accent = p.color; }
  }
  el.style.setProperty('--accent-color', accent);
  el.style.display = 'flex';
  const cls = dRange > 0 ? 'rs-pos' : dRange < 0 ? 'rs-neg' : 'rs-neu';
  const pctFmt = (dRangePct >= 0 ? '+' : '') + dRangePct.toFixed(1).replace('.',',') + '%';
  el.innerHTML = `
    <span class="rs-label">${label}</span>
    <span class="rs-pct ${cls}">${pctFmt}</span>
    <span class="rs-amt">Total: ${_patentFmtUnidades(total)} unid.</span>
    <span class="rs-period">${_patentFmtFecha(first.ym)} → ${_patentFmtFecha(last.ym)}</span>
  `;
}

function renderPatent(range) {
  const data = _patentSerie();
  if (!data.length) return;
  const slice = _patentSlice(range);
  if (!slice.length) return;

  const last = data[data.length - 1];
  const tipoLabel = _patentTipo === 'autos' ? 'autos' : 'motos';
  setText('val-patent', _patentFmtUnidades(last.valor));
  setText('meta-patent', `${tipoLabel.charAt(0).toUpperCase()+tipoLabel.slice(1)} 0KM · ${_patentFmtFecha(last.ym)}`);

  const prev = data[data.length - 2] || last;
  const dPrev = prev.valor ? ((last.valor - prev.valor) / prev.valor * 100) : 0;
  const badge = $('badge-patent');
  badge.textContent = (dPrev >= 0 ? '+' : '') + dPrev.toFixed(1).replace('.',',') + '%';
  badge.className = `ind-badge ${badgeCls(dPrev, false)}`;

  const dMes = last.valor - prev.valor;
  setText('stat-patent-mes', (dMes >= 0 ? '+' : '') + _patentFmtUnidades(dMes));
  $('stat-patent-mes').className = 'stat-val ' + (dMes > 0 ? 'pos' : dMes < 0 ? 'neg' : '');
  setText('stat-patent-mes-sub', 'vs. ' + _patentFmtFecha(prev.ym));

  const lastYm = last.ym.split('-').map(Number);
  const ym1y = `${lastYm[0]-1}-${String(lastYm[1]).padStart(2,'0')}`;
  const hace1y = data.find(d => d.ym === ym1y);
  if (hace1y && hace1y.valor) {
    const d1y = (last.valor - hace1y.valor) / hace1y.valor * 100;
    setText('stat-patent-1y', (d1y >= 0 ? '+' : '') + d1y.toFixed(1).replace('.',',') + '%');
    $('stat-patent-1y').className = 'stat-val ' + (d1y > 0 ? 'pos' : d1y < 0 ? 'neg' : '');
    setText('stat-patent-1y-sub', `vs. ${_patentFmtFecha(ym1y)}`);
  } else {
    setText('stat-patent-1y', '—');
    setText('stat-patent-1y-sub', 'sin dato a 12m');
  }

  const last12 = data.slice(-12);
  const acum12 = last12.reduce((acc, d) => acc + d.valor, 0);
  setText('stat-patent-12m', _patentFmtUnidades(acum12));
  setText('stat-patent-12m-sub', `${_patentFmtFecha(last12[0].ym)} → ${_patentFmtFecha(last.ym)}`);

  _patentRenderRangeStats(slice, range);

  $('load-patent').style.display = 'none';
  $('chart-patent').style.display = 'block';
  const ctx = $('chart-patent').getContext('2d');
  const existing = Chart.getChart('chart-patent');
  if (existing) existing.destroy();

  const baseColor = _patentTipo === 'autos' ? '#fb923c' : '#a78bfa';
  const esAnual = _patentVista === 'anual';

  // Datos a graficar: mensual = slice tal cual; anual = aggregación
  const plotData = esAnual ? _patentAgrupaAnual(slice) : slice;
  const labels = plotData.map(d => esAnual ? d.año + (d.parcial ? ' (parcial)' : '') : _patentFmtFecha(d.ym));

  let datasets;
  if (!_patentPorPres) {
    if (esAnual) {
      // Bar chart: barras parciales con opacidad reducida y borde dasheado
      datasets = [{
        label: tipoLabel.charAt(0).toUpperCase() + tipoLabel.slice(1) + ' 0KM',
        data: plotData.map(d => d.valor),
        backgroundColor: plotData.map(d => d.parcial ? baseColor + '55' : baseColor + 'cc'),
        borderColor: plotData.map(d => d.parcial ? baseColor + '88' : baseColor),
        borderWidth: plotData.map(d => d.parcial ? 1.5 : 1),
        borderDash: plotData.map(d => d.parcial ? [4, 3] : [])
      }];
    } else {
      datasets = [{
        label: tipoLabel.charAt(0).toUpperCase() + tipoLabel.slice(1) + ' 0KM',
        data: plotData.map(d => d.valor),
        borderColor: baseColor,
        backgroundColor: baseColor + '20',
        borderWidth: 2,
        pointRadius: plotData.length > 60 ? 0 : 2,
        pointHoverRadius: 4,
        fill: true,
        tension: 0.15
      }];
    }
  } else {
    datasets = PRESIDENTES_PATENT.map((p, i) => {
      const fin = (i + 1 < PRESIDENTES_PATENT.length) ? PRESIDENTES_PATENT[i + 1].fecha : '9999-12-31';
      const baseDS = {
        label: p.nombre,
        data: plotData.map(d => (d.fecha >= p.fecha && d.fecha < fin) ? d.valor : null),
        borderColor: p.color,
        backgroundColor: p.color + '33',
        borderWidth: 2.2
      };
      if (esAnual) return baseDS;
      return {
        ...baseDS,
        pointRadius: plotData.length > 60 ? 0 : 2,
        pointHoverRadius: 4,
        fill: true,
        tension: 0.15,
        spanGaps: false
      };
    });
  }

  new Chart(ctx, {
    type: esAnual ? 'bar' : 'line',
    data: { labels, datasets },
    options: {
      responsive: true, maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: {
          display: _patentPorPres,
          position: 'bottom',
          labels: { color: '#8b90a4', font: { family: 'IBM Plex Mono', size: 10 }, boxWidth: 10, boxHeight: 10, padding: 10 }
        },
        tooltip: {
          callbacks: {
            label: (c) => {
              if (c.parsed.y == null) return null;
              const punto = plotData[c.dataIndex];
              const sufijo = (esAnual && punto && punto.parcial) ? ` (parcial · ${punto.meses}m)` : '';
              return c.dataset.label + ': ' + _patentFmtUnidades(c.parsed.y) + ' unid.' + sufijo;
            }
          }
        }
      },
      scales: {
        x: { ticks: { color: '#545870', font: { family: 'IBM Plex Mono', size: 10 }, maxRotation: 0, autoSkip: true, maxTicksLimit: 10 }, grid: { color: '#1a1e28', drawTicks: false } },
        y: { ticks: { color: '#545870', font: { family: 'IBM Plex Mono', size: 10 }, callback: (v) => v >= 1000 ? (v/1000).toFixed(0) + 'k' : v }, grid: { color: '#1a1e28' }, stacked: false, beginAtZero: true }
      }
    }
  });
}

function setupPatentTabs() {
  // Toggle Autos/Motos
  document.querySelectorAll('#rt-patent-tipo .range-tab[data-tipo]').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#rt-patent-tipo .range-tab[data-tipo]').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      _patentTipo = btn.dataset.tipo;
      const r = activeRange('rt-patent');
      const data = _patentSerie();
      if (typeof r === 'string' && r.startsWith('PRES-') && data.length) {
        const slice = _patentSlice(r);
        if (!slice.length) {
          document.querySelectorAll('#rt-patent .range-tab[data-r]').forEach(b => b.classList.remove('active'));
          $('rt-patent').querySelector('[data-r="1A"]')?.classList.add('active');
        }
      }
      if (data.length) {
        const first = data[0], lastP = data[data.length - 1];
        $('patent-desde').min = first.fecha; $('patent-desde').max = lastP.fecha;
        $('patent-hasta').min = first.fecha; $('patent-hasta').max = lastP.fecha;
      }
      renderPatent(activeRange('rt-patent'));
    });
  });

  // Toggle Mensual/Anual
  document.querySelectorAll('#rt-patent-tipo .range-tab[data-vista]').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#rt-patent-tipo .range-tab[data-vista]').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      _patentVista = btn.dataset.vista;
      renderPatent(activeRange('rt-patent'));
    });
  });

  const presContainer = $('rt-patent-pres');
  if (presContainer && !presContainer.children.length) {
    PRESIDENTES_PATENT.forEach(p => {
      const btn = document.createElement('button');
      btn.className = 'range-tab pres-tab';
      btn.dataset.r = 'PRES-' + p.key;
      btn.textContent = p.nombre;
      btn.title = `Filtrar al período de ${p.nombre}`;
      btn.style.setProperty('--pres-color', p.color);
      presContainer.appendChild(btn);
    });
  }

  setupRangeTabs('rt-patent', r => {
    $('patent-date-inputs').style.display = (r === 'CUSTOM') ? 'flex' : 'none';
    if (r !== 'CUSTOM') renderPatent(r);
    else if ($('patent-desde').value && $('patent-hasta').value) renderPatent('CUSTOM');
  });

  const data = _patentSerie();
  if (data.length) {
    const last = data[data.length - 1];
    const first = data[0];
    $('patent-desde').min = first.fecha; $('patent-desde').max = last.fecha;
    $('patent-hasta').min = first.fecha; $('patent-hasta').max = last.fecha;
    const d = new Date(last.fecha + 'T12:00:00'); d.setFullYear(d.getFullYear() - 1);
    $('patent-desde').value = d.toISOString().slice(0, 10);
    $('patent-hasta').value = last.fecha;
  }
  $('patent-desde').addEventListener('change', () => { if (activeRange('rt-patent') === 'CUSTOM') renderPatent('CUSTOM'); });
  $('patent-hasta').addEventListener('change', () => { if (activeRange('rt-patent') === 'CUSTOM') renderPatent('CUSTOM'); });

  const btnPres = $('btn-patent-presidentes');
  if (btnPres) {
    btnPres.addEventListener('click', () => {
      _patentPorPres = !_patentPorPres;
      btnPres.classList.toggle('active', _patentPorPres);
      renderPatent(activeRange('rt-patent'));
    });
  }
}

async function initPatentamientos() {
  try {
    await loadPatent();
    setupPatentTabs();
    renderPatent(activeRange('rt-patent'));
  } catch (e) {
    setText('load-patent', 'No se pudieron cargar los datos: ' + e.message);
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// 13. PRODUCCIÓN YPF — Petróleo Crudo, mensual desde 1999 (Sec. Energía)
//     Fuente: apis.datos.gob.ar series → 365.3_PRODUCCION_SA__35
//     Unidad nativa m³; mostramos kbpd como métrica primaria.
// ═══════════════════════════════════════════════════════════════════════════
const YPF_API = 'https://apis.datos.gob.ar/series/api/series/?ids=365.3_PRODUCCION_SA__35&format=json&limit=5000';
const M3_TO_BBL = 6.2898;
let ypfData = [];
let _ypfVista = 'mensual';
let _ypfPorPres = false;

function _ypfAgrupaAnual(monthlyArr) {
  if (!monthlyArr || !monthlyArr.length) return [];
  const acc = {};
  for (const d of monthlyArr) {
    const año = d.ym.slice(0, 4);
    if (!acc[año]) acc[año] = { año, m3: 0, dias: 0, meses: 0 };
    acc[año].m3 += d.m3;
    acc[año].dias += _ypfDiasMes(d.ym);
    acc[año].meses += 1;
  }
  const conteoCompleto = {};
  for (const d of ypfData) {
    const año = d.ym.slice(0, 4);
    conteoCompleto[año] = (conteoCompleto[año] || 0) + 1;
  }
  return Object.values(acc)
    .map(o => ({
      año: o.año, ym: o.año, fecha: o.año + '-01-01',
      m3: o.m3, dias: o.dias, meses: o.meses,
      kbpd: (o.m3 * M3_TO_BBL) / o.dias / 1000,
      parcial: (conteoCompleto[o.año] || 0) < 12
    }))
    .sort((a, b) => a.año < b.año ? -1 : 1);
}

const PRESIDENTES_YPF = [
  { key:'fdr', fecha:'1999-12-10', nombre:'De la Rúa',     color:'#94a3b8' },
  { key:'ed',  fecha:'2002-01-02', nombre:'Duhalde',       color:'#a3e635' },
  { key:'nk',  fecha:'2003-05-25', nombre:'N. Kirchner',   color:'#60a5fa' },
  { key:'cfk', fecha:'2007-12-10', nombre:'CFK',           color:'#7dd3fc' },
  { key:'mm',  fecha:'2015-12-10', nombre:'Macri',         color:'#fbbf24' },
  { key:'af',  fecha:'2019-12-10', nombre:'A. Fernández',  color:'#1e40af' },
  { key:'jm',  fecha:'2023-12-10', nombre:'Milei',         color:'#a855f7' }
];

function _ypfDiasMes(ym) {
  const [y, m] = ym.split('-').map(Number);
  return new Date(y, m, 0).getDate();
}
function _ypfFmtFecha(ym) {
  const [y, m] = ym.split('-').map(Number);
  const meses = ['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
  return meses[m-1] + ' ' + y;
}
function _ypfFmtKbpd(v) {
  if (v === null || v === undefined || isNaN(v)) return '—';
  return v.toLocaleString('es-AR', { maximumFractionDigits: 1, minimumFractionDigits: 1 }) + ' kbpd';
}
function _ypfFmtM3(v) {
  if (v === null || v === undefined || isNaN(v)) return '—';
  if (v >= 1_000_000) return (v / 1_000_000).toLocaleString('es-AR', { maximumFractionDigits: 2 }) + ' Mm³';
  return Math.round(v).toLocaleString('es-AR') + ' m³';
}

async function loadYpf() {
  const r = await fetch(YPF_API, { cache: 'no-store' });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const j = await r.json();
  const arr = (j.data || [])
    .filter(row => row && row.length >= 2 && row[1] !== null)
    .map(row => {
      const fecha = row[0];
      const ym = fecha.slice(0, 7);
      const m3 = Number(row[1]);
      const dias = _ypfDiasMes(ym);
      const kbpd = (m3 * M3_TO_BBL) / dias / 1000;
      return { fecha, ym, m3, kbpd };
    })
    .sort((a, b) => a.fecha < b.fecha ? -1 : 1);
  ypfData = arr;
}

function _ypfSlice(range) {
  if (!ypfData.length) return [];
  const last = ypfData[ypfData.length - 1];
  if (range === 'TODO') return ypfData.slice();
  if (range === 'CUSTOM') {
    const desde = $('ypf-desde').value;
    const hasta = $('ypf-hasta').value;
    if (!desde || !hasta) return ypfData.slice();
    return ypfData.filter(d => d.fecha >= desde && d.fecha <= hasta);
  }
  if (typeof range === 'string' && range.startsWith('PRES-')) {
    const k = range.slice(5);
    const idx = PRESIDENTES_YPF.findIndex(p => p.key === k);
    if (idx < 0) return ypfData.slice();
    const desde = PRESIDENTES_YPF[idx].fecha;
    const hasta = (idx + 1 < PRESIDENTES_YPF.length) ? PRESIDENTES_YPF[idx + 1].fecha : new Date().toISOString().slice(0,10);
    return ypfData.filter(d => d.fecha >= desde && d.fecha <= hasta);
  }
  const mMonths = /^(\d+)M$/.exec(range);
  const mYears = /^(\d+)A$/.exec(range);
  const cut = new Date(last.fecha + 'T12:00:00');
  if (mMonths) cut.setMonth(cut.getMonth() - parseInt(mMonths[1], 10));
  else if (mYears) cut.setFullYear(cut.getFullYear() - parseInt(mYears[1], 10));
  else return ypfData.slice();
  const desde = cut.toISOString().slice(0, 10);
  return ypfData.filter(d => d.fecha >= desde);
}

function _ypfRenderRangeStats(slice, range) {
  const el = $('range-stats-ypf');
  if (!el || slice.length < 2) { if (el) el.style.display = 'none'; return; }
  const first = slice[0], last = slice[slice.length - 1];
  const dRange = last.kbpd - first.kbpd;
  const dRangePct = first.kbpd ? (dRange / first.kbpd * 100) : 0;
  const labelMap = {
    '6M':'Últimos 6 meses','1A':'Último año','2A':'Últimos 2 años',
    '5A':'Últimos 5 años','10A':'Últimos 10 años',
    'TODO':'Histórico completo','CUSTOM':'Rango personalizado'
  };
  let label = labelMap[range] || 'Variación';
  let accent = '#fbbf24';
  if (typeof range === 'string' && range.startsWith('PRES-')) {
    const p = PRESIDENTES_YPF.find(x => x.key === range.slice(5));
    if (p) { label = `Mandato de ${p.nombre}`; accent = p.color; }
  }
  el.style.setProperty('--accent-color', accent);
  el.style.display = 'flex';
  const cls = dRange > 0 ? 'rs-pos' : dRange < 0 ? 'rs-neg' : 'rs-neu';
  const pctFmt = (dRangePct >= 0 ? '+' : '') + dRangePct.toFixed(1).replace('.',',') + '%';
  const sign = dRange >= 0 ? '+' : '';
  el.innerHTML = `
    <span class="rs-label">${label}</span>
    <span class="rs-pct ${cls}">${pctFmt}</span>
    <span class="rs-amt">${sign}${dRange.toFixed(1).replace('.',',')} kbpd</span>
    <span class="rs-period">${_ypfFmtFecha(first.ym)} → ${_ypfFmtFecha(last.ym)}</span>
  `;
}

function renderYpf(range) {
  if (!ypfData.length) return;
  const slice = _ypfSlice(range);
  if (!slice.length) return;

  const last = ypfData[ypfData.length - 1];
  setText('val-ypf', _ypfFmtKbpd(last.kbpd));
  setText('meta-ypf', `Petróleo crudo · ${_ypfFmtFecha(last.ym)} · YPF S.A.`);

  const prev = ypfData[ypfData.length - 2] || last;
  const dPrev = prev.kbpd ? ((last.kbpd - prev.kbpd) / prev.kbpd * 100) : 0;
  const badge = $('badge-ypf');
  badge.textContent = (dPrev >= 0 ? '+' : '') + dPrev.toFixed(1).replace('.',',') + '%';
  badge.className = `ind-badge ${badgeCls(dPrev, false)}`;

  setText('stat-ypf-m3', _ypfFmtM3(last.m3));
  setText('stat-ypf-m3-sub', 'unidad nativa');

  const lastYm = last.ym.split('-').map(Number);
  const ym1y = `${lastYm[0]-1}-${String(lastYm[1]).padStart(2,'0')}`;
  const hace1y = ypfData.find(d => d.ym === ym1y);
  if (hace1y && hace1y.kbpd) {
    const d1y = (last.kbpd - hace1y.kbpd) / hace1y.kbpd * 100;
    setText('stat-ypf-1y', (d1y >= 0 ? '+' : '') + d1y.toFixed(1).replace('.',',') + '%');
    $('stat-ypf-1y').className = 'stat-val ' + (d1y > 0 ? 'pos' : d1y < 0 ? 'neg' : '');
    setText('stat-ypf-1y-sub', `vs. ${_ypfFmtFecha(ym1y)}`);
  } else {
    setText('stat-ypf-1y', '—');
  }

  const max = ypfData.reduce((a, b) => b.kbpd > a.kbpd ? b : a, ypfData[0]);
  setText('stat-ypf-max', _ypfFmtKbpd(max.kbpd));
  setText('stat-ypf-max-fecha', _ypfFmtFecha(max.ym));

  _ypfRenderRangeStats(slice, range);

  $('load-ypf').style.display = 'none';
  $('chart-ypf').style.display = 'block';
  const ctx = $('chart-ypf').getContext('2d');
  const existing = Chart.getChart('chart-ypf');
  if (existing) existing.destroy();

  const esAnual = _ypfVista === 'anual';
  const plotData = esAnual ? _ypfAgrupaAnual(slice) : slice;
  const labels = plotData.map(d => esAnual ? d.año + (d.parcial ? ' (parcial)' : '') : _ypfFmtFecha(d.ym));
  const baseColor = '#fbbf24';

  let datasets;
  if (!_ypfPorPres) {
    if (esAnual) {
      datasets = [{
        label: 'YPF kbpd (prom. año)',
        data: plotData.map(d => d.kbpd),
        backgroundColor: plotData.map(d => d.parcial ? baseColor + '55' : baseColor + 'cc'),
        borderColor: plotData.map(d => d.parcial ? baseColor + '88' : baseColor),
        borderWidth: plotData.map(d => d.parcial ? 1.5 : 1),
        borderDash: plotData.map(d => d.parcial ? [4, 3] : [])
      }];
    } else {
      datasets = [{
        label: 'YPF kbpd',
        data: plotData.map(d => d.kbpd),
        borderColor: baseColor,
        backgroundColor: 'rgba(251,191,36,0.10)',
        borderWidth: 2,
        pointRadius: plotData.length > 60 ? 0 : 2,
        pointHoverRadius: 4,
        fill: true,
        tension: 0.15
      }];
    }
  } else {
    datasets = PRESIDENTES_YPF.map((p, i) => {
      const fin = (i + 1 < PRESIDENTES_YPF.length) ? PRESIDENTES_YPF[i + 1].fecha : '9999-12-31';
      const baseDS = {
        label: p.nombre,
        data: plotData.map(d => (d.fecha >= p.fecha && d.fecha < fin) ? d.kbpd : null),
        borderColor: p.color,
        backgroundColor: p.color + '33',
        borderWidth: 2.2
      };
      if (esAnual) return baseDS;
      return {
        ...baseDS,
        pointRadius: plotData.length > 60 ? 0 : 2,
        pointHoverRadius: 4,
        fill: true,
        tension: 0.15,
        spanGaps: false
      };
    });
  }

  new Chart(ctx, {
    type: esAnual ? 'bar' : 'line',
    data: { labels, datasets },
    options: {
      responsive: true, maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: {
          display: _ypfPorPres,
          position: 'bottom',
          labels: { color: '#8b90a4', font: { family: 'IBM Plex Mono', size: 10 }, boxWidth: 10, boxHeight: 10, padding: 10 }
        },
        tooltip: {
          callbacks: {
            label: (c) => {
              if (c.parsed.y == null) return null;
              const punto = plotData[c.dataIndex];
              const m3 = punto ? _ypfFmtM3(punto.m3) : '';
              const sufijo = (esAnual && punto && punto.parcial) ? ` (parcial · ${punto.meses}m)` : '';
              return `${c.dataset.label}: ${c.parsed.y.toFixed(1).replace('.',',')} kbpd${m3 ? ' (' + m3 + ')' : ''}${sufijo}`;
            }
          }
        }
      },
      scales: {
        x: { ticks: { color: '#545870', font: { family: 'IBM Plex Mono', size: 10 }, maxRotation: 0, autoSkip: true, maxTicksLimit: 10 }, grid: { color: '#1a1e28', drawTicks: false } },
        y: { ticks: { color: '#545870', font: { family: 'IBM Plex Mono', size: 10 }, callback: (v) => v.toFixed(0) + ' kbpd' }, grid: { color: '#1a1e28' }, beginAtZero: esAnual }
      }
    }
  });
}

function setupYpfTabs() {
  // Toggle Mensual/Anual
  document.querySelectorAll('#rt-ypf-vista .range-tab[data-vista]').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#rt-ypf-vista .range-tab[data-vista]').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      _ypfVista = btn.dataset.vista;
      renderYpf(activeRange('rt-ypf'));
    });
  });

  const presContainer = $('rt-ypf-pres');
  if (presContainer && !presContainer.children.length) {
    PRESIDENTES_YPF.forEach(p => {
      const btn = document.createElement('button');
      btn.className = 'range-tab pres-tab';
      btn.dataset.r = 'PRES-' + p.key;
      btn.textContent = p.nombre;
      btn.title = `Filtrar al período de ${p.nombre}`;
      btn.style.setProperty('--pres-color', p.color);
      presContainer.appendChild(btn);
    });
  }
  setupRangeTabs('rt-ypf', r => {
    $('ypf-date-inputs').style.display = (r === 'CUSTOM') ? 'flex' : 'none';
    if (r !== 'CUSTOM') renderYpf(r);
    else if ($('ypf-desde').value && $('ypf-hasta').value) renderYpf('CUSTOM');
  });
  if (ypfData.length) {
    const last = ypfData[ypfData.length - 1];
    const first = ypfData[0];
    $('ypf-desde').min = first.fecha; $('ypf-desde').max = last.fecha;
    $('ypf-hasta').min = first.fecha; $('ypf-hasta').max = last.fecha;
    const d = new Date(last.fecha + 'T12:00:00'); d.setFullYear(d.getFullYear() - 1);
    $('ypf-desde').value = d.toISOString().slice(0, 10);
    $('ypf-hasta').value = last.fecha;
  }
  $('ypf-desde').addEventListener('change', () => { if (activeRange('rt-ypf') === 'CUSTOM') renderYpf('CUSTOM'); });
  $('ypf-hasta').addEventListener('change', () => { if (activeRange('rt-ypf') === 'CUSTOM') renderYpf('CUSTOM'); });
  const btnPres = $('btn-ypf-presidentes');
  if (btnPres) {
    btnPres.addEventListener('click', () => {
      _ypfPorPres = !_ypfPorPres;
      btnPres.classList.toggle('active', _ypfPorPres);
      renderYpf(activeRange('rt-ypf'));
    });
  }
}

async function initYpf() {
  try {
    await loadYpf();
    setupYpfTabs();
    renderYpf(activeRange('rt-ypf'));
  } catch (e) {
    setText('load-ypf', 'No se pudieron cargar los datos: ' + e.message);
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// 14. NATALIDAD — DEIS (1914-2024) + World Bank (1960-2024)
//     Toggle entre: Nacimientos absolutos / Tasa por 1000 hab / TGF (hijos por mujer)
// ═══════════════════════════════════════════════════════════════════════════
const NAT_URL = '/natalidad/data.json';
const NAT_WB_TASA = 'https://api.worldbank.org/v2/country/AR/indicator/SP.DYN.CBRT.IN?format=json&date=1960:2025&per_page=200';
const NAT_WB_TGF  = 'https://api.worldbank.org/v2/country/AR/indicator/SP.DYN.TFRT.IN?format=json&date=1960:2025&per_page=200';
let natRaw = { nacimientos: {}, tasa: {}, tgf: {} };
let _natIndicador = 'nacimientos';
let _natPorPres = false;

const PRESIDENTES_NAT = [
  { key:'rta', fecha:'1983-12-10', nombre:'Alfonsín',      color:'#fde047' },
  { key:'cm',  fecha:'1989-07-08', nombre:'Menem',         color:'#f59e0b' },
  { key:'fdr', fecha:'1999-12-10', nombre:'De la Rúa',     color:'#94a3b8' },
  { key:'ed',  fecha:'2002-01-02', nombre:'Duhalde',       color:'#a3e635' },
  { key:'nk',  fecha:'2003-05-25', nombre:'N. Kirchner',   color:'#60a5fa' },
  { key:'cfk', fecha:'2007-12-10', nombre:'CFK',           color:'#7dd3fc' },
  { key:'mm',  fecha:'2015-12-10', nombre:'Macri',         color:'#fbbf24' },
  { key:'af',  fecha:'2019-12-10', nombre:'A. Fernández',  color:'#1e40af' },
  { key:'jm',  fecha:'2023-12-10', nombre:'Milei',         color:'#a855f7' }
];

const NAT_COLORES = { nacimientos:'#f472b6', tasa:'#a78bfa', tgf:'#fbbf24' };
const NAT_UNIDAD  = { nacimientos:'nacimientos/año', tasa:'por 1000 hab.', tgf:'hijos por mujer' };
const NAT_LABEL   = { nacimientos:'Nacimientos', tasa:'Tasa /1000', tgf:'TGF' };

function _natFmtValor(v, ind) {
  if (v === null || v === undefined || isNaN(v)) return '—';
  if (ind === 'nacimientos') return Math.round(v).toLocaleString('es-AR');
  if (ind === 'tasa') return v.toFixed(1).replace('.',',') + ' ‰';
  if (ind === 'tgf')  return v.toFixed(2).replace('.',',');
  return String(v);
}
function _natSerie() {
  const obj = natRaw[_natIndicador] || {};
  return Object.entries(obj)
    .map(([año, v]) => ({ año: String(año), fecha: año + '-01-01', valor: Number(v) }))
    .filter(d => !isNaN(d.valor))
    .sort((a, b) => a.año < b.año ? -1 : 1);
}

async function loadNatalidad() {
  const r = await fetch(NAT_URL, { cache: 'no-store' });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const j = await r.json();
  natRaw.nacimientos = j.nacimientos || {};
  const [tasaRes, tgfRes] = await Promise.allSettled([
    fetch(NAT_WB_TASA, { cache: 'force-cache' }).then(r => r.ok ? r.json() : null),
    fetch(NAT_WB_TGF,  { cache: 'force-cache' }).then(r => r.ok ? r.json() : null),
  ]);
  function parseWB(arr) {
    if (!Array.isArray(arr) || arr.length < 2 || !Array.isArray(arr[1])) return {};
    const out = {};
    for (const x of arr[1]) {
      if (x && x.value !== null && x.date) out[String(x.date)] = Number(x.value);
    }
    return out;
  }
  if (tasaRes.status === 'fulfilled' && tasaRes.value) natRaw.tasa = parseWB(tasaRes.value);
  if (tgfRes.status  === 'fulfilled' && tgfRes.value)  natRaw.tgf  = parseWB(tgfRes.value);
}

function _natSlice(range) {
  const data = _natSerie();
  if (!data.length) return [];
  const last = data[data.length - 1];
  if (range === 'TODO') return data.slice();
  if (range === 'CUSTOM') {
    const desde = $('natalidad-desde').value;
    const hasta = $('natalidad-hasta').value;
    if (!desde || !hasta) return data.slice();
    return data.filter(d => d.fecha >= desde && d.fecha <= hasta);
  }
  if (typeof range === 'string' && range.startsWith('PRES-')) {
    const k = range.slice(5);
    const idx = PRESIDENTES_NAT.findIndex(p => p.key === k);
    if (idx < 0) return data.slice();
    const desde = PRESIDENTES_NAT[idx].fecha;
    const hasta = (idx + 1 < PRESIDENTES_NAT.length) ? PRESIDENTES_NAT[idx + 1].fecha : new Date().toISOString().slice(0,10);
    return data.filter(d => d.fecha >= desde && d.fecha <= hasta);
  }
  const m = /^(\d+)A$/.exec(range);
  if (m) {
    const n = parseInt(m[1], 10);
    const lastYear = parseInt(last.año, 10);
    return data.filter(d => parseInt(d.año, 10) >= lastYear - n);
  }
  return data.slice();
}

function _natRenderRangeStats(slice, range) {
  const el = $('range-stats-natalidad');
  if (!el || slice.length < 2) { if (el) el.style.display = 'none'; return; }
  const first = slice[0], last = slice[slice.length - 1];
  const dRange = last.valor - first.valor;
  const dRangePct = first.valor ? (dRange / first.valor * 100) : 0;
  const labelMap = {
    '10A':'Últimos 10 años','20A':'Últimos 20 años',
    '30A':'Últimos 30 años','50A':'Últimos 50 años',
    'TODO':'Histórico completo','CUSTOM':'Rango personalizado'
  };
  let label = labelMap[range] || 'Variación';
  let accent = NAT_COLORES[_natIndicador];
  if (typeof range === 'string' && range.startsWith('PRES-')) {
    const p = PRESIDENTES_NAT.find(x => x.key === range.slice(5));
    if (p) { label = `Mandato de ${p.nombre}`; accent = p.color; }
  }
  el.style.setProperty('--accent-color', accent);
  el.style.display = 'flex';
  const cls = dRange > 0 ? 'rs-pos' : dRange < 0 ? 'rs-neg' : 'rs-neu';
  const pctFmt = (dRangePct >= 0 ? '+' : '') + dRangePct.toFixed(1).replace('.',',') + '%';
  el.innerHTML = `
    <span class="rs-label">${label}</span>
    <span class="rs-pct ${cls}">${pctFmt}</span>
    <span class="rs-amt">${first.año} → ${last.año}</span>
    <span class="rs-period">${_natFmtValor(first.valor, _natIndicador)} → ${_natFmtValor(last.valor, _natIndicador)}</span>
  `;
}

function renderNatalidad(range) {
  const data = _natSerie();
  if (!data.length) {
    setText('load-natalidad', 'Sin datos para este indicador.');
    return;
  }
  const slice = _natSlice(range);
  if (!slice.length) return;

  const last = data[data.length - 1];
  setText('val-natalidad', _natFmtValor(last.valor, _natIndicador));
  setText('meta-natalidad', `${NAT_LABEL[_natIndicador]} · ${last.año} · ${NAT_UNIDAD[_natIndicador]}`);

  const prev = data[data.length - 2] || last;
  const dPrev = prev.valor ? ((last.valor - prev.valor) / prev.valor * 100) : 0;
  const badge = $('badge-natalidad');
  badge.textContent = (dPrev >= 0 ? '+' : '') + dPrev.toFixed(1).replace('.',',') + '%';
  badge.className = `ind-badge ${badgeCls(dPrev, true)}`;

  const max = data.reduce((a, b) => b.valor > a.valor ? b : a, data[0]);
  setText('stat-nat-max', _natFmtValor(max.valor, _natIndicador));
  setText('stat-nat-max-fecha', max.año);

  const d1y = (last.valor - prev.valor);
  const d1yPct = prev.valor ? d1y / prev.valor * 100 : 0;
  setText('stat-nat-1y', (d1yPct >= 0 ? '+' : '') + d1yPct.toFixed(1).replace('.',',') + '%');
  $('stat-nat-1y').className = 'stat-val ' + (d1y > 0 ? 'pos' : d1y < 0 ? 'neg' : '');
  setText('stat-nat-1y-sub', `vs. ${prev.año}`);

  const lastY = parseInt(last.año, 10);
  const hace10 = data.find(d => parseInt(d.año, 10) === lastY - 10);
  if (hace10 && hace10.valor) {
    const d10 = (last.valor - hace10.valor) / hace10.valor * 100;
    setText('stat-nat-10y', (d10 >= 0 ? '+' : '') + d10.toFixed(1).replace('.',',') + '%');
    $('stat-nat-10y').className = 'stat-val ' + (d10 > 0 ? 'pos' : d10 < 0 ? 'neg' : '');
    setText('stat-nat-10y-sub', `vs. ${hace10.año}`);
  } else {
    setText('stat-nat-10y', '—');
    setText('stat-nat-10y-sub', 'sin dato a 10a');
  }

  _natRenderRangeStats(slice, range);

  $('load-natalidad').style.display = 'none';
  $('chart-natalidad').style.display = 'block';
  const labels = slice.map(d => d.año);
  const ctx = $('chart-natalidad').getContext('2d');
  const existing = Chart.getChart('chart-natalidad');
  if (existing) existing.destroy();

  const baseColor = NAT_COLORES[_natIndicador];
  let datasets;
  if (!_natPorPres) {
    datasets = [{
      label: NAT_LABEL[_natIndicador],
      data: slice.map(d => d.valor),
      borderColor: baseColor,
      backgroundColor: baseColor + '20',
      borderWidth: 2,
      pointRadius: slice.length > 60 ? 0 : 2,
      pointHoverRadius: 4,
      fill: true,
      tension: 0.15
    }];
  } else {
    datasets = PRESIDENTES_NAT.map((p, i) => {
      const fin = (i + 1 < PRESIDENTES_NAT.length) ? PRESIDENTES_NAT[i + 1].fecha : '9999-12-31';
      return {
        label: p.nombre,
        data: slice.map(d => (d.fecha >= p.fecha && d.fecha < fin) ? d.valor : null),
        borderColor: p.color,
        backgroundColor: p.color + '33',
        borderWidth: 2.2,
        pointRadius: slice.length > 60 ? 0 : 2,
        pointHoverRadius: 4,
        fill: true,
        tension: 0.15,
        spanGaps: false
      };
    });
  }

  new Chart(ctx, {
    type: 'line',
    data: { labels, datasets },
    options: {
      responsive: true, maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: {
          display: _natPorPres,
          position: 'bottom',
          labels: { color: '#8b90a4', font: { family: 'IBM Plex Mono', size: 10 }, boxWidth: 10, boxHeight: 10, padding: 10 }
        },
        tooltip: {
          callbacks: {
            label: (c) => {
              if (c.parsed.y == null) return null;
              return c.dataset.label + ': ' + _natFmtValor(c.parsed.y, _natIndicador);
            }
          }
        }
      },
      scales: {
        x: { ticks: { color: '#545870', font: { family: 'IBM Plex Mono', size: 10 }, maxRotation: 0, autoSkip: true, maxTicksLimit: 12 }, grid: { color: '#1a1e28', drawTicks: false } },
        y: { ticks: { color: '#545870', font: { family: 'IBM Plex Mono', size: 10 },
              callback: (v) => _natIndicador === 'nacimientos' ? (v >= 1000 ? (v/1000).toFixed(0) + 'k' : v) : (_natIndicador === 'tasa' ? v.toFixed(0) + '‰' : v.toFixed(1)) },
              grid: { color: '#1a1e28' }, beginAtZero: _natIndicador !== 'tgf' }
      }
    }
  });
}

function setupNatalidadTabs() {
  document.querySelectorAll('#rt-natalidad-ind .range-tab[data-ind]').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#rt-natalidad-ind .range-tab[data-ind]').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      _natIndicador = btn.dataset.ind;
      const fuentes = {
        nacimientos: 'DEIS · serie 1914-2024 · próx. dato 2025 ~abr/may 2026',
        tasa: 'World Bank · SP.DYN.CBRT.IN · 1960-2024 · update anual ~jul',
        tgf:  'World Bank · SP.DYN.TFRT.IN · 1960-2024 · update anual ~jul',
      };
      setText('nota-natalidad', fuentes[_natIndicador]);
      const data = _natSerie();
      if (data.length) {
        const first = data[0], lastN = data[data.length - 1];
        $('natalidad-desde').min = first.fecha; $('natalidad-desde').max = lastN.fecha;
        $('natalidad-hasta').min = first.fecha; $('natalidad-hasta').max = lastN.fecha;
      }
      renderNatalidad(activeRange('rt-natalidad'));
    });
  });

  const presContainer = $('rt-natalidad-pres');
  if (presContainer && !presContainer.children.length) {
    PRESIDENTES_NAT.forEach(p => {
      const btn = document.createElement('button');
      btn.className = 'range-tab pres-tab';
      btn.dataset.r = 'PRES-' + p.key;
      btn.textContent = p.nombre;
      btn.title = `Filtrar al período de ${p.nombre}`;
      btn.style.setProperty('--pres-color', p.color);
      presContainer.appendChild(btn);
    });
  }

  setupRangeTabs('rt-natalidad', r => {
    $('natalidad-date-inputs').style.display = (r === 'CUSTOM') ? 'flex' : 'none';
    if (r !== 'CUSTOM') renderNatalidad(r);
    else if ($('natalidad-desde').value && $('natalidad-hasta').value) renderNatalidad('CUSTOM');
  });

  const data = _natSerie();
  if (data.length) {
    const last = data[data.length - 1];
    const first = data[0];
    $('natalidad-desde').min = first.fecha; $('natalidad-desde').max = last.fecha;
    $('natalidad-hasta').min = first.fecha; $('natalidad-hasta').max = last.fecha;
    const lastY = parseInt(last.año, 10);
    $('natalidad-desde').value = `${lastY - 30}-01-01`;
    $('natalidad-hasta').value = last.fecha;
  }
  $('natalidad-desde').addEventListener('change', () => { if (activeRange('rt-natalidad') === 'CUSTOM') renderNatalidad('CUSTOM'); });
  $('natalidad-hasta').addEventListener('change', () => { if (activeRange('rt-natalidad') === 'CUSTOM') renderNatalidad('CUSTOM'); });

  const btnPres = $('btn-nat-presidentes');
  if (btnPres) {
    btnPres.addEventListener('click', () => {
      _natPorPres = !_natPorPres;
      btnPres.classList.toggle('active', _natPorPres);
      renderNatalidad(activeRange('rt-natalidad'));
    });
  }
}

async function initNatalidad() {
  try {
    await loadNatalidad();
    setupNatalidadTabs();
    renderNatalidad(activeRange('rt-natalidad'));
  } catch (e) {
    setText('load-natalidad', 'No se pudieron cargar los datos: ' + e.message);
  }
}

// ════════════════════════════════════════════════════════════════
// 14. SUBTE CABA — Pasajeros pagos por línea (IDECBA, mensual)
//     Datos cargados desde /subte/data.json (regenerado mensualmente
//     desde el xlsx de IDECBA).
// ════════════════════════════════════════════════════════════════
const SUBTE_URL = '/subte/pasajeros.json';
let subteRaw = null;            // {fuente, lineas, colores, data: [{ym,total,A,B,...}]}
let _subteModo = 'total';       // 'total' | 'lineas' | 'stack'
let _subteVista = 'mensual';    // 'mensual' | 'anual'
let _subteLineasOn = null;      // Set con líneas activas (para 'lineas'/'stack')
let _subteMesFiltro = 0;        // 0 = todos, 1..12 = solo ese mes
let _subteCompA = null;         // {idx, ym, valor, label, año}
let _subteCompB = null;

function _subteFmtFecha(ym) {
  const [y, m] = ym.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('es-AR', { month: 'short', year: 'numeric' });
}
function _subteFmtNum(v) {
  if (v === null || v === undefined || isNaN(v)) return '—';
  return Math.round(v).toLocaleString('es-AR');
}
function _subteFmtCompacto(v) {
  if (v === null || v === undefined || isNaN(v)) return '—';
  if (Math.abs(v) >= 1e9) return (v / 1e9).toFixed(2).replace('.', ',') + ' MM';
  if (Math.abs(v) >= 1e6) return (v / 1e6).toFixed(2).replace('.', ',') + ' M';
  if (Math.abs(v) >= 1e3) return (v / 1e3).toFixed(1).replace('.', ',') + ' k';
  return _subteFmtNum(v);
}

function _subteLineasActivas() {
  if (!subteRaw) return [];
  if (!_subteLineasOn) _subteLineasOn = new Set(subteRaw.lineas);
  return subteRaw.lineas.filter(l => _subteLineasOn.has(l));
}

// Devuelve el valor "visible" de un punto según el modo + filtro de líneas:
// total → d.total | lineas/stack → suma de las líneas activas
function _subteValorPunto(d) {
  if (!d) return 0;
  if (_subteModo === 'total') return d.total || 0;
  const activas = _subteLineasActivas();
  if (!activas.length) return 0;
  return activas.reduce((s, l) => s + (d[l] || 0), 0);
}

// Etiqueta corta de la serie activa para el panel del comparador
function _subteEtiquetaSerie() {
  if (_subteModo === 'total') return 'Total';
  const activas = _subteLineasActivas();
  if (!activas.length) return '(sin líneas)';
  if (activas.length === subteRaw.lineas.length) return 'Suma todas';
  if (activas.length === 1) return 'Línea ' + activas[0];
  return 'Líneas ' + activas.join('+');
}

// Recalcula los valores del comparador A/B según el modo + filtro
// de líneas vigentes. Mantiene el ym/año fijo. Útil cuando el usuario
// cambia el filtro de líneas o el modo después de marcar los puntos.
function _subteRecalcComparador() {
  if (!subteRaw) return;
  function _recalc(pt) {
    if (!pt) return pt;
    if (pt.ym) {
      const d = subteRaw.data.find(x => x.ym === pt.ym);
      if (!d) return pt;
      return { ...pt, valor: _subteValorPunto(d) };
    }
    if (pt.año) {
      // Vista anual: sumar todos los meses del año
      const filas = subteRaw.data.filter(x => x.ym.startsWith(pt.año + '-'));
      if (!filas.length) return pt;
      const valor = filas.reduce((s, d) => s + _subteValorPunto(d), 0);
      return { ...pt, valor };
    }
    return pt;
  }
  if (_subteCompA) _subteCompA = _recalc(_subteCompA);
  if (_subteCompB) _subteCompB = _recalc(_subteCompB);
}

function _subteAgrupaAnual(monthlyArr) {
  // Agrupa por año, sumando total y por línea. Marca parcial si tiene <12 meses.
  const porAño = new Map();
  for (const r of monthlyArr) {
    const y = r.ym.slice(0, 4);
    if (!porAño.has(y)) {
      const base = { año: y, total: 0, meses: 0, prov: false };
      for (const l of subteRaw.lineas) base[l] = 0;
      porAño.set(y, base);
    }
    const acc = porAño.get(y);
    acc.total += r.total || 0;
    for (const l of subteRaw.lineas) acc[l] += r[l] || 0;
    acc.meses += 1;
    if (r.prov) acc.prov = true;
  }
  return [...porAño.values()].map(a => ({ ...a, parcial: a.meses < 12 }));
}

async function loadSubte() {
  const r = await fetch(SUBTE_URL, { cache: 'no-store' });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  subteRaw = await r.json();
}

function _subteSlice(range) {
  if (!subteRaw) return [];
  const data = subteRaw.data;
  let filtered;
  if (range === 'TODO') {
    filtered = data.slice();
  } else if (range === 'CUSTOM') {
    const desde = $('subte-desde').value;
    const hasta = $('subte-hasta').value;
    if (!desde || !hasta) filtered = data.slice();
    else {
      const dYm = desde.slice(0, 7), hYm = hasta.slice(0, 7);
      filtered = data.filter(d => d.ym >= dYm && d.ym <= hYm);
    }
  } else {
    // Rangos relativos
    const last = data[data.length - 1];
    if (!last) return [];
    const [ly, lm] = last.ym.split('-').map(Number);
    const cut = new Date(ly, lm - 1, 1);
    if      (range === '6M')  cut.setMonth(cut.getMonth() - 6);
    else if (range === '1A')  cut.setFullYear(cut.getFullYear() - 1);
    else if (range === '2A')  cut.setFullYear(cut.getFullYear() - 2);
    else if (range === '5A')  cut.setFullYear(cut.getFullYear() - 5);
    else if (range === '10A') cut.setFullYear(cut.getFullYear() - 10);
    else filtered = data.slice();
    if (!filtered) {
      const cutYm = `${cut.getFullYear()}-${String(cut.getMonth() + 1).padStart(2, '0')}`;
      filtered = data.filter(d => d.ym >= cutYm);
    }
  }
  // Filtro por mes específico (solo aplica en vista mensual)
  if (_subteMesFiltro && _subteVista === 'mensual') {
    const m = String(_subteMesFiltro).padStart(2, '0');
    filtered = filtered.filter(d => d.ym.endsWith('-' + m));
  }
  return filtered;
}

function _subteRenderRangeStats(slice, range) {
  const el = $('range-stats-subte');
  if (!slice || !slice.length) { el.style.display = 'none'; return; }
  const first = slice[0], last = slice[slice.length - 1];
  // Si es vista anual y no hay 'ym' (estamos en agrupados), saltar
  if (!last.ym) { el.style.display = 'none'; return; }
  const total = slice.reduce((s, x) => s + (x.total || 0), 0);
  const promedio = total / slice.length;
  const max = slice.reduce((a, b) => (b.total > a.total ? b : a));
  const min = slice.reduce((a, b) => (b.total < a.total ? b : a));
  const MESES_NOM = ['','Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
  let titulo = `${_subteFmtFecha(first.ym)} → ${_subteFmtFecha(last.ym)}`;
  if (_subteMesFiltro && _subteVista === 'mensual') {
    titulo = `Solo ${MESES_NOM[_subteMesFiltro]} · ${titulo} · ${slice.length} año${slice.length === 1 ? '' : 's'}`;
  }
  el.style.display = 'flex';
  el.innerHTML = `
    <span class="rs-amt">Total: ${_subteFmtCompacto(total)} pasajeros</span>
    <span class="rs-period">Prom. mensual: ${_subteFmtCompacto(promedio)}</span>
    <span class="rs-period">Máx: ${_subteFmtCompacto(max.total)} (${_subteFmtFecha(max.ym)})</span>
    <span class="rs-period">Mín: ${_subteFmtCompacto(min.total)} (${_subteFmtFecha(min.ym)})</span>
    <span class="rs-period">${titulo}</span>
  `;
}

function _subteResetComparador() {
  _subteCompA = null;
  _subteCompB = null;
  const wrap = $('subte-comparador');
  if (!wrap) return;
  $('subte-comp-msg').textContent = '📍 Hacé clic en dos puntos del gráfico para comparar.';
  $('subte-comp-result').style.display = 'none';
  $('subte-comp-reset').style.display = 'none';
}

function _subteRenderComparador() {
  const msg = $('subte-comp-msg');
  const res = $('subte-comp-result');
  const btn = $('subte-comp-reset');
  if (!_subteCompA && !_subteCompB) {
    msg.textContent = '📍 Hacé clic en dos puntos del gráfico para comparar.';
    res.style.display = 'none';
    btn.style.display = 'none';
    return;
  }
  const serieLbl = _subteEtiquetaSerie();
  btn.style.display = 'inline-block';
  if (_subteCompA && !_subteCompB) {
    msg.innerHTML = `📍 Punto A: <strong>${_subteCompA.label}</strong> · ${_subteFmtCompacto(_subteCompA.valor)} <span style="color:var(--text3)">(${serieLbl})</span>. Hacé clic en otro punto para comparar.`;
    res.style.display = 'none';
    return;
  }
  // Ambos puntos definidos
  let a = _subteCompA, b = _subteCompB;
  // Garantizar A < B en tiempo
  if (a.ym && b.ym && a.ym > b.ym) [a, b] = [b, a];
  if (a.año && b.año && a.año > b.año) [a, b] = [b, a];
  msg.innerHTML = `🆚 <strong>${a.label}</strong> → <strong>${b.label}</strong> <span style="color:var(--text3)">(${serieLbl})</span>`;
  const dif = b.valor - a.valor;
  const pct = a.valor !== 0 ? (dif / a.valor) * 100 : null;
  // Meses transcurridos (solo en mensual)
  let meses = null;
  if (a.ym && b.ym) {
    const [ay, am] = a.ym.split('-').map(Number);
    const [by, bm] = b.ym.split('-').map(Number);
    meses = (by - ay) * 12 + (bm - am);
  }
  // Meses transcurridos (anual): diferencia de años
  let años = null;
  if (a.año && b.año) años = parseInt(b.año, 10) - parseInt(a.año, 10);
  const cls = dif > 0 ? 'pos' : dif < 0 ? 'neg' : '';
  const signo = dif > 0 ? '+' : '';
  const pctTxt = pct === null ? '—' : `${pct >= 0 ? '+' : ''}${pct.toFixed(1).replace('.', ',')}%`;
  // Formato de tiempo: si > 12 meses, mostrar años + meses
  let tiempo = '';
  if (meses !== null) {
    const m = Math.abs(meses);
    if (m === 0) tiempo = 'mismo mes';
    else if (m < 12) tiempo = `${m} ${m === 1 ? 'mes' : 'meses'}`;
    else {
      const ay = Math.floor(m / 12), am = m % 12;
      tiempo = ay + ' año' + (ay === 1 ? '' : 's') + (am ? ` y ${am} ${am === 1 ? 'mes' : 'meses'}` : '');
    }
  } else if (años !== null) {
    tiempo = `${años} año${años === 1 ? '' : 's'}`;
  }
  // Variación numérica detallada (cantidad exacta de pasajeros)
  const difFull = _subteFmtNum(Math.abs(dif));
  res.style.display = 'flex';
  res.style.flexWrap = 'wrap';
  res.style.gap = '14px';
  res.innerHTML = `
    <span><strong style="color:var(--text)">${_subteFmtCompacto(a.valor)}</strong> → <strong style="color:var(--text)">${_subteFmtCompacto(b.valor)}</strong></span>
    <span class="${cls}" style="font-weight:700" title="${signo}${difFull} pasajeros">Δ ${signo}${_subteFmtCompacto(dif)}</span>
    <span class="${cls}" style="font-weight:700;font-size:0.78rem">${pctTxt}</span>
    ${tiempo ? `<span style="color:var(--text3)">en ${tiempo}</span>` : ''}
    <span style="color:var(--text3);font-size:0.66rem">(${signo}${difFull} pasajeros)</span>
  `;
}

function _subteSetComparadorPoint(idx, ym, valor, label, año) {
  const obj = { idx, ym, valor, label, año };
  if (!_subteCompA) {
    _subteCompA = obj;
  } else if (!_subteCompB) {
    // Mismo punto cliqueado → resetear ese
    if (_subteCompA.idx === idx && _subteCompA.label === label) {
      _subteCompA = null;
    } else {
      _subteCompB = obj;
    }
  } else {
    // Ya hay dos: empezar de nuevo desde este
    _subteCompA = obj;
    _subteCompB = null;
  }
  _subteRenderComparador();
}

function _subteRenderLineChips() {
  const wrap = $('subte-line-chips');
  if (!wrap || !subteRaw) return;
  if (_subteModo === 'total') { wrap.style.display = 'none'; return; }
  wrap.style.display = 'flex';
  if (!_subteLineasOn) _subteLineasOn = new Set(subteRaw.lineas);
  wrap.innerHTML = '';
  // Botones rápidos
  const allOn = subteRaw.lineas.every(l => _subteLineasOn.has(l));
  const todasBtn = document.createElement('button');
  todasBtn.className = 'toggle-chip on';
  todasBtn.style.borderStyle = 'dashed';
  todasBtn.textContent = allOn ? 'Quitar todas' : 'Todas';
  todasBtn.addEventListener('click', () => {
    if (allOn) _subteLineasOn = new Set();
    else _subteLineasOn = new Set(subteRaw.lineas);
    _subteRenderLineChips();
    renderSubte(activeRange('rt-subte'));
  });
  wrap.appendChild(todasBtn);
  for (const l of subteRaw.lineas) {
    const on = _subteLineasOn.has(l);
    const c = subteRaw.colores[l] || '#888';
    const chip = document.createElement('button');
    chip.className = 'toggle-chip ' + (on ? 'on' : 'off');
    chip.innerHTML = `<span class="chip-dot" style="background:${c}"></span>${l}`;
    chip.addEventListener('click', () => {
      if (_subteLineasOn.has(l)) _subteLineasOn.delete(l);
      else _subteLineasOn.add(l);
      _subteRenderLineChips();
      renderSubte(activeRange('rt-subte'));
    });
    wrap.appendChild(chip);
  }
}

function renderSubte(range) {
  if (!subteRaw) return;
  // Recalcular valores del comparador (modo/filtros pueden haber cambiado)
  // antes de generar datasets y renderizar el panel.
  _subteRecalcComparador();
  _subteRenderComparador();
  const data = subteRaw.data;
  const slice = _subteSlice(range);
  if (!slice.length) return;
  const last = data[data.length - 1];
  const prev = data[data.length - 2] || last;

  // KPIs (header)
  setText('val-subte', _subteFmtCompacto(last.total));
  setText('meta-subte', `Pasajeros pagos · ${_subteFmtFecha(last.ym)}${last.prov ? ' (provisorio)' : ''}`);
  const dMes = last.total - prev.total;
  const dMesPct = prev.total ? (dMes / prev.total) * 100 : 0;
  const badge = $('badge-subte');
  badge.textContent = (dMesPct >= 0 ? '+' : '') + dMesPct.toFixed(1).replace('.', ',') + '%';
  badge.className = 'ind-badge ' + (dMesPct > 0 ? 'badge-pos' : dMesPct < 0 ? 'badge-neg' : 'badge-neu');

  setText('stat-subte-mes', (dMes >= 0 ? '+' : '') + _subteFmtCompacto(dMes));
  $('stat-subte-mes').className = 'stat-val ' + (dMes > 0 ? 'pos' : dMes < 0 ? 'neg' : '');
  setText('stat-subte-mes-sub', 'vs. ' + _subteFmtFecha(prev.ym));

  // Var. 1 año (mismo mes año anterior)
  const [ly, lm] = last.ym.split('-').map(Number);
  const ym1y = `${ly - 1}-${String(lm).padStart(2, '0')}`;
  const ref1y = data.find(d => d.ym === ym1y);
  if (ref1y && ref1y.total) {
    const d1y = ((last.total - ref1y.total) / ref1y.total) * 100;
    setText('stat-subte-1y', (d1y >= 0 ? '+' : '') + d1y.toFixed(1).replace('.', ',') + '%');
    $('stat-subte-1y').className = 'stat-val ' + (d1y > 0 ? 'pos' : d1y < 0 ? 'neg' : '');
    setText('stat-subte-1y-sub', `vs. ${_subteFmtFecha(ym1y)}`);
  } else {
    setText('stat-subte-1y', '—');
    setText('stat-subte-1y-sub', 'sin dato a 12m');
  }
  // Acumulado últimos 12 meses
  const last12 = data.slice(-12);
  const acum12 = last12.reduce((s, x) => s + (x.total || 0), 0);
  setText('stat-subte-12m', _subteFmtCompacto(acum12));
  setText('stat-subte-12m-sub', `${_subteFmtFecha(last12[0].ym)} → ${_subteFmtFecha(last.ym)}`);

  _subteRenderRangeStats(slice, range);

  // Chart
  $('load-subte').style.display = 'none';
  $('chart-subte').style.display = 'block';
  const ctx = $('chart-subte').getContext('2d');
  const existing = Chart.getChart('chart-subte');
  if (existing) existing.destroy();

  const esAnual = _subteVista === 'anual';
  const plotData = esAnual ? _subteAgrupaAnual(slice) : slice;
  const labels = plotData.map(d => esAnual ? d.año + (d.parcial ? ' (parcial)' : '') : _subteFmtFecha(d.ym));

  let datasets = [];
  let chartType = 'line';
  let stacked = false;

  // Helper: marca puntos seleccionados (comparador) - para vista 'total'
  function _puntoBg(arr, baseColor) {
    const out = arr.map(() => baseColor);
    if (_subteCompA) {
      const ymKey = _subteCompA.ym;
      const añoKey = _subteCompA.año;
      const i = plotData.findIndex(d => esAnual ? d.año === añoKey : d.ym === ymKey);
      if (i >= 0) out[i] = '#fbbf24';
    }
    if (_subteCompB) {
      const ymKey = _subteCompB.ym;
      const añoKey = _subteCompB.año;
      const i = plotData.findIndex(d => esAnual ? d.año === añoKey : d.ym === ymKey);
      if (i >= 0) out[i] = '#fbbf24';
    }
    return out;
  }
  function _puntoR(arr) {
    const out = arr.map(() => 0);
    if (_subteCompA) {
      const i = plotData.findIndex(d => esAnual ? d.año === _subteCompA.año : d.ym === _subteCompA.ym);
      if (i >= 0) out[i] = 6;
    }
    if (_subteCompB) {
      const i = plotData.findIndex(d => esAnual ? d.año === _subteCompB.año : d.ym === _subteCompB.ym);
      if (i >= 0) out[i] = 6;
    }
    return out;
  }

  if (_subteModo === 'total') {
    const baseColor = '#22d3ee';
    const valores = plotData.map(d => d.total);
    datasets = [{
      label: 'Total pasajeros pagos',
      data: valores,
      borderColor: baseColor,
      backgroundColor: baseColor + '22',
      pointRadius: _puntoR(valores),
      pointHoverRadius: 7,
      pointBackgroundColor: _puntoBg(valores, baseColor),
      pointBorderColor: _puntoBg(valores, baseColor),
      borderWidth: 2,
      fill: true,
      tension: 0.25
    }];
  } else {
    // Modo lineas o stack
    const lineasActivas = _subteLineasActivas();
    chartType = (_subteModo === 'stack') ? 'line' : 'line';
    stacked = (_subteModo === 'stack');
    datasets = lineasActivas.map(l => {
      const c = subteRaw.colores[l] || '#888';
      const valores = plotData.map(d => d[l]);
      return {
        label: 'Línea ' + l,
        data: valores,
        borderColor: c,
        backgroundColor: stacked ? c + 'cc' : c + '22',
        fill: stacked ? true : false,
        tension: 0.25,
        borderWidth: 2,
        pointRadius: stacked ? 0 : 0,
        pointHoverRadius: 5
      };
    });
  }

  // ─── Línea de tendencia entre los 2 puntos del comparador ───────
  // Funciona en cualquier modo. En "stack" usamos un yAxisID separado
  // (oculto) para que la línea no se apile con los datasets stacked.
  let tendActiva = false;
  if (_subteCompA && _subteCompB) {
    const findIdx = pt => plotData.findIndex(d => esAnual ? d.año === pt.año : d.ym === pt.ym);
    const iA = findIdx(_subteCompA);
    const iB = findIdx(_subteCompB);
    if (iA >= 0 && iB >= 0 && iA !== iB) {
      const trendVals = plotData.map(() => null);
      trendVals[iA] = _subteCompA.valor;
      trendVals[iB] = _subteCompB.valor;
      const dif = _subteCompB.valor - _subteCompA.valor;
      const tendCol = dif > 0 ? '#22c55e' : dif < 0 ? '#ef4444' : '#fbbf24';
      datasets.push({
        label: 'Tendencia A→B',
        data: trendVals,
        borderColor: tendCol,
        backgroundColor: 'transparent',
        borderWidth: 2.5,
        borderDash: [6, 4],
        pointRadius: 0,
        pointHoverRadius: 0,
        fill: false,
        spanGaps: true,
        tension: 0,
        order: -1,
        yAxisID: stacked ? 'y2' : 'y'
      });
      tendActiva = true;
    }
  }
  // En stack, calculamos el max del eje stacked para espejarlo en y2
  let _stackMaxY = 0;
  if (stacked && tendActiva) {
    const lineasActivas = _subteLineasActivas();
    for (const d of plotData) {
      const sum = lineasActivas.reduce((s, l) => s + (d[l] || 0), 0);
      if (sum > _stackMaxY) _stackMaxY = sum;
    }
    // Asegurar que los puntos A/B también caben (por si están fuera del rango filtrado)
    _stackMaxY = Math.max(_stackMaxY, _subteCompA.valor, _subteCompB.valor);
  }

  const chartConfig = {
    type: chartType,
    data: { labels, datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: {
          display: (_subteModo !== 'total') || (!!_subteCompA && !!_subteCompB),
          position: 'bottom',
          labels: { color: '#a8a8b3', font: { family: "'IBM Plex Mono', monospace", size: 10 }, boxWidth: 10, padding: 8 }
        },
        tooltip: {
          backgroundColor: 'rgba(15,15,20,0.95)',
          borderColor: 'rgba(80,80,100,0.5)',
          borderWidth: 1,
          titleFont: { family: "'IBM Plex Mono', monospace", size: 11 },
          bodyFont:  { family: "'IBM Plex Mono', monospace", size: 11 },
          callbacks: {
            label: c => {
              const sufijo = (esAnual && plotData[c.dataIndex] && plotData[c.dataIndex].parcial) ? ' (parcial)' : '';
              return c.dataset.label + ': ' + _subteFmtNum(c.parsed.y) + sufijo;
            }
          }
        }
      },
      onClick: (evt, elements, chart) => {
        const points = chart.getElementsAtEventForMode(evt, 'nearest', { intersect: false }, true);
        if (!points.length) return;
        const p = points[0];
        const idx = p.index;
        const d = plotData[idx];
        if (!d) return;
        // El valor del punto respeta el modo + las líneas filtradas
        const valor = _subteValorPunto(d);
        const label = esAnual ? `${d.año}` : _subteFmtFecha(d.ym);
        _subteSetComparadorPoint(idx, esAnual ? null : d.ym, valor, label, esAnual ? d.año : null);
        // Re-render para resaltar puntos y dibujar tendencia
        renderSubte(range);
      },
      scales: {
        x: {
          stacked,
          ticks: { color: '#9090a0', font: { family: "'IBM Plex Mono', monospace", size: 10 }, maxRotation: 0, autoSkip: true, maxTicksLimit: 10 },
          grid: { color: 'rgba(80,80,100,0.08)' }
        },
        y: {
          stacked,
          ticks: { color: '#9090a0', font: { family: "'IBM Plex Mono', monospace", size: 10 }, callback: v => _subteFmtCompacto(v) },
          grid: { color: 'rgba(80,80,100,0.12)' }
        },
        ...(stacked && tendActiva ? {
          y2: { display: false, stacked: false, position: 'right', beginAtZero: true, min: 0, max: _stackMaxY * 1.05, grid: { drawOnChartArea: false } }
        } : {})
      }
    }
  };
  new Chart(ctx, chartConfig);
}

function setupSubteTabs() {
  // Modo (total / lineas / stack)
  // No reseteamos el comparador: los valores se recalculan según el modo/filtros.
  document.querySelectorAll('#rt-subte-modo .range-tab[data-modo]').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#rt-subte-modo .range-tab[data-modo]').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      _subteModo = btn.dataset.modo;
      _subteRenderLineChips();
      renderSubte(activeRange('rt-subte'));
    });
  });
  // Vista (mensual / anual): cambia la "granularidad" → reseteamos el comparador
  // porque un punto mensual no tiene equivalente directo en la vista anual.
  document.querySelectorAll('#rt-subte-modo .range-tab[data-vista]').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#rt-subte-modo .range-tab[data-vista]').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      _subteVista = btn.dataset.vista;
      _subteResetComparador();
      renderSubte(activeRange('rt-subte'));
    });
  });

  // Filtro por mes específico (no resetea el comparador)
  const mesSel = $('subte-mes-filtro');
  if (mesSel) {
    mesSel.addEventListener('change', () => {
      _subteMesFiltro = parseInt(mesSel.value, 10) || 0;
      renderSubte(activeRange('rt-subte'));
    });
  }

  setupRangeTabs('rt-subte', r => {
    $('subte-date-inputs').style.display = (r === 'CUSTOM') ? 'flex' : 'none';
    if (r !== 'CUSTOM') renderSubte(r);
    else if ($('subte-desde').value && $('subte-hasta').value) renderSubte('CUSTOM');
  });

  // Date pickers
  if (subteRaw && subteRaw.data.length) {
    const first = subteRaw.data[0];
    const last  = subteRaw.data[subteRaw.data.length - 1];
    const minDate = `${first.ym}-01`;
    const maxDate = `${last.ym}-28`;
    $('subte-desde').min = minDate; $('subte-desde').max = maxDate;
    $('subte-hasta').min = minDate; $('subte-hasta').max = maxDate;
    // Default custom: hace 5 años
    const [ly, lm] = last.ym.split('-').map(Number);
    $('subte-desde').value = `${ly - 5}-${String(lm).padStart(2,'0')}-01`;
    $('subte-hasta').value = `${last.ym}-01`;
  }
  $('subte-desde').addEventListener('change', () => { if (activeRange('rt-subte') === 'CUSTOM') renderSubte('CUSTOM'); });
  $('subte-hasta').addEventListener('change', () => { if (activeRange('rt-subte') === 'CUSTOM') renderSubte('CUSTOM'); });

  // Comparador reset
  const btnReset = $('subte-comp-reset');
  if (btnReset) {
    btnReset.addEventListener('click', () => {
      _subteResetComparador();
      renderSubte(activeRange('rt-subte'));
    });
  }

  // Mostrar el comparador apenas se inicializa
  $('subte-comparador').style.display = 'block';
}

async function initSubte() {
  try {
    await loadSubte();
    setupSubteTabs();
    _subteRenderLineChips();
    renderSubte(activeRange('rt-subte'));
  } catch (e) {
    setText('load-subte', 'No se pudieron cargar los datos: ' + e.message);
  }
}

// ─── Inicializar los indicadores nuevos ──────────────────────// Se llama al final del script (NO desde el IIFE inicial) para que
// las constantes y los let *Raw ya estén definidos cuando se ejecuten.
initDeudaPub();
initEmae();
initPbiPc();
initMerval();
initCclReal();
initTcrUsa();
initPatentamientos();
initYpf();
initNatalidad();
initSubte();

// ─── Refresco automático ─────────────────────────────────────────────────────
// Reservas (5 min) y riesgo en vivo (1 min) ya tienen su propio timer. El resto
// se vuelve a pedir cada 10 minutos y al volver a la pestaña, así los datos
// nuevos aparecen sin recargar la página.
let _ultRefresco = Date.now();
async function refrescarTodo() {
  _ultRefresco = Date.now();
  const tareas = [
    () => fetchReservas(),
    () => refreshRiesgoLive(),
    async () => { await loadRiesgo(); renderRiesgo(activeRange('rt-riesgo')); },
    async () => { await loadInflacion(); renderInflacion(activeRange('rt-inflacion')); },
    async () => { await loadInflacionIA(); renderInflacionIA(activeRange('rt-inflacion-ia')); },
    async () => { await loadTasa(); renderTasa(activeRange('rt-tasa')); },
    async () => { await loadUVA(); renderUVA(activeRange('rt-uva')); },
    async () => { await loadDesocupacion(); renderDesocupacion(activeRange('rt-desocupacion')); },
    async () => { await loadPobreza(); renderPobreza(activeRange('rt-pobreza')); },
    async () => { await loadEmae(); renderEmae(activeRange('rt-emae')); },
    async () => { await loadPbiPc(); renderPbiPc(activeRange('rt-pbipc')); },
    async () => { await loadMerval(); renderMerval(activeRange('rt-merval')); },
    async () => { await loadCclReal(); renderCclReal(activeRange('rt-cclreal')); },
    async () => { await loadTcrUsa(); renderTcrUsa(activeRange('rt-tcrusa')); },
    async () => { await loadDeudaPub(); renderDeudaPub(activeRange('rt-deudapub')); },
    async () => { await loadPatent(); renderPatent(activeRange('rt-patent')); },
    async () => { await loadYpf(); renderYpf(activeRange('rt-ypf')); },
    async () => { await loadNatalidad(); renderNatalidad(activeRange('rt-natalidad')); },
    async () => { await loadSubte(); renderSubte(activeRange('rt-subte')); },
  ];
  for (const f of tareas) { try { await f(); } catch (e) {} }
  try { updateTicker(); } catch (e) {}
}
setInterval(() => { if (!document.hidden) refrescarTodo(); }, 30 * 60 * 1000); // 30 min
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  const ahora = Date.now();
  // Al volver a la pestaña: si pasó mucho, refrescar todo; si no, sólo lo que venció.
  if (ahora - _ultRefresco > 30 * 60 * 1000) { refrescarTodo(); return; }
  if (ahora - (_ultRiesgo || 0) > 5 * 60 * 1000) { _ultRiesgo = ahora; refreshRiesgoLive(); }
  if (ahora - (_ultReservas || 0) > REFRESH_SEC * 1000) { _ultReservas = ahora; fetchReservas(); }
});
