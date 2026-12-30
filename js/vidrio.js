// CultivoAlerta · Estilo «liquid glass»: la gota de vidrio que se desliza entre las opciones de un menú.
// Cada menú (.vidrio-menu) tiene dos piezas que se mueven juntas: .gota-tinte (vidrio verde, debajo del texto) y
// .gota (brillo y refracción, encima del texto). El borde que va adelante corre más que el de atrás, así la gota
// se estira al salir y se recoge al llegar. El texto se vuelve blanco solo en la parte que la gota va tapando.
"use strict";

const SVG_NS = "http://www.w3.org/2000/svg";
// La refracción (backdrop-filter con un filtro SVG) solo funciona en Chrome, Edge y derivados; los demás ven el vidrio sin deformación
const REFRACTA = !!window.chrome && CSS.supports("backdrop-filter", "url(#a)");
const SIN_MOVIMIENTO = matchMedia("(prefers-reduced-motion: reduce)");
const RIGIDEZ_ADELANTE = 420, RIGIDEZ_ATRAS = 170, AMORTIGUACION = 0.82;
let numeroGota = 0;

// Mapa de desplazamiento de una gota w × h: neutro en el centro y, cerca del borde, corrido hacia adentro como en una lente
function mapaLente(w, h) {
  const cv = Object.assign(document.createElement("canvas"), { width: w, height: h }), c = cv.getContext("2d");
  const im = c.createImageData(w, h), r = Math.min(w, h) / 2, bisel = r * 0.75;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const px = x + 0.5, py = y + 0.5, nx = px - limitar(px, r, w - r), ny = py - limitar(py, r, h - r), dist = Math.hypot(nx, ny);
    const t = limitar(1 - (r - dist) / bisel, 0, 1), fuerza = t * t * t, i = (y * w + x) * 4;
    im.data[i] = 128 - (dist ? nx / dist : 0) * fuerza * 127;
    im.data[i + 1] = 128 - (dist ? ny / dist : 0) * fuerza * 127;
    im.data[i + 2] = 128; im.data[i + 3] = 255;
  }
  c.putImageData(im, 0, 0);
  return cv.toDataURL();
}
function filtroLente() {
  let svg = document.getElementById("filtros-vidrio");
  if (!svg) {
    svg = document.createElementNS(SVG_NS, "svg");
    svg.id = "filtros-vidrio"; svg.setAttribute("aria-hidden", "true"); svg.style.cssText = "position:absolute;width:0;height:0;overflow:hidden";
    document.body.appendChild(svg);
  }
  const id = `lente-${++numeroGota}`, nodo = (n, a, p) => { const e = document.createElementNS(SVG_NS, n); for (const k in a) e.setAttribute(k, a[k]); return p.appendChild(e); };
  const f = nodo("filter", { id, filterUnits: "userSpaceOnUse", x: 0, y: 0, "color-interpolation-filters": "sRGB" }, svg);
  const im = nodo("feImage", { x: 0, y: 0, preserveAspectRatio: "none", result: "mapa" }, f);
  nodo("feDisplacementMap", { in: "SourceGraphic", in2: "mapa", scale: 26, xChannelSelector: "R", yChannelSelector: "G" }, f);
  return {
    id,
    forma: (w, h) => im.setAttribute("href", mapaLente(Math.round(w), Math.round(h))),
    medida: (w, h) => { for (const e of [f, im]) { e.setAttribute("width", w); e.setAttribute("height", h); } },
  };
}

