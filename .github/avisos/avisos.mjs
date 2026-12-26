#!/usr/bin/env node
/* Avisos de Miquel Markets por Telegram.
 *
 *   node avisos.mjs comprobar   Abre la web en un navegador, comprueba que funciona y avisa del resultado.
 *   node avisos.mjs caducidad   Avisa si algún bloque de datos no es del último día de mercado.
 *   node avisos.mjs mensaje     Envía el texto de la variable MENSAJE (vacío = mensaje de prueba).
 *   node avisos.mjs amplitud    Envía el resumen de amplitud NYSE de la última sesión frente a la anterior.
 *   node avisos.mjs amplitud-nueva   Lo mismo, pero solo al grupo y solo si la fecha de la amplitud ha
 *                               avanzado respecto a INDEX_ANTES (la web antes de la actualización).
 *   node avisos.mjs grupos      Te envía (solo a ti) los grupos en los que está el bot y su Id.
 *   node avisos.mjs semanal     Envía el resumen de la semana: semáforo, sistemas, cobertura €/$ y sectores más fuertes.
 *   node avisos.mjs semanal-nueva   Lo mismo, solo al grupo y solo si el semáforo trae una semana nueva
 *                               respecto a INDEX_ANTES.
 *   node avisos.mjs semanal-grupo   Control del domingo: te avisa a ti si el semáforo no es de la última semana
 *                               o si no consta que el resumen semanal saliera al grupo.
 *   node avisos.mjs semana      Pasa al workflow la fecha de la última semana del semáforo.
 *
 * Variables de entorno:
 *   TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID   Secrets del repositorio. Si faltan, no se envía nada.
 *   TELEGRAM_CHAT_ID_GRUPO                 Secret con el Id del grupo (opcional).
 *   DESTINO                                yo (por defecto), grupo o «yo y grupo».
 *   INDEX_ANTES                            Ruta del index.html anterior a la actualización (amplitud-nueva y semanal-nueva).
 *   RESUMEN_ENVIADO                        true si consta que el resumen de esa semana salió al grupo (semanal-grupo).
 *   TITULO                                 Título del cambio (el mensaje del commit).
 *   ENLACE                                 Enlace al detalle de la ejecución, para los errores.
 *   SIN_ENVIAR=1                           Solo escribe el mensaje en el registro (pull requests y pruebas).
 *   HOY=AAAA-MM-DD, CHART_JS_LOCAL=ruta    Solo para pruebas.
 */
import http from 'node:http';
import path from 'node:path';
import { appendFile, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const WEB = 'https://miqui1804.github.io/miquel-markets/';
const env = process.env;

/* Bloques de datos de index.html: nombre visible, cada cuánto se actualizan y si son imprescindibles */
const BLOQUES = {
  amplitud: { nombre: 'Amplitud NYSE', ritmo: 'diario', obligatorio: true },
  medias: { nombre: '% sobre medias', ritmo: 'diario', obligatorio: true },
  sentimiento: { nombre: 'Sentimiento', ritmo: 'diario', obligatorio: true },
  mercado: { nombre: 'Mercado y semáforo', ritmo: 'semanal', obligatorio: true },
  sectores: { nombre: 'Sectores', ritmo: 'semanal', obligatorio: true },
  rotacion: { nombre: 'Rotación estacional', ritmo: 'semanal', obligatorio: false },
};

/* Días sin sesión en la Bolsa de Nueva York (además de sábados y domingos). Ampliar cada año. */
const FESTIVOS = new Set([
  '2026-01-01', '2026-01-19', '2026-02-16', '2026-04-03', '2026-05-25', '2026-06-19', '2026-07-03', '2026-09-07', '2026-11-26', '2026-12-25',
  '2027-01-01', '2027-01-18', '2027-02-15', '2027-03-26', '2027-05-31', '2027-06-18', '2027-07-05', '2027-09-06', '2027-11-25', '2027-12-24',
]);
const ANIOS_CON_FESTIVOS = new Set([...FESTIVOS].map((f) => f.slice(0, 4)));

const iso = (d) => d.toISOString().slice(0, 10);
const esFecha = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const corta = (s) => (esFecha(s) ? s.split('-').reverse().join('/') : String(s));
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const hoy = () => (esFecha(env.HOY) ? new Date(env.HOY + 'T12:00:00Z') : new Date());

function haySesion(d) {
  const dia = d.getUTCDay();
  return dia !== 0 && dia !== 6 && !FESTIVOS.has(iso(d));
}
function ultimaSesionAntesDe(fecha) {
  const d = new Date(fecha);
  do d.setUTCDate(d.getUTCDate() - 1);
  while (!haySesion(d));
  return d;
}

/* ---------- la web, servida en local y abierta en un navegador de verdad ---------- */
const TIPOS = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml',
};
function servir() {
  const srv = http.createServer(async (req, res) => {
    try {
      let ruta = decodeURIComponent(new URL(req.url, 'http://local').pathname);
      if (ruta.endsWith('/')) ruta += 'index.html';
      const fichero = path.join(RAIZ, ruta);
      if (!fichero.startsWith(RAIZ + path.sep)) throw new Error('fuera del sitio');
      const datos = await readFile(fichero);
      res.writeHead(200, { 'content-type': TIPOS[path.extname(fichero)] || 'application/octet-stream' });
      res.end(datos);
    } catch {
      res.writeHead(404);
      res.end();
    }
  });
  return new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok(srv)));
}

