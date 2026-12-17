
'use strict';

// ═══════════════════════════════════════════════════════════════════════════
// CONFIG GLOBAL
// ═══════════════════════════════════════════════════════════════════════════
const AD = 'https://api.argentinadatos.com/v1';
const REFRESH_SEC = 900; // 15 min para reservas BCRA
// Último pedido de cada fuente: sirve para actualizar enseguida al volver a la
// pestaña sin repetir si ya se pidió hace poco.
let _ultRiesgo = Date.now(), _ultReservas = Date.now();

Chart.defaults.color = '#6b7090';
Chart.defaults.font.family = "'IBM Plex Mono', monospace";
Chart.defaults.font.size = 11;

// ─── Plugin watermark "canuto.ar" sobre cada gráfico ───────────────────
const canutoWatermarkPlugin = {
  id: 'canutoWatermark',
  beforeDraw(chart) {
    const { ctx, chartArea } = chart;
    if (!chartArea) return;
    ctx.save();
    // Marca chica abajo-derecha
    ctx.font = '600 14px "IBM Plex Mono", monospace';
    ctx.fillStyle = 'rgba(139,144,164,0.16)';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText('canuto.ar', chartArea.right - 6, chartArea.bottom - 4);
    // Marca grande centrada (más sutil)
    ctx.font = '700 32px "IBM Plex Mono", monospace';
    ctx.fillStyle = 'rgba(139,144,164,0.06)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const cx = (chartArea.left + chartArea.right) / 2;
    const cy = (chartArea.top + chartArea.bottom) / 2;
    ctx.fillText('canuto.ar', cx, cy);
    ctx.restore();
  }
};
Chart.register(canutoWatermarkPlugin);

const CHART_OPTS_BASE = {
  responsive: true,
  maintainAspectRatio: false,
  interaction: { mode: 'index', intersect: false },
  plugins: {
    legend: { display: false },
    tooltip: {
      backgroundColor: '#1a1e28',
      borderColor: '#2d3245',
      borderWidth: 1,
      titleColor: '#c5c9d6',
      bodyColor: '#e8eaf0',
      padding: 10,
      callbacks: {},
    },
  },
  scales: {
    x: {
      grid: { color: 'rgba(35,39,54,0.6)' },
      ticks: { color: '#a0a5b8', maxTicksLimit: 8 },
    },
    y: {
      grid: { color: 'rgba(35,39,54,0.6)' },
      ticks: { color: '#a0a5b8', maxTicksLimit: 6 },
      position: 'right',
    },
  },
};

// ═══════════════════════════════════════════════════════════════════════════
// HELPERS COMPARTIDOS
// ═══════════════════════════════════════════════════════════════════════════
function $(id) { return document.getElementById(id); }
function setText(id, val) { const el = $(id); if (el) el.textContent = val; }
function setHTML(id, val) { const el = $(id); if (el) el.innerHTML = val; }
function sign(n) { return n > 0 ? '+' : (n < 0 ? '' : ''); }
function fmtNum(v, dec=1) {
  if (v === null || v === undefined || isNaN(v)) return '—';
  return v.toLocaleString('es-AR', { minimumFractionDigits: dec, maximumFractionDigits: dec });
}
function fmtInt(v) {
  if (v === null || v === undefined || isNaN(v)) return '—';
  return Math.round(v).toLocaleString('es-AR');
}
function fmtPct(v, dec=1) {
  if (v === null || v === undefined || isNaN(v)) return '—';
  return `${v >= 0 ? '+' : ''}${v.toFixed(dec)}%`;
}
function fmtUSD_M(v) { // valor en millones → "USD 46.090 millones"
  if (v === null || v === undefined || isNaN(v)) return '—';
  return `USD ${fmtInt(v)} millones`;
}
// Parser que evita el "off by one" de zona horaria al usar fechas ISO YYYY-MM-DD.
// `new Date("2026-04-27")` devuelve medianoche UTC → en Argentina sale el día anterior.
// Esta función la trata como hora local cuando viene sin hora, y respeta el resto.
function _parseFecha(str) {
  if (!str) return null;
  const m = String(str).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
  return new Date(str);
}
function fmtDate(str) {
  const d = _parseFecha(str);
  if (!d) return '—';
  return d.toLocaleDateString('es-AR', { day:'2-digit', month:'short', year:'numeric' });
}
function fmtDateShort(str) {
  const d = _parseFecha(str);
  if (!d) return '—';
  return d.toLocaleDateString('es-AR', { month:'short', year:'2-digit' });
}
// Helper para usar fechas completas en el tooltip de un chart.
// Uso: makeLineChart(..., dateTooltip(data))   -> title del tooltip muestra "27 abr 2026"
//      makeLineChart(..., dateTooltip(data, 'periodo'))  -> usa otro campo si la fecha no es 'fecha'
function dateTooltip(data, fechaKey='fecha') {
  const fullLabels = data.map(d => fmtDate(d[fechaKey]));
  return { tooltipCallbacks: { title: items => fullLabels[items[0].dataIndex] || items[0].label } };
}
function badgeCls(v, invertir=false) {
  if (v === null || v === undefined || isNaN(v)) return 'badge-neu';
  const pos = invertir ? v < 0 : v > 0;
  const neg = invertir ? v > 0 : v < 0;
  return pos ? 'badge-pos' : neg ? 'badge-neg' : 'badge-neu';
}

// Cache para fetchAD
const _cache = {};
async function fetchAD(path) {
  if (_cache[path]) return _cache[path];
  const res = await fetch(AD + path, { cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status} — ${path}`);
  _cache[path] = await res.json();
  return _cache[path];
}

// Filtro por rango (acepta '1S','1M','3M','6M','1A','YTD','2A','5A','TODO')
function filterRange(data, dateKey, range) {
  if (!data || !data.length) return [];
  if (range === 'TODO' || range === 'CUSTOM') return data;
  // Rango por presidencia argentina: PRES-nk, PRES-cfk, PRES-mm, PRES-af, PRES-jm.
  // El último (Milei) queda "abierto a la fecha" — sin fin → toma datos hasta hoy
  // y se actualiza solo a medida que entran nuevos puntos.
  if (typeof range === 'string' && range.startsWith('PRES-')) {
    if (typeof PRESIDENTES_RES === 'undefined') return data;
    const k = range.slice(5);
    const idx = PRESIDENTES_RES.findIndex(p => p.key === k);
    if (idx === -1) return data;
    const inicio = PRESIDENTES_RES[idx].fecha;
    const next = PRESIDENTES_RES[idx + 1];
    const fin = next ? next.fecha : null;
    return data.filter(d => {
      const f = (d[dateKey] || '').slice(0, 10);
      return f >= inicio && (fin === null || f < fin);
    });
  }
  const now = new Date(), cut = new Date(now);
  if      (range === '1S')  cut.setDate(now.getDate()-7);
  else if (range === '1M')  cut.setMonth(now.getMonth()-1);
  else if (range === '3M')  cut.setMonth(now.getMonth()-3);
  else if (range === '6M')  cut.setMonth(now.getMonth()-6);
  else if (range === '1A')  cut.setFullYear(now.getFullYear()-1);
  else if (range === 'YTD') { cut.setMonth(0); cut.setDate(1); }
  else if (range === '2A')  cut.setFullYear(now.getFullYear()-2);
  else if (range === '5A')  cut.setFullYear(now.getFullYear()-5);
  else if (range === '10A') cut.setFullYear(now.getFullYear()-10);
  else if (range === '15A') cut.setFullYear(now.getFullYear()-15);
  else if (range === '20A') cut.setFullYear(now.getFullYear()-20);
  else if (range === '30A') cut.setFullYear(now.getFullYear()-30);
  else if (range === '50A') cut.setFullYear(now.getFullYear()-50);
  else return data;
  return data.filter(d => {
    const f = _parseFecha(d[dateKey]);
    return f && f >= cut;
  });
}

// Setup de range tabs (genérico, basado en data-r)
function setupRangeTabs(containerId, callback) {
  const container = $(containerId);
  if (!container) return;
  container.querySelectorAll('.range-tab[data-r]').forEach(btn => {
    btn.addEventListener('click', () => {
      container.querySelectorAll('.range-tab[data-r]').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      callback(btn.dataset.r);
    });
  });
}
function activeRange(containerId) {
  const el = $(containerId)?.querySelector('.range-tab.active[data-r]');
  return el?.dataset.r || '1A';
}

// ─── Helper genérico: agrega tab CUSTOM + date inputs + presets faltantes ─
// prefix: 'riesgo' (espera #rt-riesgo, agrega #riesgo-desde, #riesgo-hasta)
// presets: array adicional de {r, label} a inyectar antes del CUSTOM
// renderFn: función a llamar con el range cuando cambie
function attachCustomRange(prefix, presets, renderFn) {
  const tabsContainer = $(`rt-${prefix}`);
  if (!tabsContainer) return;

  // Inyectar presets faltantes
  for (const p of (presets || [])) {
    if (!tabsContainer.querySelector(`[data-r="${p.r}"]`)) {
      const btn = document.createElement('button');
      btn.className = 'range-tab';
      btn.dataset.r = p.r;
      btn.textContent = p.label;
      tabsContainer.appendChild(btn);
    }
  }

  // Inyectar tab CUSTOM si no existe
  if (!tabsContainer.querySelector('[data-r="CUSTOM"]')) {
    const btn = document.createElement('button');
    btn.className = 'range-tab';
    btn.dataset.r = 'CUSTOM';
    btn.textContent = 'Rango';
    tabsContainer.appendChild(btn);
  }

  // Inyectar inputs de fecha justo después del toolbar
  let dateWrap = $(`${prefix}-date-inputs`);
  if (!dateWrap) {
    const toolbar = tabsContainer.closest('.ind-toolbar');
    if (toolbar) {
      dateWrap = document.createElement('div');
      dateWrap.className = 'date-range-wrap';
      dateWrap.id = `${prefix}-date-inputs`;
      dateWrap.style.display = 'none';
      dateWrap.innerHTML = `
        <input type="date" id="${prefix}-desde" />
        <span class="date-sep">→</span>
        <input type="date" id="${prefix}-hasta" />
      `;
      toolbar.parentNode.insertBefore(dateWrap, toolbar.nextSibling);

      // Defaults: -1 año a hoy
      const hoy = new Date().toISOString().slice(0,10);
      const hace1a = new Date(); hace1a.setFullYear(hace1a.getFullYear() - 1);
      $(`${prefix}-desde`).value = hace1a.toISOString().slice(0,10);
      $(`${prefix}-hasta`).value = hoy;

      $(`${prefix}-desde`).addEventListener('change', () => {
        if (activeRange(`rt-${prefix}`) === 'CUSTOM') renderFn('CUSTOM');
      });
      $(`${prefix}-hasta`).addEventListener('change', () => {
        if (activeRange(`rt-${prefix}`) === 'CUSTOM') renderFn('CUSTOM');
      });
    }
  }

  // Hook range tabs con toggle de visibilidad de los inputs
  setupRangeTabs(`rt-${prefix}`, r => {
    if (dateWrap) dateWrap.style.display = (r === 'CUSTOM') ? 'flex' : 'none';
    renderFn(r);
  });
}

// Devuelve el slice de datos según el range (incluye CUSTOM con inputs)
function sliceByRange(prefix, raw, dateKey, range) {
  if (range === 'CUSTOM') {
    const desde = $(`${prefix}-desde`)?.value;
    const hasta = $(`${prefix}-hasta`)?.value;
    if (!desde || !hasta) return filterRange(raw, dateKey, '1A');
    return raw.filter(d => d[dateKey] >= desde && d[dateKey] <= hasta);
  }
  return filterRange(raw, dateKey, range);
}

// Stats helper
function calcStats(arr, valFn) {
  if (!arr.length) return {};
  const vals = arr.map(valFn).filter(v => v !== null && v !== undefined && !isNaN(v));
  if (!vals.length) return {};
  const max = Math.max(...vals), min = Math.min(...vals);
  const maxItem = arr.find(d => valFn(d) === max);
  const minItem = arr.find(d => valFn(d) === min);
  const first = vals[0], last = vals[vals.length-1];
  return { max, min, maxItem, minItem, first, last, vals };
}

// Charts genéricos
function makeLineChart(canvasId, labels, values, color, fill=true, tooltipSuffix='', stepped=false, extra={}) {
  const ctx = $(canvasId).getContext('2d');
  const existing = Chart.getChart(canvasId);
  if (existing) existing.destroy();

  const gradient = ctx.createLinearGradient(0, 0, 0, 230);
  gradient.addColorStop(0, color + '33');
  gradient.addColorStop(1, color + '00');

  // `extra.dataset` permite overridear el dataset (ej. pointBackgroundColor/pointRadius por punto).
  // `extra.tooltipCallbacks` permite agregar/overridear callbacks del tooltip (ej. title).
  return new Chart(ctx, {
    type: 'line',
    data: {
      labels,
      datasets: [{
        data: values,
        borderColor: color,
        borderWidth: 2,
        backgroundColor: fill ? gradient : 'transparent',
        fill: fill,
        tension: stepped ? 0 : 0.3,
        pointRadius: values.length > 60 ? 0 : 2,
        pointHoverRadius: 4,
        pointBackgroundColor: color,
        stepped: stepped || false,
        ...(extra.dataset || {}),
      }],
    },
    options: {
      ...CHART_OPTS_BASE,
      plugins: {
        ...CHART_OPTS_BASE.plugins,
        tooltip: {
          ...CHART_OPTS_BASE.plugins.tooltip,
          callbacks: {
            label: ctx => ` ${fmtNum(ctx.parsed.y)}${tooltipSuffix}`,
            ...(extra.tooltipCallbacks || {}),
          },
        },
      },
    },
  });
}

function makeBarChart(canvasId, labels, values, color, tooltipSuffix='', extra={}) {
  const existing = Chart.getChart(canvasId);
  if (existing) existing.destroy();

  return new Chart($(canvasId), {
    type: 'bar',
    data: {
      labels,
      datasets: [{
        data: values,
        backgroundColor: values.map(v => v >= 0 ? color + 'cc' : '#f87171cc'),
        borderColor: values.map(v => v >= 0 ? color : '#f87171'),
        borderWidth: 1,
        borderRadius: 3,
        ...(extra.dataset || {}),
      }],
    },
    options: {
      ...CHART_OPTS_BASE,
      plugins: {
        ...CHART_OPTS_BASE.plugins,
        tooltip: {
          ...CHART_OPTS_BASE.plugins.tooltip,
          callbacks: {
            label: ctx => ` ${fmtNum(ctx.parsed.y)}${tooltipSuffix}`,
            ...(extra.tooltipCallbacks || {}),
          },
        },
      },
    },
  });
}

// ═══════════════════════════════════════════════════════════════════════════
// 1. RESERVAS BCRA
//    BCRA oficial (api.bcra.gob.ar) tiene datos diarios pero NO permite CORS
//    desde el browser. Probamos varios CORS proxies públicos en cadena.
//    Último fallback: datos.gob.ar (CORS-friendly, pero solo mensual).
// ═══════════════════════════════════════════════════════════════════════════
let resData = []; // [{d:'YYYY-MM-DD', v: número (millones USD)}]

// URL del Worker que provee los datos preliminares cargados manualmente
// desde la imagen que tuitea @BancoCentral_AR antes de que entren a la API oficial
const RESERVAS_PRELIM_URL = 'https://canuto-reservas.lenzimartin.workers.dev/';
let _reservasPrelim = []; // [{fecha, valor, ts}]

// Modo "Presidentes": pinta el chart de reservas en segmentos por presidencia.
// Colores definidos por el usuario (independientes de los del plugin TCRusa).
let _resPorPresidente = false;
const PRESIDENTES_RES = [
  { key:'nk',  fecha: '2003-05-25', nombre: 'N. Kirchner',  color: '#60a5fa' }, // azul claro
  { key:'cfk', fecha: '2007-12-10', nombre: 'CFK',          color: '#7dd3fc' }, // celeste
  { key:'mm',  fecha: '2015-12-10', nombre: 'Macri',        color: '#fbbf24' }, // amarillo
  { key:'af',  fecha: '2019-12-10', nombre: 'A. Fernández', color: '#1e40af' }, // azul oscuro
  { key:'jm',  fecha: '2023-12-10', nombre: 'Milei',        color: '#a855f7' }, // violeta
];
function _presidenteDe(fecha) {
  // Devuelve el presidente cuyo período contiene la fecha (o null si es antes de NK).
  let cur = null;
  for (const p of PRESIDENTES_RES) {
    if (fecha >= p.fecha) cur = p;
    else break;
  }
  return cur;
}

async function fetchReservasPreliminares() {
  try {
    const r = await fetch(RESERVAS_PRELIM_URL, { cache: 'no-store' });
    if (!r.ok) return [];
    const data = await r.json();
    return Array.isArray(data) ? data : [];
  } catch { return []; }
}

// Mergea la serie BCRA con los preliminares manuales: agrega los preliminares
// que tengan fecha posterior al último dato del BCRA (o sobrescribe duplicados).
function mergeConPreliminares(serieBcra, preliminares) {
  if (!preliminares.length) return serieBcra;
  const lastBcra = serieBcra.length ? serieBcra[serieBcra.length - 1].d : '0000-00-00';
  const fechasBcra = new Set(serieBcra.map(d => d.d));
  const extra = preliminares
    .filter(p => p.fecha > lastBcra && !fechasBcra.has(p.fecha))
    .map(p => ({ d: p.fecha, v: p.valor, fecha: p.fecha, valor: p.valor, _preliminar: true }));
  if (!extra.length) return serieBcra;
  return [...serieBcra, ...extra].sort((a, b) => a.d < b.d ? -1 : 1);
}

// Fetch un chunk del BCRA. Devuelve array (puede ser vacío). null si falla.
async function _fetchReservasChunk(desde, hasta) {
  try {
    const r = await fetch(`https://api.bcra.gob.ar/estadisticas/v4.0/Monetarias/1?desde=${desde}&hasta=${hasta}&limit=3000`, { cache: 'no-store' });
    if (!r.ok) return null;
    const j = await r.json();
    return j?.results?.[0]?.detalle || [];
  } catch { return null; }
}

