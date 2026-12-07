// CultivoAlerta · Pestaña 4: reporte de la finca en lenguaje sencillo, con descarga en PDF.
// Reúne lo que el usuario tiene cargado en las otras pestañas (finca, clima, capas satelitales, simulación de inundación y
// tabla de La Niña). El reporte se arma como una lista de bloques que se dibuja dos veces: en HTML para verlo en la página
// y con jsPDF para el archivo. Los mapas se componen en un lienzo propio (imagen Esri + capa + lindero + círculo), así no
// dependen de lo que esté encuadrado en el mapa. Todo ocurre en el navegador: la finca no sale del computador.
"use strict";

let reporte = null, reporteTurno = 0, completando = null;
const repErrores = {};
const COLOR_NIVEL = { alta: "#c0392b", media: "#e08a00", baja: "#2f7a47", ok: "#2f7a47", sin: "#4d6b58", info: "#12a4c8" };

// ===================== Al abrir la pestaña =====================
function abrirReporte() {
  pintarReporte();
  completarDatos();
}
$("btn-rep-actualizar").onclick = () => { pintarReporte(); completarDatos(); };
$("btn-pdf").onclick = descargarPdf;

// Carga lo que falte (clima, capas satelitales, tabla de La Niña), una cosa a la vez, y rehace el reporte después de cada una
async function completarDatos() {
  if (completando) return completando;
  completando = (async () => {
    const tareas = [];
    if (clima?.finca !== finca) tareas.push(["clima", "el clima de la finca", () => cargarClima()]);
    for (const [k, capa] of Object.entries(CAPAS_SAT)) {
      if (!(satCache.ck === claveSat() && satCache[k]?.listo)) tareas.push([k, `la capa «${capa.titulo}»`, () => obtenerCapaSat(k)]);
    }
    if (!tablaNina?.filas) tareas.push(["nina", "la lluvia de las temporadas La Niña", () => cargarTablaNina()]);
    for (const [i, [k, nombre, fn]] of tareas.entries()) {
      if (!finca) break;
      avanceReporte(`Cargando ${nombre}… (${i + 1} de ${tareas.length})`);
      try { await fn(); delete repErrores[k]; } catch (e) { console.error(e); repErrores[k] = e.message; }
      if (k === "clima" && clima?.finca !== finca) repErrores.clima = $("clima-estado").textContent || "No se pudo cargar el clima.";
      if (k === "nina" && !tablaNina?.filas) repErrores.nina = "No se pudo consultar la lluvia histórica (Open-Meteo).";
      if ($("tab-reporte").classList.contains("activa")) await pintarReporte();
    }
    avanceReporte("");
  })();
  try { await completando; } finally { completando = null; }
}
function avanceReporte(t) { $("rep-avance").hidden = !t; $("rep-avance").textContent = t; }

async function pintarReporte() {
  if (!finca) return;
  const turno = ++reporteTurno;
  pintarEstado();
  const r = await armarReporte();
  if (turno !== reporteTurno) return;
  reporte = r;
  $("reporte").innerHTML = bloquesHtml(r.bloques);
}

// Lista de la columna: qué entra en el reporte y qué falta
function pintarEstado() {
  const satOk = (k) => satCache.ck === claveSat() && satCache[k]?.listo;
  const fila = (ok, txt, nota = "") => `<li class="${ok ? "ok" : "falta"}"><i>${ok ? "✓" : "–"}</i><span>${txt}${nota ? `<small>${nota}</small>` : ""}</span></li>`;
  const cargando = (k) => (repErrores[k] ? `No se pudo cargar: ${repErrores[k]}` : "Pendiente de cargar");
  $("rep-estado").innerHTML = [
    fila(true, "Tu finca y el círculo de análisis"),
    fila(clima?.finca === finca, "Clima, alertas y gráficos", clima?.finca === finca ? "" : cargando("clima")),
    ...Object.entries(CAPAS_SAT).map(([k, c]) => fila(satOk(k), `Mapa: ${c.titulo}`, satOk(k) ? "" : cargando(k))),
    fila(!!modelo?.resumen, "Simulación de inundación", modelo?.resumen ? modelo.esc.titulo : "Córrela en la pestaña 3 para incluirla"),
    fila(!!tablaNina?.filas, "Lluvia de las temporadas La Niña", tablaNina?.filas ? "" : cargando("nina")),
  ].join("");
}

