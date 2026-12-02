// canuto-luz — monitor de cortes de luz y generación para canuto.ar
//
// Fuentes públicas:
//   · ENRE/ENREGE: mapa de cortes (EDENOR + EDESUR), el mismo dato del mapa oficial.
//   · CAMMESA: generación real del SADI por tipo (MW).
//   · Open-Meteo: temperatura de Buenos Aires (para cruzar con los cortes).
//
// Cron cada minuto: baja las fuentes, guarda histórico en KV, evalúa alertas y
// deja todo listo en /data.json para la página.

const ENRE_URL = "https://www.enre.gov.ar/mapaCortes/datos/Datos_PaginaWeb.js";
const CAMMESA_GEN = "https://api.cammesa.com/demanda-svc/generacion/ObtieneParticipacionEnergiaPorRegion?id_region=1002";
const CAMMESA_DIA = "https://api.cammesa.com/demanda-svc/demanda/ObtieneDemandaYTemperaturaRegionByFecha";
const METEO = "https://api.open-meteo.com/v1/forecast?latitude=-34.6037&longitude=-58.3816" +
  "&current=temperature_2m&hourly=temperature_2m&timezone=America%2FArgentina%2FBuenos_Aires&past_days=1&forecast_days=1";

const HIST_MAX = 288;            // 24 h de muestras cada 5 min
const MUESTRA_MS = 5 * 60 * 1000;
const EVENTO_TTL_MS = 45 * 60 * 1000;
const UA = "canuto-luz/1.0 (+https://canuto.ar/luz)";

const CFG_DEFECTO = {
  activo: true,
  zonas: [],                     // [] = todo el AMBA; si no, lista de partidos
  minimoUsuarios: 8000,          // avisa si hay al menos esta gente sin luz
  saltoPct: 40,                  // ...o si sube este % en la ventana
  saltoVentanaMin: 20,
  avisarNuevoEvento: false,      // avisa cuando aparece un corte nuevo en la zona
  cooldownMin: 45,
  generacionCaidaPct: 8,         // caída de generación contra la mediana de la hora
  generacionMinMW: 400,
  dias: [1, 2, 3, 4, 5, 6, 7],
  desde: "07:00",
  hasta: "23:59",
};

/* ---------- utilidades ---------- */
function partesBA(ms) {
  const d = new Date((typeof ms === "number" ? ms : Date.now()) - 3 * 3600 * 1000);
  const dd = (n) => String(n).padStart(2, "0");
  return {
    dia: d.getUTCDay() === 0 ? 7 : d.getUTCDay(),
    minutos: d.getUTCHours() * 60 + d.getUTCMinutes(),
    hhmm: dd(d.getUTCHours()) + ":" + dd(d.getUTCMinutes()),
    fechaCorta: dd(d.getUTCDate()) + "/" + dd(d.getUTCMonth() + 1),
    iso: d.toISOString(),
  };
}
function minutosHHMM(txt) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(txt || "").trim());
  if (!m) return null;
  const h = Number(m[1]), mi = Number(m[2]);
  return h > 24 || mi > 59 ? null : h * 60 + mi;
}
function enFranja(minutos, desde, hasta) {
  const a = minutosHHMM(desde), b = minutosHHMM(hasta);
  if (a === null || b === null) return true;
  return b >= a ? (minutos >= a && minutos < b) : (minutos >= a || minutos < b);
}
function escHtml(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function nf(n) { return new Intl.NumberFormat("es-AR").format(Math.round(n || 0)); }
function mediana(nums) {
  const a = (nums || []).filter((v) => Number.isFinite(v)).sort((x, y) => x - y);
  if (!a.length) return null;
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}
function pctCambio(actual, previo) {
  if (!Number.isFinite(actual) || !Number.isFinite(previo) || previo === 0) return null;
  return (actual / previo - 1) * 100;
}

async function bajarTexto(url, ms) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms || 15000);
  try {
    const r = await fetch(url, { signal: ctrl.signal, headers: { "user-agent": UA, accept: "*/*" } });
    if (!r.ok) throw new Error("HTTP " + r.status);
    return await r.text();
  } finally { clearTimeout(t); }
}
async function bajarJson(url, ms) {
  return JSON.parse(await bajarTexto(url, ms));
}
async function leerJSON(kv, clave) {
  const raw = await kv.get(clave);
  if (!raw) return null;
  try { return JSON.parse(raw); } catch (e) { return null; }
}