async function fetchReservas() {
  // BCRA v4.0 — datos disponibles desde 2003-01-02. La API tiene tope de
  // ~3000 puntos por request, así que partimos el rango histórico en chunks
  // de ~8 años. En la primera carga se trae todo (~3 requests paralelos).
  // En refrescos posteriores solo se actualizan los últimos 90 días.
  const hoyISO = new Date().toISOString().slice(0, 10);
  const esPrimeraCarga = !resData.length;
  try {
    let arr;
    if (esPrimeraCarga) {
      const chunks = [
        ['2003-01-01', '2010-12-31'],
        ['2011-01-01', '2018-12-31'],
        ['2019-01-01', hoyISO],
      ];
      const results = await Promise.all(chunks.map(([d, h]) => _fetchReservasChunk(d, h)));
      const todos = [].concat(...results.filter(Boolean));
      // Eliminar duplicados por fecha (entre chunks puede haber solape)
      const seen = new Set();
      arr = todos.filter(x => {
        if (seen.has(x.fecha)) return false;
        seen.add(x.fecha);
        return true;
      });
    } else {
      // Refresh: solo los últimos 90 días para captar nuevas publicaciones
      const hace90 = new Date(); hace90.setDate(hace90.getDate() - 90);
      const desde = hace90.toISOString().slice(0, 10);
      const nuevos = await _fetchReservasChunk(desde, hoyISO);
      // Mergear con la serie existente, sin duplicar
      if (!nuevos || !nuevos.length) throw new Error('refresh vacío');
      const fechasNuevas = new Set(nuevos.map(x => x.fecha));
      const previos = resData
        .filter(d => !fechasNuevas.has(d.fecha) && !d._preliminar)
        .map(d => ({ fecha: d.fecha, valor: d.valor }));
      arr = [...previos, ...nuevos];
    }
    if (!arr.length) throw new Error('respuesta vacía');
    arr.sort((a, b) => a.fecha < b.fecha ? -1 : 1);
    let serie = arr.map(r => ({ d: r.fecha, v: r.valor, fecha: r.fecha, valor: r.valor }));
    // Preliminares manuales — los traemos siempre (cambian más rápido)
    const prelim = await fetchReservasPreliminares();
    _reservasPrelim = prelim;
    serie = mergeConPreliminares(serie, prelim);
    resData = serie;
    renderReservas(activeRange('rt-reservas'));
    const lastPunto = resData[resData.length-1];
    const sufijoPrelim = lastPunto._preliminar ? ' (preliminar manual)' : '';
    setText('refresh-status', 'Datos BCRA v4.0 (diario)' + (prelim.length ? ` · +${prelim.length} preliminar(es)` : ''));
    setText('last-update', 'últ. dato: ' + lastPunto.d + sufijoPrelim + ' · act.: ' + new Date().toLocaleTimeString('es-AR'));
    startCountdown();
    return;
  } catch (e) {
    // Fallback: datos.gob.ar mensual (CORS-friendly)
    try {
      const url2 = 'https://apis.datos.gob.ar/series/api/series/?ids=92.2_RESERVAS_IRES_0_0_32_40&limit=5000&format=json&sort=asc';
      const res2 = await fetch(url2, { cache: 'no-store' });
      if (!res2.ok) throw new Error('HTTP ' + res2.status);
      const json2 = await res2.json();
      const rows = (json2.data || []).filter(([f, v]) => v !== null);
      if (!rows.length) throw new Error('respuesta vacía');
      resData = rows.map(([fecha, valor]) => ({ d: fecha, v: valor * 1000, fecha, valor: valor * 1000 }));
      renderReservas(activeRange('rt-reservas'));
      setText('refresh-status', 'Fallback datos.gob.ar (mensual)');
      setText('last-update', 'últ. dato: ' + resData[resData.length-1].d);
      startCountdown();
      return;
    } catch (e2) {
      setHTML('load-reservas', '<span style="color:var(--red)">⚠ No se pudo conectar con BCRA ni con datos.gob.ar.</span>');
      setText('refresh-status', 'Error de conexión');
    }
  }
}

function renderReservas(range) {
  if (!resData.length) return;

  // Slice según rango
  let slice;
  if (range === 'CUSTOM') {
    const desde = $('res-desde').value;
    const hasta = $('res-hasta').value;
    if (!desde || !hasta) { slice = filterRange(resData, 'fecha', '1A'); }
    else slice = resData.filter(d => d.d >= desde && d.d <= hasta);
  } else {
    slice = filterRange(resData, 'fecha', range);
  }
  if (!slice.length) return;

  // Banner con la variación del rango activo (siempre visible debajo del toolbar)
  renderReservasRangeStats(slice, range);

  const last = resData[resData.length - 1];
  const prev = resData[resData.length - 2] || last;
  const hace30 = resData[Math.max(0, resData.length - 31)] || resData[0];
  const oneYearAgoStr = (() => {
    const d = new Date(last.d + 'T12:00:00');
    d.setFullYear(d.getFullYear() - 1);
    return d.toISOString().slice(0,10);
  })();
  const hace1y = resData.find(d => d.d >= oneYearAgoStr) || resData[0];

  // Header valor
  setText('val-reservas', fmtUSD_M(last.v));
  setText('meta-reservas', `Último dato: ${fmtDate(last.d)}`);
  const dDay = last.v - prev.v;
  const dDayPct = prev.v ? (dDay / prev.v * 100) : 0;
  const badge = $('badge-reservas');
  badge.textContent = fmtPct(dDayPct);
  badge.className = `ind-badge ${badgeCls(dDayPct, false)}`;

  // Stat cards
  const dDayUSD = `${dDay >= 0 ? '+' : ''}${fmtInt(dDay)} M`;
  setText('stat-res-day', dDayUSD);
  $('stat-res-day').className = 'stat-val ' + (dDay > 0 ? 'pos' : dDay < 0 ? 'neg' : '');
  setText('stat-res-day-sub', 'vs. ' + fmtDate(prev.d));

  const d30 = last.v - hace30.v;
  const d30p = hace30.v ? (d30 / hace30.v * 100) : 0;
  setText('stat-res-30', fmtPct(d30p));
  $('stat-res-30').className = 'stat-val ' + (d30 > 0 ? 'pos' : d30 < 0 ? 'neg' : '');
  setText('stat-res-30-sub', `${d30 >= 0 ? '+' : ''}${fmtInt(d30)} M`);

  const d1y = last.v - hace1y.v;
  const d1yp = hace1y.v ? (d1y / hace1y.v * 100) : 0;
  setText('stat-res-1y', fmtPct(d1yp));
  $('stat-res-1y').className = 'stat-val ' + (d1y > 0 ? 'pos' : d1y < 0 ? 'neg' : '');
  setText('stat-res-1y-sub', `${d1y >= 0 ? '+' : ''}${fmtInt(d1y)} M`);

  // Chart (siempre con el slice del rango)
  const labels = slice.map(d => {
    const p = d.d.split('-');
    return p[2] + '/' + p[1] + '/' + p[0].slice(2);
  });
  const values = slice.map(d => d.v);
  const sliceFirst = slice[0].v, sliceLast = slice[slice.length-1].v;
  const trendColor = sliceLast >= sliceFirst ? '#4ade80' : '#f87171';

  // Identificar puntos preliminares (cargados manualmente, post último BCRA)
  // para destacarlos visualmente con un círculo más grande en otro tono.
  const baseRadius = values.length > 60 ? 0 : 2;
  const pointBgColor = slice.map(d => d._preliminar ? '#22c55e' : trendColor);
  const pointRadius  = slice.map(d => d._preliminar ? 5 : baseRadius);

  $('load-reservas').style.display = 'none';
  $('chart-reservas').style.display = 'block';

  const ctx = $('chart-reservas').getContext('2d');
  const existing = Chart.getChart('chart-reservas');
  if (existing) existing.destroy();
  const grad = ctx.createLinearGradient(0, 0, 0, 280);
  grad.addColorStop(0, trendColor + '33');
  grad.addColorStop(1, trendColor + '00');

  // Construir datasets:
  //  - Modo normal: 1 dataset con la curva completa.
  //  - Modo "Presidentes": 1 dataset por presidente con datos solo en su período (resto = null).
  //    Los segmentos vecinos comparten un punto de empalme para que la línea no quede cortada.
  let datasets;
  if (_resPorPresidente) {
    datasets = [];
    for (let i = 0; i < PRESIDENTES_RES.length; i++) {
      const p = PRESIDENTES_RES[i];
      const next = PRESIDENTES_RES[i + 1];
      const dStart = p.fecha;
      const dEnd   = next ? next.fecha : '9999-99-99';
      // Datos del rango + un punto de empalme inmediatamente posterior para conectar
      let primerPostIdx = -1;
      const data = slice.map((d, idx) => {
        if (d.d >= dStart && d.d < dEnd) return d.v;
        if (next && d.d >= dEnd && primerPostIdx === -1) {
          primerPostIdx = idx;
          return d.v;
        }
        return null;
      });
      if (data.every(v => v === null)) continue;
      datasets.push({
        label: p.nombre,
        data,
        borderColor: p.color,
        backgroundColor: p.color + '2e',
        borderWidth: 2,
        pointRadius: slice.map((d, idx) => {
          const dentro = d.d >= dStart && d.d < dEnd;
          if (!dentro) return 0;
          if (d._preliminar) return 5;
          return baseRadius;
        }),
        pointHoverRadius: 5,
        pointBackgroundColor: slice.map(d => d._preliminar ? '#22c55e' : p.color),
        fill: true,
        tension: 0.25,
        spanGaps: false,
      });
    }
    // Si por algún motivo no hubo segmentos (rango 100% pre-2003), fallback al modo normal.
    if (!datasets.length) {
      datasets = [{
        data: values, borderColor: trendColor, backgroundColor: grad, borderWidth: 2,
        pointRadius, pointHoverRadius: 5, pointBackgroundColor: pointBgColor,
        fill: true, tension: 0.25,
      }];
    }
  } else {
    datasets = [{
      data: values,
      borderColor: trendColor,
      backgroundColor: grad,
      borderWidth: 2,
      pointRadius,
      pointHoverRadius: 5,
      pointBackgroundColor: pointBgColor,
      fill: true,
      tension: 0.25,
    }];
  }

  new Chart(ctx, {
    type: 'line',
    data: { labels, datasets },
    options: {
      ...CHART_OPTS_BASE,
      plugins: {
        ...CHART_OPTS_BASE.plugins,
        legend: _resPorPresidente
          ? { display: true, position: 'top', align: 'end',
              labels: { color: 'rgba(232,234,240,0.75)', font:{size:11,family:'IBM Plex Mono'},
                boxWidth: 14, boxHeight: 2, padding: 10 } }
          : { display: false },
        tooltip: {
          ...CHART_OPTS_BASE.plugins.tooltip,
          callbacks: {
            label: ctx => {
              const pt = slice[ctx.dataIndex];
              const tag = pt?._preliminar ? ' · preliminar (carga manual)' : '';
              const pres = _resPorPresidente ? ` · ${ctx.dataset.label}` : '';
              return ' USD ' + fmtInt(ctx.parsed.y) + ' millones' + tag + pres;
            },
            title: items => fmtDate(slice[items[0].dataIndex]?.d) || items[0].label,
          },
        },
      },
      scales: {
        x: {
          grid: { color: 'rgba(35,39,54,0.6)' },
          ticks: { maxTicksLimit: 8, maxRotation: 0 },
        },
        y: {
          grid: { color: 'rgba(35,39,54,0.6)' },
          ticks: {
            maxTicksLimit: 6,
            callback: v => 'USD ' + fmtInt(v),
          },
          position: 'right',
        },
      },
    },
  });

  // Actualizar ticker
  updateTicker();
}