// ===================== Contenido =====================
const conU = (capa, v) => `${fmt(v, capa.decimales)}${capa.unidad ? " " + capa.unidad : ""}`;
const minus = (t) => t.charAt(0).toLowerCase() + t.slice(1);
const fechaLarga = (d) => d.toLocaleString("es-CO", { day: "numeric", month: "long", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Bogota" });

async function armarReporte() {
  const p = finca.properties, B = [], ahora = new Date();
  const sat = {};
  if (satCache.ck === claveSat()) for (const k of Object.keys(CAPAS_SAT)) if (satCache[k]?.listo) sat[k] = satCache[k].valor;
  const cl = clima?.finca === finca ? clima : null;
  const M = modelo?.resumen && modelo.d ? modelo : null;
  const base = await mapaBase().catch((e) => { console.error(e); return null; });

  B.push({ t: "portada", titulo: `Reporte de la finca «${p.nombre}»`, sub: `Generado el ${fechaLarga(ahora)} con CultivoAlerta`,
    texto: "Este reporte resume lo que muestran las pestañas Mi finca, Vigor y temperatura y Amenaza de inundación con los datos cargados en este momento. Está escrito para leerlo sin conocimientos técnicos: cada número viene con lo que significa para el cultivo." });

  // ---- Resumen ----
  const res = [];
  if (cl) {
    const fuertes = cl.alertas.filter((a) => a.nivel !== "ok");
    if (fuertes.length) fuertes.forEach((a) => res.push({ nivel: a.nivel, texto: `**${a.titulo}.** ${a.texto}` }));
    else res.push({ nivel: "ok", texto: "**Sin alertas de clima.** No se esperan heladas, calor fuerte ni falta de agua en los próximos 7 días." });
    res.push({ nivel: cl.balance30 < -40 ? "media" : "info", texto: fraseBalance(cl) });
  }
  if (sat.ndvi?.mediaFinca != null) res.push({ nivel: sat.ndvi.mediaFinca < 0.4 ? "media" : "ok", texto: `**Vigor de las plantas:** ${minus(claseDe(CAPAS_SAT.ndvi, sat.ndvi.mediaFinca))} (NDVI promedio de ${fmt(sat.ndvi.mediaFinca, 2)} en la imagen del ${fechaSat(sat.ndvi.fecha)}).` });
  if (sat.ndmi?.mediaFinca != null) res.push({ nivel: sat.ndmi.mediaFinca < -0.1 ? "media" : "ok", texto: `**Agua en las hojas:** ${minus(claseDe(CAPAS_SAT.ndmi, sat.ndmi.mediaFinca))} (NDMI promedio de ${fmt(sat.ndmi.mediaFinca, 2)}).` });
  if (M) res.push({ nivel: M.resumen.nivel, texto: `**${TITULOS_NIVEL[M.resumen.nivel]}** con el escenario «${M.esc.titulo}». ${RECO_NIVEL[M.resumen.nivel]}` });
  else res.push({ nivel: "info", texto: "**Inundación:** todavía no se ha corrido el simulador, así que este reporte no dice si la finca se inunda." });
  B.push({ t: "h2", texto: "Resumen en pocas palabras" }, { t: "resumen", items: res });

  // ---- 1. Finca ----
  const km2 = p.areaHa / 100;
  B.push({ t: "h2", texto: "1. Tu finca" },
    { t: "p", texto: `La finca **${p.nombre}** tiene un área de **${fmt(p.areaHa, p.areaHa < 10 ? 2 : 1)} hectáreas** (${fmt(km2, km2 < 1 ? 3 : 2)} km²) y un lindero de ${fmt(p.perimKm, 2)} km. ${p.lotes > 1 ? `Está formada por ${p.lotes} lotes separados.` : "Es un solo lote."} Su centro está en la latitud ${fmt(circ.centro[1], 4)} y la longitud ${fmt(circ.centro[0], 4)}${cl?.altitud != null ? `, a unos **${fmt(cl.altitud, 0)} m sobre el nivel del mar**${cl.piso ? ` (piso térmico ${cl.piso.nombre}, ${cl.piso.rango})` : ""}` : ""}.` },
    { t: "p", texto: `Para todos los análisis se usa un **círculo de ${fmt(circ.km, 2)} km de radio** alrededor de la finca, porque lo que pasa en los terrenos vecinos también la afecta: el agua que baja de las lomas cercanas llega a los bajos de la finca, y el clima de la zona es el mismo.` });
  if (base) B.push({ t: "mapa", img: await componerMapa(base), lado: [
    { color: "#f2b705", texto: "Lindero de la finca" }, { color: "#12a4c8", texto: "Círculo de análisis" },
    { texto: `Archivo: ${p.formato}` }, { texto: `Sistema de referencia: ${CRS[p.crs]?.nombre ?? p.crs}` }] });

  // ---- 2. Clima ----
  B.push({ t: "h2", texto: "2. Clima y temperatura" });
  if (cl) {
    const a = cl.actual ?? {}, hoyIdx = cl.dias.findIndex((d) => d.esHoy), hoy = cl.dias[hoyIdx] ?? {}, man = cl.dias[hoyIdx + 1] ?? hoy;
    const minProx = Math.min(hoy.tmin ?? Infinity, man.tmin ?? Infinity);
    B.push({ t: "p", texto: "Estos datos vienen de los modelos del tiempo para el centro de la finca (Open-Meteo): lo que pasó en los últimos 31 días y el pronóstico de los próximos 16. No son de una estación en la finca, así que pueden diferir un poco de lo que marque un termómetro en el lote." },
      { t: "kpis", items: [
        ["Temperatura ahora", a.temperature_2m != null ? `${fmt(a.temperature_2m)} °C` : "–", a.relative_humidity_2m != null ? `Humedad del aire ${a.relative_humidity_2m} %` : ""],
        ["Mínima próxima noche", Number.isFinite(minProx) ? `${fmt(minProx)} °C` : "–", minProx <= 0 ? "Helada" : minProx <= 3 ? "Riesgo de helada" : "Sin riesgo de helada"],
        ["Suelo en superficie", cl.sueloAhora.t0 != null ? `${fmt(cl.sueloAhora.t0)} °C` : "–", cl.sueloAhora.t6 != null ? `A 6 cm: ${fmt(cl.sueloAhora.t6)} °C` : ""],
        ["Humedad del suelo", cl.sueloAhora.hum != null ? `${fmt(cl.sueloAhora.hum * 100, 0)} %` : "–", "Agua en el suelo, de 3 a 9 cm"],
        ["Lluvia últimos 30 días", `${fmt(cl.lluvia30, 0)} mm`, cl.secos ? `${cl.secos} días seguidos sin lluvia` : "Llovió ayer u hoy"],
        ["Balance de agua 30 días", `${cl.balance30 >= 0 ? "+" : ""}${fmt(cl.balance30, 0)} mm`, "Lluvia menos lo que pierde el cultivo"],
      ] },
      { t: "p", texto: `${Number.isFinite(minProx) ? (minProx <= 0 ? `**La próxima noche puede helar** (mínima de ${fmt(minProx)} °C). ` : minProx <= 3 ? `**La próxima noche hay riesgo de helada** (mínima de ${fmt(minProx)} °C): en el suelo hace más frío que en el aire. ` : `La próxima noche no se espera helada (mínima de ${fmt(minProx)} °C). `) : ""}${fraseBalance(cl)} ${cl.secos >= 5 ? `Ya van ${cl.secos} días seguidos sin una lluvia de al menos 1 mm.` : ""}` },
      { t: "h3", texto: "Alertas de los próximos 7 días" }, { t: "alertas", items: cl.alertas });
    B.push({ t: "h3", texto: "Temperatura mínima y máxima" },
      { t: "img", src: await graficoPng(graficoTemperatura, cl.dias), proporcion: 206 / 380 },
      ...textoTemperatura(cl).map((texto) => ({ t: "p", texto })),
      { t: "nota", texto: "Cómo leerlo: cada punto es un día. La línea roja es lo más caliente del día y la azul, lo más frío de la madrugada. La línea morada punteada es la temperatura en la superficie del suelo, donde se forma primero la helada. Si la azul o la morada bajan a las rayas de 3 °C o 0 °C, hay riesgo de helada esa noche. A la derecha de la línea verde (hoy) está el pronóstico." },
      { t: "h3", texto: "Lluvia y agua que pierde el cultivo" },
      { t: "img", src: await graficoPng(graficoLluvia, cl.dias), proporcion: 150 / 380 },
      ...textoLluvia(cl).map((texto) => ({ t: "p", texto })),
      { t: "nota", texto: "Cómo leerlo: cada barra azul es la lluvia de un día (las claras son pronóstico). La línea naranja es la evapotranspiración, el agua que el suelo y las plantas pierden por el sol y el viento. Si por muchos días las barras quedan por debajo de la línea, el suelo se seca y puede hacer falta riego; si la superan seguido, sobra agua y hay que revisar drenajes. 1 mm de lluvia es 1 litro de agua por metro cuadrado." });
  } else B.push({ t: "pendiente", texto: repErrores.clima ? `No se pudo cargar el clima: ${repErrores.clima}` : "El clima se está cargando. Vuelve a abrir el reporte en un momento." });

  // ---- 3. Satélite ----
  B.push({ t: "h2", texto: "3. Lo que muestran los satélites" },
    { t: "p", texto: "Los satélites Sentinel-2 y Landsat toman fotos de la finca cada pocos días. Con sus colores se calcula qué tan verdes están las plantas, cuánta agua tienen las hojas y qué tan caliente está el suelo. Para cada mapa se buscó la imagen más reciente en la que las nubes dejaran ver la finca, por eso cada uno puede tener una fecha distinta. La lluvia del mes no es de satélite: viene de los modelos del tiempo." });
  for (const [k, capa] of Object.entries(CAPAS_SAT)) {
    const r = sat[k];
    B.push({ t: "h3", texto: capa.titulo });
    if (!r) { B.push({ t: "pendiente", texto: repErrores[k] ? `No se pudo cargar este mapa: ${repErrores[k]}` : "Este mapa se está cargando." }); continue; }
    const cuando = capa.modelo ? `Período: ${fechaSat(new Date(new Date(r.fecha) - 30 * 864e5).toISOString().slice(0, 10))} al ${fechaSat(r.fecha)}`
      : `Imagen del ${fechaSat(r.fecha)}, ${horaSat(r.fecha)} (${haceDias(r.fecha)})`;
    const lado = [{ texto: `**${cuando}**` }];
    if (!capa.modelo) lado.push({ texto: r.nubes > 0.01 ? `${fmt(r.nubes * 100, 0)} % del círculo quedó bajo nubes (sin color)` : "Sin nubes sobre el círculo" });
    lado.push({ texto: r.mediaFinca != null ? `**En tu finca: ${conU(capa, r.mediaFinca)}** · ${claseDe(capa, r.mediaFinca)}` : "La finca quedó bajo nubes en esta imagen." });
    capa.clases.forEach(([a, b, txt], i) => {
      const v0 = capa.paleta[0][0], v1 = capa.paleta.at(-1)[0];
      const medio = Math.min(v1, Math.max(v0, Number.isFinite(a) && Number.isFinite(b) ? (a + b) / 2 : Number.isFinite(a) ? (a + v1) / 2 : (v0 + b) / 2));
      lado.push({ color: `rgb(${colorDe(capa.paleta, medio).join(",")})`, texto: txt, pct: r.clasesFinca ? `${fmt(r.clasesFinca[i] * 100, 0)} %` : "" });
    });
    if (r.clasesFinca) lado.push({ texto: "El porcentaje es la parte de la finca en cada color.", chico: true });
    B.push({ t: "mapa", img: base ? await componerMapa(base, { lienzo: r.lienzo, coordenadas: r.coordenadas }) : r.url, lado, paleta: capa.paleta, unidad: capa.unidad, decimales: capa.decimales },
      { t: "p", texto: capa.texto },
      { t: "p", texto: textoSatelite(k, capa, r) },
      { t: "nota", texto: `Fuente: ${capa.fuente}. Valores en el círculo: de ${conU(capa, r.min)} a ${conU(capa, r.max)}.` });
  }

  // ---- 4. Inundación ----
  B.push({ t: "h2", texto: "4. Amenaza de inundación" });
  if (M) {
    const R = M.resumen, esc = M.esc, total = esc.total * (M.par.factor ?? 1);
    B.push({ t: "nivel", nivel: R.nivel, texto: TITULOS_NIVEL[R.nivel], sub: `${esc.titulo}: ${fmt(total, 0)} mm de lluvia` },
      { t: "p", texto: `El simulador hizo llover **${fmt(total, 0)} mm** (${minus(esc.titulo)}) sobre el relieve real del círculo, con suelo **${M.par.suelo.nombre.toLowerCase()}** que al empezar estaba al ${fmt((M.par.theta0 / M.par.suelo.thetaS) * 100, 0)} % de su capacidad de agua. Hora por hora calcula cuánta agua se mete en la tierra, cuánta corre por las pendientes y dónde se junta.` },
      { t: "kpis", items: [
        ["Finca con agua (pico)", `${fmt(R.haPico, R.haPico < 10 ? 2 : 1)} ha`, `${fmt(R.pctPico, 0)} % de la finca · más de 10 cm`],
        ["Profundidad máxima", `${fmt(R.maxProf, 2)} m`, "En el punto más bajo de la finca"],
        ["Tiempo con agua", `${R.horasAgua} h`, "Con más del 5 % de la finca inundado"],
        ["Círculo con agua (pico)", `${fmt(R.pctCirculoPico, 0)} %`, `Radio de ${fmt(circ.km, 2)} km`],
      ] },
      { t: "p", texto: R.nivel === "sin" ? "Con este escenario el agua no alcanza a juntarse sobre la finca: la tierra la absorbe o escurre hacia otros terrenos."
        : `En el peor momento, **${fmt(R.haPico, R.haPico < 10 ? 2 : 1)} ha (${fmt(R.pctPico, 0)} % de la finca)** quedaron con más de 10 cm de agua, y en el punto más hondo el agua llegó a **${fmt(R.maxProf, 2)} m**. ${R.horasAgua ? `El agua se mantuvo ${R.horasAgua} horas sobre más del 5 % de la finca.` : "El agua se fue rápido."} El mapa muestra hasta dónde llegó el agua en algún momento de la simulación: esos son los bajos que hay que vigilar.` });
    if (base) B.push({ t: "mapa", img: await componerMapa(base, { lienzo: imagenAgua(M, 0, true), coordenadas: M.d.coordenadas }), lado: [
      { texto: "**Profundidad máxima del agua**" },
      ...[["#e1f0f8", "3 a 10 cm: charcos"], ["#8cc4ec", "10 a 30 cm"], ["#408cd6", "30 a 60 cm"], ["#2458b2", "60 cm a 1 m"], ["#223484", "1 a 2 m"], ["#1a1d52", "Más de 2 m"]].map(([c, t]) => ({ color: c, texto: t })),
      { color: "#f2b705", texto: "Lindero de la finca" }] });
    B.push({ t: "p", texto: textoMapaAgua(M) });
    B.push({ t: "h3", texto: "Lluvia y agua en la finca, hora por hora" },
      { t: "img", src: await graficoPng(graficoSimulacion, M, R.pico), proporcion: 160 / 380 },
      { t: "p", texto: textoGraficoAgua(M) },
      { t: "nota", texto: "Cómo leerlo: se lee de izquierda a derecha, una columna por hora. Las barras celestes que cuelgan de arriba son la lluvia de cada hora. La zona azul que sube desde abajo son las hectáreas de la finca con más de 10 cm de agua. El agua suele seguir subiendo un rato después de que para la lluvia, porque baja de los terrenos vecinos. La línea verde marca la hora en que hubo más agua." },
      { t: "h3", texto: "Qué hacer" }, { t: "p", texto: RECO_NIVEL[R.nivel] },
      { t: "nota", texto: $("res-datos").textContent });
  } else B.push({ t: "pendiente", texto: "Todavía no has corrido el simulador. Ve a la pestaña 3, elige un escenario de lluvia (el pronóstico de 16 días o una tormenta como las de La Niña) y pulsa «Simular inundación»; luego vuelve aquí y el resultado aparecerá en el reporte." });
  if (tablaNina?.filas) {
    const f0 = tablaNina.filas[0], dia = (d) => new Date(`${d}T12:00:00`).toLocaleDateString("es-CO", { day: "numeric", month: "short", year: "numeric" });
    const mes = (m) => new Date(`${m}-15T12:00:00`).toLocaleDateString("es-CO", { month: "short", year: "numeric" });
    B.push({ t: "h3", texto: "Cuánto llovió en la finca en las temporadas La Niña" },
      { t: "p", texto: `Para saber si un escenario es realista, sirve compararlo con lo que ya pasó. En ${f0.T.nombre.replace(" (fuerte)", "")}, la más fuerte de los últimos años, cayeron unos **${fmt(f0.total, 0)} mm** en la finca y los peores 3 días seguidos sumaron **${fmt(f0.racha, 0)} mm**.${comparaNina(M, f0)}` },
      { t: "tabla", cab: ["Temporada", "Lluvia total", "Mes más lluvioso", "Peores 3 días"],
        filas: tablaNina.filas.map((f) => [`${f.T.nombre.replace("La Niña ", "")} (${f.meses} meses)`, `${fmt(f.total, 0)} mm`, `${fmt(f.mesMm, 0)} mm · ${mes(f.mes)}`, `${fmt(f.racha, 0)} mm · ${dia(f.rachaIni)}`]) },
      { t: "nota", texto: "Datos ERA5 (Open-Meteo) en el centro de la finca. ERA5 promedia la lluvia en celdas de 10 a 25 km, así que las tormentas locales pudieron ser más fuertes." });
  }

  // ---- Fuentes ----
  B.push({ t: "h2", texto: "Fuentes y advertencias" },
    { t: "p", texto: "**CultivoAlerta es una herramienta orientativa.** Sus resultados vienen de modelos y de imágenes de satélite, no de mediciones en la finca, y no son oficiales. Confirme siempre en campo y, ante una emergencia, siga las indicaciones de la UNGRD, el IDEAM, la corporación autónoma regional (CAR) de su zona y la alcaldía de su municipio." },
    { t: "nota", texto: "Clima: Open-Meteo (ERA5 y pronósticos). Imágenes: Sentinel-2 (Copernicus/ESA) y Landsat 8/9 (USGS/NASA) desde Microsoft Planetary Computer. Relieve: AWS Terrain Tiles (SRTM ~30 m). Mapa base: © OpenStreetMap, OpenFreeMap; imagen Esri World Imagery. El motor hidráulico, la grilla y los parámetros de suelo están adaptados, con permiso de la autora, del observatorio de Diamela Dego (github.com/diamedego/Mapa-de-riesgo-super-ni-o). Prototipo del trabajo final de TIG, Especialización en Análisis Espacial, Universidad Nacional de Colombia." });
  return { bloques: B, nombre: p.nombre, fecha: ahora };
}

// Compara el escenario simulado con La Niña 2010-2011 en la misma escala de tiempo (tormenta corta con la peor racha de 3 días; pronóstico de 16 días con el mes más lluvioso)
function comparaNina(M, f) {
  if (!M) return "";
  const mm = M.esc.total * (M.par.factor ?? 1);
  if (M.esc.tipo === "personalizada" && M.esc.lluvia.length <= 72) return ` La tormenta simulada (${fmt(mm, 0)} mm) es ${mm >= f.racha ? "igual o más fuerte que" : `el ${fmt((100 * mm) / f.racha, 0)} % de`} esa racha.`;
  if (M.esc.tipo === "pronostico") return ` El pronóstico de los próximos 16 días suma ${fmt(mm, 0)} mm; como referencia, el mes más lluvioso de esa temporada tuvo ${fmt(f.mesMm, 0)} mm.`;
  return "";
}
function fraseBalance(c) {
  const b = c.balance30;
  if (b < -40) return `**El suelo se está secando:** en el último mes el cultivo perdió ${fmt(-b, 0)} mm más de agua de la que llovió (llovieron ${fmt(c.lluvia30, 0)} mm).`;
  if (b > 40) return `**Sobra agua en el suelo:** en el último mes llovió ${fmt(b, 0)} mm más de lo que el cultivo alcanza a usar (llovieron ${fmt(c.lluvia30, 0)} mm). Conviene revisar zanjas y drenajes.`;
  return `**Agua del suelo pareja:** en el último mes la lluvia (${fmt(c.lluvia30, 0)} mm) y el agua que pierde el cultivo estuvieron casi iguales.`;
}
// ===================== Párrafos que explican cada gráfico y mapa con los datos cargados =====================
const diaRep = (iso) => new Date(`${iso}T12:00:00-05:00`).toLocaleDateString("es-CO", { weekday: "long", day: "numeric", month: "long", timeZone: "America/Bogota" });
const masAlto = (lista, k) => lista.reduce((a, d) => (d[k] != null && (a == null || d[k] > a[k]) ? d : a), null);
const masBajo = (lista, k) => lista.reduce((a, d) => (d[k] != null && (a == null || d[k] < a[k]) ? d : a), null);
const promedio = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const listaY = (xs) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} y ${xs.at(-1)}`);

// Gráfico de temperatura: lo que pasó en el último mes y lo que viene
function textoTemperatura(cl) {
  const pas = cl.dias.filter((d) => d.pasado), fut = cl.dias.filter((d) => !d.pasado), out = [];
  if (pas.length) {
    const cal = masAlto(pas, "tmax"), fri = masBajo(pas, "tmin"), osc = promedio(pas.map((d) => d.tmax - d.tmin));
    const riesgo = pas.filter((d) => d.tmin <= 3 || (d.sueloMin != null && d.sueloMin <= 0)).length, helo = pas.filter((d) => d.tmin <= 0).length;
    out.push(`**Lo que pasó en el último mes.** En los últimos ${pas.length} días, las tardes llegaron hasta **${fmt(cal.tmax)} °C** (el día más caliente fue el ${diaRep(cal.dia)}) y las madrugadas bajaron hasta **${fmt(fri.tmin)} °C** (el ${diaRep(fri.dia)}). Cada día, entre la madrugada y la tarde, la temperatura cambió en promedio ${fmt(osc)} grados: es la franja amarilla del gráfico${cl.piso ? `. A la altura de la finca (clima ${cl.piso.nombre}, unos ${fmt(cl.altitud, 0)} m) lo común son ${cl.piso.franja}` : ""}. `
      + (riesgo ? `Hubo **${riesgo} noche${riesgo > 1 ? "s" : ""} con riesgo de helada** (el aire en 3 °C o menos o el suelo en 0 °C)${helo ? `, y en ${helo} de ellas el aire bajó de 0 °C` : ""}.` : "Ninguna noche llegó a riesgo de helada."));
  }
  if (fut.length) {
    const fri = masBajo(fut, "tmin"), maxs = fut.map((d) => d.tmax), mins = fut.map((d) => d.tmin);
    const riesgo = fut.filter((d) => d.tmin <= 3 || (d.sueloMin != null && d.sueloMin <= 0));
    const dif = promedio(maxs) - promedio(pas.map((d) => d.tmax));
    let t = `**Lo que viene.** Para los próximos ${fut.length} días (la parte sombreada), el pronóstico muestra máximas de ${fmt(Math.min(...maxs))} a ${fmt(Math.max(...maxs))} °C y mínimas de ${fmt(Math.min(...mins))} a ${fmt(Math.max(...mins))} °C${Math.abs(dif) >= 1 ? `, tardes ${dif > 0 ? "más calientes" : "más frescas"} que las del último mes` : ""}. La noche más fría sería la del **${diaRep(fri.dia)}, con ${fmt(fri.tmin)} °C**. `;
    t += riesgo.length ? `En total, **${riesgo.length} noche${riesgo.length > 1 ? "s" : ""}** del pronóstico tocan la zona de riesgo de helada: esas noches conviene regar al atardecer y cubrir lo más delicado.` : "Ninguna noche del pronóstico llega a la zona de helada.";
    const suelo = masBajo(fut, "sueloMin");
    if (suelo && suelo.sueloMin < suelo.tmin - 0.5) t += ` La línea morada muestra que el suelo se enfría más que el aire: el ${diaRep(suelo.dia)} baja a ${fmt(suelo.sueloMin)} °C, ${fmt(suelo.tmin - suelo.sueloMin)} grados por debajo del aire. Por eso la helada quema primero las hojas que están pegadas al suelo.`;
    out.push(t);
  }
  return out;
}

// Gráfico de lluvia y evapotranspiración
function textoLluvia(cl) {
  const pas = cl.dias.filter((d) => d.pasado).slice(-30), fut = cl.dias.filter((d) => !d.pasado), out = [];
  if (pas.length) {
    const conLluvia = pas.filter((d) => d.lluvia >= 1).length, top = masAlto(pas, "lluvia"), et = cl.et030;
    let racha = 0, r = 0;
    for (const d of pas) { r = d.lluvia < 1 ? r + 1 : 0; racha = Math.max(racha, r); }
    let t = `**El último mes.** En los últimos 30 días llovió en **${conLluvia} día${conLluvia === 1 ? "" : "s"}** (1 mm o más) y en total cayeron **${fmt(cl.lluvia30, 0)} mm**, o sea ${fmt(cl.lluvia30, 0)} litros por metro cuadrado.${top?.lluvia >= 1 ? ` El aguacero más fuerte fue el ${diaRep(top.dia)}, con ${fmt(top.lluvia, 0)} mm.` : ""} En ese mismo tiempo, el sol y el viento sacaron del suelo y de las plantas unos **${fmt(et, 0)} mm** (la línea naranja, unos ${fmt(et / pas.length)} mm por día). `;
    t += cl.lluvia30 < et * 0.8 ? "Como llovió menos de lo que se perdió, el suelo terminó el mes más seco de lo que empezó." : cl.lluvia30 > et * 1.2 ? "Como llovió más de lo que se perdió, el suelo terminó el mes húmedo y con agua de sobra." : "La lluvia alcanzó, más o menos, para reponer lo que se perdió.";
    if (racha >= 5) t += ` La racha más larga sin lluvia fue de ${racha} días seguidos.`;
    out.push(t);
  }
  if (fut.length) {
    const total = fut.reduce((a, d) => a + d.lluvia, 0), etF = fut.reduce((a, d) => a + d.et0, 0), dias = fut.filter((d) => d.lluvia >= 1).length, top = masAlto(fut, "lluvia");
    let t = `**Lo que viene.** Para los próximos ${fut.length} días (barras claras) se pronostican **${fmt(total, 0)} mm** repartidos en ${dias} día${dias === 1 ? "" : "s"} con lluvia${top?.lluvia >= 5 ? `; el día más lluvioso sería el ${diaRep(top.dia)}, con ${fmt(top.lluvia, 0)} mm` : ""}. `;
    t += total > etF * 1.2 ? `Es más agua de la que el cultivo alcanza a usar en ese tiempo (unos ${fmt(etF, 0)} mm): vigile drenajes y encharcamientos.`
      : total < etF * 0.5 ? `Es poca agua frente a lo que pierde el cultivo en ese tiempo (unos ${fmt(etF, 0)} mm): si no llueve más de lo pronosticado, puede hacer falta riego.`
      : `Es parecido a lo que el cultivo pierde en ese tiempo (unos ${fmt(etF, 0)} mm), así que el suelo no debería secarse ni encharcarse mucho.`;
    out.push(t);
  }
  return out;
}

// Mapas satelitales: valor de la finca, cómo se reparte, comparación con el entorno y qué hacer
const SAT_TEXTOS = {
  ndvi: { dif: 0.05, rango: 0.3, mas: "sus plantas están más verdes y tupidas que las de los terrenos vecinos", menos: "sus plantas están menos verdes que las de los vecinos: puede ser un lote recién cosechado o sembrado, o con algún problema",
    consejo: (v) => (v < 0.4 ? "Conviene recorrer los lotes más claros para ver si es cosecha reciente, plaga o falta de agua o abono." : v >= 0.6 ? "En general, el cultivo se ve en buen estado." : "Es un vigor intermedio, normal en cultivos jóvenes o pastos; vale la pena ver si sube o baja en las próximas imágenes.") },
  ndmi: { dif: 0.05, rango: 0.25, mas: "sus plantas tienen más agua en las hojas que las del entorno", menos: "sus plantas tienen menos agua en las hojas que las del entorno",
    consejo: (v) => (v < -0.1 ? "Las plantas muestran sed: revise el riego, sobre todo en las zonas café." : v > 0.3 ? "Hay mucha humedad: si además vienen lluvias, revise que no se encharque." : "Las plantas tienen agua suficiente por ahora.") },
  temperatura: { dif: 1, rango: 5, mas: "su superficie está más caliente que el entorno (más suelo desnudo, techos o invernaderos, o menos agua)", menos: "su superficie está más fresca que el entorno, señal de más cobertura vegetal o más humedad",
    consejo: (v) => (v >= 25 ? "Las partes calientes pierden agua más rápido: allí conviene regar temprano en la mañana y no dejar el suelo desnudo." : "No es una temperatura de superficie alta: el suelo no está perdiendo agua por calor.") },
  lluvia: { dif: 5, rango: 15, mas: "", menos: "", consejo: () => "" },
};
function textoSatelite(k, capa, r) {
  const T = SAT_TEXTOS[k], u = (v) => conU(capa, v);
  if (r.mediaFinca == null) return `**Qué muestra esta imagen.** Las nubes taparon la finca en esta imagen, así que no se puede decir cómo está. En el resto del círculo los valores van de ${u(r.min)} a ${u(r.max)}.`;
  let t = `**Qué muestra este mapa.** En promedio, tu finca marca **${u(r.mediaFinca)}**, que corresponde a «${minus(claseDe(capa, r.mediaFinca))}». `;
  if (r.clasesFinca) {
    const partes = capa.clases.map(([, , txt], i) => [r.clasesFinca[i], txt]).filter(([p]) => p >= 0.01).sort((a, b) => b[0] - a[0]);
    t += partes.length === 1 ? "Toda la finca cae en ese mismo color. " : `Por colores, la finca se reparte así: ${listaY(partes.map(([p, txt]) => `${fmt(p * 100, 0)} % en «${minus(txt)}»`))}. `;
  }
  if (k === "lluvia") {
    t += `En el círculo, la lluvia del mes fue de ${u(r.min)} a ${u(r.max)}: casi igual en toda la zona, porque los modelos del tiempo trabajan con celdas de varios kilómetros. Sirve para saber que fue un mes ${r.mediaFinca < 50 ? "seco" : r.mediaFinca < 100 ? "con lluvia moderada" : r.mediaFinca < 200 ? "lluvioso" : "muy lluvioso, con el suelo probablemente saturado"}.`;
    return t;
  }
  if (r.mediaCirculo != null) {
    const d = r.mediaFinca - r.mediaCirculo;
    t += Math.abs(d) < T.dif ? `Está parecida a su entorno (el círculo promedia ${u(r.mediaCirculo)}). ` : `Comparada con el entorno (el círculo promedia ${u(r.mediaCirculo)}), ${d > 0 ? T.mas : T.menos}. `;
  }
  if (r.minF != null) t += r.maxF - r.minF > T.rango ? `Dentro de la finca los valores van de ${u(r.minF)} a ${u(r.maxF)}: no todos los lotes están iguales, y en el mapa se ven las zonas que se salen del resto. ` : `Dentro de la finca los valores son bastante parejos (de ${u(r.minF)} a ${u(r.maxF)}). `;
  t += T.consejo(r.mediaFinca);
  if (r.nubes > 0.1) t += ` Ojo: ${fmt(r.nubes * 100, 0)} % del círculo estaba bajo nubes en esta imagen (zonas sin color).`;
  if ((Date.now() - new Date(r.fecha)) / 864e5 > 30) t += " La imagen tiene más de un mes porque las nubes no dejaron ver la finca antes, así que la situación puede haber cambiado.";
  return t;
}

// Mapa de profundidad máxima: cuánta finca se cubre, con qué profundidad y hacia dónde se junta el agua
function textoMapaAgua(M) {
  const d = M.d, ha = (n) => (n * d.dx * d.dx) / 1e4, cortes = [0.03, 0.1, 0.3, 0.6], cuenta = [0, 0, 0, 0];
  let fuera = 0, sx = 0, sy = 0, n10 = 0, tx = 0, ty = 0, nF = 0;
  for (let c = 0; c < d.N; c++) {
    if (d.enFinca[c]) { tx += c % d.nx; ty += Math.floor(c / d.nx); nF++; }
    if (d.tipo2[c] !== 1) continue;
    const p = M.hMax[c] - d.cauce[c];
    if (p < cortes[0]) continue;
    if (d.enFinca[c]) {
      cuenta[cortes.filter((x) => p >= x).length - 1]++;
      if (p >= 0.1) { sx += c % d.nx; sy += Math.floor(c / d.nx); n10++; }
    } else if (d.dentro[c] && p >= 0.1) fuera++;
  }
  const total = cuenta.reduce((a, b) => a + b, 0), f2 = (v) => fmt(v, v < 10 ? 2 : 1);
  const vecinos = fuera ? ` Fuera de la finca, dentro del círculo, se inundaron otras ${f2(ha(fuera))} ha con más de 10 cm: ${d.resumen.hayRio ? "son los bajos y las orillas del río" : "son los bajos de los terrenos vecinos"}, por donde también corre el agua.` : "";
  if (!total) return `**Qué muestra el mapa.** El mapa pinta lo más alto que llegó el agua en algún momento de la simulación. Dentro de tu finca no aparece agua: en ningún momento se juntaron más de 3 cm, porque la tierra alcanzó a absorber la lluvia o el agua siguió de largo hacia terrenos más bajos.${vecinos}`;
  const nombres = ["solo con charcos (3 a 10 cm)", "con 10 a 30 cm", "con 30 a 60 cm", "con más de 60 cm"];
  const partes = cuenta.map((n, i) => [n, nombres[i]]).filter(([n]) => n).map(([n, txt]) => `${f2(ha(n))} ha ${txt}`);
  let t = `**Qué muestra el mapa.** El mapa pinta lo más alto que llegó el agua en algún momento de la simulación; entre más oscuro el azul, más honda. Dentro de tu finca el agua llegó a cubrir unas **${f2(ha(total))} ha** (${fmt((100 * total) / Math.max(1, d.nFinca), 0)} % de la finca): ${listaY(partes)}. `;
  if (n10 && nF) {   // ¿hacia qué lado de la finca se junta el agua de más de 10 cm?
    const ex = sx / n10 - tx / nF, ey = ty / nF - sy / n10, lejos = Math.hypot(ex, ey) > Math.max(1.5, Math.sqrt(nF) * 0.15);
    const rumbos = ["este", "noreste", "norte", "noroeste", "oeste", "suroeste", "sur", "sureste"];
    t += lejos ? `El agua se junta sobre todo hacia el **${rumbos[Math.round(((Math.atan2(ey, ex) * 180) / Math.PI + 360) / 45) % 8]}** de la finca, que es su parte más baja. ` : "El agua se reparte en bajos de distintas partes de la finca. ";
  }
  t += `Las zonas de azul más oscuro son las primeras que conviene drenar y donde no se deben dejar animales, maquinaria ni insumos cuando se anuncian lluvias fuertes.${vecinos}`;
  return t;
}

// Gráfico hora por hora: cuándo llovió, cuándo subió el agua y cuánto tardó en irse
function textoGraficoAgua(M) {
  const ll = Array.from(M.lluvia.slice(0, M.stats.length)), st = M.stats, R = M.resumen;
  const hora = (k) => (M.inicio ? `el ${new Date(M.inicio + k * 3600e3).toLocaleString("es-CO", { weekday: "long", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "America/Bogota" })}` : `la hora ${k}`);
  const cuando = (k) => (M.inicio ? hora(k) : `en ${hora(k)}`);
  const conLluvia = ll.map((v, k) => (v > 0.05 ? k : -1)).filter((k) => k >= 0);
  if (!conLluvia.length) return "**Qué muestra el gráfico.** En este escenario casi no llueve, así que no se forma agua sobre la finca.";
  const kMax = ll.indexOf(Math.max(...ll)), total = ll.reduce((a, b) => a + b, 0);
  let t = `**Qué muestra el gráfico.** Llueve ${M.esc.tipo === "pronostico" ? `en ${conLluvia.length} de las ${ll.length} horas del pronóstico, entre ${hora(conLluvia[0])} y ${hora(conLluvia.at(-1))}` : `desde ${hora(conLluvia[0])} hasta ${hora(conLluvia.at(-1))}`}, con ${fmt(total, 0)} mm en total; la hora más fuerte es ${hora(kMax)}, con ${fmt(ll[kMax])} mm (la barra celeste más larga). `;
  if (R.haPico < 0.01) return t + "La zona azul de abajo casi no aparece: en ninguna hora hubo más de 10 cm de agua sobre la finca, porque la tierra alcanzó a absorber la lluvia o el agua escurrió hacia otros terrenos.";
  // aguacero que alimentó el pico: la hora más lluviosa antes del pico
  const kLl = ll.slice(0, R.pico + 1).reduce((a, v, k) => (v > ll[a] ? k : a), 0), atraso = R.pico - kLl;
  t += `El agua en la finca llega a su punto más alto ${cuando(R.pico)}, con **${fmt(R.haPico, R.haPico < 10 ? 2 : 1)} ha bajo más de 10 cm de agua**${atraso > 0 ? `, ${atraso} hora${atraso > 1 ? "s" : ""} después del aguacero más fuerte que la antecede: es lo que tarda el agua en bajar de los terrenos vecinos y juntarse en los bajos` : ", casi al mismo tiempo que el aguacero más fuerte"}. `;
  const k10 = st.findIndex((s, k) => k > R.pico && s.haFinca <= R.haPico * 0.1);
  t += k10 > 0 ? `Después, el agua tarda unas **${k10 - R.pico} horas** en bajar a menos de la décima parte, a medida que se infiltra y escurre.` : `Al final de la simulación todavía quedan ${fmt(st.at(-1).haFinca, 2)} ha con agua: esos bajos drenan despacio y pueden quedar encharcados varios días.`;
  return t;
}

// ===================== Imágenes =====================
// Gráfico SVG de la app convertido en PNG (sirve igual en la página y en el PDF)
async function graficoPng(fn, ...args) {
  const cont = document.createElement("div");
  fn(cont, ...args);
  const s = cont.querySelector("svg"), [, , W, H] = s.getAttribute("viewBox").split(" ").map(Number);
  s.setAttribute("xmlns", NS); s.setAttribute("width", W); s.setAttribute("height", H);
  const st = document.createElementNS(NS, "style");
  st.textContent = "text{font-family:Helvetica,Arial,sans-serif;font-size:10px}text:not([fill]){fill:#4d5a52}";
  s.prepend(st);
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(s))}`;
  await img.decode();
  const k = 3, cv = Object.assign(document.createElement("canvas"), { width: W * k, height: H * k }), c = cv.getContext("2d");
  c.fillStyle = "#fff"; c.fillRect(0, 0, cv.width, cv.height); c.drawImage(img, 0, 0, cv.width, cv.height);
  return cv.toDataURL("image/png");
}