/* ---------- ENRE ---------- */
function parseEnre(js) {
  const m = /var contents\s*=\s*"([\s\S]*?)";\s*\/\*CORTES/.exec(js);
  const contents = m ? m[1].replace(/\\"/g, '"') : "";
  const num = (empresa) => {
    const r = new RegExp(empresa + "<\\/h3><p>\\s*([\\d.,]+)\\s*usuarios", "i").exec(contents);
    return r ? Number(r[1].replace(/\./g, "").replace(",", ".")) : 0;
  };
  const obtenido = ((/Informacion obtenida el dia ([^<]+)/i.exec(contents) || [, ""])[1] || "").trim();
  const puntos = [];
  const re = /\[(-?\d+\.\d+),\s*(-?\d+\.\d+),\s*(\d+),\s*"((?:[^"\\]|\\.)*)"\]/g;
  let mm;
  while ((mm = re.exec(js)) !== null) {
    const html = mm[4].replace(/\\"/g, '"');
    const tipo = /CORTE DE (MEDIA TENSION|BAJA TENSION)/i.exec(html);
    const empresa = /(EDESUR|EDENOR)/i.exec(html);
    const partido = /Partido:\s*([^,]+)/i.exec(html);
    const localidad = /Localidad:\s*([^,]+)/i.exec(html);
    const usuarios = /Usuarios afectados:\s*([\d.]+)/i.exec(html);
    const lat = Number(mm[1]), lng = Number(mm[2]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    puntos.push({
      id: lat.toFixed(4) + "|" + lng.toFixed(4) + "|" + (tipo ? tipo[1] : "") + "|" + (empresa ? empresa[1] : ""),
      lat, lng,
      tipo: tipo ? (/MEDIA/i.test(tipo[1]) ? "MTAT" : "BT") : "?",
      empresa: empresa ? empresa[1].toUpperCase() : "?",
      partido: partido ? partido[1].trim() : "S/D",
      localidad: localidad ? localidad[1].trim() : "S/D",
      usuarios: usuarios ? Number(usuarios[1].replace(/\./g, "")) : 0,
    });
  }
  return { edenor: num("EDENOR"), edesur: num("EDESUR"), obtenido, puntos };
}

/* ---------- Telegram ---------- */
async function enviarTelegram(env, texto) {
  const token = String(env.TELEGRAM_TOKEN || "").trim().replace(/^bot/i, "");
  const chat = String(env.TELEGRAM_CHAT || "").trim();
  if (!token || !chat) throw new Error("faltan TELEGRAM_TOKEN y/o TELEGRAM_CHAT en el worker");
  const r = await fetch("https://api.telegram.org/bot" + token + "/sendMessage", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ chat_id: chat, text: texto, disable_web_page_preview: true }),
  });
  let j = null;
  try { j = await r.json(); } catch (e) { /* no json */ }
  if (!j || j.ok !== true) throw new Error("Telegram: " + ((j && j.description) || ("HTTP " + r.status)));
}

/* ---------- configuración ---------- */
function normalizarCfg(c) {
  c = c || {};
  const d = CFG_DEFECTO;
  const num = (v, def) => (Number.isFinite(Number(v)) ? Number(v) : def);
  const zonas = Array.isArray(c.zonas) ? c.zonas.map((z) => String(z).trim()).filter(Boolean) : [];
  const dias = Array.isArray(c.dias) ? c.dias.map(Number).filter((n) => n >= 1 && n <= 7) : d.dias.slice();
  return {
    activo: c.activo !== false,
    zonas: Array.from(new Set(zonas)),
    minimoUsuarios: Math.max(0, num(c.minimoUsuarios, d.minimoUsuarios)),
    saltoPct: Math.max(0, num(c.saltoPct, d.saltoPct)),
    saltoVentanaMin: Math.max(5, num(c.saltoVentanaMin, d.saltoVentanaMin)),
    avisarNuevoEvento: c.avisarNuevoEvento === true,
    cooldownMin: Math.max(5, num(c.cooldownMin, d.cooldownMin)),
    generacionCaidaPct: Math.max(0, num(c.generacionCaidaPct, d.generacionCaidaPct)),
    generacionMinMW: Math.max(0, num(c.generacionMinMW, d.generacionMinMW)),
    dias: dias.length ? Array.from(new Set(dias)).sort() : d.dias.slice(),
    desde: typeof c.desde === "string" && minutosHHMM(c.desde) !== null ? c.desde : d.desde,
    hasta: typeof c.hasta === "string" && minutosHHMM(c.hasta) !== null ? c.hasta : d.hasta,
  };
}