// Banner que muestra la variación dentro del rango activo (% y delta en USD).
// Se actualiza con cada click de rango (incluidos los de presidencia).
function renderReservasRangeStats(slice, range) {
  const el = $('range-stats-reservas');
  if (!el || !slice || slice.length < 2) {
    if (el) el.style.display = 'none';
    return;
  }
  const first = slice[0];
  const last  = slice[slice.length - 1];
  const dRange    = last.v - first.v;                       // en USD millones
  const dRangePct = first.v ? (dRange / first.v * 100) : 0;

  // Etiqueta del rango: amigable para los presets, nombre del presidente para los PRES-*
  const labelMap = {
    '1S':'Última semana','1M':'Último mes','3M':'Últimos 3 meses','6M':'Últimos 6 meses',
    '1A':'Último año','2A':'Últimos 2 años','5A':'Últimos 5 años',
    'TODO':'Histórico completo','CUSTOM':'Rango personalizado',
  };
  let label = labelMap[range] || 'Variación';
  let accent = '#4fa8f5'; // azul default de la sección Reservas
  if (typeof range === 'string' && range.startsWith('PRES-')) {
    const p = (typeof PRESIDENTES_RES !== 'undefined') &&
              PRESIDENTES_RES.find(x => x.key === range.slice(5));
    if (p) { label = `Mandato de ${p.nombre}`; accent = p.color; }
  }

  const cls = dRange > 0 ? 'rs-pos' : dRange < 0 ? 'rs-neg' : 'rs-neu';
  const pctSign = dRangePct >= 0 ? '+' : '';
  const pctFmt  = `${pctSign}${dRangePct.toFixed(1).replace('.', ',')}%`;
  const usdSign = dRange >= 0 ? '+' : '-';
  const usdAbs  = Math.abs(dRange);
  const usdFmt = `${usdSign}US$ ${fmtInt(usdAbs)} millones`;

  el.style.setProperty('--accent-color', accent);
  el.style.display = 'flex';
  el.innerHTML = `
    <span class="rs-label">${label}</span>
    <span class="rs-pct ${cls}">${pctFmt}</span>
    <span class="rs-amt">${usdFmt}</span>
    <span class="rs-period">${fmtDate(first.d)} → ${fmtDate(last.d)}</span>
  `;
}

function setupReservasRangeTabs() {
  // Inyectar botones de "rango por presidencia" antes de setupRangeTabs.
  // Cada uno usa data-r="PRES-{key}" — filterRange los entiende y filtra
  // por el período exacto del mandato (Milei queda abierto a la fecha actual).
  const presContainer = $('rt-reservas-pres');
  if (presContainer && !presContainer.children.length) {
    PRESIDENTES_RES.forEach(p => {
      const btn = document.createElement('button');
      btn.className = 'range-tab pres-tab';
      btn.dataset.r = 'PRES-' + p.key;
      btn.textContent = p.nombre;
      btn.title = `Filtrar al período de ${p.nombre}`;
      btn.style.setProperty('--pres-color', p.color);
      presContainer.appendChild(btn);
    });
  }

  setupRangeTabs('rt-reservas', r => {
    $('res-date-inputs').style.display = (r === 'CUSTOM') ? 'flex' : 'none';
    if (r !== 'CUSTOM') renderReservas(r);
    else if ($('res-desde').value && $('res-hasta').value) renderReservas('CUSTOM');
  });
  $('res-desde').addEventListener('change', () => {
    if (activeRange('rt-reservas') === 'CUSTOM') renderReservas('CUSTOM');
  });
  $('res-hasta').addEventListener('change', () => {
    if (activeRange('rt-reservas') === 'CUSTOM') renderReservas('CUSTOM');
  });
  // Defaults custom
  const hoy = new Date().toISOString().slice(0,10);
  const hace1a = new Date(); hace1a.setFullYear(hace1a.getFullYear() - 1);
  $('res-desde').value = hace1a.toISOString().slice(0,10);
  $('res-hasta').value = hoy;

  // Toggle "Presidentes" — independiente del rango activo
  const btnPres = $('btn-res-presidentes');
  if (btnPres) {
    btnPres.addEventListener('click', () => {
      _resPorPresidente = !_resPorPresidente;
      btnPres.classList.toggle('active', _resPorPresidente);
      renderReservas(activeRange('rt-reservas'));
    });
  }
}

// Countdown de refresh
let _cdTimer = null;
function startCountdown() {
  let cd = REFRESH_SEC;
  const bar = $('refresh-bar');
  const txt = $('refresh-status');
  clearInterval(_cdTimer);
  _cdTimer = setInterval(() => {
    cd--;
    if (bar) bar.style.width = (cd / REFRESH_SEC * 100) + '%';
    if (txt) txt.textContent = `Próx. actualización en ${cd >= 60 ? Math.ceil(cd / 60) + ' min' : cd + 's'}`;
    if (cd <= 0) clearInterval(_cdTimer);
  }, 1000);
}

// ═══════════════════════════════════════════════════════════════════════════
// 2. DEUDA EXTERNA — datos curados (OPC/Finanzas/FMI)
// ═══════════════════════════════════════════════════════════════════════════
const DEUDA_DATA = {
  años: [2024, 2025, 2026, 2027, 2028, 2029, 2030, 2031, 2032],
  acreedores: [
    { id:'fmi',          nombre:'FMI',              color:'#60a5fa',
      total:[3200, 2600, 4401, 6800, 8200, 9500, 8800, 7200, 5900],
      capital:[0, 0, 3413, 5100, 6400, 7800, 7200, 5900, 4800] },
    { id:'bonos',        nombre:'Bonos Soberanos',  color:'#fb923c',
      total:[9300, 9300, 8446, 8000, 7200, 6800, 7400, 8200, 7800],
      capital:[4600, 4600, 6500, 6000, 5500, 5200, 5800, 6400, 6100] },
    { id:'bopreal',      nombre:'BOPREAL',          color:'#a78bfa',
      total:[0, 2800, 1200, 800, 400, 200, 0, 0, 0],
      capital:[0, 2000, 900, 600, 300, 150, 0, 0, 0] },
    { id:'multilateral', nombre:'Multilaterales',   color:'#2dd4bf',
      total:[3200, 3200, 4716, 4200, 3900, 3600, 3400, 3200, 3000],
      capital:[1800, 1800, 2800, 2500, 2300, 2100, 2000, 1900, 1800] },
    { id:'otros',        nombre:'Otros',            color:'#6b7090',
      total:[800, 985, 742, 700, 650, 600, 550, 500, 450],
      capital:[400, 500, 400, 380, 350, 320, 300, 280, 260] },
  ],
};

let deudaView = 'total';
const DEUDA_MENSUAL = {
  // Cronograma reconstruido en abril 2026 con base en OPC, comunicados Finanzas y FMI.
  // Capital + intereses en moneda extranjera, USD millones. Bonos = Bonos soberanos + BOPREAL.
  // Sumas mensuales cuadran con los totales anuales del DEUDA_DATA.
  2026: [
    { mes:'Ene', total:4480, fmi:0,    bonos:4200, multi:230, otros:50,  hito:'9 ene · Bonares/Globales (cap+int) US$4,2B — pagado' },
    { mes:'Feb', total:1125, fmi:820,  bonos:5,    multi:250, otros:50,  hito:'2 feb · Cuota FMI US$820M — pagado' },
    { mes:'Mar', total:705,  fmi:0,    bonos:305,  multi:350, otros:50,  hito:'BOPREAL (cupón trimestral)' },
    { mes:'Abr', total:735,  fmi:30,   bonos:5,    multi:650, otros:50,  hito:'Cargos FMI US$30M · BID/BM' },
    { mes:'May', total:1155, fmi:795,  bonos:5,    multi:305, otros:50,  hito:'Cuota FMI US$795M' },
    { mes:'Jun', total:715,  fmi:0,    bonos:305,  multi:360, otros:50,  hito:'BOPREAL (cupón trimestral)' },
    { mes:'Jul', total:4670, fmi:0,    bonos:4200, multi:370, otros:100, hito:'9 jul · Bonares/Globales (cap+int) US$4,2B' },
    { mes:'Ago', total:1185, fmi:820,  bonos:5,    multi:310, otros:50,  hito:'Cuota FMI US$820M' },
    { mes:'Sep', total:1370, fmi:780,  bonos:305,  multi:235, otros:50,  hito:'Cuota FMI US$780M · BOPREAL' },
    { mes:'Oct', total:670,  fmi:0,    bonos:5,    multi:565, otros:100, hito:'BID/BM (desembolsos)' },
    { mes:'Nov', total:1210, fmi:820,  bonos:5,    multi:335, otros:50,  hito:'Cuota FMI US$820M' },
    { mes:'Dic', total:1485, fmi:336,  bonos:301,  multi:756, otros:92,  hito:'Cargos FMI · BOPREAL · cierre multilaterales' },
  ],
  2027: [
    { mes:'Ene', total:4550, fmi:0,    bonos:4300, multi:200, otros:50,  hito:'9 ene · Bonares/Globales US$4,3B (3,0B cap + 1,3B int)' },
    { mes:'Feb', total:1380, fmi:1100, bonos:10,   multi:220, otros:50,  hito:'Cuota FMI' },
    { mes:'Mar', total:560,  fmi:0,    bonos:210,  multi:300, otros:50,  hito:'BOPREAL (cupón)' },
    { mes:'Abr', total:760,  fmi:100,  bonos:10,   multi:600, otros:50,  hito:'Cargos FMI · BID/BM' },
    { mes:'May', total:1440, fmi:1100, bonos:10,   multi:280, otros:50,  hito:'Cuota FMI' },
    { mes:'Jun', total:580,  fmi:0,    bonos:210,  multi:320, otros:50,  hito:'BOPREAL (cupón)' },
    { mes:'Jul', total:4050, fmi:0,    bonos:3600, multi:350, otros:100, hito:'9 jul · Bonares/Globales US$3,6B (cap+int)' },
    { mes:'Ago', total:1450, fmi:1100, bonos:10,   multi:290, otros:50,  hito:'Cuota FMI' },
    { mes:'Sep', total:1480, fmi:1000, bonos:210,  multi:220, otros:50,  hito:'Cuota FMI · BOPREAL' },
    { mes:'Oct', total:610,  fmi:0,    bonos:10,   multi:500, otros:100, hito:'BID/BM' },
    { mes:'Nov', total:1460, fmi:1100, bonos:10,   multi:300, otros:50,  hito:'Cuota FMI' },
    { mes:'Dic', total:2180, fmi:1300, bonos:210,  multi:620, otros:50,  hito:'Cuota FMI · cierre BOPREAL · multilaterales' },
  ],
  2028: [
    { mes:'Ene', total:3750, fmi:0,    bonos:3500, multi:200, otros:50,  hito:'9 ene · Bonares/Globales (cap+int)' },
    { mes:'Feb', total:1060, fmi:800,  bonos:10,   multi:200, otros:50,  hito:'Cuota FMI' },
    { mes:'Mar', total:440,  fmi:0,    bonos:110,  multi:280, otros:50,  hito:'BOPREAL (cupón final)' },
    { mes:'Abr', total:2310, fmi:1700, bonos:10,   multi:550, otros:50,  hito:'Capital FMI' },
    { mes:'May', total:1110, fmi:800,  bonos:10,   multi:250, otros:50,  hito:'Cuota FMI' },
    { mes:'Jun', total:450,  fmi:0,    bonos:110,  multi:290, otros:50,  hito:'BOPREAL' },
    { mes:'Jul', total:3920, fmi:0,    bonos:3500, multi:320, otros:100, hito:'9 jul · Bonares/Globales' },
    { mes:'Ago', total:2030, fmi:1700, bonos:10,   multi:270, otros:50,  hito:'Capital FMI' },
    { mes:'Sep', total:1160, fmi:800,  bonos:110,  multi:200, otros:50,  hito:'Cuota FMI · BOPREAL' },
    { mes:'Oct', total:580,  fmi:0,    bonos:10,   multi:470, otros:100, hito:'BID/BM' },
    { mes:'Nov', total:1140, fmi:800,  bonos:10,   multi:280, otros:50,  hito:'Cuota FMI' },
    { mes:'Dic', total:2400, fmi:1600, bonos:210,  multi:590, otros:0,   hito:'Capital FMI · cierre BOPREAL' },
  ],
  2029: [
    { mes:'Ene', total:3530, fmi:0,    bonos:3300, multi:180, otros:50,  hito:'9 ene · Bonares/Globales (cap+int)' },
    { mes:'Feb', total:1770, fmi:1500, bonos:20,   multi:200, otros:50,  hito:'Capital FMI (cuota EFF)' },
    { mes:'Mar', total:390,  fmi:0,    bonos:70,   multi:270, otros:50,  hito:'' },
    { mes:'Abr', total:680,  fmi:100,  bonos:20,   multi:510, otros:50,  hito:'Cargos FMI · BID/BM' },
    { mes:'May', total:1800, fmi:1500, bonos:20,   multi:230, otros:50,  hito:'Capital FMI' },
    { mes:'Jun', total:590,  fmi:200,  bonos:70,   multi:270, otros:50,  hito:'Cargos FMI' },
    { mes:'Jul', total:3640, fmi:0,    bonos:3300, multi:290, otros:50,  hito:'9 jul · Bonares/Globales' },
    { mes:'Ago', total:2220, fmi:1900, bonos:20,   multi:250, otros:50,  hito:'Capital FMI (peak EFF)' },
    { mes:'Sep', total:400,  fmi:100,  bonos:70,   multi:180, otros:50,  hito:'Cargos FMI' },
    { mes:'Oct', total:500,  fmi:0,    bonos:20,   multi:430, otros:50,  hito:'BID/BM' },
    { mes:'Nov', total:1830, fmi:1500, bonos:20,   multi:260, otros:50,  hito:'Capital FMI' },
    { mes:'Dic', total:3350, fmi:2700, bonos:70,   multi:530, otros:50,  hito:'Capital final EFF · cierre multilaterales' },
  ],
  2030: [
    { mes:'Ene', total:3515, fmi:0,    bonos:3300, multi:170, otros:45,  hito:'9 ene · Bonares/Globales (último año AL30/GD30)' },
    { mes:'Feb', total:1675, fmi:1400, bonos:40,   multi:190, otros:45,  hito:'Capital FMI' },
    { mes:'Mar', total:335,  fmi:0,    bonos:40,   multi:250, otros:45,  hito:'' },
    { mes:'Abr', total:665,  fmi:100,  bonos:40,   multi:480, otros:45,  hito:'Cargos FMI · BID/BM' },
    { mes:'May', total:1705, fmi:1400, bonos:40,   multi:220, otros:45,  hito:'Capital FMI' },
    { mes:'Jun', total:545,  fmi:200,  bonos:40,   multi:260, otros:45,  hito:'Cargos FMI' },
    { mes:'Jul', total:4025, fmi:0,    bonos:3700, multi:280, otros:45,  hito:'9 jul · Vencimiento final AL30/GD30 (capital)' },
    { mes:'Ago', total:2125, fmi:1800, bonos:40,   multi:240, otros:45,  hito:'Capital FMI' },
    { mes:'Sep', total:355,  fmi:100,  bonos:40,   multi:170, otros:45,  hito:'Cargos FMI' },
    { mes:'Oct', total:495,  fmi:0,    bonos:40,   multi:410, otros:45,  hito:'BID/BM' },
    { mes:'Nov', total:1725, fmi:1400, bonos:40,   multi:240, otros:45,  hito:'Capital FMI' },
    { mes:'Dic', total:2985, fmi:2400, bonos:40,   multi:490, otros:55,  hito:'Capital FMI · cierre multilaterales' },
  ],
  2031: [
    { mes:'Ene', total:3900, fmi:0,    bonos:3700, multi:160, otros:40,  hito:'9 ene · Bonares/Globales (AL35/GD35 inicia amortización)' },
    { mes:'Feb', total:1360, fmi:1100, bonos:40,   multi:180, otros:40,  hito:'Capital FMI' },
    { mes:'Mar', total:320,  fmi:0,    bonos:40,   multi:240, otros:40,  hito:'' },
    { mes:'Abr', total:630,  fmi:100,  bonos:40,   multi:450, otros:40,  hito:'Cargos FMI · BID/BM' },
    { mes:'May', total:1380, fmi:1100, bonos:40,   multi:200, otros:40,  hito:'Capital FMI' },
    { mes:'Jun', total:520,  fmi:200,  bonos:40,   multi:240, otros:40,  hito:'Cargos FMI' },
    { mes:'Jul', total:4400, fmi:0,    bonos:4100, multi:260, otros:40,  hito:'9 jul · AL35/GD35 + AL38/GD38 (cap+int)' },
    { mes:'Ago', total:1800, fmi:1500, bonos:40,   multi:220, otros:40,  hito:'Capital FMI' },
    { mes:'Sep', total:340,  fmi:100,  bonos:40,   multi:160, otros:40,  hito:'Cargos FMI' },
    { mes:'Oct', total:460,  fmi:0,    bonos:40,   multi:380, otros:40,  hito:'BID/BM' },
    { mes:'Nov', total:1410, fmi:1100, bonos:40,   multi:230, otros:40,  hito:'Capital FMI' },
    { mes:'Dic', total:2580, fmi:2000, bonos:40,   multi:480, otros:60,  hito:'Capital FMI · cierre multilaterales' },
  ],
  2032: [
    { mes:'Ene', total:3785, fmi:0,    bonos:3600, multi:150, otros:35,  hito:'9 ene · Bonares/Globales (AL35/GD35/AL38/GD38)' },
    { mes:'Feb', total:1145, fmi:900,  bonos:40,   multi:170, otros:35,  hito:'Capital FMI' },
    { mes:'Mar', total:295,  fmi:0,    bonos:40,   multi:220, otros:35,  hito:'' },
    { mes:'Abr', total:545,  fmi:50,   bonos:40,   multi:420, otros:35,  hito:'Cargos FMI · BID/BM' },
    { mes:'May', total:1165, fmi:900,  bonos:40,   multi:190, otros:35,  hito:'Capital FMI' },
    { mes:'Jun', total:395,  fmi:100,  bonos:40,   multi:220, otros:35,  hito:'Cargos FMI' },
    { mes:'Jul', total:4075, fmi:0,    bonos:3800, multi:240, otros:35,  hito:'9 jul · AL35/GD35 + AL38/GD38' },
    { mes:'Ago', total:1575, fmi:1300, bonos:40,   multi:200, otros:35,  hito:'Capital FMI' },
    { mes:'Sep', total:275,  fmi:50,   bonos:40,   multi:150, otros:35,  hito:'Cargos FMI' },
    { mes:'Oct', total:435,  fmi:0,    bonos:40,   multi:360, otros:35,  hito:'BID/BM' },
    { mes:'Nov', total:1195, fmi:900,  bonos:40,   multi:220, otros:35,  hito:'Capital FMI' },
    { mes:'Dic', total:2265, fmi:1700, bonos:40,   multi:460, otros:65,  hito:'Capital FMI · cierre multilaterales' },
  ],
};