async function leerWeb(extraer = null) {
  const { chromium } = await import('playwright');
  const srv = await servir();
  const navegador = await chromium.launch();
  try {
    const ctx = await navegador.newContext({ viewport: { width: 1280, height: 900 }, locale: 'es-ES', serviceWorkers: 'block' });
    // La comprobación automática no debe contar como visita en las estadísticas de Savri
    await ctx.route(/savri\.io/, (r) => r.abort());
    if (env.CHART_JS_LOCAL) {
      await ctx.route(/chart\.umd/, (r) => r.fulfill({ path: env.CHART_JS_LOCAL, contentType: 'text/javascript' }));
    }
    const pag = await ctx.newPage();
    const errores = [];
    pag.on('pageerror', (e) => errores.push(String(e.message || e)));
    await pag.goto(`http://127.0.0.1:${srv.address().port}/`, { waitUntil: 'load', timeout: 60000 });
    await pag
      .waitForFunction(() => window.Chart && Object.keys(window.Chart.instances || {}).length > 0, null, { timeout: 15000 })
      .catch(() => {});
    await pag.waitForTimeout(1500);
    const datos = await pag.evaluate(() => {
      const leer = (f) => { try { return f(); } catch { return null; } };
      const texto = (sel) => { const e = document.querySelector(sel); return e ? e.textContent.replace(/\s+/g, ' ').trim() : null; };
      const panico = document.getElementById('heroPanico');
      return {
        /* eslint-disable no-undef */
        fechas: {
          amplitud: leer(() => BREADTH.d[BREADTH.d.length - 1]),
          medias: leer(() => MA_BREADTH.asof),
          sentimiento: leer(() => SENTIMIENTO.asof),
          mercado: leer(() => MARKET.asof),
          sectores: leer(() => SECTORES.asof),
          rotacion: leer(() => ROTACION.asof),
        },
        semaforo: texto('#heroSem'),
        sentimiento: texto('#heroSalud'),
        panico: panico && !panico.hidden ? panico.textContent.replace(/\s+/g, ' ').trim() : null,
        fechaCabecera: texto('.nav-date'),
        graficos: window.Chart ? Object.keys(window.Chart.instances || {}).length : 0,
      };
    });
    const extra = extraer ? await pag.evaluate(extraer) : {};
    return { errores, ...datos, ...extra };
  } finally {
    await navegador.close();
    srv.close();
  }
}

/* Un fallo pasajero (por ejemplo, la CDN de Chart.js) no debe dar una falsa alarma: se reintenta una vez. */
async function leerWebConReintento() {
  let web = await leerWeb();
  if (revisar(web).errores.length) {
    console.log('Primer intento con errores; se repite la comprobación.');
    await new Promise((ok) => setTimeout(ok, 5000));
    web = await leerWeb();
  }
  return web;
}

function revisar(web) {
  const errores = [];
  for (const e of web.errores.slice(0, 3)) errores.push('Error de JavaScript: ' + e.slice(0, 180));
  if (web.errores.length > 3) errores.push(`…y ${web.errores.length - 3} errores de JavaScript más`);
  if (!web.graficos) errores.push('No se ha dibujado ningún gráfico');
  // Con un error de JavaScript el resto de comprobaciones fallan en cadena: basta con la causa
  if (web.errores.length) return { errores };
  if (!web.semaforo) errores.push('No aparece el semáforo en la cabecera');
  const manana = new Date(hoy());
  manana.setUTCDate(manana.getUTCDate() + 1);
  for (const [clave, b] of Object.entries(BLOQUES)) {
    const f = web.fechas[clave];
    if (!esFecha(f)) {
      if (b.obligatorio) errores.push(`${b.nombre}: no se puede leer la fecha de los datos`);
    } else if (f > iso(manana)) {
      errores.push(`${b.nombre}: la fecha de los datos (${corta(f)}) es futura`);
    }
  }
  return { errores };
}

const resumenEstado = (web) => [web.semaforo, web.sentimiento, web.panico].filter(Boolean).join(' | ');
function resumenFechas(web) {
  return Object.entries(BLOQUES)
    .filter(([clave]) => esFecha(web.fechas[clave]))
    .map(([clave, b]) => `${b.nombre} ${corta(web.fechas[clave]).slice(0, 5)}`)
    .join(' · ');
}

