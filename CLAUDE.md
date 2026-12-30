# CultivoAlerta · contexto para Claude Code

Prototipo web del trabajo final de TIG (Especialización en Análisis Espacial, Universidad Nacional de Colombia). Producto: alertas climáticas para la finca del pequeño productor. Piloto: Sabana de Bogotá.

## Idea del producto
- La finca se registra una sola vez (lindero en shapefile .zip, KML/KMZ, GeoJSON o dibujado) y la usan dos módulos.
- Módulo 1, vigor y temperatura: temperatura del aire y del suelo, heladas, lluvia y balance hídrico (Open-Meteo). Mapas del círculo con menú de capas (temperatura de superficie Landsat, lluvia 30 días Open-Meteo, NDVI y NDMI Sentinel-2) desde Microsoft Planetary Computer (`js/satelite.js`); las series de tiempo siguen en Google Earth Engine (`gee/`).
- Módulo 2, amenaza de inundación: modelo hidráulico 2D sobre el relieve del círculo de análisis, con escenarios de lluvia (pronóstico 16 días o tormenta personalizada) y suelo; tabla de referencia con la lluvia ERA5 de las temporadas La Niña en la finca (botón «Probar»). El motor aún acepta crecida del río, pero la interfaz ya no la ofrece.
- Pestaña 4, reporte: resume las otras pestañas en lenguaje sencillo para el agricultor, con mapas compuestos en lienzo (imagen Esri + capa + lindero), gráficos y tablas, y se descarga en PDF (jsPDF, armado en el navegador). Al abrirla carga solo lo que falte (clima, 4 capas, tabla La Niña); la simulación no corre sola. No es un «mensaje al agricultor» (se quitó a propósito).
- En Colombia El Niño trae sequía y heladas; La Niña y las temporadas de lluvias traen inundaciones.

## Cómo correrlo
- Sin compilación: HTML, CSS y JavaScript plano. Librerías por CDN (MapLibre GL 4.7.1, JSZip, proj4, jsPDF 2.5.2).
- `index.html` es la portada (video de dron); la aplicación está en `app.html`. Abrir `index.html` o servir la carpeta: `python -m http.server 8000` → http://localhost:8000
- Necesita internet: OpenFreeMap (mapa), Esri World Imagery, AWS Terrain Tiles (Terrarium), Open-Meteo, Microsoft Planetary Computer (STAC y recortes de Sentinel-2/Landsat).

## Estructura
- `js/geo.js`: lectura de archivos, sistemas de referencia de Colombia (9377, 3114–3118, 4326, 4686, 32618, 32619), área, perímetro, círculo.
- `js/hidraulica.js`: motor hidráulico en Web Worker (creado desde Blob para que funcione con file://).
- `js/maqueta.js`: maqueta 3D del círculo (three.js r147), botón «Maqueta 3D» del mapa en los tres módulos: finca sola, capa satelital del módulo 1 o agua de cada hora; adaptada, con permiso, de la maqueta de Diamela Dego.
- `js/vidrio.js`: estilo «liquid glass»; `vidrioDeslizante(menu)` pone la gota que se desliza hasta el botón con clase `activa`/`activo` (pestañas, Satélite/Maqueta 3D, capas y relieve). La refracción solo se ve en Chrome/Edge.
- `js/inundacion.js`: relieve, grilla (tope `MAX_CELDAS`), ríos/lagunas del mapa base, escenarios de lluvia, estadísticas y dibujo del agua.
- `js/clima.js`: clima y alertas del módulo 1.
- `js/satelite.js`: capas satelitales del módulo 1 (búsqueda de la escena más despejada, recorte al círculo, colores, leyendas, promedio de la finca).
- `js/app.js`: mapa, pestañas, registro de la finca, gráficos SVG con su texto de lectura.
- `js/reporte.js`: pestaña 4; arma el reporte como lista de bloques que se dibuja en HTML (vista) y con jsPDF (archivo). Las fuentes estándar del PDF solo traen Windows-1252: `pdfTxt` cambia los demás caracteres.
- `datos/`: finca de ejemplo en shapefile (9377, 3116, UTM 18N) para probar la carga.

## Convenciones
- Interfaz, comentarios y textos en español de Colombia; números con formato es-CO.
- Mantener el crédito: el motor hidráulico, la grilla y los parámetros de suelo vienen, con permiso de la autora, del observatorio de Diamela Dego (https://github.com/diamedego/Mapa-de-riesgo-super-ni-o).
- La finca se procesa en el navegador; no enviarla a servidores.
- Herramienta orientativa: no presentar resultados como oficiales.

## Pendientes conocidos
- Módulo 1: anomalía de NDVI y LST nocturna (MODIS) en la web; elegir fecha de la imagen.
- Relieve: SRTM ~30 m incluye árboles e invernaderos; evaluar DEM del IGAC o Copernicus GLO-30.
- Suelo desde SoilGrids o el estudio de suelos del IGAC en lugar de la lista.
- Lluvia de estaciones IDEAM o IMERG; niveles del río Bogotá (IDEAM, CAR).
- Humedales (landcover wetland) como zonas de almacenamiento.
- Publicar en GitHub Pages.