const activeAcreedores = new Set(DEUDA_DATA.acreedores.map(a => a.id));

function buildAcreedorChips() {
  const wrap = $('acreedor-chips');
  if (!wrap) return;
  wrap.innerHTML = DEUDA_DATA.acreedores.map(a => `
    <span class="toggle-chip on" data-id="${a.id}">
      <span class="chip-dot" style="background:${a.color}"></span>${a.nombre}
    </span>
  `).join('');
  wrap.querySelectorAll('.toggle-chip').forEach(chip => {
    chip.addEventListener('click', () => {
      const id = chip.dataset.id;
      if (activeAcreedores.has(id)) activeAcreedores.delete(id);
      else activeAcreedores.add(id);
      chip.classList.toggle('on');
      chip.classList.toggle('off');
      drawDeudaChart();
    });
  });
}

function setupDeudaTabs() {
  setupRangeTabs('rt-deuda', r => {
    deudaView = r;
    drawDeudaChart();
  });
}

// Plugin: dibuja el total encima de cada barra apilada.
// Adaptativo: en pantallas chicas reduce el font, quita el "USD" y usa
// notación compacta para que los labels no se amontonen.
const deudaTotalLabelsPlugin = {
  id: 'deudaTotalLabels',
  afterDatasetsDraw(chart) {
    const { ctx, data } = chart;
    if (!data.datasets.length) return;
    const lastIdx = data.datasets.length - 1;
    const lastMeta = chart.getDatasetMeta(lastIdx);
    if (!lastMeta || !lastMeta.data || !lastMeta.data.length) return;

    // Espacio disponible por barra (incluye el gap entre barras)
    const barCount = lastMeta.data.length;
    const slotWidth = chart.chartArea.width / barCount;

    // Cuatro niveles según el espacio por barra: holgado → muy chico
    // En el holgado mostramos "USD 19.505 millones"; en el resto solo el número.
    let fontSize, prefix, suffix;
    if (slotWidth >= 110) {
      fontSize = 11; prefix = 'USD '; suffix = ' millones';
    } else if (slotWidth >= 70) {
      fontSize = 11; prefix = 'USD '; suffix = '';
    } else if (slotWidth >= 45) {
      fontSize = 10; prefix = '';     suffix = '';
    } else if (slotWidth >= 30) {
      fontSize = 9;  prefix = '';     suffix = '';
    } else {
      fontSize = 8;  prefix = '';     suffix = '';
    }

    ctx.save();
    ctx.fillStyle = '#e8eaf0';
    ctx.font = `600 ${fontSize}px 'IBM Plex Mono', monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';

    lastMeta.data.forEach((bar, i) => {
      const total = data.datasets.reduce((s, ds) => s + (ds.data[i] || 0), 0);
      if (total <= 0) return;
      // Total en millones — número plano con separador de miles
      // (ej. "USD 19.505 millones", "19.505" o "985")
      const txt = prefix + fmtInt(total) + suffix;
      // Permitir leve overflow (hasta 4px) antes de descartar — preferimos
      // un label algo "apretado" a no mostrarlo
      if (ctx.measureText(txt).width > slotWidth + 4) return;
      ctx.fillText(txt, bar.x, bar.y - 3);
    });
    ctx.restore();
  },
};

function openDeudaMensual(year) {
  const sel = $('deuda-mes-year');
  if (!sel) return;
  // Si el año pedido no está en el dropdown, no hacemos nada
  const opt = Array.from(sel.options).find(o => String(o.value) === String(year));
  if (!opt) return;
  sel.value = String(year);
  sel.dispatchEvent(new Event('change'));
}

function drawDeudaChart() {
  const años = DEUDA_DATA.años;
  const key  = (deudaView === 'capital') ? 'capital' : 'total';
  const acreedores = (deudaView === 'fmi')
    ? DEUDA_DATA.acreedores.filter(a => a.id === 'fmi')
    : DEUDA_DATA.acreedores.filter(a => activeAcreedores.has(a.id));

  const datasets = acreedores.map(a => ({
    label: a.nombre,
    data: a[key],
    backgroundColor: a.color,
    borderRadius: 4,
    borderSkipped: false,
    borderWidth: 0,
  }));

  const existing = Chart.getChart('chart-deuda');
  if (existing) existing.destroy();
  const ctx = $('chart-deuda').getContext('2d');
  new Chart(ctx, {
    type: 'bar',
    data: { labels: años.map(String), datasets },
    plugins: [deudaTotalLabelsPlugin],
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      // Cursor pointer si hay barras con detalle mensual disponible
      onHover: (evt, elements, chart) => {
        const target = evt.native?.target;
        if (!target) return;
        if (elements.length) {
          const año = años[elements[0].index];
          target.style.cursor = DEUDA_MENSUAL[año] ? 'pointer' : 'default';
        } else {
          target.style.cursor = 'default';
        }
      },
      // Click → abre detalle mensual del año seleccionado
      onClick: (evt, elements, chart) => {
        if (!elements.length) return;
        const año = años[elements[0].index];
        if (DEUDA_MENSUAL[año]) openDeudaMensual(año);
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: '#1a1e28',
          borderColor: '#2d3245',
          borderWidth: 1,
          titleColor: '#c5c9d6',
          bodyColor: '#e8eaf0',
          callbacks: {
            label: ctx => `${ctx.dataset.label}: USD ${fmtInt(ctx.parsed.y)} millones`,
            footer: items => {
              const año = años[items[0].dataIndex];
              const total = 'Total: USD ' + fmtInt(items.reduce((s,i)=>s+i.parsed.y,0)) + ' millones';
              return DEUDA_MENSUAL[año] ? [total, '↳ click para ver detalle mensual'] : total;
            },
          },
          footerColor: '#e8eaf0',
          footerFont: { family: 'IBM Plex Mono', size: 12, weight: 'bold' },
        },
      },
      layout: { padding: { top: 22 } }, // espacio para los labels de total
      scales: {
        x: {
          stacked: true,
          ticks: { color: '#a0a5b8' },
          grid: { display: false },
        },
        y: {
          stacked: true,
          ticks: {
            color: '#a0a5b8',
            callback: v => 'USD ' + fmtInt(v),
          },
          grid: { color: 'rgba(35,39,54,0.6)' },
          position: 'right',
        },
      },
    },
  });

  // Leyenda manual
  const legend = $('deuda-legend');
  legend.innerHTML = acreedores.map(a => `
    <div class="legend-item">
      <div class="legend-dot" style="background:${a.color}"></div>${a.nombre}
    </div>`).join('');

  // Tabla
  renderDeudaTable(acreedores, key);
}

function renderDeudaTable(acreedores, key) {
  const años = DEUDA_DATA.años;
  const table = $('deuda-table');
  if (!table) return;

  const th = '<thead><tr><th>Acreedor</th>' +
    años.map(a => `<th>${a}</th>`).join('') +
    '<th>Total</th></tr></thead>';

  const totalesPorAño = años.map((_, i) =>
    acreedores.reduce((s, a) => s + (a[key][i] || 0), 0)
  );

  const rows = acreedores.map(a => {
    const total = a[key].reduce((s,v) => s+v, 0);
    const maxVal = Math.max(...a[key]);
    return `<tr>
      <td><span style="display:inline-block;width:8px;height:8px;border-radius:2px;background:${a.color};margin-right:8px;vertical-align:middle"></span>${a.nombre}</td>
      ${años.map((_, i) => {
        const v = a[key][i] || 0;
        const pct = maxVal > 0 ? (v / maxVal * 50) : 0;
        return `<td>
          <div class="td-bar-wrap">
            <span>${v > 0 ? fmtInt(v) : '—'}</span>
            ${v > 0 ? `<div class="td-bar" style="width:${pct}px;background:${a.color};opacity:0.6"></div>` : ''}
          </div>
        </td>`;
      }).join('')}
      <td class="td-total">${fmtInt(total)}</td>
    </tr>`;
  }).join('');

  const totalRow = `<tr class="highlight-row">
    <td><strong>Total</strong></td>
    ${totalesPorAño.map(t => `<td class="td-total">${fmtInt(t)}</td>`).join('')}
    <td class="td-total">${fmtInt(totalesPorAño.reduce((s,v)=>s+v,0))}</td>
  </tr>`;

  table.innerHTML = th + '<tbody>' + rows + totalRow + '</tbody>';
}

// ═══════════════════════════════════════════════════════════════════════════
// 3. RIESGO PAÍS
// ═══════════════════════════════════════════════════════════════════════════
// Estrategia de varios niveles:
//  - Histórico + variaciones (1S/1M/1A/...) → ArgentinaDatos (cierre EMBI+ JP Morgan)
//  - Valor del header (en orden de preferencia):
//     1) Worker propio → scrape de BondTerminal (valor exacto en vivo)
//     2) Estimación intra-day desde Data912 (aprox ±10 pb)
//     3) Cierre oficial publicado (último publicado por JP Morgan)
const RIESGO_LIVE_URL = 'https://canuto-riesgo.lenzimartin.workers.dev/';

let riesgoRaw = [];
let _riesgoLastLive = null;

// Modo "Presidentes": pinta la curva del riesgo país en segmentos por presidencia.
// La serie EMBI+ JP Morgan tiene datos desde 1999-01-22, así que arrancamos
// en Menem 2 y cubrimos todos los mandatos hasta hoy.
let _riesgoPorPresidente = false;
const PRESIDENTES_RIESGO = [
  { key:'cm',  fecha: '1999-01-22', nombre: 'Menem',         color: '#dc2626' }, // rojo (pre-1999-12-10)
  { key:'fdr', fecha: '1999-12-10', nombre: 'De la Rúa',     color: '#10b981' }, // verde
  { key:'ed',  fecha: '2002-01-02', nombre: 'Duhalde',       color: '#f97316' }, // naranja
  { key:'nk',  fecha: '2003-05-25', nombre: 'N. Kirchner',   color: '#60a5fa' }, // azul claro
  { key:'cfk', fecha: '2007-12-10', nombre: 'CFK',           color: '#7dd3fc' }, // celeste
  { key:'mm',  fecha: '2015-12-10', nombre: 'Macri',         color: '#fbbf24' }, // amarillo
  { key:'af',  fecha: '2019-12-10', nombre: 'A. Fernández',  color: '#1e40af' }, // azul oscuro
  { key:'jm',  fecha: '2023-12-10', nombre: 'Milei',         color: '#a855f7' }, // violeta
];

async function loadRiesgo() {
  riesgoRaw = await fetchAD('/finanzas/indices/riesgo-pais');
}

// Intenta primero el worker (valor exacto). Si falla, cae a Data912 (estimación).
async function loadRiesgoLive() {
  // Nivel 1: worker propio
  try {
    const r = await fetch(RIESGO_LIVE_URL, { cache: 'no-store' });
    if (r.ok) {
      const j = await r.json();
      if (typeof j.valor === 'number' && j.valor > 0) {
        return { exactValue: j.valor, source: 'bondterminal', ts: j.ts };
      }
    }
  } catch(e) {
    console.warn('riesgo worker failed:', e.message);
  }
  // Nivel 2: fallback a Data912 (estimación con duration)
  try {
    const r = await fetch('https://data912.com/live/arg_bonds', { cache: 'no-store' });
    if (!r.ok) throw new Error('data912 ' + r.status);
    const all = await r.json();
    const wanted = ['GD29D','GD30D','GD35D','GD38D','GD41D','GD46D'];
    const bonos = wanted
      .map(s => all.find(b => b.symbol === s))
      .filter(b => b && typeof b.pct_change === 'number' && (b.q_op || 0) > 0
                && b.pct_change > -50 && b.pct_change < 50);
    if (bonos.length < 2) return null;
    const totQ = bonos.reduce((s, b) => s + b.q_op, 0);
    const avgPct = bonos.reduce((s, b) => s + b.pct_change * b.q_op, 0) / totQ;
    return { avgPctChange: avgPct, count: bonos.length, source: 'data912' };
  } catch(e) {
    console.warn('riesgo data912 failed:', e.message);
    return null;
  }
}

// Convierte cambio % de precio (ponderado por liquidez) en delta de spread (bps).
// Δyield ≈ -(ΔP/P) / MD ; con MD=4 calibrado contra cierres de BondTerminal,
// el error típico vs el EMBI+ real queda en ±5-15 pb.
function pctChangeToBpsDelta(pctChange) {
  const MOD_DURATION = 4;
  return Math.round(-pctChange * 100 / MOD_DURATION);
}

function renderRiesgo(range) {
  const data = sliceByRange('riesgo', riesgoRaw, 'fecha', range);
  if (!data.length) return;
  const s = calcStats(data, d => d.valor);

  setText('stat-riesgo-max', s.max.toLocaleString('es-AR'));
  setText('stat-riesgo-max-fecha', fmtDateShort(s.maxItem?.fecha));
  setText('stat-riesgo-min', s.min.toLocaleString('es-AR'));
  setText('stat-riesgo-min-fecha', fmtDateShort(s.minItem?.fecha));
  const varTotal = s.first ? ((s.last - s.first) / s.first * 100) : null;
  setText('stat-riesgo-var', varTotal !== null ? fmtPct(varTotal) : '—');

  // Construimos chartPoints uniendo la serie oficial con el posible punto live.
  // Cada punto lleva su flag _isLive para que tanto el modo normal como el de
  // presidentes lo puedan resaltar (más grande y en verde).
  const chartPoints = data.map(d => ({ fecha: d.fecha, valor: d.valor, _isLive: false }));
  const live = _riesgoLastLive;
  const lastFecha = data[data.length - 1].fecha; // YYYY-MM-DD
  const todayISO = new Date().toISOString().slice(0, 10);
  if (live && typeof live.exactValue === 'number' && todayISO > lastFecha) {
    chartPoints.push({ fecha: todayISO, valor: live.exactValue, _isLive: true });
  }

  const labels     = chartPoints.map(d => fmtDateShort(d.fecha));
  const values     = chartPoints.map(d => d.valor);
  const fullLabels = chartPoints.map(d =>
    d._isLive ? `${fmtDate(d.fecha)} · en vivo (BondTerminal)` : fmtDate(d.fecha)
  );
  const baseRadius = values.length > 60 ? 0 : 2;

  $('load-riesgo').style.display = 'none';
  $('chart-riesgo').style.display = 'block';

  if (_riesgoPorPresidente) {
    _renderRiesgoPorPresidente(chartPoints, labels, fullLabels, baseRadius);
  } else {
    const pointBgColor = chartPoints.map(d => d._isLive ? '#22c55e' : '#f87171');
    const pointRadius  = chartPoints.map(d => d._isLive ? 5 : baseRadius);
    makeLineChart('chart-riesgo', labels, values, '#f87171', true, ' pb', false, {
      dataset: { pointBackgroundColor: pointBgColor, pointRadius },
      tooltipCallbacks: {
        title: items => fullLabels[items[0].dataIndex] || items[0].label,
      },
    });
  }
  updateRiesgoHeader();
}

// Render del chart con un dataset por presidente — colorea cada tramo con
// el color del mandato. El punto live (si está) cae en el período de Milei
// y se resalta más grande / en verde como en el modo normal.
function _renderRiesgoPorPresidente(chartPoints, labels, fullLabels, baseRadius) {
  const ctx = $('chart-riesgo').getContext('2d');
  const existing = Chart.getChart('chart-riesgo');
  if (existing) existing.destroy();

  const datasets = [];
  for (let i = 0; i < PRESIDENTES_RIESGO.length; i++) {
    const p    = PRESIDENTES_RIESGO[i];
    const next = PRESIDENTES_RIESGO[i + 1];
    const dStart = p.fecha;
    const dEnd   = next ? next.fecha : '9999-99-99';
    // Cada dataset incluye solo los puntos de su período + el primer punto del
    // siguiente período como empalme (para que la línea no quede cortada).
    let primerPostIdx = -1;
    const segData = chartPoints.map((d, idx) => {
      if (d.fecha >= dStart && d.fecha < dEnd) return d.valor;
      if (next && d.fecha >= dEnd && primerPostIdx === -1) {
        primerPostIdx = idx;
        return d.valor;
      }
      return null;
    });
    if (segData.every(v => v === null)) continue;
    datasets.push({
      label: p.nombre,
      data: segData,
      borderColor: p.color,
      backgroundColor: p.color + '2e',
      borderWidth: 2,
      pointRadius: chartPoints.map(d => {
        const dentro = d.fecha >= dStart && d.fecha < dEnd;
        if (!dentro) return 0;
        if (d._isLive) return 5;
        return baseRadius;
      }),
      pointHoverRadius: 5,
      pointBackgroundColor: chartPoints.map(d => d._isLive ? '#22c55e' : p.color),
      fill: true,
      tension: 0.25,
      spanGaps: false,
    });
  }

  // Si por algún motivo no quedaron segmentos (ej. rango 100% pre-1999),
  // caemos al render normal con makeLineChart.
  if (!datasets.length) {
    const values = chartPoints.map(d => d.valor);
    const pointBgColor = chartPoints.map(d => d._isLive ? '#22c55e' : '#f87171');
    const pointRadius  = chartPoints.map(d => d._isLive ? 5 : baseRadius);
    makeLineChart('chart-riesgo', labels, values, '#f87171', true, ' pb', false, {
      dataset: { pointBackgroundColor: pointBgColor, pointRadius },
      tooltipCallbacks: {
        title: items => fullLabels[items[0].dataIndex] || items[0].label,
      },
    });
    return;
  }

  new Chart(ctx, {
    type: 'line',
    data: { labels, datasets },
    options: {
      ...CHART_OPTS_BASE,
      plugins: {
        ...CHART_OPTS_BASE.plugins,
        legend: {
          display: true, position: 'top', align: 'end',
          labels: {
            color: 'rgba(232,234,240,0.75)',
            font: { size: 11, family: 'IBM Plex Mono' },
            boxWidth: 14, boxHeight: 2, padding: 10,
          },
        },
        tooltip: {
          ...CHART_OPTS_BASE.plugins.tooltip,
          callbacks: {
            title: items => fullLabels[items[0].dataIndex] || items[0].label,
            label: ctx => ` ${fmtNum(ctx.parsed.y)} pb · ${ctx.dataset.label}`,
          },
        },
      },
    },
  });
}

// Decide qué mostrar en el header (exacto live > estimación > cierre oficial).
function updateRiesgoHeader() {
  if (!riesgoRaw.length) return;
  const last = riesgoRaw[riesgoRaw.length - 1];
  const prev = riesgoRaw.length > 1 ? riesgoRaw[riesgoRaw.length - 2] : null;
  const diffOficial = prev ? ((last.valor - prev.valor) / prev.valor * 100) : null;

  const live = _riesgoLastLive;
  const tag = $('riesgo-live-tag');
  const badge = $('badge-riesgo');
  const horaLocal = new Date().toLocaleTimeString('es-AR', { hour:'2-digit', minute:'2-digit' });

  // Caso A: tenemos el valor EXACTO desde el worker (BondTerminal)
  if (live && typeof live.exactValue === 'number') {
    const v = live.exactValue;
    setText('val-riesgo', `${v.toLocaleString('es-AR')} pb`);
    setText('meta-riesgo', `EMBI en vivo · BondTerminal · ${horaLocal}`);
    setText('meta-riesgo-oficial', `Cierre EMBI+ JP Morgan: ${last.valor.toLocaleString('es-AR')} pb · ${fmtDate(last.fecha)}`);
    tag.textContent = 'live';
    tag.className = 'ind-badge badge-live';
    const diffLive = ((v - last.valor) / last.valor * 100);
    badge.textContent = fmtPct(diffLive);
    badge.className = `ind-badge ${badgeCls(diffLive, true)}`;
    setTickerVal('riesgo', `${v.toLocaleString('es-AR')} pb`);
    return;
  }

  // Caso B: estimación desde Data912 (fallback si el worker está caído)
  if (live && typeof live.avgPctChange === 'number' && Math.abs(live.avgPctChange) >= 0.05) {
    const deltaBps = pctChangeToBpsDelta(live.avgPctChange);
    const liveValue = Math.max(0, last.valor + deltaBps);
    setText('val-riesgo', `${liveValue.toLocaleString('es-AR')} pb`);
    setText('meta-riesgo', `Estimación intra-day · ${live.count} bonos · ${horaLocal}`);
    setText('meta-riesgo-oficial', `Cierre EMBI+: ${last.valor.toLocaleString('es-AR')} pb · ${fmtDate(last.fecha)} · estimación puede diferir ±10-15 pb`);
    tag.textContent = 'aprox';
    tag.className = 'ind-badge badge-live';
    const diffLive = ((liveValue - last.valor) / last.valor * 100);
    badge.textContent = fmtPct(diffLive);
    badge.className = `ind-badge ${badgeCls(diffLive, true)}`;
    setTickerVal('riesgo', `${liveValue.toLocaleString('es-AR')} pb`);
    return;
  }

  // Caso C: fallback final, cierre oficial puro
  setText('val-riesgo', `${last.valor.toLocaleString('es-AR')} pb`);
  setText('meta-riesgo', `Cierre EMBI+ · ${fmtDate(last.fecha)}`);
  setText('meta-riesgo-oficial', live ? 'Mercado sin variación intra-day' : 'Datos en vivo no disponibles — mostrando último cierre publicado');
  tag.textContent = 'cierre';
  tag.className = 'ind-badge badge-stale';
  badge.textContent = diffOficial !== null ? fmtPct(diffOficial) : '—';
  badge.className = `ind-badge ${badgeCls(diffOficial, true)}`;
  setTickerVal('riesgo', `${last.valor.toLocaleString('es-AR')} pb`);
}

async function refreshRiesgoLive() {
  const prev = _riesgoLastLive;
  _riesgoLastLive = await loadRiesgoLive();
  updateRiesgoHeader();
  // Si tenemos valor exacto live, re-renderizamos el chart para reflejar
  // el punto extra/actualizado. Solo si el valor cambió, para no parpadear de gusto.
  const newExact = _riesgoLastLive?.exactValue;
  const prevExact = prev?.exactValue;
  if (newExact != null && newExact !== prevExact && riesgoRaw.length) {
    renderRiesgo(activeRange('rt-riesgo'));
  }
}

async function initRiesgo() {
  try {
    await loadRiesgo();
    renderRiesgo(activeRange('rt-riesgo'));
    attachCustomRange('riesgo', [], renderRiesgo);

    // Toggle "🎨 Presidentes" — repinta la curva por períodos de mandato.
    const btnPres = $('btn-riesgo-presidentes');
    if (btnPres) {
      btnPres.addEventListener('click', () => {
        _riesgoPorPresidente = !_riesgoPorPresidente;
        btnPres.classList.toggle('active', _riesgoPorPresidente);
        renderRiesgo(activeRange('rt-riesgo'));
      });
    }

    // Arranca el ciclo de live (cada 5 min; no consulta si la pestaña está oculta)
    refreshRiesgoLive();
    setInterval(() => {
      if (document.hidden) return;
      _ultRiesgo = Date.now();
      refreshRiesgoLive();
    }, 5 * 60 * 1000);
  } catch(e) { setText('load-riesgo', 'Error al cargar datos.'); }
}

// ═══════════════════════════════════════════════════════════════════════════
// 4. INFLACIÓN MENSUAL
// ═══════════════════════════════════════════════════════════════════════════
let inflRaw = [];
async function loadInflacion() {
  inflRaw = await fetchAD('/finanzas/indices/inflacion');
}
function renderInflacion(range) {
  const data = sliceByRange('inflacion', inflRaw, 'fecha', range);
  if (!data.length) return;
  const labels = data.map(d => fmtDateShort(d.fecha));
  const values = data.map(d => d.valor);
  const s = calcStats(data, d => d.valor);
  const last = data[data.length-1];
  const prev = data.length > 1 ? data[data.length-2] : null;
  const diff = prev ? last.valor - prev.valor : null;

  setText('val-inflacion', `${fmtNum(last.valor)}%`);
  setText('meta-inflacion', `Último dato: ${fmtDate(last.fecha)}`);
  const badge = $('badge-inflacion');
  badge.textContent = diff !== null ? fmtPct(diff) : '—';
  badge.className = `ind-badge ${badgeCls(diff, true)}`;

  // Acumulado año
  const hoy = new Date();
  const inicioAnio = inflRaw.filter(d => {
    const f = _parseFecha(d.fecha);
    return f && f.getFullYear() === hoy.getFullYear();
  });
  const acum = inicioAnio.reduce((acc, d) => acc * (1 + d.valor/100), 1) - 1;
  setText('stat-infl-anual', `${(acum*100).toFixed(1)}%`);
  setText('stat-infl-anual-sub', `${hoy.getFullYear()}`);
  setText('stat-infl-max', `${fmtNum(s.max)}%`);
  setText('stat-infl-max-fecha', fmtDateShort(s.maxItem?.fecha));
  setText('stat-infl-min', `${fmtNum(s.min)}%`);
  setText('stat-infl-min-fecha', fmtDateShort(s.minItem?.fecha));

  $('load-inflacion').style.display = 'none';
  $('chart-inflacion').style.display = 'block';
  makeBarChart('chart-inflacion', labels, values, '#4ade80', '%', dateTooltip(data));
  updateTicker();
}
async function initInflacion() {
  try {
    await loadInflacion();
    renderInflacion(activeRange('rt-inflacion'));
    attachCustomRange('inflacion', [{r:"1M",label:"1M"},{r:"3M",label:"3M"}], renderInflacion);
  } catch(e) { setText('load-inflacion', 'Error al cargar datos.'); }
}

// ═══════════════════════════════════════════════════════════════════════════
// 5. INFLACIÓN INTERANUAL
// ═══════════════════════════════════════════════════════════════════════════
let inflIARaw = [];
async function loadInflacionIA() {
  // ArgentinaDatos usa camelCase: /finanzas/indices/inflacionInteranual
  inflIARaw = await fetchAD('/finanzas/indices/inflacionInteranual');
}
function renderInflacionIA(range) {
  const data = sliceByRange('inflacion-ia', inflIARaw, 'fecha', range);
  if (!data.length) return;
  const labels = data.map(d => fmtDateShort(d.fecha));
  const values = data.map(d => d.valor);
  const s = calcStats(data, d => d.valor);
  const last = data[data.length-1];
  const prev = data.length > 1 ? data[data.length-2] : null;
  const diff = prev ? (last.valor - prev.valor) : null;

  setText('val-inflacion-ia', `${fmtNum(last.valor, 1)}%`);
  setText('meta-inflacion-ia', `Último dato: ${fmtDate(last.fecha)}`);
  const badge = $('badge-inflacion-ia');
  badge.textContent = diff !== null ? `${diff >= 0 ? '+' : ''}${fmtNum(diff, 1)} pp` : '—';
  badge.className = `ind-badge ${badgeCls(diff, true)}`;

  setText('stat-ia-max', `${fmtNum(s.max, 1)}%`);
  setText('stat-ia-max-fecha', fmtDateShort(s.maxItem?.fecha));
  setText('stat-ia-min', `${fmtNum(s.min, 1)}%`);
  setText('stat-ia-min-fecha', fmtDateShort(s.minItem?.fecha));

  $('load-inflacion-ia').style.display = 'none';
  $('chart-inflacion-ia').style.display = 'block';
  makeLineChart('chart-inflacion-ia', labels, values, '#2dd4bf', true, '%', false, dateTooltip(data));
}
async function initInflacionIA() {
  try {
    await loadInflacionIA();
    renderInflacionIA(activeRange('rt-inflacion-ia'));
    attachCustomRange('inflacion-ia', [{r:"6M",label:"6M"}], renderInflacionIA);
  } catch(e) { setText('load-inflacion-ia', 'Error al cargar datos.'); }
}

// ═══════════════════════════════════════════════════════════════════════════
// 6. TASA DE POLÍTICA MONETARIA / TAMAR
//    Intento 1: BCRA oficial Monetarias var 6 (TPM/TAMAR) — diaria, sin auth
//    Intento 2: BCRA Monetarias var 7 (BADLAR bancos privados)
// ═══════════════════════════════════════════════════════════════════════════
let tasaRaw = [];
async function loadTasa() {
  // BCRA v4.0 — TAMAR bancos privados (id 44) es el reemplazo moderno de la TPM
  const desde = (() => { const d = new Date(); d.setFullYear(d.getFullYear() - 5); return d.toISOString().slice(0,10); })();
  const hasta = new Date().toISOString().slice(0,10);
  const url = `https://api.bcra.gob.ar/estadisticas/v4.0/Monetarias/44?desde=${desde}&hasta=${hasta}&limit=3000`;
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const json = await res.json();
  const arr = json?.results?.[0]?.detalle || [];
  if (!arr.length) throw new Error('respuesta vacía');
  arr.sort((a, b) => a.fecha < b.fecha ? -1 : 1);
  tasaRaw = arr.map(r => ({ fecha: r.fecha, valor: r.valor }));
}
function renderTasa(range) {
  const data = sliceByRange('tasa', tasaRaw, 'fecha', range);
  if (!data.length) return;
  const valFn = d => d.valor ?? null;
  const valid = data.filter(d => valFn(d) !== null);
  if (!valid.length) return;
  const labels = valid.map(d => fmtDateShort(d.fecha));
  const values = valid.map(d => valFn(d));
  const s = calcStats(valid, valFn);
  const last = valid[valid.length-1];
  const prev = valid.length > 1 ? valid[valid.length-2] : null;
  const diff = prev ? (valFn(last) - valFn(prev)) : null;

  setText('val-tasa', `${fmtNum(valFn(last))}% TNA`);
  setText('meta-tasa', `Último dato: ${fmtDate(last.fecha)}`);
  const badge = $('badge-tasa');
  badge.textContent = diff !== null ? `${diff >= 0 ? '+' : ''}${fmtNum(diff)} pp` : '—';
  badge.className = 'ind-badge badge-neu';

  setText('stat-tasa-max', `${fmtNum(s.max)}%`);
  setText('stat-tasa-max-fecha', fmtDateShort(s.maxItem?.fecha));
  setText('stat-tasa-min', `${fmtNum(s.min)}%`);
  setText('stat-tasa-min-fecha', fmtDateShort(s.minItem?.fecha));
  const varTotal = s.last - s.first;
  setText('stat-tasa-var', `${varTotal >= 0 ? '+' : ''}${fmtNum(varTotal)} pp`);

  $('load-tasa').style.display = 'none';
  $('chart-tasa').style.display = 'block';
  makeLineChart('chart-tasa', labels, values, '#a78bfa', true, '% TNA', true, dateTooltip(valid));
}
async function initTasa() {
  try {
    await loadTasa();
    renderTasa(activeRange('rt-tasa'));
    attachCustomRange('tasa', [], renderTasa);
  } catch(e) { setText('load-tasa', 'Error al cargar datos.'); }
}

// ═══════════════════════════════════════════════════════════════════════════
// 7. UVA
// ═══════════════════════════════════════════════════════════════════════════
let uvaRaw = [];
async function loadUVA() {
  uvaRaw = await fetchAD('/finanzas/indices/uva');
}
function renderUVA(range) {
  const data = sliceByRange('uva', uvaRaw, 'fecha', range);
  if (!data.length) return;
  const labels = data.map(d => fmtDateShort(d.fecha));
  const values = data.map(d => d.valor);
  const s = calcStats(data, d => d.valor);
  const last = data[data.length-1];
  const prev = data.length > 1 ? data[data.length-2] : null;
  const diff = prev ? ((last.valor - prev.valor) / prev.valor * 100) : null;

  setText('val-uva', `$${fmtNum(last.valor, 2)}`);
  setText('meta-uva', `Último dato: ${fmtDate(last.fecha)}`);
  const badge = $('badge-uva');
  badge.textContent = diff !== null ? fmtPct(diff) : '—';
  badge.className = 'ind-badge badge-neu';

  const varTotal = s.first ? ((s.last - s.first) / s.first * 100) : null;
  setText('stat-uva-var', varTotal !== null ? fmtPct(varTotal) : '—');
  setText('stat-uva-max', `$${fmtNum(s.max, 2)}`);
  setText('stat-uva-max-fecha', fmtDateShort(s.maxItem?.fecha));

  $('load-uva').style.display = 'none';
  $('chart-uva').style.display = 'block';
  makeLineChart('chart-uva', labels, values, '#f472b6', true, '', false, dateTooltip(data));
}
async function initUVA() {
  try {
    await loadUVA();
    renderUVA(activeRange('rt-uva'));
    attachCustomRange('uva', [{r:"5A",label:"5A"}], renderUVA);
  } catch(e) { setText('load-uva', 'Error al cargar datos.'); }
}

// ═══════════════════════════════════════════════════════════════════════════
// 8. DESOCUPACIÓN — datos curados manualmente desde INDEC EPH
//    Para actualizar: agregar el último trimestre cuando INDEC publica
//    Fuente: https://www.indec.gob.ar/indec/web/Nivel4-Tema-4-31-58
// ═══════════════════════════════════════════════════════════════════════════
// ─────────── EPH PUNTUAL · Gran Buenos Aires · ondas mayo/octubre 1974-2003 ───────────
// En 2003 se reformuló la EPH a "continua" trimestral con cobertura nacional (31 aglomerados).
// Las dos series no son directamente comparables pero las graficamos juntas.
const DESOC_DATA_PUNTUAL = [
  {fecha:'1974-05-15',valor:4.5},{fecha:'1974-10-15',valor:3.4},
  {fecha:'1975-05-15',valor:3.1},{fecha:'1975-10-15',valor:2.4},
  {fecha:'1976-05-15',valor:4.4},{fecha:'1976-10-15',valor:4.5},
  {fecha:'1977-05-15',valor:3.0},{fecha:'1977-10-15',valor:2.0},
  {fecha:'1978-05-15',valor:3.4},{fecha:'1978-10-15',valor:2.8},
  {fecha:'1979-05-15',valor:2.5},{fecha:'1979-10-15',valor:2.0},
  {fecha:'1980-05-15',valor:2.6},{fecha:'1980-10-15',valor:2.5},
  {fecha:'1981-05-15',valor:4.2},{fecha:'1981-10-15',valor:5.3},
  {fecha:'1982-05-15',valor:5.7},{fecha:'1982-10-15',valor:5.3},
  {fecha:'1983-05-15',valor:5.0},{fecha:'1983-10-15',valor:4.7},
  {fecha:'1984-05-15',valor:4.4},{fecha:'1984-10-15',valor:4.4},
  {fecha:'1985-05-15',valor:6.3},{fecha:'1985-10-15',valor:5.9},
  {fecha:'1986-05-15',valor:5.6},{fecha:'1986-10-15',valor:5.2},
  {fecha:'1987-05-15',valor:5.7},{fecha:'1987-10-15',valor:5.9},
  {fecha:'1988-05-15',valor:6.5},{fecha:'1988-10-15',valor:6.3},
  {fecha:'1989-05-15',valor:8.1},{fecha:'1989-10-15',valor:7.6},
  {fecha:'1990-05-15',valor:8.6},{fecha:'1990-10-15',valor:6.0},
  {fecha:'1991-05-15',valor:6.9},{fecha:'1991-10-15',valor:6.0},
  {fecha:'1992-05-15',valor:6.9},{fecha:'1992-10-15',valor:7.0},
  {fecha:'1993-05-15',valor:9.9},{fecha:'1993-10-15',valor:9.6},
  {fecha:'1994-05-15',valor:10.7},{fecha:'1994-10-15',valor:12.1},
  {fecha:'1995-05-15',valor:18.4},{fecha:'1995-10-15',valor:16.6},
  {fecha:'1996-05-15',valor:17.1},{fecha:'1996-10-15',valor:17.3},
  {fecha:'1997-05-15',valor:16.1},{fecha:'1997-10-15',valor:13.7},
  {fecha:'1998-05-15',valor:13.2},{fecha:'1998-10-15',valor:12.4},
  {fecha:'1999-05-15',valor:14.5},{fecha:'1999-10-15',valor:13.8},
  {fecha:'2000-05-15',valor:15.4},{fecha:'2000-10-15',valor:14.7},
  {fecha:'2001-05-15',valor:16.4},{fecha:'2001-10-15',valor:18.3},
  {fecha:'2002-05-15',valor:21.5},{fecha:'2002-10-15',valor:17.8},
  {fecha:'2003-05-15',valor:15.6},
];
// ─────────── EPH CONTINUA · 31 aglomerados nacionales · trimestral 2003-presente ───────────
const DESOC_DATA_CONTINUA = [
  {fecha:'2003-09-30',valor:16.3},{fecha:'2003-12-31',valor:14.5},
  {fecha:'2004-03-31',valor:14.4},{fecha:'2004-06-30',valor:14.8},{fecha:'2004-09-30',valor:13.2},{fecha:'2004-12-31',valor:12.1},
  {fecha:'2005-03-31',valor:13.0},{fecha:'2005-06-30',valor:12.1},{fecha:'2005-09-30',valor:11.1},{fecha:'2005-12-31',valor:10.1},
  {fecha:'2006-03-31',valor:11.4},{fecha:'2006-06-30',valor:10.4},{fecha:'2006-09-30',valor:10.2},{fecha:'2006-12-31',valor:8.7},
  {fecha:'2007-03-31',valor:9.8},{fecha:'2007-06-30',valor:8.5},{fecha:'2007-09-30',valor:8.1},{fecha:'2007-12-31',valor:7.5},
  {fecha:'2008-03-31',valor:8.4},{fecha:'2008-06-30',valor:8.0},{fecha:'2008-09-30',valor:7.8},{fecha:'2008-12-31',valor:7.3},
  {fecha:'2009-03-31',valor:8.4},{fecha:'2009-06-30',valor:8.8},{fecha:'2009-09-30',valor:9.1},{fecha:'2009-12-31',valor:8.4},
  {fecha:'2010-03-31',valor:8.3},{fecha:'2010-06-30',valor:7.9},{fecha:'2010-09-30',valor:7.5},{fecha:'2010-12-31',valor:7.3},
  {fecha:'2011-03-31',valor:7.4},{fecha:'2011-06-30',valor:7.3},{fecha:'2011-09-30',valor:7.2},{fecha:'2011-12-31',valor:6.7},
  {fecha:'2012-03-31',valor:7.1},{fecha:'2012-06-30',valor:7.2},{fecha:'2012-09-30',valor:7.6},{fecha:'2012-12-31',valor:6.9},
  {fecha:'2013-03-31',valor:7.9},{fecha:'2013-06-30',valor:7.2},{fecha:'2013-09-30',valor:6.8},{fecha:'2013-12-31',valor:6.4},
  {fecha:'2014-03-31',valor:7.1},{fecha:'2014-06-30',valor:7.5},{fecha:'2014-09-30',valor:7.5},{fecha:'2014-12-31',valor:6.9},
  {fecha:'2015-03-31',valor:7.1},{fecha:'2015-06-30',valor:6.6},{fecha:'2015-09-30',valor:5.9},
  {fecha:'2016-06-30',valor:9.3},{fecha:'2016-09-30',valor:8.5},{fecha:'2016-12-31',valor:7.6},
  {fecha:'2017-03-31',valor:9.2},{fecha:'2017-06-30',valor:8.7},{fecha:'2017-09-30',valor:8.3},{fecha:'2017-12-31',valor:7.2},
  {fecha:'2018-03-31',valor:9.1},{fecha:'2018-06-30',valor:9.6},{fecha:'2018-09-30',valor:9.0},{fecha:'2018-12-31',valor:9.1},
  {fecha:'2019-03-31',valor:10.1},{fecha:'2019-06-30',valor:10.6},{fecha:'2019-09-30',valor:9.7},{fecha:'2019-12-31',valor:8.9},
  {fecha:'2020-03-31',valor:10.4},{fecha:'2020-06-30',valor:13.1},{fecha:'2020-09-30',valor:11.7},{fecha:'2020-12-31',valor:11.0},
  {fecha:'2021-03-31',valor:10.2},{fecha:'2021-06-30',valor:9.6},{fecha:'2021-09-30',valor:8.2},{fecha:'2021-12-31',valor:7.0},
  {fecha:'2022-03-31',valor:7.0},{fecha:'2022-06-30',valor:6.9},{fecha:'2022-09-30',valor:7.1},{fecha:'2022-12-31',valor:6.3},
  {fecha:'2023-03-31',valor:6.9},{fecha:'2023-06-30',valor:6.2},{fecha:'2023-09-30',valor:5.7},{fecha:'2023-12-31',valor:5.7},
  {fecha:'2024-03-31',valor:7.7},{fecha:'2024-06-30',valor:7.6},{fecha:'2024-09-30',valor:6.9},{fecha:'2024-12-31',valor:6.4},
  {fecha:'2025-03-31',valor:7.9},{fecha:'2025-06-30',valor:7.6},{fecha:'2025-09-30',valor:6.3},{fecha:'2025-12-31',valor:7.5},
];
const DESOC_DATA = DESOC_DATA_PUNTUAL.concat(DESOC_DATA_CONTINUA);

let desocRaw = [];
// API datos.gob.ar — desempleo trimestral EPH continua. Si funciona, mergeamos
// los puntos posteriores al último valor hardcoded. Si falla, fallback silencioso.
const DESOC_API = 'https://apis.datos.gob.ar/series/api/series/?ids=45.2_ECTDT_0_T_33&format=json&limit=200&representation_mode=value';
async function loadDesocupacion() {
  desocRaw = DESOC_DATA.slice();
  try {
    const ctrl = new AbortController();
    const t = setTimeout(()=>ctrl.abort(), 4000);
    const r = await fetch(DESOC_API, {signal: ctrl.signal});
    clearTimeout(t);
    if (!r.ok) return;
    const j = await r.json();
    const rows = (j && j.data) || [];
    if (!rows.length) return;
    const lastHC = desocRaw[desocRaw.length-1].fecha;
    // datos.gob.ar devuelve la tasa como fracción (0.079 = 7,9%) y la fecha al
    // inicio del trimestre: se pasa a porcentaje y al último día del trimestre.
    rows.forEach(([d, v]) => {
      if (typeof v !== 'number') return;
      const p = String(d).slice(0,10).split('-').map(Number);
      if (!p[0] || !p[1]) return;
      const fin = new Date(Date.UTC(p[0], p[1] + 2, 0)).toISOString().slice(0,10);
      if (fin <= lastHC) return;
      const pct = Math.abs(v) <= 1 ? v * 100 : v;
      desocRaw.push({ fecha: fin, valor: +pct.toFixed(1) });
    });
    desocRaw.sort((a,b)=>a.fecha.localeCompare(b.fecha));
  } catch(_) { /* fallback silencioso */ }
}
function renderDesocupacion(range) {
  const data = sliceByRange('desocupacion', desocRaw, 'fecha', range);
  if (!data.length) return;
  const labels = data.map(d => fmtDateShort(d.fecha));
  const values = data.map(d => d.valor);
  const s = calcStats(data, d => d.valor);
  const last = data[data.length-1];
  const prev = data.length > 1 ? data[data.length-2] : null;
  const diff = prev ? (last.valor - prev.valor) : null;

  setText('val-desocupacion', `${fmtNum(last.valor)}%`);
  setText('meta-desocupacion', `Último dato: ${fmtDate(last.fecha)} — EPH (puntual GBA hasta 2003, continua 31 aglom desde 2003)`);
  const badge = $('badge-desocupacion');
  badge.textContent = diff !== null ? `${diff >= 0 ? '+' : ''}${fmtNum(diff)} pp` : '—';
  badge.className = `ind-badge ${badgeCls(diff, true)}`;

  setText('stat-desoc-max', `${fmtNum(s.max)}%`);
  setText('stat-desoc-max-fecha', fmtDateShort(s.maxItem?.fecha));
  setText('stat-desoc-min', `${fmtNum(s.min)}%`);
  setText('stat-desoc-min-fecha', fmtDateShort(s.minItem?.fecha));
  const varTotal = s.last - s.first;
  setText('stat-desoc-var', `${varTotal >= 0 ? '+' : ''}${fmtNum(varTotal)} pp`);

  $('load-desocupacion').style.display = 'none';
  $('chart-desocupacion').style.display = 'block';
  makeLineChart('chart-desocupacion', labels, values, '#fbbf24', true, '%', false, dateTooltip(data));
}
async function initDesocupacion() {
  try {
    await loadDesocupacion();
    renderDesocupacion(activeRange('rt-desocupacion'));
    attachCustomRange('desocupacion', [{r:"1A",label:"1A"}], renderDesocupacion);
  } catch(e) { setText('load-desocupacion', 'Temporalmente no disponible.'); }
}

// ═══════════════════════════════════════════════════════════════════════════
// 9. POBREZA — datos curados manualmente desde INDEC EPH (semestral)
//    Para actualizar: agregar el último semestre cuando INDEC publica
//    Fuente: https://www.indec.gob.ar/indec/web/Nivel3-Tema-4-46
// ═══════════════════════════════════════════════════════════════════════════
// ─────────── POBREZA INDEC · % personas bajo línea de pobreza · semestral ───────────
// 1988-2003: EPH puntual, Gran Buenos Aires (mayo y octubre)
// 2003-2006: EPH continua, 31 aglomerados — primer y segundo semestre
// 2007-2012: período de intervención política del INDEC. Los datos oficiales subreportaban
//            la realidad. Marcados con cuestionado:true para mostrarlos atenuados/punteados.
// 2013-2015: INDEC dejó de publicar (hueco en la serie).
// 2016-presente: serie nueva con metodología actualizada y cobertura nacional 31 aglom.
const POBREZA_INDEC_DATA = [
  {fecha:'1988-05-15',valor:29.8},{fecha:'1988-10-15',valor:32.3},
  {fecha:'1989-05-15',valor:25.9},{fecha:'1989-10-15',valor:47.3},
  {fecha:'1990-05-15',valor:42.5},{fecha:'1990-10-15',valor:33.7},
  {fecha:'1991-05-15',valor:28.9},{fecha:'1991-10-15',valor:21.5},
  {fecha:'1992-05-15',valor:19.3},{fecha:'1992-10-15',valor:17.8},
  {fecha:'1993-05-15',valor:17.7},{fecha:'1993-10-15',valor:16.8},
  {fecha:'1994-05-15',valor:16.1},{fecha:'1994-10-15',valor:16.1},
  {fecha:'1995-05-15',valor:18.2},{fecha:'1995-10-15',valor:22.2},
  {fecha:'1996-05-15',valor:26.7},{fecha:'1996-10-15',valor:27.9},
  {fecha:'1997-05-15',valor:26.3},{fecha:'1997-10-15',valor:26.0},
  {fecha:'1998-05-15',valor:24.3},{fecha:'1998-10-15',valor:25.9},
  {fecha:'1999-05-15',valor:27.1},{fecha:'1999-10-15',valor:26.7},
  {fecha:'2000-05-15',valor:29.7},{fecha:'2000-10-15',valor:28.9},
  {fecha:'2001-05-15',valor:32.7},{fecha:'2001-10-15',valor:35.4},
  {fecha:'2002-05-15',valor:49.7},{fecha:'2002-10-15',valor:57.5},
  {fecha:'2003-05-15',valor:54.0},{fecha:'2003-10-15',valor:47.8},
  {fecha:'2004-06-30',valor:44.3},{fecha:'2004-12-31',valor:40.2},
  {fecha:'2005-06-30',valor:38.5},{fecha:'2005-12-31',valor:33.8},
  {fecha:'2006-06-30',valor:31.4},{fecha:'2006-12-31',valor:26.9},
  {fecha:'2007-06-30',valor:23.4,cuestionado:true},{fecha:'2007-12-31',valor:20.6,cuestionado:true},
  {fecha:'2008-06-30',valor:17.8,cuestionado:true},{fecha:'2008-12-31',valor:15.3,cuestionado:true},
  {fecha:'2009-06-30',valor:13.9,cuestionado:true},{fecha:'2009-12-31',valor:13.2,cuestionado:true},
  {fecha:'2010-06-30',valor:12.0,cuestionado:true},{fecha:'2010-12-31',valor:9.9,cuestionado:true},
  {fecha:'2011-06-30',valor:8.3,cuestionado:true},{fecha:'2011-12-31',valor:6.5,cuestionado:true},
  {fecha:'2012-06-30',valor:6.5,cuestionado:true},{fecha:'2012-12-31',valor:5.4,cuestionado:true},
  // 2013-2015: INDEC dejó de publicar oficialmente
  {fecha:'2016-06-30',valor:32.2},{fecha:'2016-12-31',valor:30.3},
  {fecha:'2017-06-30',valor:28.6},{fecha:'2017-12-31',valor:25.7},
  {fecha:'2018-06-30',valor:27.3},{fecha:'2018-12-31',valor:32.0},
  {fecha:'2019-06-30',valor:35.4},{fecha:'2019-12-31',valor:35.5},
  {fecha:'2020-06-30',valor:40.9},{fecha:'2020-12-31',valor:42.0},
  {fecha:'2021-06-30',valor:40.6},{fecha:'2021-12-31',valor:37.3},
  {fecha:'2022-06-30',valor:36.5},{fecha:'2022-12-31',valor:39.2},
  {fecha:'2023-06-30',valor:40.1},{fecha:'2023-12-31',valor:41.7},
  {fecha:'2024-06-30',valor:52.9},{fecha:'2024-12-31',valor:38.1},
  {fecha:'2025-06-30',valor:31.6},{fecha:'2025-12-31',valor:28.2},
];

// ─────────── POBREZA UCA · Observatorio Deuda Social · anual · % personas ───────────
// Encuesta EDSA: cubre aglomerados urbanos de más de 80 mil habitantes.
// Serie alternativa que durante 2007-2015 sirvió como contraste a los datos
// oficiales del INDEC intervenido.
const POBREZA_UCA_DATA = [
  {fecha:'2004-12-31',valor:38.9},
  {fecha:'2005-12-31',valor:34.0},
  {fecha:'2006-12-31',valor:31.4},
  {fecha:'2007-12-31',valor:30.0},
  {fecha:'2008-12-31',valor:28.6},
  {fecha:'2009-12-31',valor:30.8},
  {fecha:'2010-12-31',valor:31.8},
  {fecha:'2011-12-31',valor:31.1},
  {fecha:'2012-12-31',valor:28.4},
  {fecha:'2013-12-31',valor:27.5},
  {fecha:'2014-12-31',valor:28.7},
  {fecha:'2015-12-31',valor:29.0},
  {fecha:'2016-12-31',valor:32.9},
  {fecha:'2017-12-31',valor:31.4},
  {fecha:'2018-12-31',valor:33.6},
  {fecha:'2019-12-31',valor:40.8},
  {fecha:'2020-12-31',valor:44.7},
  {fecha:'2021-12-31',valor:43.8},
  {fecha:'2022-12-31',valor:43.6},
  {fecha:'2023-12-31',valor:49.5},
  {fecha:'2024-12-31',valor:38.9},
];
const POBREZA_DATA = POBREZA_INDEC_DATA;  // alias retrocompat

let pobrezaRaw = [];
let pobrezaUCA = [];
// API datos.gob.ar — pobreza personas semestral. Si funciona, mergeamos posteriores.
const POBREZA_API = 'https://apis.datos.gob.ar/series/api/series/?ids=64.2_POBLACION_NUA_0_0_34_74&format=json&limit=200&representation_mode=value';
async function loadPobreza() {
  pobrezaRaw = POBREZA_INDEC_DATA.slice();
  pobrezaUCA = POBREZA_UCA_DATA.slice();
  try {
    const ctrl = new AbortController();
    const t = setTimeout(()=>ctrl.abort(), 4000);
    const r = await fetch(POBREZA_API, {signal: ctrl.signal});
    clearTimeout(t);
    if (!r.ok) return;
    const j = await r.json();
    const rows = (j && j.data) || [];
    if (!rows.length) return;
    const lastHC = pobrezaRaw[pobrezaRaw.length-1].fecha;
    // La serie de datos.gob.ar trae fracciones (0.282 = 28,2%) y la fecha al
    // día siguiente del cierre del semestre: se pasa a % y al último día del
    // semestre (2026-07-01 → 2026-06-30).
    rows.forEach(([d, v]) => {
      if (typeof v !== 'number') return;
      const dt = new Date(String(d).slice(0,10) + 'T00:00:00Z');
      if (isNaN(dt.getTime())) return;
      dt.setUTCDate(dt.getUTCDate() - 1);
      const fecha = dt.toISOString().slice(0,10);
      if (fecha <= lastHC) return;
      const pct = Math.abs(v) <= 1 ? v * 100 : v;
      pobrezaRaw.push({ fecha: fecha, valor: +pct.toFixed(1) });
    });
    pobrezaRaw.sort((a,b)=>a.fecha.localeCompare(b.fecha));
  } catch(_) { /* fallback silencioso */ }
}
function renderPobreza(range) {
  const data = sliceByRange('pobreza', pobrezaRaw, 'fecha', range);
  if (!data.length) return;
  const labels = data.map(d => fmtDateShort(d.fecha));
  const values = data.map(d => d.valor);
  const s = calcStats(data, d => d.valor);
  const last = data[data.length-1];
  const prev = data.length > 1 ? data[data.length-2] : null;
  const diff = prev ? (last.valor - prev.valor) : null;

  setText('val-pobreza', `${fmtNum(last.valor)}%`);
  setText('meta-pobreza', `Último dato: ${fmtDate(last.fecha)} — EPH semestral · línea naranja: UCA (anual)`);
  const badge = $('badge-pobreza');
  badge.textContent = diff !== null ? `${diff >= 0 ? '+' : ''}${fmtNum(diff)} pp` : '—';
  badge.className = `ind-badge ${badgeCls(diff, true)}`;

  setText('stat-pob-max', `${fmtNum(s.max)}%`);
  setText('stat-pob-max-fecha', fmtDateShort(s.maxItem?.fecha));
  setText('stat-pob-min', `${fmtNum(s.min)}%`);
  setText('stat-pob-min-fecha', fmtDateShort(s.minItem?.fecha));
  const varTotal = s.last - s.first;
  setText('stat-pob-var', `${varTotal >= 0 ? '+' : ''}${fmtNum(varTotal)} pp`);

  // UCA en mismo rango
  const fIni = data[0].fecha, fFin = data[data.length-1].fecha;
  const ucaInRange = pobrezaUCA.filter(u => u.fecha >= fIni && u.fecha <= fFin);

  $('load-pobreza').style.display = 'none';
  $('chart-pobreza').style.display = 'block';
  renderPobrezaChart('chart-pobreza', data, ucaInRange);
}

// Render multi-línea: INDEC con segmento "cuestionado" en gris/punteado + UCA paralela
function renderPobrezaChart(canvasId, indecData, ucaData) {
  const ctx = $(canvasId).getContext('2d');
  const existing = Chart.getChart(canvasId);
  if (existing) existing.destroy();

  const labels = indecData.map(d => fmtDateShort(d.fecha));
  const indecVals = indecData.map(d => d.valor);
  const cuestArr = indecData.map(d => !!d.cuestionado);

  // Alinear UCA por año con los labels INDEC
  const ucaVals = labels.map((_, i) => {
    const fIndec = indecData[i].fecha;
    const found = ucaData.find(u => u.fecha.slice(0,4) === fIndec.slice(0,4));
    return found ? found.valor : null;
  });

  const gradient = ctx.createLinearGradient(0, 0, 0, 230);
  gradient.addColorStop(0, '#f8717133');
  gradient.addColorStop(1, '#f8717100');

  new Chart(ctx, {
    type: 'line',
    data: {
      labels,
      datasets: [
        {
          label: 'INDEC (oficial)',
          data: indecVals,
          borderColor: '#f87171',
          borderWidth: 2.2,
          backgroundColor: gradient,
          fill: true,
          tension: 0.3,
          pointRadius: indecVals.length > 60 ? 0 : 2.5,
          pointHoverRadius: 5,
          pointBackgroundColor: indecData.map(d => d.cuestionado ? '#9ca3af' : '#f87171'),
          segment: {
            borderColor: ctx => (cuestArr[ctx.p0DataIndex] || cuestArr[ctx.p1DataIndex])
              ? 'rgba(156,163,175,0.65)' : '#f87171',
            borderDash: ctx => (cuestArr[ctx.p0DataIndex] || cuestArr[ctx.p1DataIndex])
              ? [5,4] : [],
          }
        },
        {
          label: 'UCA (Observatorio Deuda Social)',
          data: ucaVals,
          borderColor: '#fb923c',
          borderWidth: 2,
          borderDash: [2,3],
          backgroundColor: 'transparent',
          fill: false,
          tension: 0.25,
          pointRadius: 3,
          pointHoverRadius: 5,
          pointBackgroundColor: '#fb923c',
          spanGaps: true,
        },
      ],
    },
    options: {
      ...CHART_OPTS_BASE,
      plugins: {
        ...CHART_OPTS_BASE.plugins,
        legend: { display: true, position: 'top', align: 'end',
          labels: { color: 'rgba(232,234,240,0.7)', font:{size:11,family:'IBM Plex Mono'},
            boxWidth: 14, boxHeight: 2, padding: 12 } },
        tooltip: {
          ...CHART_OPTS_BASE.plugins.tooltip,
          callbacks: {
            title: items => fmtDate(indecData[items[0].dataIndex]?.fecha) || items[0].label,
            label: ctx => {
              const item = indecData[ctx.dataIndex];
              const isInd = ctx.datasetIndex === 0;
              const tag = isInd && item && item.cuestionado ? ' (INDEC intervenido — dato cuestionado)' : '';
              return ` ${ctx.dataset.label}: ${fmtNum(ctx.parsed.y)}%${tag}`;
            },
          },
        },
      },
    },
  });
}
async function initPobreza() {
  try {
    await loadPobreza();
    renderPobreza(activeRange('rt-pobreza'));
    attachCustomRange('pobreza', [{r:"1A",label:"1A"}], renderPobreza);
  } catch(e) { setText('load-pobreza', 'Temporalmente no disponible.'); }
}


// ─── Drill-down mensual de Deuda ────────────────────────────────────────
let _deudaMensChart = null;
function setupDeudaMensual() {
  const sel = $('deuda-mes-year');
  const wrap = $('deuda-mes-wrap');
  const cerrar = $('deuda-mes-cerrar');
  if (!sel || !wrap) return;
  // Poblar el dropdown con los años disponibles
  Object.keys(DEUDA_MENSUAL).sort().forEach(y => {
    const opt = document.createElement('option');
    opt.value = y; opt.textContent = y;
    sel.appendChild(opt);
  });
  sel.addEventListener('change', () => {
    if (!sel.value) { wrap.style.display = 'none'; cerrar.style.display = 'none'; return; }
    drawDeudaMensual(parseInt(sel.value, 10));
    wrap.style.display = 'block';
    cerrar.style.display = 'inline-block';
    // Scroll suave al detalle
    wrap.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });
  cerrar.addEventListener('click', () => {
    sel.value = '';
    wrap.style.display = 'none';
    cerrar.style.display = 'none';
  });
}

function drawDeudaMensual(year) {
  const data = DEUDA_MENSUAL[year];
  if (!data) return;
  const labels = data.map(d => d.mes);
  // Una serie por acreedor: FMI, Bonos, Multilaterales, Otros (BOPREAL incluido en bonos para simplificar)
  const seriesDef = [
    { id:'fmi',   label:'FMI',            color:'#60a5fa', key:'fmi'   },
    { id:'bonos', label:'Bonos/BOPREAL',  color:'#fb923c', key:'bonos' },
    { id:'multi', label:'Multilaterales', color:'#2dd4bf', key:'multi' },
    { id:'otros', label:'Otros',          color:'#6b7090', key:'otros' },
  ];
  const datasets = seriesDef.map(s => ({
    label: s.label,
    data: data.map(d => d[s.key] || 0),
    backgroundColor: s.color,
    borderRadius: 4, borderSkipped: false, borderWidth: 0,
  }));

  if (_deudaMensChart) _deudaMensChart.destroy();
  const ctx = $('chart-deuda-mes').getContext('2d');
  _deudaMensChart = new Chart(ctx, {
    type: 'bar',
    data: { labels, datasets },
    plugins: [deudaTotalLabelsPlugin],
    options: {
      responsive: true, maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      layout: { padding: { top: 22 } }, // espacio para el total arriba de cada barra
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: '#1a1e28', borderColor: '#2d3245', borderWidth: 1,
          titleColor: '#c5c9d6', bodyColor: '#e8eaf0',
          callbacks: {
            title: items => {
              const idx = items[0].dataIndex;
              const hito = data[idx].hito;
              return data[idx].mes + ' ' + year + (hito ? '  ·  ' + hito : '');
            },
            label: ctx => `${ctx.dataset.label}: USD ${fmtInt(ctx.parsed.y)} millones`,
            footer: items => 'Total: USD ' + fmtInt(items.reduce((s,i)=>s+i.parsed.y,0)) + ' millones',
          },
          footerColor: '#e8eaf0',
          footerFont: { family: 'IBM Plex Mono', size: 12, weight: 'bold' },
        },
      },
      scales: {
        x: { stacked: true, ticks: { color: '#a0a5b8' }, grid: { display: false } },
        y: { stacked: true, ticks: { color: '#a0a5b8', callback: v => 'USD ' + fmtInt(v) },
             grid: { color: 'rgba(35,39,54,0.6)' }, position: 'right' },
      },
    },
  });

  // Leyenda
  $('deuda-mes-legend').innerHTML = seriesDef.map(s => `
    <div class="legend-item"><div class="legend-dot" style="background:${s.color}"></div>${s.label}</div>`).join('');

  // Tabla
  const totalAnio = data.reduce((s,d)=>s+d.total,0);
  const tbl = $('deuda-mes-table');
  let tableHtml = '<thead><tr><th>Mes</th><th>FMI</th><th>Bonos</th><th>Multi.</th><th>Otros</th><th>Total</th><th style="text-align:left">Hito</th></tr></thead><tbody>';
  for (const d of data) {
    tableHtml += `<tr>
      <td>${d.mes}</td>
      <td>${fmtInt(d.fmi)}</td>
      <td>${fmtInt(d.bonos)}</td>
      <td>${fmtInt(d.multi)}</td>
      <td>${fmtInt(d.otros)}</td>
      <td class="td-total">${fmtInt(d.total)}</td>
      <td style="text-align:left;color:var(--text3);font-size:0.7rem">${d.hito || ''}</td>
    </tr>`;
  }
  tableHtml += `<tr class="highlight-row">
    <td><strong>Total ${year}</strong></td>
    <td>${fmtInt(data.reduce((s,d)=>s+d.fmi,0))}</td>
    <td>${fmtInt(data.reduce((s,d)=>s+d.bonos,0))}</td>
    <td>${fmtInt(data.reduce((s,d)=>s+d.multi,0))}</td>
    <td>${fmtInt(data.reduce((s,d)=>s+d.otros,0))}</td>
    <td class="td-total">${fmtInt(totalAnio)}</td>
    <td></td>
  </tr></tbody>`;
  tbl.innerHTML = tableHtml;

  setText('deuda-mes-fuente', `Año ${year} · ${data.length} meses · Total USD ${fmtInt(totalAnio)}M · OPC + estimación`);
}