/* ---------- recolección ---------- */
async function recolectar(env) {
  const ahora = Date.now();
  const res = { at: new Date(ahora).toISOString(), ok: true, errores: [] };
  const kv = env.LUZ;

  // 1) ENRE
  let enre = null;
  try {
    enre = parseEnre(await bajarTexto(ENRE_URL, 20000));
    if (!enre.puntos.length) throw new Error("sin puntos en el mapa");
  } catch (e) {
    res.ok = false;
    res.errores.push("ENRE: " + e.message);
  }

  if (enre) {
    const previos = (await leerJSON(kv, "_eventos")) || {};
    const ahoraEventos = {};
    const nuevos = [];
    for (const p of enre.puntos) {
      const prev = previos[p.id];
      ahoraEventos[p.id] = {
        lat: p.lat, lng: p.lng, tipo: p.tipo, empresa: p.empresa,
        partido: p.partido, localidad: p.localidad, usuarios: p.usuarios,
        desde: prev && prev.desde ? prev.desde : ahora,
        ultima: ahora,
      };
      if (!prev) nuevos.push({ ...p, desde: ahora });
    }
    // limpiar los que ya no aparecen hace rato
    for (const [id, e] of Object.entries(previos)) {
      if (!ahoraEventos[id] && (ahora - (e.ultima || 0)) < EVENTO_TTL_MS) ahoraEventos[id] = e;
    }
    await kv.put("_eventos", JSON.stringify(ahoraEventos));
    await kv.put("_puntos", JSON.stringify(enre.puntos.map((p) => ({
      lat: p.lat, lng: p.lng, tipo: p.tipo, empresa: p.empresa,
      partido: p.partido, localidad: p.localidad, usuarios: p.usuarios,
    }))));
    await kv.put("_resumen", JSON.stringify({ edenor: enre.edenor, edesur: enre.edesur, eventos: enre.puntos.length, obtenido: enre.obtenido, at: ahora }));
    res.enre = { edenor: enre.edenor, edesur: enre.edesur, eventos: enre.puntos.length, nuevos: nuevos.length };
    res.nuevos = nuevos;
  }

  // 2) CAMMESA: generación real (último valor)
  try {
    const g = await bajarJson(CAMMESA_GEN, 15000);
    if (g && Number.isFinite(Number(g.sumTotal))) {
      await kv.put("_gen", JSON.stringify({
        fecha: g.fecha, sumTotal: Number(g.sumTotal),
        hidraulico: g.hidraulico, termico: g.termico, nuclear: g.nuclear,
        renovable: g.renovable, importacion: g.importacion, at: ahora,
      }));
      res.gen = Number(g.sumTotal);
    }
  } catch (e) { res.errores.push("CAMMESA: " + e.message); }

  // 3) Temperatura (se cachea 15 min)
  try {
    const meta = (await leerJSON(kv, "_meteo")) || null;
    if (!meta || (ahora - meta.at) > 15 * 60 * 1000) {
      const m = await bajarJson(METEO, 15000);
      if (m && m.current) {
        await kv.put("_meteo", JSON.stringify({
          actual: m.current.temperature_2m,
          hora: m.current.time,
          times: (m.hourly && m.hourly.time) || [],
          temps: (m.hourly && m.hourly.temperature_2m) || [],
          at: ahora,
        }));
      }
    }
  } catch (e) { res.errores.push("Open-Meteo: " + e.message); }

  // 4) Histórico: una muestra cada 5 minutos
  const hist = (await leerJSON(kv, "_hist")) || [];
  const ultima = hist.length ? hist[hist.length - 1] : null;
  const gen = await leerJSON(kv, "_gen");
  if (enre && (!ultima || (ahora - ultima.t) >= MUESTRA_MS)) {
    hist.push({
      t: ahora,
      edenor: enre.edenor,
      edesur: enre.edesur,
      total: enre.edenor + enre.edesur,
      eventos: enre.puntos.length,
      nuevos: (res.nuevos || []).length,
      gen: gen ? gen.sumTotal : null,
    });
    while (hist.length > HIST_MAX) hist.shift();
    await kv.put("_hist", JSON.stringify(hist));
  }
  res.hist = hist.length;
  return res;
}