/* ---------- Telegram ---------- */
/* Quita espacios, saltos de línea y comillas que se cuelan al copiar y pegar un secret */
const limpiar = (v) => (v || '').trim().replace(/^["'`]+|["'`]+$/g, '').trim();
const FORMA_TOKEN = /^\d{5,}:[A-Za-z0-9_-]{30,}$/;

/* Explica qué le pasa a cada secret sin escribir nunca su valor (los registros de Actions son públicos) */
function revisarSecrets(token, chat, nombre = 'TELEGRAM_CHAT_ID') {
  const pistas = [];
  const queDebeSer = nombre === 'TELEGRAM_CHAT_ID' ? 'tu Id numérico, el que te da @userinfobot' : 'el Id numérico del grupo (empieza por -), el que te da el modo «buscar grupos»';
  if (!FORMA_TOKEN.test(token)) {
    const por =
      /^-?\d+$/.test(token) ? 'son solo números: parece tu Id, no el token (¿secrets intercambiados?)'
      : token.startsWith('@') ? 'empieza por @: es un nombre de usuario, no el token'
      : /\s/.test(token) ? 'contiene espacios o varias líneas: se ha copiado texto de más'
      : !token.includes(':') ? 'le faltan los dos puntos'
      : 'no tiene la forma esperada';
    pistas.push(`TELEGRAM_BOT_TOKEN no tiene forma de token (${por}). Debe ser solo el token de @BotFather, del tipo 123456789:AAxx…, sin nada más.`);
  }
  if (FORMA_TOKEN.test(chat)) {
    pistas.push(`${nombre} contiene un token: debe ser ${queDebeSer} (¿secrets intercambiados?).`);
  } else if (/^@.*bot$/i.test(chat)) {
    pistas.push(`${nombre} es el nombre de un bot: un bot no puede escribirse a sí mismo. Debe ser ${queDebeSer}.`);
  } else if (!/^-?\d+$/.test(chat) && !chat.startsWith('@')) {
    pistas.push(`${nombre} no es un número: debe ser ${queDebeSer}.`);
  }
  return pistas;
}

function explicarRechazo(estado, detalle, nombre = 'TELEGRAM_CHAT_ID') {
  const d = (detalle || '').toLowerCase();
  if (estado === 404) return 'El token está mal escrito: revisa el secret TELEGRAM_BOT_TOKEN.';
  if (estado === 401) return 'El token no es válido o está revocado: copia el token actual de @BotFather en TELEGRAM_BOT_TOKEN.';
  if (nombre !== 'TELEGRAM_CHAT_ID') {
    if (d.includes('upgraded to a supergroup')) return `El grupo ha pasado a supergrupo y su Id ha cambiado: vuelve a buscarlo con «buscar grupos» y actualiza ${nombre}.`;
    if (d.includes('chat not found')) return `Telegram no encuentra el grupo: revisa ${nombre} y que el bot siga en el grupo.`;
    if (d.includes('thread not found') || d.includes('topic')) return 'Telegram no encuentra el tema del grupo: revisa TELEGRAM_TEMA_GRUPO (búscalo con «buscar grupos») o déjalo vacío para escribir en General.';
    if (estado === 403) return 'El bot no puede escribir en el grupo: añádelo de nuevo como miembro (o dale permiso para enviar mensajes).';
  }
  if (d.includes('chat not found')) return 'Telegram no encuentra ese chat: TELEGRAM_CHAT_ID debe ser tu Id numérico y tienes que haber pulsado Iniciar en tu bot.';
  if (d.includes("can't send messages to bots")) return 'TELEGRAM_CHAT_ID es el Id de un bot: debe ser tu Id personal.';
  if (estado === 403) return 'El bot no puede escribirte: abre tu bot en Telegram y pulsa Iniciar.';
  return '';
}

const tokenBot = () => limpiar(env.TELEGRAM_BOT_TOKEN).replace(/^bot(?=\d)/i, '');
const A_TI = { secret: 'TELEGRAM_CHAT_ID', quien: 'a ti' };
const AL_GRUPO = { secret: 'TELEGRAM_CHAT_ID_GRUPO', quien: 'al grupo' };

/* En un grupo con temas, el número del tema donde escribir (por ejemplo «Market timing»). Vacío: General */
function temaGrupo() {
  const t = limpiar(env.TELEGRAM_TEMA_GRUPO);
  if (!t) return null;
  if (!/^\d+$/.test(t)) {
    console.error('TELEGRAM_TEMA_GRUPO no es un número: se escribe en General.');
    return null;
  }
  return Number(t) > 1 ? Number(t) : null; // el 1 es General
}

/* A quién se envía según DESTINO: yo (por defecto), grupo o «yo y grupo» */
function destinos() {
  const d = limpiar(env.DESTINO).toLowerCase();
  if (!d.includes('grupo')) return [A_TI];
  return d.includes('yo') ? [A_TI, AL_GRUPO] : [AL_GRUPO];
}

/* privado: el texto no se escribe en el registro (por ejemplo, si lleva el Id de un grupo) */
async function enviar(texto, { a = destinos(), privado = false } = {}) {
  console.log(privado ? '----- mensaje (no se muestra en el registro) -----' : '----- mensaje -----\n' + texto + '\n-------------------');
  const quienes = a.map((d) => d.quien).join(' y ');
  if (env.SIN_ENVIAR === '1') {
    console.log(`SIN_ENVIAR=1: no se envía (iría ${quienes}).`);
    return true;
  }
  const token = tokenBot();
  if (!token || !limpiar(env.TELEGRAM_CHAT_ID)) {
    console.log('Avisos sin configurar: faltan los secrets TELEGRAM_BOT_TOKEN y TELEGRAM_CHAT_ID. No se envía nada.');
    return true;
  }
  let todo = true;
  for (const d of a) {
    const chat = limpiar(env[d.secret]);
    if (!chat) {
      console.error(`No se envía ${d.quien}: falta el secret ${d.secret}.`);
      await enviarA(token, limpiar(env.TELEGRAM_CHAT_ID), `⚠️ Miquel Markets: no se ha enviado el mensaje ${d.quien} porque falta el secret ${d.secret}.`, A_TI);
      todo = false;
      continue;
    }
    todo = (await enviarA(token, chat, texto, d)) && todo;
  }
  return todo;
}

/* Fallos pasajeros de Telegram (5xx, sin conexión, demasiados mensajes): se reintenta. Un rechazo por
 * configuración (401, 403, 400…) no se arregla repitiendo. Si Telegram entrega el mensaje pero falla al
 * contestar, puede salir repetido: es preferible a que no salga. */
const ESPERAS = [5, 20]; // segundos antes del segundo y del tercer intento
const LIMITE = 45; // segundos que se espera la respuesta en cada intento
const entregados = new Set(); // destinos a los que ha llegado algún mensaje en esta ejecución

async function enviarA(token, chat, texto, d) {
  const pistas = revisarSecrets(token, chat, d.secret);
  for (const p of pistas) console.error('Configuración: ' + p);
  if (!FORMA_TOKEN.test(token)) return false; // sin un token con forma de token no hay a dónde llamar
  const tema = d === AL_GRUPO ? temaGrupo() : null;
  for (let intento = 0; ; intento++) {
    let espera = ESPERAS[intento]; // sin valor: era el último intento
    try {
      const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          chat_id: chat,
          ...(tema ? { message_thread_id: tema } : {}),
          text: texto.slice(0, 4000),
          link_preview_options: { is_disabled: true },
        }),
        signal: AbortSignal.timeout(LIMITE * 1000),
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.ok) {
        console.log(`Mensaje enviado por Telegram ${d.quien}${tema ? ` (tema ${tema})` : ''}.`);
        entregados.add(d);
        return true;
      }
      console.error(`Telegram ha rechazado el mensaje ${d.quien} (${r.status}): ${j.description || 'sin detalle'}`);
      if (r.status < 500 && r.status !== 429) {
        const ayuda = explicarRechazo(r.status, j.description, d.secret);
        if (ayuda) console.error(ayuda);
        return false;
      }
      if (espera && r.status === 429) espera = Math.max(espera, Math.min(Number(j.parameters?.retry_after) || 0, 60));
    } catch (e) {
      console.error(e?.name === 'TimeoutError' ? `Telegram no ha contestado en ${LIMITE} segundos.` : 'No se ha podido conectar con Telegram.');
    }
    if (!espera) return false;
    console.log(`Se vuelve a intentar en ${espera} segundos (intento ${intento + 2} de ${ESPERAS.length + 1}).`);
    await new Promise((ok) => setTimeout(ok, espera * 1000));
  }
}