// Imagen satelital de Esri del círculo, descargada una vez por finca
let baseCache = null;
async function mapaBase() {
  const clave = `${circ.centro.join()}|${circ.km}`;
  if (baseCache?.clave === clave) return baseCache.promesa;
  const caja = cajaCirculo(circ.centro, circ.km * 1.08), L = 900;
  let z = Math.floor(Math.log2(L / 256 / (xDeLon(caja[2], 0) - xDeLon(caja[0], 0))));
  z = Math.max(3, Math.min(18, z));
  const promesa = (async () => {
    const X0 = xDeLon(caja[0], z), X1 = xDeLon(caja[2], z), Y0 = yDeLat(caja[3], z), Y1 = yDeLat(caja[1], z);
    const W = L, H = Math.round((L * (Y1 - Y0)) / (X1 - X0)), esc = W / (X1 - X0);
    const cv = Object.assign(document.createElement("canvas"), { width: W, height: H }), c = cv.getContext("2d");
    c.fillStyle = "#dfe5df"; c.fillRect(0, 0, W, H);
    const tareas = [];
    for (let tx = Math.floor(X0); tx <= Math.floor(X1); tx++) for (let ty = Math.floor(Y0); ty <= Math.floor(Y1); ty++) tareas.push((async () => {
      try {
        const r = await fetch(ESRI.replace("{z}", z).replace("{x}", tx).replace("{y}", ty));
        if (!r.ok) return;
        c.drawImage(await createImageBitmap(await r.blob()), (tx - X0) * esc, (ty - Y0) * esc, esc + 0.5, esc + 0.5);
      } catch {}
    })());
    await Promise.all(tareas);
    const aPx = ([lon, lat]) => [(xDeLon(lon, z) - X0) * esc, (yDeLat(lat, z) - Y0) * esc];
    return { cv, W, H, aPx, z };
  })();
  baseCache = { clave, promesa };
  promesa.catch(() => { if (baseCache?.promesa === promesa) baseCache = null; });
  return promesa;
}