/* ---------- alertas ---------- */
async function evaluarAlertas(env, datos) {
  const kv = env.LUZ;
  const ahora = Date.now();
  const t = partesBA(ahora);
  const cfg = normalizarCfg(await leerJSON(kv, "_cfg"));
  const estado = (await leerJSON(kv, "_alertas")) || {};
  estado.vistos = estado.vistos || {};
  const res = { at: new Date(ahora).toISOString(), hhmm: t.hhmm, enviados: 0, motivo: "", errores: [] };

  const guardar = async () => {
    for (const id of Object.keys(estado.vistos)) {
      if (ahora - estado.vistos[id] > 24 * 3600 * 1000) delete estado.vistos[id];
    }
    estado.ultimo = res;
    await kv.put("_alertas", JSON.stringify(estado));
  };
  const puede = (clave) => {
    const u = estado[clave];
    return !u || !u.at || (ahora - u.at) >= cfg.cooldownMin * 60000;
  };
  const marcar = (clave) => { estado[clave] = { at: ahora }; };

  if (!cfg.activo) { res.motivo = "alertas desactivadas"; await guardar(); return res; }
  if (!cfg.dias.includes(t.dia)) { res.motivo = "hoy no es día configurado"; await guardar(); return res; }
  if (!enFranja(t.minutos, cfg.desde, cfg.hasta)) { res.motivo = "fuera de la franja " + cfg.desde + "-" + cfg.hasta; await guardar(); return res; }

  const resumen = (await leerJSON(kv, "_resumen")) || null;
  const puntos = (await leerJSON(kv, "_puntos")) || [];
  const hist = (await leerJSON(kv, "_hist")) || [];
  const gen = (await leerJSON(kv, "_gen")) || null;
  if (!resumen) { res.motivo = "sin datos del ENRE todavía"; await guardar(); return res; }

  const enZona = (p) => !cfg.zonas.length || cfg.zonas.includes(p.partido);
  const puntosZona = puntos.filter(enZona);
  const totalZona = cfg.zonas.length ? puntosZona.reduce((a, p) => a + p.usuarios, 0) : resumen.edenor + resumen.edesur;

  const partes = [];

  // A) umbral de afectados
  if (totalZona >= cfg.minimoUsuarios && puede("umbral")) {
    marcar("umbral");
    const detalle = cfg.zonas.length ? "en " + cfg.zonas.join(", ") : "en el AMBA";
    partes.push("⚡ Cortes de luz " + detalle + ": " + nf(totalZona) + " usuarios sin suministro.\n" +
      "EDENOR " + nf(resumen.edenor) + " · EDESUR " + nf(resumen.edesur) + " · " + resumen.eventos + " eventos");
  }

  // B) salto brusco contra la muestra de hace N minutos
  if (hist.length >= 2 && puede("salto")) {
    const objetivo = ahora - cfg.saltoVentanaMin * 60000;
    let previa = null;
    for (const h of hist) if (h.t <= objetivo && (!previa || h.t > previa.t)) previa = h;
    if (previa) {
      const actual = resumen.edenor + resumen.edesur;
      const previo = previa.total;
      const pct = previo > 0 ? (actual / previo - 1) * 100 : (actual > 0 ? 100 : 0);
      if (previo >= 500 && pct >= cfg.saltoPct) {
        marcar("salto");
        partes.push("📈 Se multiplicaron los cortes: " + nf(actual) + " usuarios sin luz (+" + nf(pct) + "% en " + cfg.saltoVentanaMin + " min)\n" +
          "EDENOR " + nf(resumen.edenor) + " · EDESUR " + nf(resumen.edesur));
      }
    }
  }

  // C) corte nuevo en la zona seguida
  if (cfg.avisarNuevoEvento) {
    for (const e of (datos.nuevos || [])) {
      if (!enZona(e)) continue;
      if (estado.vistos[e.id]) continue;
      estado.vistos[e.id] = ahora;
      const quien = e.partido + (e.localidad && e.localidad !== "S/D" ? " (" + e.localidad + ")" : "");
      partes.push("🆕 Nuevo corte en " + quien + "\n" + e.empresa + " · " + (e.tipo === "MTAT" ? "media/alta tensión" : "baja tensión") +
        " · " + nf(e.usuarios) + " usuarios");
      if (partes.length >= 4) break;
    }
  }

  // D) caída de generación
  if (gen && Number.isFinite(gen.sumTotal) && puede("gen")) {
    const base = mediana(hist.slice(-13, -1).map((h) => h.gen).filter(Boolean));
    if (base && base > 0) {
      const caida = (1 - gen.sumTotal / base) * 100;
      if (caida >= cfg.generacionCaidaPct && (base - gen.sumTotal) >= cfg.generacionMinMW) {
        marcar("gen");
        partes.push("🔌 Generación en baja: " + nf(gen.sumTotal) + " MW (−" + nf(caida) + "% contra la última hora)");
      }
    }
  }

  if (partes.length) {
    const texto = "⚡ Monitor de luz · " + t.hhmm + "\n\n" + partes.join("\n\n");
    try { await enviarTelegram(env, texto); res.enviados = 1; res.texto = texto; }
    catch (e) { res.errores.push(e.message); }
    res.motivo = res.enviados ? "aviso enviado" : "no se pudo enviar";
  } else {
    res.motivo = "sin novedades";
  }
  await guardar();
  return res;
}