/* Pasa un dato a los pasos siguientes del workflow (fuera de GitHub Actions no hace nada) */
async function salida(clave, valor) {
  if (env.GITHUB_OUTPUT) await appendFile(env.GITHUB_OUTPUT, `${clave}=${valor}\n`);
}

/* Deja constancia de que el resumen de esa semana ha llegado al grupo: el workflow la guarda para el domingo */
async function anotarResumen(fecha) {
  if (!env.GITHUB_OUTPUT || !esFecha(fecha) || !entregados.has(AL_GRUPO)) return;
  await writeFile(path.join(RAIZ, '.github/avisos/resumen-enviado.txt'), fecha + '\n');
  await salida('semana_enviada', fecha);
}

/* ---------- modos ---------- */
async function comprobar() {
  const web = await leerWebConReintento();
  const { errores } = revisar(web);
  const titulo = (env.TITULO || '').split('\n')[0].trim();
  console.log(JSON.stringify({ ...web, errores: web.errores }, null, 1));
  let texto;
  if (errores.length) {
    texto = ['❌ Miquel Markets: la web tiene errores tras la actualización', titulo, ...errores.map((e) => '• ' + e), env.ENLACE ? 'Detalle: ' + env.ENLACE : '']
      .filter(Boolean)
      .join('\n');
  } else {
    texto = ['✅ Miquel Markets actualizado', titulo, resumenEstado(web), resumenFechas(web), WEB].filter(Boolean).join('\n');
  }
  // Si la web está bien, que falle tu mensaje no debe impedir los del grupo, que van en los pasos siguientes
  if (!(await enviar(texto))) console.log('::warning title=Aviso sin enviar::No se te ha podido enviar el resultado de la comprobación por Telegram.');
  return errores.length ? 1 : 0;
}

async function caducidad() {
  const web = await leerWebConReintento();
  const { errores } = revisar(web);
  const dia = hoy();
  const esperada = ultimaSesionAntesDe(dia);
  const esLunes = dia.getUTCDay() === 1; // los datos semanales (los del sábado) se comprueban los lunes
  const atrasados = Object.entries(BLOQUES)
    .filter(([clave, b]) => (b.ritmo === 'diario' || esLunes) && esFecha(web.fechas[clave]) && web.fechas[clave] < iso(esperada))
    .map(([clave, b]) => `• ${b.nombre}: datos al ${corta(web.fechas[clave])}`);
  console.log(JSON.stringify({ hoy: iso(dia), sesionEsperada: iso(esperada), fechas: web.fechas, errores }, null, 1));
  if (!atrasados.length && !errores.length) {
    console.log('Datos al día: no se envía ningún aviso.');
    return 0;
  }
  const lineas = [];
  if (atrasados.length) {
    lineas.push('⚠️ Miquel Markets: hay datos sin actualizar');
    lineas.push(`Último día de mercado: ${DIAS[esperada.getUTCDay()]} ${corta(iso(esperada))}`);
    lineas.push(...atrasados);
    if (!ANIOS_CON_FESTIVOS.has(iso(esperada).slice(0, 4))) lineas.push('(Si ese día fue festivo en EE. UU., ignora este aviso.)');
  }
  if (errores.length) {
    lineas.push('❌ Miquel Markets: la web tiene errores', ...errores.map((e) => '• ' + e));
    if (env.ENLACE) lineas.push('Detalle: ' + env.ENLACE);
  }
  lineas.push(WEB);
  const enviado = await enviar(lineas.join('\n'));
  return errores.length || !enviado ? 1 : 0;
}