// ═══════════════════════════════════════════════════════════════════════════
// TICKER — se construye dinámicamente con valores actuales.
// ═══════════════════════════════════════════════════════════════════════════
function buildTicker() {
  const items = [
    { key:'reservas',  name:'Reservas Brutas', val:'—', var:'' },
    { key:'inflacion', name:'Inflación m/m',   val:'—', var:'' },
    { key:'riesgo',    name:'Riesgo País',     val:'—', var:'' },
    { key:'venc',      name:'Venc. 2026',      val:'USD 19.505M', var:'' },
    { key:'fmi',       name:'FMI 2026',        val:'USD 4.401M',  var:'' },
    { key:'prox',      name:'Próx. venc.',     val:'9 jul 2026 · USD 4.200M', var:'' },
  ];
  const renderItem = it => `
    <div class="ticker-item">
      <span class="t-name">${it.name}</span>
      <span class="t-val" data-tk-key="${it.key}">${it.val}</span>
      <span class="t-var neu" data-tk-key="${it.key}-var">${it.var}</span>
    </div>`;
  $('tickerTrack').innerHTML = items.map(renderItem).join('') + items.map(renderItem).join('');
}

function setTickerVal(key, text) {
  document.querySelectorAll(`[data-tk-key="${key}"]`).forEach(el => { el.textContent = text; });
}
function setTickerVar(key, text, cls) {
  document.querySelectorAll(`[data-tk-key="${key}-var"]`).forEach(el => {
    el.textContent = text;
    el.className = 't-var ' + cls;
  });
}