/* ---------- datos para la página ---------- */
async function handleData(env) {
  const kv = env.LUZ;
  const [resumen, puntos, hist, gen, meteo, eventos, estado, cfg] = await Promise.all([
    leerJSON(kv, "_resumen"), leerJSON(kv, "_puntos"), leerJSON(kv, "_hist"),
    leerJSON(kv, "_gen"), leerJSON(kv, "_meteo"), leerJSON(kv, "_eventos"),
    leerJSON(kv, "_alertas"), leerJSON(kv, "_cfg"),
  ]);
  const cuerpo = {
    generado: new Date().toISOString(),
    resumen: resumen || null,
    puntos: puntos || [],
    eventos: Object.keys(eventos || {}).length,
    hist: hist || [],
    generacion: gen || null,
    meteo: meteo ? { actual: meteo.actual, hora: meteo.hora, times: meteo.times, temps: meteo.temps } : null,
    alertas: estado ? { ultimo: estado.ultimo || null } : null,
    config: normalizarCfg(cfg),
  };
  return new Response(JSON.stringify(cuerpo), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "access-control-allow-origin": "*",
    },
  });
}

/* ---------- panel ---------- */
function fechaHoraBA(iso) {
  const ms = Date.parse(iso);
  if (!isFinite(ms)) return "—";
  const t = partesBA(ms);
  return t.fechaCorta + " " + t.hhmm;
}
function hace(ms) {
  if (!ms) return "—";
  const min = Math.round((Date.now() - ms) / 60000);
  if (min < 1) return "recién";
  if (min < 60) return "hace " + min + " min";
  return "hace " + Math.round(min / 60) + " h";
}