async function mensaje() {
  const texto = (env.MENSAJE || '').trim() || '🔔 Prueba: los avisos de Miquel Markets por Telegram funcionan.';
  return (await enviar(texto)) ? 0 : 1;
}

/* ---------- resumen de amplitud NYSE ---------- */
/* Cada punto sigue la misma valoración que la web: verde a favor, naranja neutral (o en vigilancia), rojo en contra */
const PUNTO = { v: '🟢', n: '🟠', r: '🔴' };
const num = (v, dec = 0) =>
  (v < 0 ? '−' : '') + new Intl.NumberFormat('es-ES', { useGrouping: 'always', minimumFractionDigits: dec, maximumFractionDigits: dec }).format(Math.abs(v));
const conSigno = (v) => (v > 0 ? '+' : '') + num(v);

function datosAmplitud(html) {
  const m = html.match(/const BREADTH=(\{.*?\});\n/);
  if (!m) throw new Error('no se encuentran los datos de amplitud (BREADTH) en index.html');
  return JSON.parse(m[1]);
}
const leerAmplitud = async (fichero = path.join(RAIZ, 'index.html')) => datosAmplitud(await readFile(fichero, 'utf8'));

function resumenAmplitud(B) {
  const i = B.d.length - 1;
  const j = i - 1;
  const filas = [];
  const fila = (punto, nombre, antes, ahora, estado) => filas.push(`${PUNTO[punto]} ${nombre}: ${antes} → ${ahora}${estado ? ' · ' + estado : ''}`);
  const par = (k1, k2, n) => `${num(B[k1][n])} / ${num(B[k2][n])}`;

  const netos = (n) => B.ad[n] - B.ad[n - 1];
  fila(netos(i) > 0 ? 'v' : netos(i) < 0 ? 'r' : 'n', 'Avances netos', conSigno(netos(j)), conSigno(netos(i)));

  const a = B.adn[i];
  fila(a > 80 ? 'v' : a < 20 ? 'r' : 'n', 'ADn', num(B.adn[j], 1), num(a, 1), a > 80 ? 'Sobrecompra' : a < 20 ? 'Sobreventa' : 'Neutral');

  // Por debajo de −100 la web lo pinta en naranja: zona en la que suelen llegar los rebotes
  const m = B.mcc[i];
  const mp = B.mcc[j];
  const mcc =
    m > -100 && mp <= -100 ? ['v', 'Cruza −100 al alza']
    : m >= 0 ? ['v', mp < 0 ? 'Positivo · cruza al alza' : 'Positivo']
    : m <= -100 ? ['n', 'Bajo −100']
    : ['r', mp >= 0 ? 'Negativo · cruza a la baja' : 'Negativo'];
  fila(mcc[0], 'McClelland', num(mp, 1), num(m, 1), mcc[1]);

  const sobreHl = B.hl[i] >= B.ma[i];
  fila(sobreHl ? 'v' : 'r', 'NH-NL acum. / media 50', par('hl', 'ma', j), par('hl', 'ma', i), sobreHl ? 'Sobre su media' : 'Bajo su media');

  const sobreAd = B.ad[i] >= B.adma150[i];
  fila(sobreAd ? 'v' : 'r', 'Línea AD / SMA 150', par('ad', 'adma150', j), par('ad', 'adma150', i), sobreAd ? 'Sobre su media' : 'Bajo su media');

  if (B.nh && B.nl) {
    const masMax = B.nh[i] >= B.nl[i];
    fila(masMax ? 'v' : 'r', 'Nuevos máx. / mín.', par('nh', 'nl', j), par('nh', 'nl', i), masMax ? 'Más máximos' : 'Más mínimos');
  }

  return [
    `📊 Amplitud NYSE · datos al ${corta(B.d[i])}`,
    `(${corta(B.d[j]).slice(0, 5)} → ${corta(B.d[i]).slice(0, 5)})`,
    '',
    ...filas,
    '',
    '🟢 a favor · 🟠 neutral · 🔴 en contra',
    WEB,
  ].join('\n');
}

async function amplitud() {
  return (await enviar(resumenAmplitud(await leerAmplitud()))) ? 0 : 1;
}

/* Tras cada actualización de la web: el resumen va al grupo solo si hay una sesión de amplitud nueva */
async function amplitudNueva() {
  const B = await leerAmplitud();
  const ahora = B.d[B.d.length - 1];
  let antes;
  try {
    const A = await leerAmplitud(env.INDEX_ANTES);
    antes = A.d[A.d.length - 1];
  } catch {
    // Mejor no enviar que repetir el resumen en el grupo
    console.log('No se puede leer la web anterior a la actualización: no se envía el resumen al grupo.');
    return 0;
  }
  if (antes >= ahora) {
    console.log(`La amplitud sigue al ${corta(ahora)}: no se envía el resumen al grupo.`);
    return 0;
  }
  if (!limpiar(env.TELEGRAM_CHAT_ID_GRUPO)) {
    console.log('Sin el secret TELEGRAM_CHAT_ID_GRUPO: no se envía el resumen al grupo.');
    return 0;
  }
  console.log(`Amplitud nueva: ${corta(antes)} → ${corta(ahora)}.`);
  return (await enviar(resumenAmplitud(B), { a: [AL_GRUPO] })) ? 0 : 1;
}

