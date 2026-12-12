// Agrega a subte/pasajeros.json los meses nuevos usando los molinetes de SBASE.
// Lo corre la GitHub Action (.github/workflows/actualizar-pasajeros.yml).
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { execFileSync } from "node:child_process";
import { createWriteStream } from "node:fs";

const RUTA_JSON = process.env.RUTA_PASAJEROS || "subte/pasajeros.json";
const TMP = path.join(process.env.RUNNER_TEMP || "/tmp", "molinetes");
const LINEAS = ["A", "B", "C", "D", "E", "H", "Premetro"];

function mapaLinea(raw) {
  const m = /linea\s*([a-hp])/i.exec(raw || "");
  if (m) return m[1].toUpperCase() === "P" ? "Premetro" : m[1].toUpperCase();
  if (/premetro|^pm$/i.test(String(raw || "").trim())) return "Premetro";
  return null;
}

async function bajarZip(anio) {
  const url = `https://cdn.buenosaires.gob.ar/datosabiertos/datasets/sbase/subte-viajes-molinetes/molinetes-${anio}.zip`;

  // Chequeo barato: si el archivo no cambió desde la última vez, no se descarga.
  // Si el chequeo falla, seguimos igual con la descarga (no bloquea la corrida).
  const previo = (actual._etags && actual._etags[anio]) || null;
  let firma = null;
  try {
    const head = await fetch(url, { method: "HEAD" });
    if (head.ok) {
      const etag = head.headers.get("etag") || head.headers.get("last-modified") || "";
      const tam = head.headers.get("content-length") || "";
      firma = etag + "|" + tam;
      if (previo && previo === firma) {
        console.log(`  ${anio}: sin cambios (no se descarga)`);
        return "sin-cambios";
      }
    }
  } catch (e) { /* seguimos con la descarga */ }

  const destino = path.join(TMP, `molinetes-${anio}.zip`);
  const r = await fetch(url);
  if (!r.ok) {
    console.log(`  ${anio}: no disponible (HTTP ${r.status})`);
    return null;
  }
  if (firma) {
    actual._etags = actual._etags || {};
    actual._etags[anio] = firma;
  }
  await new Promise((res, rej) => {
    const f = createWriteStream(destino);
    const body = r.body;
    if (!body) return rej(new Error("sin cuerpo"));
    (async () => {
      try {
        for await (const chunk of body) f.write(Buffer.from(chunk));
        f.end(res);
      } catch (e) { rej(e); }
    })();
  });
  console.log(`  ${anio}: ${Math.round(fs.statSync(destino).size / 1e6)} MB`);
  return destino;
}

async function agregar(zip, anio) {
  const dir = path.join(TMP, String(anio));
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  try {
    execFileSync("unzip", ["-q", "-o", zip, "-d", dir]);
  } catch (e) {
    // Windows no trae unzip; tar (bsdtar) sí sabe abrir zip.
    execFileSync("tar", ["-xf", zip, "-C", dir]);
  }
  const acum = {};
  const dirs = [];
  (function recorrer(d) {
    for (const f of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, f.name);
      if (f.isDirectory()) recorrer(p);
      else if (f.name.toLowerCase().endsWith(".csv")) dirs.push(p);
    }
  })(dir);

  for (const archivo of dirs) {
    const mes = /(\d{4})(\d{2})_PAX|$/.exec(path.basename(archivo));
    const ym = mes && mes[1] ? `${mes[1]}-${mes[2]}` : null;
    if (!ym) continue;
    const rl = readline.createInterface({ input: fs.createReadStream(archivo), crlfDelay: Infinity });
    let primera = true;
    for await (const linea of rl) {
      if (primera) { primera = false; continue; }
      const c = linea.split(";");
      if (c.length < 10) continue;
      const L = mapaLinea(c[3]);
      if (!L) continue;
      const v = Number(c[6]) || 0; // pax_pagos
      if (!acum[ym]) acum[ym] = {};
      acum[ym][L] = (acum[ym][L] || 0) + v;
    }
    console.log(`  ${path.basename(archivo)} → ${ym}`);
  }
  return acum;
}

fs.mkdirSync(TMP, { recursive: true });
const actual = JSON.parse(fs.readFileSync(RUTA_JSON, "utf8"));
const ultimo = actual.data[actual.data.length - 1].ym;
const anio = Number(ultimo.slice(0, 4));

let nuevos = {};
for (const a of [anio, anio + 1]) {
  const zip = await bajarZip(a);
  if (!zip || zip === "sin-cambios") continue;
  const agg = await agregar(zip, a);
  nuevos = { ...nuevos, ...agg };
}

const agregadas = [];
for (const ym of Object.keys(nuevos).sort()) {
  if (ym <= ultimo) continue;
  const m = nuevos[ym];
  const fila = { ym, total: 0 };
  let suma = 0;
  let faltaPrem = false;
  for (const L of LINEAS) {
    const v = m[L];
    if (v === undefined) {
      fila[L] = null;
      if (L === "Premetro") faltaPrem = true;
    } else {
      fila[L] = v;
      suma += v;
    }
  }
  fila.total = suma;
  if (faltaPrem) fila.sin_premetro = true;
  actual.data.push(fila);
  agregadas.push(fila);
}

if (!agregadas.length) {
  // Igual guardamos el archivo: así queda registrada la firma del ZIP y la
  // próxima corrida no lo vuelve a descargar.
  fs.writeFileSync(RUTA_JSON, JSON.stringify(actual, null, 1));
  console.log("Sin meses nuevos: el archivo queda igual.");
  process.exit(0);
}

actual.rango = { desde: actual.data[0].ym, hasta: actual.data[actual.data.length - 1].ym };
actual.last_update = new Date().toISOString();
fs.writeFileSync(RUTA_JSON, JSON.stringify(actual, null, 1));
console.log("Agregados:", agregadas.map((f) => f.ym + " (" + f.total.toLocaleString("es-AR") + ")").join(", "));