// Mapa del reporte: imagen satelital + capa (si hay) + lindero + círculo + norte + escala
async function componerMapa(base, capa = null) {
  const { W, H, aPx } = base, cv = Object.assign(document.createElement("canvas"), { width: W, height: H }), c = cv.getContext("2d");
  c.drawImage(base.cv, 0, 0);
  if (capa?.lienzo) {
    const [x0, y0] = aPx(capa.coordenadas[0]), [x1, y1] = aPx(capa.coordenadas[2]);   // esquinas noroeste y sureste
    c.globalAlpha = 0.95; c.imageSmoothingEnabled = true; c.drawImage(capa.lienzo, x0, y0, x1 - x0, y1 - y0); c.globalAlpha = 1;
  }
  // Círculo de análisis
  const anillo = circuloGeo(circ.centro, circ.km).coordinates[0].map(aPx);
  c.beginPath(); anillo.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
  c.setLineDash([12, 8]); c.lineWidth = 3.2; c.strokeStyle = "#12a4c8"; c.stroke(); c.setLineDash([]);
  // Lindero
  const pols = finca.geometry.type === "Polygon" ? [finca.geometry.coordinates] : finca.geometry.coordinates;
  c.beginPath();
  for (const pol of pols) for (const ani of pol) ani.map(aPx).forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
  if (!capa) { c.fillStyle = "rgba(242,183,5,0.14)"; c.fill("evenodd"); }
  c.lineJoin = "round"; c.lineWidth = 7; c.strokeStyle = "rgba(43,33,0,0.8)"; c.stroke(); c.lineWidth = 3.6; c.strokeStyle = "#f2b705"; c.stroke();
  // Norte
  c.fillStyle = "rgba(255,255,255,0.92)"; c.beginPath(); c.roundRect(W - 82, 14, 64, 86, 12); c.fill();
  c.fillStyle = "#1d2420"; c.beginPath(); c.moveTo(W - 50, 24); c.lineTo(W - 68, 70); c.lineTo(W - 50, 58); c.lineTo(W - 32, 70); c.closePath(); c.fill();
  c.font = "bold 24px Helvetica, Arial, sans-serif"; c.textAlign = "center"; c.fillText("N", W - 50, 94);
  // Escala
  const mPx = (2 * circ.km * 1.08 * 1000) / W, objetivo = (W * 0.25) * mPx;
  const paso = [50, 100, 200, 250, 500, 1000, 2000, 2500, 5000].reduce((a, b) => (Math.abs(b - objetivo) < Math.abs(a - objetivo) ? b : a));
  const largo = paso / mPx, x0 = 30, y0 = H - 32;
  c.fillStyle = "rgba(255,255,255,0.92)"; c.beginPath(); c.roundRect(x0 - 14, y0 - 44, largo + 28, 66, 10); c.fill();
  c.fillStyle = "#1d2420"; c.fillRect(x0, y0, largo, 10); c.fillStyle = "#fff"; c.fillRect(x0 + largo / 2, y0 + 2, largo / 2 - 2, 6);
  c.fillStyle = "#1d2420"; c.font = "bold 24px Helvetica, Arial, sans-serif"; c.textAlign = "left";
  c.fillText(paso >= 1000 ? `${fmt(paso / 1000, paso % 1000 ? 1 : 0)} km` : `${paso} m`, x0, y0 - 12);
  return cv.toDataURL("image/jpeg", 0.88);
}