function panel(datos, autorizado, token) {
  const c = datos.config;
  const u = (datos.alertas && datos.alertas.ultimo) || {};
  const zonasDisponibles = Array.from(new Set((datos.partidos || []))).sort();
  const chipsZonas = zonasDisponibles.map((z) =>
    "<label class='chip'><input type='checkbox' name='zona' value='" + escHtml(z) + "'" + (c.zonas.includes(z) ? " checked" : "") + "> " + escHtml(z) + "</label>").join("");
  const dias = [1, 2, 3, 4, 5, 6, 7].map((d) =>
    "<label class='chip'><input type='checkbox' name='dia' value='" + d + "'" + (c.dias.includes(d) ? " checked" : "") + "> " +
    ["lun", "mar", "mié", "jue", "vie", "sáb", "dom"][d - 1] + "</label>").join("");

  return "<!doctype html><html lang='es'><head><meta charset='utf-8'>" +
    "<meta name='viewport' content='width=device-width,initial-scale=1'><title>Monitor de luz</title><style>" +
    "body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#0b1020;color:#e2e8f0;margin:0;padding:24px;line-height:1.5}" +
    "h1{font-size:1.3rem;margin:0 0 4px}p.sub{color:#94a3b8;margin:0 0 14px;font-size:.88rem}" +
    ".card{background:#16203a;border-radius:12px;padding:16px;max-width:720px;margin-bottom:16px;border:1px solid #26314f}" +
    ".fila{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:9px 0}" +
    ".chips{display:flex;flex-wrap:wrap;gap:6px;max-height:190px;overflow:auto}" +
    ".chip{display:inline-flex;align-items:center;gap:5px;background:#0b1020;border:1px solid #2b3a5f;border-radius:999px;padding:5px 10px;font-size:.8rem}" +
    "label{font-size:.88rem;color:#cbd5e1}" +
    "input[type=number],input[type=text]{background:#0b1020;color:#e2e8f0;border:1px solid #2b3a5f;border-radius:6px;padding:6px 8px;font-size:.88rem}" +
    "button{background:#2563eb;color:#fff;border:0;border-radius:8px;padding:9px 14px;font-size:.9rem;cursor:pointer;margin-right:8px}" +
    "button.sec{background:#334155}code{background:#0b1020;padding:2px 5px;border-radius:4px}" +
    ".big{font-size:1.6rem;font-weight:700}.ok{color:#4ade80}.warn{color:#fbbf24}.bad{color:#f87171}" +
    "</style></head><body>" +
    "<h1>Monitor de luz</h1>" +
    "<p class='sub'>Sólo fuentes públicas: ENRE (cortes), CAMMESA (generación) y Open-Meteo (temperatura). · última corrida: " + (u.at ? fechaHoraBA(u.at) + " · " + (u.motivo || "") : "todavía no corrió") + "</p>" +
    "<div class='card'>" +
    "<h2 style='font-size:1rem;margin:0 0 6px'>Ahora</h2>" +
    "<p class='sub'>Dato del ENRE: " + (datos.resumen ? escHtml(datos.resumen.obtenido || "") + " · actualizado " + hace(datos.resumen.at) : "sin datos") + "</p>" +
    "<div class='fila'>" +
    "<div><div class='big'>" + nf((datos.resumen && (datos.resumen.edenor + datos.resumen.edesur)) || 0) + "</div><div class='sub'>usuarios sin luz</div></div>" +
    "<div style='margin-left:24px'><div class='big'>" + nf((datos.resumen && datos.resumen.edenor) || 0) + "</div><div class='sub'>EDENOR</div></div>" +
    "<div style='margin-left:24px'><div class='big'>" + nf((datos.resumen && datos.resumen.edesur) || 0) + "</div><div class='sub'>EDESUR</div></div>" +
    "<div style='margin-left:24px'><div class='big'>" + nf(datos.eventos || 0) + "</div><div class='sub'>cortes</div></div>" +
    "<div style='margin-left:24px'><div class='big'>" + (datos.generacion ? nf(datos.generacion.sumTotal) : "—") + "</div><div class='sub'>MW generación</div></div>" +
    "<div style='margin-left:24px'><div class='big'>" + (datos.meteo && Number.isFinite(datos.meteo.actual) ? datos.meteo.actual + "°" : "—") + "</div><div class='sub'>temperatura</div></div>" +
    "</div></div>" +
    (autorizado ? "<form onsubmit='return guardar(event)'>" : "<div class='card'><p class='sub'>Para editar hace falta el token: abrí esta página con <code>?token=…</code></p></div>") +
    "<div class='card'>" +
    "<h2 style='font-size:1rem;margin:0 0 6px'>Alertas</h2>" +
    "<div class='fila'><label class='chip'><input type='checkbox' name='activo'" + (c.activo ? " checked" : "") + "> Alertas activadas</label></div>" +
    "<div class='fila'>Días</div><div class='chips'>" + dias + "</div>" +
    "<div class='fila'>Franja <input type='text' name='desde' size='6' value='" + c.desde + "'> a <input type='text' name='hasta' size='6' value='" + c.hasta + "'></div>" +
    "<div class='fila'>Avisar si hay al menos <input type='number' name='minimoUsuarios' min='0' step='500' value='" + c.minimoUsuarios + "'> usuarios sin luz</div>" +
    "<div class='fila'>...o si sube <input type='number' name='saltoPct' min='0' step='5' value='" + c.saltoPct + "'> % en <input type='number' name='saltoVentanaMin' min='5' step='5' value='" + c.saltoVentanaMin + "'> minutos</div>" +
    "<div class='fila'><label class='chip'><input type='checkbox' name='avisarNuevoEvento'" + (c.avisarNuevoEvento ? " checked" : "") + "> Avisar corte nuevo en la zona</label></div>" +
    "<div class='fila'>No repetir antes de <input type='number' name='cooldownMin' min='5' step='5' value='" + c.cooldownMin + "'> minutos</div>" +
    "<div class='fila'>Generación: avisar si cae <input type='number' name='generacionCaidaPct' min='0' step='1' value='" + c.generacionCaidaPct + "'> % y al menos <input type='number' name='generacionMinMW' min='0' step='100' value='" + c.generacionMinMW + "'> MW</div>" +
    "<div class='fila'>Zonas (sin tildar = todo el AMBA)</div><div class='chips'>" + (chipsZonas || "<span class='sub'>todavía sin datos</span>") + "</div>" +
    "<div class='fila'><button type='submit'>Guardar</button><button type='button' class='sec' onclick='probar()'>Probar Telegram</button></div>" +
    "<p class='sub' id='msg'></p></div>" +
    (autorizado ? "</form>" : "") +
    "<script>" +
    "var TOKEN=" + JSON.stringify(token || "") + ";" +
    "function enviar(ruta,datos){var u=new URL(ruta,location.origin);u.searchParams.set('token',TOKEN);" +
    "return fetch(u,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(datos||{})}).then(function(r){return r.json()})}" +
    "function marc(n,f){return Array.prototype.filter.call(f.querySelectorAll(\"input[name='\"+n+\"']\"),function(x){return x.checked}).map(function(x){return x.value})}" +
    "function guardar(ev){ev.preventDefault();var f=ev.target;" +
    "var cfg={activo:f.querySelector(\"[name='activo']\").checked,dias:marc('dia',f).map(Number),zonas:marc('zona',f)," +
    "desde:f.querySelector(\"[name='desde']\").value,hasta:f.querySelector(\"[name='hasta']\").value," +
    "minimoUsuarios:Number(f.querySelector(\"[name='minimoUsuarios']\").value)," +
    "saltoPct:Number(f.querySelector(\"[name='saltoPct']\").value),saltoVentanaMin:Number(f.querySelector(\"[name='saltoVentanaMin']\").value)," +
    "avisarNuevoEvento:f.querySelector(\"[name='avisarNuevoEvento']\").checked," +
    "cooldownMin:Number(f.querySelector(\"[name='cooldownMin']\").value)," +
    "generacionCaidaPct:Number(f.querySelector(\"[name='generacionCaidaPct']\").value)," +
    "generacionMinMW:Number(f.querySelector(\"[name='generacionMinMW']\").value)};" +
    "enviar('/panel',cfg).then(function(j){if(j.ok===false){alert(JSON.stringify(j,null,1))}else{location.reload()}})}" +
    "function probar(){enviar('/panel/probar',{}).then(function(j){alert(j.ok?'Mensaje enviado':'Error: '+(j.error||''))})}" +
    "</script></body></html>";
}