/* Busca los grupos en los que está el bot y te los manda solo a ti: los registros de Actions pueden ser públicos
 * y no deben mostrar los Id. Telegram solo guarda los avisos de las últimas 24 horas. */
async function grupos() {
  const token = tokenBot();
  if (!FORMA_TOKEN.test(token) || !limpiar(env.TELEGRAM_CHAT_ID)) {
    console.error('Faltan los secrets TELEGRAM_BOT_TOKEN y TELEGRAM_CHAT_ID (o el token no tiene la forma correcta).');
    return 1;
  }
  let j;
  try {
    const r = await fetch(`https://api.telegram.org/bot${token}/getUpdates`);
    j = await r.json().catch(() => ({}));
    if (!r.ok || !j.ok) {
      console.error(`Telegram ha rechazado la consulta (${r.status}): ${j.description || 'sin detalle'}`);
      if (r.status === 409) console.error('El bot tiene un webhook activo y así no se pueden leer sus grupos.');
      return 1;
    }
  } catch {
    console.error('No se ha podido conectar con Telegram.');
    return 1;
  }
  const vistos = new Map();
  const migrados = new Set();
  const temas = new Map(); // número del tema → nombre, en grupos con temas
  for (const u of j.result || []) {
    for (const c of [u.message?.chat, u.edited_message?.chat, u.my_chat_member?.chat]) {
      if (c && (c.type === 'group' || c.type === 'supergroup')) vistos.set(c.id, c.title || '(sin nombre)');
    }
    if (u.message?.migrate_to_chat_id) migrados.add(u.message.chat.id); // el grupo pasó a supergrupo: vale el Id nuevo
    const m = u.message || u.edited_message;
    if (m?.is_topic_message && m.message_thread_id) {
      const nombre = m.forum_topic_created?.name || m.reply_to_message?.forum_topic_created?.name || m.forum_topic_edited?.name;
      if (nombre || !temas.has(m.message_thread_id)) temas.set(m.message_thread_id, nombre || '(nombre no visible)');
    }
  }
  for (const id of migrados) vistos.delete(id);
  console.log(`Grupos encontrados: ${vistos.size}`);
  /* El número de un tema no sirve sin el Id del grupo y el token: se puede mostrar en el registro */
  console.log(temas.size ? 'Temas encontrados:\n' + [...temas].map(([n, t]) => `  «${t}»: ${n}`).join('\n') : 'Temas encontrados: 0');
  const texto = vistos.size
    ? [
        '👥 Grupos en los que está el bot:',
        ...[...vistos].map(([id, titulo]) => `• ${titulo}: ${id}`),
        '',
        'Copia el Id del grupo (con el signo - delante) en el secret TELEGRAM_CHAT_ID_GRUPO del repositorio.',
        ...(temas.size
          ? ['', '🗂 Temas:', ...[...temas].map(([n, t]) => `• ${t}: ${n}`), '', 'Para escribir en un tema, pon su número en la variable TELEGRAM_TEMA_GRUPO.']
          : []),
      ].join('\n')
    : '👥 No encuentro ningún grupo. Añade el bot al grupo, escribe /start en el grupo y vuelve a lanzar «buscar grupos» antes de 24 horas.';
  return (await enviar(texto, { a: [A_TI], privado: true })) ? 0 : 1;
}

/* ---------- resumen semanal ---------- */
/* Se lee de la web ya cargada, para contar exactamente lo mismo que muestra */
function extraerSemana() {
  /* eslint-disable no-undef */
  const leer = (f) => { try { return f(); } catch { return null; } };
  const nombre = (d) => leer(() => nombreTk(d)) || '';
  const pos = (lista) => (lista || []).map((d) => ({ tk: d[0], nombre: nombre(d), estado: d[5] ?? null, venta: d[7] || null, ret: d[4] }));
  return {
    semana: leer(() => MARKET.weeks.slice(-2)),
    expo: leer(() => MARKET.expo),
    sistemas: [
      { clave: 'octo', nombre: 'Octomomentum', pos: pos(leer(() => POS_OCTO)) },
      { clave: 'f4', nombre: 'Fantastic 4', pos: pos(leer(() => POS_F4)) },
      { clave: 'sam', nombre: '7 Samurai', pos: pos(leer(() => POS_SAM)) },
    ].filter((x) => x.pos.length),
    panico: leer(() => ({ activo: !!PANICO.activo, hecho: PANICO.hecho || null, sis: (PANICO.sis || []).map((x) => x[0]) })),
    rotacion: leer(() => ({ actual: ROTACION.actual, ultimaOp: ROTACION.ultimaOp, activo: ROTACION.actual ? (ROTACION.ucits[ROTACION.actual.tk] || {}).activo : null })),
    cobertura: leer(() => ({ asof: COBERTURA.asof, cubierto: COBERTURA.cubierto, cop: COBERTURA.cop, copPrev: COBERTURA.copPrev, eurusd: COBERTURA.eurusd })),
    sectores: leer(() => ({ asof: SECTORES.asof, s: SECTORES.s.map((x) => [x.name, x.w1]), i: SECTORES.i.filter((x) => x.n >= 5).map((x) => [x.name, x.w1]) })),
  };
}