function updateTicker() {
  if (resData.length) {
    const last = resData[resData.length - 1];
    const prev = resData[resData.length - 2] || last;
    const dDay = last.v - prev.v;
    setTickerVal('reservas', fmtUSD_M(last.v));
    setTickerVar('reservas',
      `${dDay >= 0 ? '+' : ''}${fmtInt(dDay)}M`,
      dDay > 0 ? 'pos' : dDay < 0 ? 'neg' : 'neu');
  }
  if (inflRaw.length) {
    const last = inflRaw[inflRaw.length - 1];
    setTickerVal('inflacion', fmtNum(last.valor) + '%');
  }
  if (riesgoRaw.length) {
    const last = riesgoRaw[riesgoRaw.length - 1];
    setTickerVal('riesgo', last.valor.toLocaleString('es-AR') + ' pb');
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// INIT
// ═══════════════════════════════════════════════════════════════════════════
(function init() {
  buildTicker();

  setupReservasRangeTabs();
  fetchReservas();
  setInterval(() => {
    if (document.hidden) return;
    _ultReservas = Date.now();
    fetchReservas();
  }, REFRESH_SEC * 1000);

  buildAcreedorChips();
  setupDeudaTabs();
  drawDeudaChart();
  setupDeudaMensual();

  initRiesgo();
  initInflacion();
  initInflacionIA();
  initTasa();
  initUVA();
  initDesocupacion();
  initPobreza();
})();