// ===================== Reporte en la página (HTML) =====================
const escHtml = (t) => String(t).replace(/[&<>"]/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[m]);
const rico = (t) => escHtml(t).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
function bloquesHtml(B) {
  return B.map((b) => {
    switch (b.t) {
      case "portada": return `<header class="rep-portada"><span>CultivoAlerta · Reporte</span><h1>${escHtml(b.titulo)}</h1><small>${escHtml(b.sub)}</small><p>${rico(b.texto)}</p></header>`;
      case "h2": return `<h2>${escHtml(b.texto)}</h2>`;
      case "h3": return `<h4>${escHtml(b.texto)}</h4>`;
      case "p": return `<p>${rico(b.texto)}</p>`;
      case "nota": return `<p class="rep-nota">${rico(b.texto)}</p>`;
      case "pendiente": return `<p class="rep-pendiente">${rico(b.texto)}</p>`;
      case "resumen": return `<ul class="rep-resumen">${b.items.map((x) => `<li style="--c:${COLOR_NIVEL[x.nivel]}">${rico(x.texto)}</li>`).join("")}</ul>`;
      case "alertas": return `<ul class="alertas">${b.items.map((x) => `<li class="${x.nivel}"><b>${escHtml(x.titulo)}</b>${escHtml(x.texto)}</li>`).join("")}</ul>`;
      case "kpis": return `<div class="rep-kpis">${b.items.map(([t, v, s]) => `<div class="kpi"><span>${escHtml(t)}</span><b>${escHtml(v)}</b><small>${escHtml(s)}</small></div>`).join("")}</div>`;
      case "nivel": return `<div class="nivel ${b.nivel}">${escHtml(b.texto)}<small>${escHtml(b.sub)}</small></div>`;
      case "img": return `<img class="rep-graf" src="${b.src}" alt="">`;
      case "tabla": return `<table class="rep-tabla"><thead><tr>${b.cab.map((x) => `<th>${escHtml(x)}</th>`).join("")}</tr></thead><tbody>${b.filas.map((f) => `<tr>${f.map((x) => `<td>${escHtml(x)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
      case "mapa": {
        const barra = b.paleta ? `<div class="barra-color" style="background:linear-gradient(to right,${b.paleta.map(([, c]) => c).join(",")})"></div><div class="escala-txt"><span>${fmt(b.paleta[0][0], b.decimales)}</span><span>${fmt(b.paleta.at(-1)[0], b.decimales)}${b.unidad ? " " + b.unidad : ""}</span></div>` : "";
        return `<figure class="rep-mapa"><img src="${b.img}" alt=""><figcaption>${barra}<ul>${b.lado.map((x) => `<li class="${x.chico ? "chico" : ""}">${x.color ? `<i style="background:${x.color}"></i>` : ""}<span>${rico(x.texto)}</span>${x.pct ? `<em>${x.pct}</em>` : ""}</li>`).join("")}</ul>${b.pie ? `<p class="rep-nota">${escHtml(b.pie)}</p>` : ""}</figcaption></figure>`;
      }
      default: return "";
    }
  }).join("");
}

// ===================== PDF (jsPDF) =====================
// Las fuentes estándar del PDF (Helvetica) solo traen los caracteres de Windows-1252: se cambian los demás
const SUSTITUTOS = { "≈": "~", "→": "->", "←": "<-", "‑": "-", "−": "-", "✓": "", "❚": "|", "▶": ">", " ": " ", " ": " ", " ": " " };
const pdfTxt = (t) => String(t).replace(/[^\x00-\xff€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]/g, (ch) => SUSTITUTOS[ch] ?? "");
const hexRgbPdf = (c) => (c.startsWith("rgb") ? c.match(/\d+/g).slice(0, 3).map(Number) : hexRgb(c));

async function descargarPdf() {
  if (!window.jspdf) { avanceReporte("No se pudo cargar la librería del PDF (revisa la conexión a internet)."); return; }
  const btn = $("btn-pdf");
  btn.disabled = true; btn.textContent = "Armando el PDF…";
  try {
    reporte = await armarReporte();   // con los datos de este instante
    const doc = pdfReporte(reporte);
    const dia = reporte.fecha.toLocaleDateString("en-CA", { timeZone: "America/Bogota" });
    doc.save(`Reporte_CultivoAlerta_${reporte.nombre.replace(/[^\wáéíóúñÁÉÍÓÚÑ-]+/g, "_")}_${dia}.pdf`);
  } catch (e) { console.error(e); avanceReporte(`No se pudo armar el PDF: ${e.message}`); }
  btn.disabled = false; btn.textContent = "Descargar el reporte en PDF";
}

function pdfReporte(R) {
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
  const PW = 210, PH = 297, MX = 16, MT = 20, MB = 18, W = PW - 2 * MX, TINTA = [29, 36, 32], GRIS = [77, 90, 82], VERDE = [31, 81, 48];
  let y = MT;
  const nueva = () => { doc.addPage(); y = MT; };
  const cabe = (h) => { if (y + h > PH - MB) nueva(); };
  const color = (c) => doc.setTextColor(...c);

  // Texto con **negritas**, partido en líneas del ancho dado. Devuelve la altura; con dibujar=false solo mide.
  function texto(t, { x = MX, ancho = W, size = 10, c = TINTA, estilo = "normal", inter = 1.4, dibujar = true, partir = true } = {}) {
    doc.setFontSize(size);
    // Palabras: grupos de trozos sin espacio entre ellos (una palabra puede cambiar de negrita a normal, como «**35 mm**.»)
    const palabras = [];
    let pegar = false;
    // Espacio duro antes de % y °C para que el número no quede en una línea y la unidad en otra
    pdfTxt(t).replace(/ (%|°C)/g, "\u00a0$1").split("**").forEach((parte, i) => parte.split(/([ \n\t]+)/).forEach((w) => {
      if (!w) return;
      if (/^[ \n\t]+$/.test(w)) { palabras.push([{ w: " ", b: false }]); pegar = false; return; }
      doc.setFont("helvetica", i % 2 ? "bold" : estilo);
      const f = { w, b: i % 2 === 1, fw: doc.getTextWidth(w) };
      if (pegar) palabras.at(-1).push(f); else palabras.push([f]);
      pegar = true;
    }));
    const lineas = [[]]; let ancL = 0;
    doc.setFont("helvetica", estilo);
    const anchoEsp = doc.getTextWidth(" ");
    for (const pal of palabras) {
      if (pal[0].w === " ") { if (lineas.at(-1).length) { lineas.at(-1).push({ w: " ", b: false, fw: anchoEsp }); ancL += anchoEsp; } continue; }
      const pw = pal.reduce((a, f) => a + f.fw, 0);
      if (ancL + pw > ancho && lineas.at(-1).length) { while (lineas.at(-1).at(-1)?.w === " ") lineas.at(-1).pop(); lineas.push([]); ancL = 0; }
      lineas.at(-1).push(...pal); ancL += pw;
    }
    const alto = (size * 0.3528) * inter, total = lineas.length * alto;
    if (!dibujar) return total;
    for (const l of lineas) {
      if (partir) cabe(alto);
      let xx = x;
      color(c);
      for (const f of l) { doc.setFont("helvetica", f.b ? "bold" : estilo); doc.text(f.w, xx, y + size * 0.3528 * 0.85); xx += f.fw; }
      y += alto;
    }
    return total;
  }

  // Alto aproximado del bloque que sigue a un título, para no dejar el título solo al pie de la página
  const altoSiguiente = (b) => !b ? 0 : b.t === "img" ? W * b.proporcion : b.t === "mapa" ? 90 : b.t === "kpis" ? 22 : b.t === "nivel" ? 15 : b.t === "resumen" ? 40 : 14;
  R.bloques.forEach((b, i) => {
    if (b.t === "h2" || b.t === "h3") b.siguiente = altoSiguiente(R.bloques[i + 1]);
  });
  for (const b of R.bloques) {
    switch (b.t) {
      case "portada": {
        doc.setFillColor(...VERDE); doc.rect(0, 0, PW, 46, "F");
        doc.setFillColor(143, 209, 106); doc.rect(0, 46, PW, 1.6, "F");
        y = 12; texto("CULTIVOALERTA · REPORTE DE LA FINCA", { size: 9, c: [190, 225, 175], estilo: "bold" });
        y += 1; texto(b.titulo, { size: 19, c: [255, 255, 255], estilo: "bold", inter: 1.2 });
        y += 1; texto(b.sub, { size: 10, c: [220, 235, 222] });
        y = 56; texto(b.texto, { size: 10.5, c: GRIS });
        y += 3; break;
      }
      case "h2": {
        cabe(18 + b.siguiente); y += 5;
        texto(b.texto, { size: 14, c: VERDE, estilo: "bold" });
        doc.setDrawColor(143, 209, 106); doc.setLineWidth(0.6); doc.line(MX, y, MX + 28, y); y += 4; break;
      }
      case "h3": cabe(9 + b.siguiente); y += 2.5; texto(b.texto.toUpperCase(), { size: 9, c: GRIS, estilo: "bold" }); y += 1.5; break;
      case "p": case "nota": {   // los párrafos cortos no se parten entre dos páginas
        const op = b.t === "p" ? { size: 10.5 } : { size: 8.5, c: GRIS };
        const h = texto(b.texto, { ...op, dibujar: false });
        if (h < 40) cabe(h);
        texto(b.texto, op); y += 2.5; break;
      }
      case "pendiente": {
        const h = texto(b.texto, { size: 9.5, ancho: W - 8, dibujar: false }) + 6;
        cabe(h); doc.setFillColor(255, 244, 224); doc.setDrawColor(243, 207, 142); doc.roundedRect(MX, y, W, h, 2, 2, "FD");
        y += 3; texto(b.texto, { x: MX + 4, ancho: W - 8, size: 9.5, c: [122, 75, 0], partir: false }); y += 5; break;
      }
      case "resumen": {
        const alturas = b.items.map((it) => texto(it.texto, { size: 10, ancho: W - 12, dibujar: false }));
        const h = alturas.reduce((a, v) => a + v + 2.5, 0) + 5;
        if (h < PH - MT - MB) cabe(h);
        doc.setFillColor(246, 248, 246); doc.roundedRect(MX, y, W, h, 2.5, 2.5, "F");
        y += 3.5;
        b.items.forEach((it, i) => {
          doc.setFillColor(...hexRgbPdf(COLOR_NIVEL[it.nivel])); doc.circle(MX + 5, y + 1.9, 1.5, "F");
          texto(it.texto, { x: MX + 9, ancho: W - 12, size: 10 }); y += 2.5;
        });
        y += 3; break;
      }
      case "alertas": {
        for (const a of b.items) {
          const t = `**${a.titulo}.** ${a.texto}`, h = texto(t, { size: 9.5, ancho: W - 8, dibujar: false }) + 4;
          cabe(h);
          const fondo = { alta: [253, 240, 238], media: [255, 246, 230] }[a.nivel] ?? [246, 248, 246];
          doc.setFillColor(...fondo); doc.rect(MX, y, W, h, "F");
          doc.setFillColor(...hexRgbPdf(COLOR_NIVEL[a.nivel] ?? "#2f7a47")); doc.rect(MX, y, 1.4, h, "F");
          y += 2; texto(t, { x: MX + 5, ancho: W - 8, size: 9.5, partir: false }); y += 3.5;
        }
        y += 1.5; break;
      }
      case "kpis": {
        const col = 3, gap = 3, cw = (W - gap * (col - 1)) / col, ch = 19;
        b.items.forEach(([t, v, s], i) => {
          if (i % col === 0) { if (i) y += ch + gap; cabe(ch); }
          const x = MX + (i % col) * (cw + gap), y0 = y;
          doc.setFillColor(246, 248, 246); doc.roundedRect(x, y0, cw, ch, 2, 2, "F");
          y = y0 + 2.5; texto(t.toUpperCase(), { x: x + 3, ancho: cw - 6, size: 7, c: GRIS, estilo: "bold", partir: false });
          y = y0 + 6.5; texto(v, { x: x + 3, ancho: cw - 6, size: 13, estilo: "bold", partir: false });
          y = y0 + 13; texto(s, { x: x + 3, ancho: cw - 6, size: 7.5, c: GRIS, partir: false, inter: 1.2 });
          y = y0;
        });
        y += ch + 5; break;
      }
      case "nivel": {
        const h = 15; cabe(h);
        doc.setFillColor(...hexRgbPdf(COLOR_NIVEL[b.nivel])); doc.roundedRect(MX, y, W, h, 2.5, 2.5, "F");
        const y0 = y; y += 2.6; texto(b.texto, { x: MX + 5, size: 12, c: [255, 255, 255], estilo: "bold", partir: false });
        texto(b.sub, { x: MX + 5, size: 9, c: [255, 255, 255], partir: false }); y = y0 + h + 4; break;
      }
      case "img": {
        const h = W * b.proporcion; cabe(h);
        doc.addImage(b.src, "PNG", MX, y, W, h, undefined, "FAST"); y += h + 2; break;
      }
      case "tabla": {
        const cw = [W * 0.31, W * 0.19, W * 0.25, W * 0.25], fila = (celdas, negrita, fondo) => {
          const h = Math.max(...celdas.map((t, i) => texto(t, { ancho: cw[i] - 3, size: 8.5, dibujar: false }))) + 3;
          cabe(h);
          if (fondo) { doc.setFillColor(...fondo); doc.rect(MX, y, W, h, "F"); }
          const y0 = y; let x = MX;
          celdas.forEach((t, i) => { y = y0 + 1.5; texto(negrita ? `**${t}**` : t, { x: x + 1.5, ancho: cw[i] - 3, size: 8.5, c: negrita ? GRIS : TINTA, partir: false }); x += cw[i]; });
          y = y0 + h; doc.setDrawColor(221, 228, 223); doc.setLineWidth(0.2); doc.line(MX, y, MX + W, y);
        };
        fila(b.cab, true, [246, 248, 246]);
        b.filas.forEach((f) => fila(f, false));
        y += 3; break;
      }
      case "mapa": {
        const lado = 88, xL = MX + lado + 6, aL = W - lado - 6;
        const props = doc.getImageProperties(b.img), alto = (lado * props.height) / props.width;
        const mide = () => {
          let h = b.paleta ? 10 : 0;
          for (const it of b.lado) h += texto(it.texto, { ancho: aL - (it.color ? 6 : 0) - (it.pct ? 11 : 0), size: it.chico ? 7.5 : 8.8, dibujar: false }) + 1.2;
          return h + (b.pie ? texto(b.pie, { ancho: aL, size: 8, dibujar: false }) + 2 : 0);
        };
        cabe(Math.max(alto, mide()) + 2);
        const y0 = y;
        doc.addImage(b.img, "JPEG", MX, y0, lado, alto, undefined, "FAST");
        doc.setDrawColor(221, 228, 223); doc.setLineWidth(0.3); doc.rect(MX, y0, lado, alto);
        if (b.paleta) {   // barra de colores con los extremos de la escala
          const n = 40, v0 = b.paleta[0][0], v1 = b.paleta.at(-1)[0];
          for (let i = 0; i < n; i++) { doc.setFillColor(...colorDe(b.paleta, v0 + ((i + 0.5) / n) * (v1 - v0))); doc.rect(xL + (i * aL) / n, y, aL / n + 0.1, 3, "F"); }
          doc.setFontSize(7); color(GRIS); doc.setFont("helvetica", "normal");
          doc.text(pdfTxt(fmt(v0, b.decimales)), xL, y + 6.3);
          doc.text(pdfTxt(`${fmt(v1, b.decimales)}${b.unidad ? " " + b.unidad : ""}`), xL + aL, y + 6.3, { align: "right" });
          y += 10;
        }
        for (const it of b.lado) {
          const yi = y, size = it.chico ? 7.5 : 8.8, off = it.color ? 6 : 0;
          if (it.color) { doc.setFillColor(...hexRgbPdf(it.color)); doc.setDrawColor(180, 180, 180); doc.setLineWidth(0.1); doc.rect(xL, yi + 0.5, 3.6, 3.2, "FD"); }
          texto(it.texto, { x: xL + off, ancho: aL - off - (it.pct ? 11 : 0), size, c: it.chico ? GRIS : TINTA, partir: false });
          if (it.pct) { doc.setFontSize(size); doc.setFont("helvetica", "bold"); color(GRIS); doc.text(pdfTxt(it.pct), xL + aL, yi + size * 0.3528 * 0.85, { align: "right" }); }
          y += 1.2;
        }
        if (b.pie) { y += 1; texto(b.pie, { x: xL, ancho: aL, size: 8, c: GRIS, partir: false }); }
        y = Math.max(y, y0 + alto) + 4; break;
      }
    }
  }
  // Encabezado y pie en todas las páginas
  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i);
    doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); color(GRIS);
    if (i > 1) { doc.text(pdfTxt(`CultivoAlerta · ${R.nombre}`), MX, 11); doc.setDrawColor(221, 228, 223); doc.setLineWidth(0.2); doc.line(MX, 13, PW - MX, 13); }
    doc.text(pdfTxt("Herramienta orientativa: confirme en campo. Los resultados no son oficiales."), MX, PH - 9);
    doc.text(`Página ${i} de ${n}`, PW - MX, PH - 9, { align: "right" });
  }
  return doc;
}