const ZONA = { V: ['🟢', 'VERDE'], A: ['🟠', 'ÁMBAR'], R: ['🔴', 'ROJO'] };
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const pct = (v, dec = 2) => (v > 0 ? '+' : '') + num(v, dec) + ' %';
const diaMes = (s) => (s || '').slice(0, 5); // «23/11/2026» → «23/11»
const isoACorta = (s) => (esFecha(s) ? corta(s).slice(0, 5) : s);

function lineaSistema(sis, panico) {
  const abiertas = sis.pos.filter((p) => p.estado !== 3);
  const entran = sis.pos.filter((p) => p.estado === 2).map((p) => p.tk);
  const salen = sis.pos.filter((p) => p.estado === 1).map((p) => p.tk);
  if (!abiertas.length) {
    const desde = sis.pos.map((p) => p.venta).filter(Boolean).sort((a, b) => a.split('/').reverse().join('').localeCompare(b.split('/').reverse().join(''))).pop();
    const porPanico = panico && panico.activo && panico.sis.includes(sis.clave);
    return `• ${sis.nombre}: en liquidez${desde ? ' desde el ' + diaMes(desde) : ''}${porPanico ? ' (botón del pánico)' : ''}`;
  }
  const quedan = abiertas.length - salen.length;
  const cambios = [entran.length ? `entran ${entran.join(', ')}` : '', salen.length ? `salen ${salen.join(', ')}` : ''].filter(Boolean);
  if (!cambios.length) return `• ${sis.nombre}: sin cambios · ${quedan} posiciones`;
  return `• ${sis.nombre}: el lunes ${cambios.join(' y ')} · ${quedan ? `quedan ${quedan} posiciones` : 'pasa a liquidez'}`;
}

function lineaRotacion(r) {
  if (!r) return null;
  if (r.actual) return `• Rotación estacional: en ${r.actual.tk}${r.activo ? ' (' + r.activo.toLowerCase() + ')' : ''} desde el ${isoACorta(r.actual.entrada)} · ${pct(r.actual.ret)}`;
  const u = r.ultimaOp;
  if (u && u.motivo && u.motivo !== 'Rotación') return `• Rotación estacional: en liquidez (saltó el stop en ${u.tk} el ${isoACorta(u.sal)})`;
  return '• Rotación estacional: en liquidez';
}

function resumenSemanal(w) {
  const [antes, ahora] = w.semana.length > 1 ? w.semana : [null, w.semana[0]];
  const [fecha, puntos, zona] = ahora;
  const [color, texto] = ZONA[zona] || ['⚪', zona];
  const lineas = [`🗓️ Resumen semanal · semana al ${corta(fecha)}`, ''];

  lineas.push(`🚦 Semáforo: ${color} ${texto} · renta variable ${w.expo ? w.expo[zona] : '?'} %`);
  const previa = antes ? ` · semana anterior ${(ZONA[antes[2]] || ['⚪'])[0]} ${(ZONA[antes[2]] || [, antes[2]])[1]} (${num(antes[1], 1)})` : '';
  lineas.push(`Puntuación ${num(puntos, 1)}${previa}`, '');

  lineas.push('📈 Sistemas');
  for (const sis of w.sistemas) lineas.push(lineaSistema(sis, w.panico));
  const rot = lineaRotacion(w.rotacion);
  if (rot) lineas.push(rot);
  lineas.push('');

  const c = w.cobertura;
  if (c) {
    const mes = /^\d{4}-\d{2}$/.test(c.asof) ? MESES[+c.asof.slice(5, 7) - 1] : c.asof;
    lineas.push(`💶 Cobertura €/$: ${c.cubierto ? 'con cobertura' : 'sin cobertura'} · Coppock ${num(c.cop, 2)} (mes anterior ${num(c.copPrev, 2)}) · EUR/USD ${num(c.eurusd, 4)} · cierre de ${mes}`, '');
  }

  const sc = w.sectores;
  if (sc && sc.s.length) {
    const top = (lista, n) => [...lista].sort((a, b) => b[1] - a[1]).slice(0, n);
    lineas.push(`🔥 Sectores más fuertes de la semana (datos al ${isoACorta(sc.asof)})`);
    top(sc.s, 3).forEach(([n, v], k) => lineas.push(`${k + 1}. ${n} ${pct(v)}`));
    if (sc.i.length) lineas.push('Industrias: ' + top(sc.i, 3).map(([n, v]) => `${n} ${pct(v)}`).join(' · '));
    lineas.push('');
  }
  lineas.push(WEB);
  return lineas.join('\n');
}

async function leerSemana() {
  const web = await leerWebConReintento();
  const { errores } = revisar(web);
  if (errores.length) throw new Error('la web tiene errores y el resumen semanal no sería fiable: ' + errores.join(' · '));
  const w = await leerWeb(extraerSemana);
  if (!w.semana || !w.semana.length) throw new Error('no se puede leer el semáforo semanal (MARKET.weeks)');
  return w;
}