/* ---------- entrypoint ---------- */
export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil((async () => {
      const datos = await recolectar(env);
      try { await evaluarAlertas(env, datos); }
      catch (e) { console.error("alertas luz:", e && e.message); }
    })());
  },

  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" } });
    }
    if (url.pathname === "/data.json") return handleData(env);

    if (url.pathname === "/panel" || url.pathname === "/panel/probar") {
      const tokenOk = !!env.PANEL_TOKEN && url.searchParams.get("token") === env.PANEL_TOKEN;
      if (request.method === "POST") {
        if (!tokenOk) return new Response("Forbidden", { status: 403 });
        if (url.pathname === "/panel/probar") {
          try {
            await enviarTelegram(env, "Prueba del monitor de luz de canuto.ar. Así te van a llegar los avisos de cortes y de generación.");
            return new Response(JSON.stringify({ ok: true }), { headers: { "content-type": "application/json" } });
          } catch (e) {
            return new Response(JSON.stringify({ ok: false, error: e.message }), { status: 502, headers: { "content-type": "application/json" } });
          }
        }
        const cuerpo = await request.json().catch(() => null);
        if (!cuerpo) return new Response(JSON.stringify({ ok: false, error: "JSON inválido" }), { status: 400 });
        const cfg = normalizarCfg(cuerpo);
        await env.LUZ.put("_cfg", JSON.stringify(cfg));
        return new Response(JSON.stringify({ ok: true, config: cfg }), { headers: { "content-type": "application/json" } });
      }
      const datos = await datosPanel(env);
      return new Response(panel(datos, tokenOk, url.searchParams.get("token") || ""), {
        headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
      });
    }

    if (url.pathname === "/diag") {
      const [resumen, gen, meteo, hist] = await Promise.all([
        leerJSON(env.LUZ, "_resumen"), leerJSON(env.LUZ, "_gen"), leerJSON(env.LUZ, "_meteo"), leerJSON(env.LUZ, "_hist"),
      ]);
      return new Response(JSON.stringify({ resumen, gen, meteo: meteo && { actual: meteo.actual, at: meteo.at }, hist: (hist || []).length }, null, 2), {
        headers: { "content-type": "application/json" },
      });
    }

    if (url.pathname === "/probar-fuentes") {
      // Fuerza una recolección y devuelve el detalle (sirve para diagnosticar).
      try {
        const r = await recolectar(env);
        return new Response(JSON.stringify({ ok: r.ok, errores: r.errores, enre: r.enre, gen: r.gen, hist: r.hist }, null, 2), {
          headers: { "content-type": "application/json" },
        });
      } catch (e) {
        return new Response(JSON.stringify({ ok: false, error: e.message, stack: String(e.stack || "").split("\n").slice(0, 5) }, null, 2), {
          status: 500, headers: { "content-type": "application/json" },
        });
      }
    }

    return new Response("canuto-luz · endpoints: /data.json, /panel, /diag", { status: 404 });
  },
};

async function datosPanel(env) {
  const [resumen, puntos, gen, meteo, eventos, alertas, cfg] = await Promise.all([
    leerJSON(env.LUZ, "_resumen"), leerJSON(env.LUZ, "_puntos"), leerJSON(env.LUZ, "_gen"),
    leerJSON(env.LUZ, "_meteo"), leerJSON(env.LUZ, "_eventos"), leerJSON(env.LUZ, "_alertas"), leerJSON(env.LUZ, "_cfg"),
  ]);
  const partidos = Array.from(new Set((puntos || []).map((p) => p.partido).filter(Boolean)));
  return {
    resumen: resumen || null,
    partidos,
    eventos: Object.keys(eventos || {}).length,
    generacion: gen || null,
    meteo: meteo || null,
    alertas: alertas || null,
    config: normalizarCfg(cfg),
  };
}

// Exportado para pruebas locales (el runtime solo usa el default).
export { parseEnre, recolectar, evaluarAlertas, normalizarCfg };