function vidrioDeslizante(menu) {
  const botones = [...menu.querySelectorAll("button")];
  const pieza = (clase) => { const e = document.createElement("i"); e.className = clase; e.setAttribute("aria-hidden", "true"); return e; };
  const tinte = pieza("gota-tinte"), gota = pieza("gota");
  menu.classList.add("vidrio-menu"); menu.prepend(tinte); menu.append(gota);
  const filtro = REFRACTA ? filtroLente() : null;
  if (filtro) gota.style.backdropFilter = `url(#${filtro.id})`;

  // Bordes de la gota: izquierdo, derecho, arriba y abajo; cada uno es un resorte { p: posición, v: velocidad, m: meta, k: rigidez }
  const L = { p: 0, v: 0, m: 0, k: 1 }, R = { ...L }, T = { ...L }, B = { ...L }, bordes = [L, R, T, B];
  let visible = false, cuadro = 0, antes = 0, cajas = [];

  const pintar = () => {
    const w = Math.max(8, R.p - L.p), alto = Math.max(8, B.p - T.p), quieta = R.m - L.m;
    const h = alto * (1 - limitar((w / quieta - 1) * 0.12, 0, 0.18)), y = T.p + (alto - h) / 2;   // al estirarse, adelgaza un poco
    for (const e of [tinte, gota]) { e.style.width = `${w}px`; e.style.height = `${h}px`; e.style.transform = `translate(${L.p}px, ${y}px)`; }
    filtro?.medida(w, h);
    botones.forEach((b, i) => {
      const c = cajas[i], tapa = visible && y < c.y + c.h / 2 && y + h > c.y + c.h / 2;
      b.style.setProperty("--g0", `${tapa ? L.p - c.x : -9}px`); b.style.setProperty("--g1", `${tapa ? L.p + w - c.x : -9}px`);
    });
  };
  const paso = (t) => {
    let dt = Math.min(0.05, (t - antes) / 1000); antes = t;
    for (; dt > 0; dt -= 0.004) for (const e of bordes) {
      const h = Math.min(dt, 0.004);
      e.v += (e.k * (e.m - e.p) - 2 * AMORTIGUACION * Math.sqrt(e.k) * e.v) * h; e.p += e.v * h;
    }
    const quieta = bordes.every((e) => Math.abs(e.m - e.p) < 0.1 && Math.abs(e.v) < 3);
    if (quieta) for (const e of bordes) { e.p = e.m; e.v = 0; }
    cuadro = quieta ? 0 : requestAnimationFrame(paso);
    pintar();
  };
  const mover = (deslizar) => {
    if (!menu.offsetWidth) return;   // menú oculto: se ubica cuando aparezca
    cajas = botones.map((b) => ({ x: b.offsetLeft, y: b.offsetTop, w: b.offsetWidth, h: b.offsetHeight }));
    const i = botones.findIndex((b) => b.classList.contains("activa") || b.classList.contains("activo")), antesVisible = visible;
    visible = i >= 0;
    menu.classList.toggle("sin-gota", !visible);
    if (!visible) { cancelAnimationFrame(cuadro); cuadro = 0; if (R.m) pintar(); return; }
    const c = cajas[i], derecha = c.x + c.w / 2 >= (L.p + R.p) / 2;
    if (c.w !== R.m - L.m || c.h !== B.m - T.m) filtro?.forma(c.w, c.h);
    L.m = c.x; R.m = c.x + c.w; T.m = c.y; B.m = c.y + c.h;
    L.k = derecha ? RIGIDEZ_ATRAS : RIGIDEZ_ADELANTE; R.k = derecha ? RIGIDEZ_ADELANTE : RIGIDEZ_ATRAS; T.k = B.k = 300;
    if (!antesVisible || SIN_MOVIMIENTO.matches || !(deslizar || cuadro)) {
      cancelAnimationFrame(cuadro); cuadro = 0;
      for (const e of bordes) { e.p = e.m; e.v = 0; }
      pintar();
    } else if (!cuadro) { antes = performance.now(); cuadro = requestAnimationFrame(paso); }
    // En pantallas angostas el menú se corre de lado para dejar a la vista la opción elegida
    if (menu.scrollWidth > menu.clientWidth) menu.scrollTo({ left: c.x - (menu.clientWidth - c.w) / 2, behavior: SIN_MOVIMIENTO.matches ? "auto" : "smooth" });
  };
  // La gota sigue a la clase «activa»/«activo»: quien cambia de opción no necesita saber que existe
  let activo = null;
  const elegido = () => botones.find((b) => b.classList.contains("activa") || b.classList.contains("activo")) ?? null;
  new MutationObserver(() => { const b = elegido(); if (b !== activo) { activo = b; mover(true); } }).observe(menu, { subtree: true, attributes: true, attributeFilter: ["class"] });
  const tamano = new ResizeObserver(() => mover(false));
  tamano.observe(menu); botones.forEach((b) => tamano.observe(b));
  activo = elegido(); mover(false);
}

document.querySelectorAll(".pestanas, .controles-mapa, .menu-sat-botones").forEach(vidrioDeslizante);