const fechaSemana = (w) => w.semana[w.semana.length - 1][0];

async function semanal() {
  const w = await leerSemana();
  const enviado = await enviar(resumenSemanal(w));
  await anotarResumen(fechaSemana(w));
  return enviado ? 0 : 1;
}

/* Fecha de la última semana del semáforo, leída del texto de index.html */
function semanaSemaforo(html) {
  const linea = (html.match(/const MARKET=(.*)\n/) || [])[1] || '';
  const k = linea.indexOf('"weeks":[');
  if (k < 0) throw new Error('no se encuentra el semáforo semanal (MARKET.weeks) en index.html');
  const fechas = linea.slice(k, linea.indexOf(']]', k)).match(/\d{4}-\d{2}-\d{2}/g);
  return fechas ? fechas[fechas.length - 1] : null;
}

/* Tras cada actualización de la web: el resumen semanal va al grupo cuando el semáforo trae una semana nueva */
async function semanalNueva() {
  const ahora = semanaSemaforo(await readFile(path.join(RAIZ, 'index.html'), 'utf8'));
  let antes;
  try {
    antes = semanaSemaforo(await readFile(env.INDEX_ANTES, 'utf8'));
  } catch {
    // Mejor no enviar que repetir el resumen en el grupo
    console.log('No se puede leer la web anterior a la actualización: no se envía el resumen semanal al grupo.');
    return 0;
  }
  if (!ahora || !antes || antes >= ahora) {
    console.log(`El semáforo sigue en la semana del ${corta(ahora || '')}: no se envía el resumen semanal al grupo.`);
    return 0;
  }
  if (!limpiar(env.TELEGRAM_CHAT_ID_GRUPO)) {
    console.log('Sin el secret TELEGRAM_CHAT_ID_GRUPO: no se envía el resumen semanal al grupo.');
    return 0;
  }
  console.log(`Semáforo nuevo: ${corta(antes)} → ${corta(ahora)}.`);
  const enviado = await enviar(resumenSemanal(await leerSemana()), { a: [AL_GRUPO] });
  await anotarResumen(ahora);
  return enviado ? 0 : 1;
}

/* Fecha de la última semana del semáforo, para que el workflow busque si consta el envío de su resumen */
async function semana() {
  const fecha = semanaSemaforo(await readFile(path.join(RAIZ, 'index.html'), 'utf8'));
  console.log(`Última semana del semáforo: ${corta(fecha || '')}`);
  if (esFecha(fecha)) await salida('semana', fecha);
  return 0;
}

/* Programado el domingo: el resumen sale al grupo al actualizar el semáforo. Te avisa a ti si el semáforo sigue sin
 * actualizar o si no consta que el resumen saliera; al grupo no manda nada, para no repetirlo */
async function semanalGrupo() {
  const w = await leerSemana();
  const fecha = fechaSemana(w);
  const d = hoy();
  while (d.getUTCDay() !== 5) d.setUTCDate(d.getUTCDate() - 1); // último viernes
  if (!haySesion(d)) d.setTime(ultimaSesionAntesDe(d).getTime()); // viernes festivo: la sesión anterior
  const esperada = iso(d);
  if (fecha < esperada) {
    console.log(`El semáforo es del ${corta(fecha)} y la última semana cerró el ${corta(esperada)}: no se envía al grupo.`);
    return (await enviar(`⚠️ Miquel Markets: no he enviado el resumen semanal al grupo porque el semáforo sigue al ${corta(fecha)} (la semana cerró el ${corta(esperada)}). Actualiza los datos y lánzalo a mano: Actions → Avisos por Telegram → Run workflow → «resumen semanal».`, { a: [A_TI] })) ? 0 : 1;
  }
  if (env.RESUMEN_ENVIADO !== 'true') {
    console.log(`El semáforo ya es de la semana del ${corta(fecha)}, pero no consta que el resumen saliera al grupo.`);
    return (await enviar(`⚠️ Miquel Markets: el semáforo está al día (semana al ${corta(fecha)}), pero no consta que el resumen semanal saliera al grupo. Míralo en el grupo y, si falta, lánzalo a mano: Actions → Avisos por Telegram → Run workflow → «resumen semanal», destino «grupo».`, { a: [A_TI] })) ? 0 : 1;
  }
  console.log(`El semáforo ya es de la semana del ${corta(fecha)} y consta que el resumen salió al grupo.`);
  return 0;
}

const MODOS = { comprobar, caducidad, mensaje, amplitud, 'amplitud-nueva': amplitudNueva, grupos, semanal, 'semanal-nueva': semanalNueva, 'semanal-grupo': semanalGrupo, semana };
const modo = MODOS[process.argv[2]];
if (!modo) {
  console.error('Uso: node avisos.mjs comprobar | caducidad | mensaje | amplitud | amplitud-nueva | grupos | semanal | semanal-nueva | semanal-grupo | semana');
  process.exit(2);
}
modo().then(
  (codigo) => process.exit(codigo),
  async (e) => {
    console.error(e);
    await enviar(['❌ Miquel Markets: no se ha podido comprobar la web', String((e && e.message) || e).slice(0, 300), env.ENLACE ? 'Detalle: ' + env.ENLACE : ''].filter(Boolean).join('\n'), { a: [A_TI] });
    process.exit(1);
  },
);
