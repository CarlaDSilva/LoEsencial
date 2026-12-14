/**
 * LO ESENCIAL — Worker de noticias (Cloudflare)
 * ------------------------------------------------------------------
 * Trae varios RSS, los limpia, deduplica, clasifica el tono por palabras
 * clave y los devuelve como JSON para la PWA. Sin IA, sin coste de API.
 *
 * DESPLIEGUE (desde el navegador, sin terminal):
 *   1. Cloudflare → Workers & Pages → Create → Worker.
 *   2. Pega este archivo entero en el editor y pulsa Deploy.
 *   3. Copia la URL (algo como https://lo-esencial.TUNOMBRE.workers.dev)
 *      y pégala en Lo Esencial → Ajustes → Fuente de noticias.
 *
 * AÑADIR / VERIFICAR FEEDS: edita el array FEEDS de abajo. Cada feed lleva
 * su "tema" (debe coincidir con los temas de la app) y el nombre de la fuente.
 * Los feeds que fallen se ignoran solos, así que puedes probar URLs sin miedo.
 */

const WORKER_VER = "25-antiguas";   // súbelo en cada cambio; míralo abriendo  TUWORKER/?version

const FEEDS = [
  { id:"bbc",            url: "https://feeds.bbci.co.uk/mundo/rss.xml",                                  tema: "internacional",  fuente: "BBC Mundo",        grupo: "Internacional" },
  { id:"elpais",         url: "https://feeds.elpais.com/mrss-s/pages/ep/site/elpais.com/portada",        tema: "españa",         fuente: "El País",          grupo: "España" },
  { id:"eldiario",       url: "https://www.eldiario.es/rss/",                                            tema: "españa",         fuente: "elDiario.es",      grupo: "España" },
  { id:"20min",          url: "https://www.20minutos.es/rss/",                                           tema: "españa",         fuente: "20minutos",        grupo: "España" },
  { id:"confidencial",   url: "https://rss.elconfidencial.com/espana/",                                  tema: "españa",         fuente: "El Confidencial",  grupo: "España",
    alts: ["https://www.elconfidencial.com/rss/"], web:"https://www.elconfidencial.com" },
  { id:"xataka",         url: "https://feeds.weblogssl.com/xataka2",                                     tema: "tecnologia",     fuente: "Xataka",           grupo: "Tecnología" },
  { id:"genbeta",        url: "https://www.genbeta.com/index.xml",                                       tema: "informatica",    fuente: "Genbeta",          grupo: "Tecnología" },
  { id:"marca",          url: "https://e00-marca.uecdn.es/rss/portada.xml",                              tema: "deportes",       fuente: "Marca",             grupo: "Deportes" },
  { id:"elpais-ciencia", url: "https://feeds.elpais.com/mrss-s/pages/ep/site/elpais.com/section/ciencia/portada",  tema: "ciencia",  fuente: "El País Ciencia",  grupo: "Ciencia y cultura" },
  { id:"elpais-cultura", url: "https://feeds.elpais.com/mrss-s/pages/ep/site/elpais.com/section/cultura/portada",  tema: "cultura",  fuente: "El País Cultura",  grupo: "Ciencia y cultura" },
  { id:"muy",            url: "https://www.muyinteresante.com/feed/",                                    tema: "ciencia",        fuente: "Muy Interesante",  grupo: "Ciencia y cultura", site:"muyinteresante.com", region:"ES" },
  { id:"elpais-economia",url: "https://feeds.elpais.com/mrss-s/pages/ep/site/elpais.com/section/economia/portada", tema: "economia", fuente: "El País Economía", grupo: "Economía" },

  // --- Prensa local directa (sin Google Noticias). "local": el tema (Vigo, O Morrazo, Bueu, Galicia) sale de la URL y el titular.
  //     "alts": otras direcciones a probar si la primera no da nada. "web": si nada funciona, se busca el mapa de noticias en su robots.txt.
  { id:"faro",           url: "https://www.farodevigo.es/rss",                                 tema: "vigo",           fuente: "Faro de Vigo",      grupo: "Galicia y Vigo", local:true,
    alts: ["https://www.farodevigo.es/sitemap_news.xml"] },
  { id:"faro-morrazo",   url: "https://www.farodevigo.es/rss",                           tema: "morrazo",        fuente: "Faro de Vigo (O Morrazo)", grupo: "Galicia y Vigo", local:true, soloMorrazo:true,
    alts: [] },
  { id:"lavoz",          url: "https://www.lavozdegalicia.es/index.xml",                              tema: "galicia",        fuente: "La Voz de Galicia", grupo: "Galicia y Vigo", local:true,
    alts: [] },
  { id:"diariopo",       url: "https://www.diariodepontevedra.es/rss/",                                  tema: "galicia",        fuente: "Diario de Pontevedra", grupo: "Galicia y Vigo", local:true },
  { id:"atlantico",      url: "https://www.atlantico.net/atlantico_sitemap_google_news.xml",             tema: "vigo",           fuente: "Atlántico",         grupo: "Galicia y Vigo", local:true },
  { id:"nyt",            url: "https://rss.nytimes.com/services/xml/rss/nyt/HomePage.xml",               tema: "internacional",  fuente: "The New York Times (inglés)", grupo: "Internacional" },

  // --- Argentina: fuentes que pide Carla. Llevan "site" para el respaldo obligatorio por búsqueda. ---
  { id:"clarin",         url: "https://www.clarin.com/rss/lo-ultimo/",                                   tema: "argentina",      fuente: "Clarín",            grupo: "Argentina", site:"clarin.com",     region:"AR" },
  { id:"lanacion",       url: "https://www.lanacion.com.ar/arc/outboundfeeds/rss/?outputType=xml",       tema: "argentina",      fuente: "La Nación",         grupo: "Argentina", site:"lanacion.com.ar",region:"AR" },
  { id:"infobae",        url: "https://www.infobae.com/arc/outboundfeeds/rss/?outputType=xml",           tema: "argentina",      fuente: "Infobae",           grupo: "Argentina", site:"infobae.com",    region:"AR" },
  { id:"eldiarioar",     url: "https://www.eldiarioar.com/rss/",                                         tema: "argentina",      fuente: "elDiarioAR",        grupo: "Argentina", site:"eldiarioar.com", region:"AR" },
];

// Fuentes que Carla exige que SIEMPRE aporten algo: si su RSS no da resultados, se buscan por Google News (site:)
const PRIORITARIAS = FEEDS.filter(f => f.site);

/* ====== Intereses por búsqueda (Google News RSS): cubren Argentina, Galicia local, temas y
   cualquier término libre que escriba la persona. No dependen de que el medio tenga RSS propio. ====== */
function regionGNews(region){
  return region === "AR" ? { hl:"es-419", gl:"AR", ceid:"AR:es" } : { hl:"es-ES", gl:"ES", ceid:"ES:es" };
}
// Bing Noticias (RSS): respaldo cuando Google Noticias bloquea a Cloudflare (503/429)
function bingUrl(p){
  let q = p.bing || p.q || p.geo || "";
  q = q.replace(/\(?site:[^)]*\)?/gi, "").replace(/\s+/g, " ").trim();     // Bing no necesita los site:
  const cc = p.region === "AR" ? "AR" : "ES";
  return "https://www.bing.com/news/search?q=" + encodeURIComponent(q) + "&format=rss&setlang=es&cc=" + cc;
}
// Buscador web de Bing en RSS: no se limita a noticias recientes (respaldo cuando no hay nada nuevo)
function bingWebUrl(q){ return "https://www.bing.com/search?q=" + encodeURIComponent(q + " noticia") + "&format=rss&setlang=es&cc=ES"; }
function gnewsUrl(p){
  const r = regionGNews(p.region);
  if (p.kind === "geo") return "https://news.google.com/rss/headlines/section/geo/" + encodeURIComponent(p.geo) + "?hl="+r.hl+"&gl="+r.gl+"&ceid="+r.ceid;
  let q = p.q || "";
  if (p.when) q += " when:" + p.when;
  return "https://news.google.com/rss/search?q=" + encodeURIComponent(q) + "&hl="+r.hl+"&gl="+r.gl+"&ceid="+r.ceid;
}
const INTERESES_PRESET = {
  argentina:        { label:"Argentina",      tema:"argentina",    kind:"geo",    geo:"Argentina", region:"AR" },
  mujeres:          { label:"Mujeres",        tema:"mujeres",      kind:"search", bing:"primera mujer", q:"(mujer OR mujeres) (logra OR consigue OR rompe OR primera OR pionera OR récord OR premio OR histórico)", region:"ES", when:"4d" },
  medioambiente:    { label:"Medio ambiente", tema:"medioambiente",kind:"search", q:"medio ambiente (España OR Galicia OR clima OR sostenibilidad)", region:"ES", when:"3d" },
  galicia:          { label:"Galicia",        tema:"galicia",      kind:"search", q:"Galicia (site:farodevigo.es OR site:lavozdegalicia.es OR site:diariodepontevedra.es)", region:"ES", when:"2d" },
  vigo:             { label:"Vigo",           tema:"vigo",         kind:"search", q:"Vigo (site:farodevigo.es OR site:lavozdegalicia.es OR site:atlantico.net)", region:"ES", when:"2d" },
  morrazo:          { label:"O Morrazo",      tema:"morrazo",      kind:"search", bing:"Morrazo", q:"(Morrazo OR Cangas OR Moaña OR Bueu) (site:farodevigo.es OR site:lavozdegalicia.es OR site:diariodepontevedra.es)", region:"ES", when:"4d" },
  bueu:             { label:"Bueu",           tema:"bueu",         kind:"search", q:"Bueu (site:farodevigo.es OR site:lavozdegalicia.es OR site:diariodepontevedra.es)", region:"ES", when:"6d" },
};

const MODELS = [                       // prueba en orden; si uno falla/jubilan, pasa al siguiente
  "@cf/meta/llama-3.3-70b-instruct-fp8-fast",   // el mejor para resumir sin inventar
  "@cf/meta/llama-3.1-8b-instruct-fast",
  "@cf/mistralai/mistral-small-3.1-24b-instruct",
  "@cf/meta/llama-3.2-3b-instruct",
];
const MAX_ITEMS = 220;          // tope total de noticias devueltas
const MAX_POR_TEMA = 30;        // tope por tema: que ningún tema (p. ej. Argentina de madrugada) se coma el resto
const VENTANA_HORAS = 72;       // antigüedad máxima
const CACHE_SEG = 900;          // cachea el resultado 15 min en el edge

const PALABRAS_NEG = ["muert","herid","ataque","guerra","conflicto","crisis","violencia","incendio","accidente","víctima","desplaz","tensión","amenaza","recesión","despido","temporal","alerta","condena"];
const PALABRAS_POS = ["acuerdo","récord","avance","mejora","premio","rescate","descubr","éxito","crece","recuperación","inaugura","histórico","logro","solución","ayuda"];

function cors() {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Accept",
  };
}

function decode(s) {
  return (s || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ").replace(/&hellip;/g, "…").replace(/&mdash;/g, "—")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
    .replace(/\s+/g, " ").trim();
}

function tag(block, name) {
  const m = block.match(new RegExp("<" + name + "[^>]*>([\\s\\S]*?)<\\/" + name + ">", "i"));
  return m ? m[1] : "";
}

function link(block) {
  // RSS: <link>url</link>  ·  Atom: <link href="url"/>
  const rss = tag(block, "link");
  if (rss && /^https?:/.test(decode(rss))) return decode(rss);
  const atom = block.match(/<link[^>]*href="([^"]+)"[^>]*\/?>/i);
  return atom ? atom[1] : "";
}

function tono(texto) {
  const t = texto.toLowerCase();
  if (PALABRAS_NEG.some(w => t.includes(w))) return "negativa";
  if (PALABRAS_POS.some(w => t.includes(w))) return "positiva";
  return "neutra";
}

const DEPORTES_RE=/\b(f[uú]tbol|futbolista|gol(es|eador|azo)?|laliga|la liga|champions|europa league|conference league|premier league|libertadores|sudamericana|baloncesto|nba|acb|euroliga|tenis|tenista|roland garros|wimbledon|f[oó]rmula ?1|motogp|ciclismo|tour de francia|vuelta a espa[nñ]a|balonmano|atletismo|bernab[eé]u|camp nou|bal[aá]idos|real madrid|atl[eé]tico de madrid|bar[cç]a|fc barcelona|osasuna|real sociedad|athletic|villarreal|real betis|betis|sevilla fc|valencia cf|celta|deportivo de la coru[nñ]a|depor|boca juniors|river plate|racing club|san lorenzo|scaloni|selecci[oó]n (espa[nñ]ola|argentina) de|derbi|fichaje|fichajes|alineaci[oó]n|penalti|hat.?trick|jornada \d+|rebotes|triple.?doble|nfl|super bowl|copa davis|var|pochettino|scaloni|thunder|raptors|celtics|lakers|warriors|knicks|bulls|spurs|mavericks|nuggets|bucks|76ers|clippers|suns|rockets|grizzlies|pelicans|timberwolves|cavaliers|pistons|pacers|hornets|wizards|hawks|blazers|\d{2,3}-\d{2,3} (a|ante) |copa del rey|supercopa|mundial de clubes|bal[oó]n de oro|vin[ií]cius|mbapp[eé]|messi|cristiano ronaldo|lamine yamal|ancelotti|xabi alonso|simeone|flick|mourinho|nadal|alcaraz)\b/i;
const DEPORTES_URL_RE=/(\/deportes?(\/|-)|\/futbol|\/tenis\/|\/polo\/|\/basquet|\/baloncesto|\/nba\/|\/sports?\/|\/futbol\/|\/deporte\/|marca\.com|\bas\.com|mundodeportivo|sport\.es|ole\.com\.ar|tycsports|espn\.)/i;
// tema local a partir de la URL y el titular (Faro, Atlántico, Diario de Pontevedra, La Voz)
const MORRAZO_RE = /\b(morrazo|cangas|moa[nñ]a|bueu|beluso|ald[aá]n|ermelo)\b/i;
function temaLocal(it, feed){
  const u=(it.url||"").toLowerCase(), t=it.titulo+" "+(it.texto||"");
  if (/\bbueu\b/i.test(t) || /\/bueu\//.test(u)) return "bueu";
  if (/\/morrazo\//.test(u) || MORRAZO_RE.test(t)) return "morrazo";
  if (/\/vigo\//.test(u) || /\bvigo\b/i.test(t)) return "vigo";
  return feed.tema === "vigo" ? "galicia" : feed.tema;
}
// Google News sitemap (<url><loc>… <news:title> <news:publication_date>): lo usan Atlántico y otros que no tienen RSS
function parseSitemap(xml, feed) {
  const out = [];
  const bloques = xml.match(/<url>[\s\S]*?<\/url>/gi) || [];
  for (const b of bloques) {
    const titulo = decode(tag(b, "news:title"));
    if (!titulo) continue;
    const fechaRaw = decode(tag(b, "news:publication_date") || tag(b, "lastmod"));
    const ts = fechaRaw ? Date.parse(fechaRaw) : Date.now();
    out.push({ tema: feed.tema, fuente: feed.fuente, titulo, texto: titulo + ".", url: decode(tag(b, "loc")),
      ts: isNaN(ts) ? Date.now() : ts, tono: tono(titulo), peso: "light" });
  }
  return out;
}

function parseFeed(xml, feed) {
  if (!/<(item|entry)[\s>]/i.test(xml) && /<news:title/i.test(xml)) return parseSitemap(xml, feed);
  const out = [];
  const bloques = xml.match(/<(item|entry)[\s\S]*?<\/(item|entry)>/gi) || [];
  const esBing = /<News:Source|bing\.com\/news/i.test(xml);   // Bing sí trae una entradilla útil
  for (const b of bloques) {
    let titulo = decode(tag(b, "title"));
    if (!titulo) continue;
    let fuenteItem = feed.fuente;
    if (feed.dynamic) {
      // Google News: cada item trae su medio real en <source>; si no, se intenta sacar del "Título - Medio"
      const src = decode(tag(b, "source") || tag(b, "News:Source"));
      if (src) fuenteItem = src;
      else { const m = titulo.match(/^(.*)\s[-–]\s([^-–]{2,40})$/); if (m) { titulo = m[1].trim(); fuenteItem = m[2].trim(); } }
      if (fuenteItem && titulo.toLowerCase().endsWith(fuenteItem.toLowerCase())) {
        titulo = titulo.slice(0, titulo.length - fuenteItem.length).replace(/[\s-–]+$/, "").trim();
      }
      if (!fuenteItem) fuenteItem = "Google Noticias";
    }
    // en feeds dinámicos, la <description> suele ser una mezcla de enlaces relacionados: no sirve como resumen
    let desc = (feed.dynamic && !esBing) ? "" : decode(tag(b, "description") || tag(b, "summary") || tag(b, "content"));
    if (desc.length > 220) desc = desc.slice(0, 217).replace(/\s+\S*$/, "") + "…";
    const fechaRaw = decode(tag(b, "pubDate") || tag(b, "updated") || tag(b, "published"));
    const ts = fechaRaw ? Date.parse(fechaRaw) : Date.now();
    const texto = desc && desc.toLowerCase() !== titulo.toLowerCase() ? `${titulo}. ${desc}` : titulo + ".";
    let enlace = link(b);
    const mu = enlace.match(/[?&]url=([^&]+)/);
    if (/bing\.com/.test(enlace) && mu) { try { enlace = decodeURIComponent(mu[1]); } catch (e) {} }
    out.push({
      tema: feed.tema, fuente: fuenteItem, titulo,
      texto, url: enlace,
      ts: isNaN(ts) ? Date.now() : ts,
      tono: tono(titulo + " " + desc),
      peso: texto.length > 180 ? "heavy" : "light",
    });
  }
  return out;
}

const UA_NAV = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";
async function bajar(url, feed) {
  const r = await fetch(url, {
    headers: { "User-Agent": feed.dynamic ? "LoEsencial/1.0" : UA_NAV, "Accept": "application/rss+xml, application/xml, text/xml, */*", "Accept-Language": "es-ES,es;q=0.9" },
    cf: { cacheTtl: CACHE_SEG, cacheEverything: true },
  });
  return { status: r.status, items: r.ok ? parseFeed(await r.text(), feed) : [] };
}
// busca en robots.txt los mapas de noticias ("Sitemap: …news…")
async function sitemapsDeRobots(web) {
  try {
    const r = await fetch(web.replace(/\/$/, "") + "/robots.txt", { headers: { "User-Agent": UA_NAV }, cf: { cacheTtl: 86400, cacheEverything: true } });
    if (!r.ok) return [];
    const lineas = (await r.text()).match(/^sitemap:\s*(\S+)/gim) || [];
    return lineas.map(l => l.replace(/^sitemap:\s*/i, "").trim()).filter(u => /news|noticias|ultima|latest/i.test(u)).slice(0, 3);
  } catch (e) { return []; }
}
// prueba la URL principal, luego las alternativas y, por último, el mapa de noticias de robots.txt
async function traerConInfo(feed) {
  const candidatas = [feed.url].concat(feed.alts || []);
  let ultimo = { status: 0, items: [], url: feed.url };
  for (let k = 0; k < candidatas.length + 1; k++) {
    let urls = k < candidatas.length ? [candidatas[k]] : (feed.web ? await sitemapsDeRobots(feed.web) : []);
    for (const u of urls) {
      try {
        const res = await bajar(u, feed);
        ultimo = { status: res.status, items: res.items, url: u };
        if (res.items.length) return postProceso(ultimo, feed);
      } catch (e) { ultimo = { status: "error", items: [], url: u }; }
    }
  }
  return ultimo;
}
function postProceso(res, feed) {
  res.items.forEach(it => {
    it._fid = feed.id;
    if (feed.termino) it._termino = true;
    if (feed.local) it.tema = temaLocal(it, feed);
    if (!feed.termino && it.tema !== "deportes" && (DEPORTES_URL_RE.test(it.url || "") || DEPORTES_RE.test(it.titulo + " " + (it.texto || "")))) it.tema = "deportes";
  });
  if (feed.soloMorrazo) res.items = res.items.filter(it => it.tema === "morrazo" || it.tema === "bueu");
  return res;
}
async function traer(feed) {
  try { return (await traerConInfo(feed)).items; } catch (e) { return []; }
}

async function construir(sel) {
  sel = sel || {};
  const fuentesSel = sel.fuentes;          // array de ids, o null = todas
  const interesesSel = sel.intereses || []; // array de ids de INTERESES_PRESET
  const terminos = sel.terminos || [];      // array de texto libre

  const feedsDirectos = FEEDS.filter(f => !fuentesSel || !fuentesSel.length || fuentesSel.includes(f.id));
  const feedsInteres = interesesSel.map(id => INTERESES_PRESET[id]).filter(Boolean).map(p => ({
    url: bingUrl(p), tema: p.tema, fuente: null, dynamic: true,
  }));
  const feedsTermino = terminos.filter(Boolean).slice(0, 8).map(t => ({
    url: bingUrl({ q:'"'+t.replace(/"/g,"")+'"', region:"ES" }),
    alts: [bingUrl({ q: t.replace(/"/g,""), region:"ES" }), bingWebUrl('"'+t.replace(/"/g,"")+'"')],   // sin comillas, y luego la web entera
    tema: t, fuente: null, dynamic: true, termino: true,
  }));

  const todos = feedsDirectos.concat(feedsInteres, feedsTermino);
  const listas = await Promise.allSettled(todos.map(traer));
  let items = [];
  const POR_FEED = 25;   // las 25 más recientes de cada medio (antes entraban hasta 186 de uno solo)
  for (const l of listas) if (l.status === "fulfilled") items = items.concat(l.value.sort((a, b) => b.ts - a.ts).slice(0, POR_FEED));

  // RESPALDO OBLIGATORIO: si una fuente prioritaria seleccionada (Clarín, La Nación, Infobae,
  // elDiarioAR, Muy Interesante) no aportó nada por su RSS, se buscan sus noticias por Google News.
  const prioSel = PRIORITARIAS.filter(f => feedsDirectos.includes(f));
  const faltan = prioSel.filter(f => !items.some(it => it._fid === f.id));
  if (faltan.length) {
    const rescate = await Promise.allSettled(faltan.map(f => traer({
      url: bingUrl({ q:"site:" + f.site, bing: f.fuente, region: f.region || "ES" }),
      tema: f.tema, fuente: f.fuente, dynamic: true, id: f.id,
    })));
    for (const l of rescate) if (l.status === "fulfilled") {
      l.value.forEach(it => { it.fuente = it.fuente || "Google Noticias"; });
      items = items.concat(l.value);
    }
  }

  // ventana de tiempo
  const limite = Date.now() - VENTANA_HORAS * 3600 * 1000;
  let recientes = items.filter(i => i.ts >= limite || i._termino);   // lo que buscas tú: aunque sea de hace años
  if (recientes.length < 8) recientes = items; // si hay pocas, relaja el filtro

  // dedupe por título normalizado exacto
  const vistos = new Set(), unicos = [];
  for (const i of recientes) {
    const k = i.titulo.toLowerCase().replace(/[^a-záéíóúñü0-9 ]/g, "").slice(0, 60);
    if (vistos.has(k)) continue;
    vistos.add(k); unicos.push(i);
  }

  // dedupe SEMÁNTICO: misma historia aunque el titular cambie entre periódicos.
  // Se comparan las palabras clave (quitando vacías); si dos comparten muchas, es la misma noticia.
  const STOP_DD = new Set("de la el los las un una unos unas y o a en con por para su sus al del lo le les se que como mas más este esta estos estas ante tras sobre entre hasta desde muy ya no si sí ha han hay son fue era tras durante quien también fue".split(" "));
  const palabras = (t) => (t||"").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g,"")
      .replace(/[^a-z0-9ñ ]/g," ").split(/\s+/).filter(w => w.length > 3 && !STOP_DD.has(w));
  const claves = (t) => new Set(palabras(t));
  // bigramas del TÍTULO (pares de palabras seguidas): "pasqual maragall" es una firma casi única de la historia
  const bigramas = (t) => {
    const w = palabras(t), set = new Set();
    for (let k = 0; k < w.length - 1; k++) set.add(w[k] + " " + w[k+1]);
    return set;
  };
  const dedup = [];
  for (const i of unicos) {
    i._kw = claves(i.titulo + " " + (i.texto || ""));
    i._bg = bigramas(i.titulo);
    let dup = false;
    for (const j of dedup) {
      if (j.tema !== i.tema) continue;   // la misma historia casi siempre cae en el mismo tema; ahorra CPU
      // 1) ¿comparten un bigrama del titular? (p. ej. un nombre propio) -> misma historia
      let bigComun = false;
      for (const b of i._bg) if (j._bg.has(b)) { bigComun = true; break; }
      if (bigComun) { dup = true; break; }
      // 2) o comparten bastantes palabras clave
      let comunes = 0;
      for (const w of i._kw) if (j._kw.has(w)) comunes++;
      const menor = Math.min(i._kw.size, j._kw.size) || 1;
      if (comunes >= 4 || comunes / menor >= 0.5) { dup = true; break; }
    }
    if (!dup) dedup.push(i);
  }
  const unicos2 = dedup;

  // relevancia: recencia (0–80) + algo de aleatoriedad suave para variar
  const ahora = Date.now();
  unicos2.forEach(i => {
    const horas = (ahora - i.ts) / 3600000;
    i.rel = Math.max(5, Math.round(80 - horas * 1.5));
  });
  unicos2.sort((a, b) => b.rel - a.rel);
  // tope por tema: antes salían las 50 más recientes de todo junto, y de madrugada eran casi todas de Argentina
  const porTema = {};
  const repartidas = unicos2.filter(i => { porTema[i.tema] = (porTema[i.tema] || 0) + 1; return porTema[i.tema] <= MAX_POR_TEMA; });

  return {
    generatedAt: new Date().toISOString(),
    items: repartidas.slice(0, MAX_ITEMS).map(i => ({
      tema: i.tema, tono: i.tono, peso: i.peso, rel: i.rel,
      titulo: i.titulo, texto: i.texto, url: i.url,
      fuentes: [i.fuente], fecha: new Date(i.ts).toISOString(), antigua: !!i._termino && i.ts < limite,
    })),
  };
}

/* ==== CREDENCIALES ====
 * Los valores NO secretos van aquí en el código (no dan acceso a nada sin el token):
 *   · CODE_ACCOUNT_ID = tu Account ID (identificador, aparece en la URL del panel)
 *   · CODE_AZURE_REGION = la región de tu recurso de voz de Azure
 * Los SECRETOS se mantienen SOLO como Secret en el Worker (Settings → Variables and Secrets):
 *   · CF_AI_TOKEN  (Secret) = tu API Token de Workers AI
 *   · AZURE_KEY    (Secret) = la clave de tu recurso de voz de Azure
 * Si algún día prefieres volver a usar variables, las de globalThis tienen prioridad.
 */
const CODE_ACCOUNT_ID  = "2dfe3326e95cc066071ed055f34db0ca";
const CODE_AZURE_REGION = "northeurope";

const ACCOUNT_ID  = (typeof globalThis !== "undefined" && globalThis.CF_ACCOUNT_ID) || CODE_ACCOUNT_ID;
const API_TOKEN   = (typeof globalThis !== "undefined" && globalThis.CF_AI_TOKEN) || "";
const AZURE_REGION = (typeof globalThis !== "undefined" && globalThis.AZURE_REGION) || CODE_AZURE_REGION;
const AZURE_KEY    = (typeof globalThis !== "undefined" && globalThis.AZURE_KEY) || "";

async function aiText(system, user, maxTokens) {
  let lastErr = "sin respuesta";
  for (const model of MODELS) {
    try {
      const resp = await fetch(
        "https://api.cloudflare.com/client/v4/accounts/" + ACCOUNT_ID + "/ai/run/" + model,
        {
          method: "POST",
          headers: { "Authorization": "Bearer " + API_TOKEN, "Content-Type": "application/json" },
          body: JSON.stringify({
            messages: [{ role: "system", content: system }, { role: "user", content: user }],
            max_tokens: maxTokens || 240,
          }),
        }
      );
      const d = await resp.json();
      if (d.success === false || (d.errors && d.errors.length)) {
        lastErr = JSON.stringify(d.errors || d).slice(0, 140);
        const m = lastErr.toLowerCase();
        // si es un problema del modelo (jubilado/no disponible), prueba el siguiente
        if (m.includes("deprecat") || m.includes("model") || m.includes("not found") || m.includes("capacity")) continue;
        throw new Error(lastErr);   // si es de credenciales u otro, no insistas
      }
      let out = ((d.result && d.result.response) || "").trim();
      out = out.replace(/^[\s"'“”«»\-–—.…]+/, "")                 // fuera puntos suspensivos/comillas al inicio
               .replace(/^(la noticia|el titular|en resumen|resumen|noticia)\s*[:,-]?\s*/i, "")
               .trim();
      if (out) return out;
    } catch (e) { lastErr = String(e.message || e).slice(0, 140); }
  }
  throw new Error(lastErr);
}
function jsonRes(obj, ttl) {
  return new Response(JSON.stringify(obj), {
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "max-age=" + (ttl || 0), ...cors() },
  });
}

function estiloTono(tono) {
  return ({
    serio: "en tono serio, formal y sobrio",
    calmado: "en tono calmado, claro y tranquilizador",
    analitico: "en tono analítico, señalando causas y consecuencias con precisión",
    ligero: "en tono ligero y desenfadado, fácil de escuchar",
    ironico: "con ironía sutil e inteligente, observando lo absurdo de la situación sin faltar al rigor ni trivializar lo serio",
  })[tono] || "en tono claro y directo";
}

/* ====== FEATURE 1: leer el artículo completo ======
 * Descarga la página de la noticia y extrae el texto real (no solo el titular del RSS),
 * para que los resúmenes y el contexto sean de verdad y no queden a medias.
 * Cacheado 24h en el edge por URL. Si falla (muro, bloqueo), devuelve "". */
async function extraerArticulo(articleUrl) {
  if (!/^https?:\/\//i.test(articleUrl)) return "";
  try {
    const r = await fetch(articleUrl, {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; LoEsencial/1.0)", "Accept": "text/html,*/*" },
      cf: { cacheTtl: 86400, cacheEverything: true },
      redirect: "follow",
    });
    if (!r.ok) return "";
    const ct = r.headers.get("content-type") || "";
    if (!ct.includes("html")) return "";
    let html = await r.text();
    // quitar lo que no es contenido
    html = html.replace(/<script[\s\S]*?<\/script>/gi, " ")
               .replace(/<style[\s\S]*?<\/style>/gi, " ")
               .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
               .replace(/<nav[\s\S]*?<\/nav>/gi, " ")
               .replace(/<header[\s\S]*?<\/header>/gi, " ")
               .replace(/<footer[\s\S]*?<\/footer>/gi, " ")
               .replace(/<aside[\s\S]*?<\/aside>/gi, " ");
    // preferir el cuerpo del <article>; si no, toda la página
    const art = html.match(/<article[\s\S]*?<\/article>/i);
    const zona = art ? art[0] : html;
    // sacar el texto de los párrafos (lo más fiable como "cuerpo de noticia")
    const parrafos = (zona.match(/<p[\s\S]*?<\/p>/gi) || [])
      .map(p => decode(p))
      .filter(t => t.length > 40);           // descartar pies de foto, etiquetas, etc.
    let texto = parrafos.join(" ");
    if (texto.length < 200) texto = decode(zona);   // respaldo: todo el texto de la zona
    texto = texto.replace(/\s+/g, " ").trim();
    return texto.slice(0, 3500);              // tope para no saturar el modelo
  } catch (e) { return ""; }
}

// Combina el texto largo del artículo (si se pudo leer) con el titular+descripción del RSS
async function fuenteParaIA(url, fallbackTexto) {
  const art = url.searchParams.get("url") || "";
  if (art) {
    const cuerpo = await extraerArticulo(art);
    if (cuerpo && cuerpo.length > (fallbackTexto || "").length) {
      // anteponemos el titular/descripción para fijar el tema, luego el cuerpo real
      return ((fallbackTexto ? fallbackTexto + "\n\n" : "") + cuerpo).slice(0, 3800);
    }
  }
  return fallbackTexto || "";
}

async function explicar(url) {
  const base = (url.searchParams.get("explica") || "").slice(0, 500);
  const tono = url.searchParams.get("tono") || "calmado";
  if (!base) return jsonRes({ explica: "" });
  try {
    const texto = await fuenteParaIA(url, base);
    const out = await aiText(
      "Eres un divulgador. NO resumas ni repitas la noticia: tu trabajo es dar el CONTEXTO DE FONDO que ayuda a entenderla. Identifica el concepto, término o tema central de la noticia y explícalo en sí mismo, " + estiloTono(tono) + ": qué es, cómo se define, qué dice la ciencia o los expertos al respecto. Si en el texto se menciona un estudio, universidad, institución o autor concretos, nómbralos; si no aparecen, NO los inventes. Ejemplo del enfoque: si la noticia habla de narcisismo, explica qué es el narcisismo en psicología y qué se sabe de él, no lo que dice la noticia. Responde en 2 o 3 frases claras. No empieces con 'La noticia' ni 'El artículo'.",
      "Tema central de esta noticia (da su contexto de fondo, no la resumas):\n\n" + texto, 200);
    return jsonRes({ explica: out }, 86400);
  } catch (e) { return jsonRes({ explica: "", error: String(e) }); }
}

async function historiar(url) {
  const base = (url.searchParams.get("historia") || "").slice(0, 500);
  const tono = url.searchParams.get("tono") || "calmado";
  if (!base) return jsonRes({ historia: "" });
  try {
    const texto = await fuenteParaIA(url, base);
    const out = await aiText(
      "Eres un divulgador que da el trasfondo de un tema de actualidad en español, " + estiloTono(tono) + ", con rigor. Cuenta de dónde viene el asunto y por qué ha llegado hasta aquí, sencillo y concreto. Responde en exactamente 3 frases cortas y claras, fáciles de entender a la primera. No repitas el titular.",
      "Da el contexto histórico y de fondo, en pocas palabras, de este tema:\n\n" + texto, 230);
    return jsonRes({ historia: out }, 86400);
  } catch (e) { return jsonRes({ historia: "", error: String(e) }); }
}

function abToB64(buf){
  const bytes = new Uint8Array(buf); let bin = ""; const chunk = 0x8000;
  for (let i=0;i<bytes.length;i+=chunk) bin += String.fromCharCode.apply(null, bytes.subarray(i, i+chunk));
  return btoa(bin);
}
function escXml(s){
  return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&apos;");
}
const VOCES_ES = [
  "es-ES-ElviraNeural","es-ES-AlvaroNeural",     // España
  "es-MX-DaliaNeural","es-MX-JorgeNeural",       // México
  "es-AR-ElenaNeural","es-AR-TomasNeural",       // Argentina
  "es-CO-SalomeNeural","es-US-PalomaNeural",     // Colombia / Latino EEUU
  "gl-ES-RoiNeural","gl-ES-SabelaNeural",        // gallego
  "en-US-AndrewMultilingualNeural|es-AR","en-US-BrianMultilingualNeural|es-AR",  // multilingües con acento argentino
  "es-ES-XimenaMultilingualNeural","es-ES-TristanMultilingualNeural",              // España, multilingües (más naturales)
  "es-ES-XimenaMultilingualNeural|gl-ES","es-ES-TristanMultilingualNeural|gl-ES"   // las mismas, hablando con acento gallego
];
async function ttsRun(texto, speaker){
  if (!AZURE_KEY || !AZURE_REGION) throw new Error("Falta AZURE_KEY o AZURE_REGION en el Worker");
  const elegida = VOCES_ES.includes(speaker) ? speaker : "es-ES-ElviraNeural";
  const [voz, acento] = elegida.split("|");          // "voz|acento": voz multilingüe que habla con ese acento
  const lang = acento || voz.slice(0,5);
  const cuerpo = acento ? "<lang xml:lang='" + acento + "'>" + escXml(texto) + "</lang>" : escXml(texto);
  const ssml = "<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xmlns:mstts='https://www.w3.org/2001/mstts' xml:lang='" + lang + "'><voice name='" + voz + "'>" + cuerpo + "</voice></speak>";
  const r = await fetch("https://" + AZURE_REGION + ".tts.speech.microsoft.com/cognitiveservices/v1", {
    method: "POST",
    headers: {
      "Ocp-Apim-Subscription-Key": AZURE_KEY,
      "Content-Type": "application/ssml+xml",
      "X-Microsoft-OutputFormat": "audio-24khz-48kbitrate-mono-mp3",
      "User-Agent": "LoEsencial",
    },
    body: ssml,
  });
  if (!r.ok) { const t = await r.text().catch(()=> ""); throw new Error((r.status + " " + t).slice(0, 160)); }
  return abToB64(await r.arrayBuffer());
}
async function voz(url) {
  let texto = (url.searchParams.get("tts") || "").replace(/\s+/g, " ").trim().slice(0, 1000);   // párrafo entero: menos cortes
  const speaker = url.searchParams.get("voz") || "es-ES-ElviraNeural";
  if (!texto) return jsonRes({ error: "sin texto" });
  try { return jsonRes({ audio: await ttsRun(texto, speaker) }, 86400); }
  catch (e) { return jsonRes({ error: String(e.message || e) }); }
}

async function resumir(url) {
  const base = (url.searchParams.get("resume") || "").slice(0, 600);
  const tono = url.searchParams.get("tono") || "calmado";
  if (!base) return jsonRes({ texto: "" });
  try {
    const fuente = await fuenteParaIA(url, base);   // FEATURE 1: usa el artículo entero si se pudo leer
    const largo = fuente.length > 700;
    const out = await aiText(
      "Eres el redactor de un informativo de radio en español, con lenguaje LLANO y cercano (como se lo contarías a un amigo), nada burocrático ni de nota de prensa. Te paso un titular" + (largo ? " y el texto del artículo." : " y su descripción.") +
      " Devuelve EXACTAMENTE este formato, en dos líneas:\n" +
      "TITULAR: <un titular propio de 3 a 6 palabras, directo, p. ej. 'Muere Pasqual Maragall'>\n" +
      "RESUMEN: <" + (largo ? "2 o 3 frases" : "1 o 2 frases") + " " + estiloTono(tono) + ", contando lo esencial y lo más humano o destacable del hecho>\n" +
      "REGLAS: cuenta SOLO hechos que estén en el texto; lenguaje sencillo y concreto; si el artículo da un dato concreto, úsalo en vez de una generalidad; PROHIBIDO añadir comparaciones o ejemplos tuyos (nada de 'como cuando…', 'como por ejemplo…'); PROHIBIDO opinar o valorar (nada de 'demostró que', 'dejó un legado', 'esto muestra la importancia de'); no atribuyas a nadie frases ni intenciones que el texto no recoja; no empieces con puntos suspensivos; no dejes preguntas ni incógnitas; prohibido 'en realidad', 'el problema es', 'pero resulta'; no inventes cifras, nombres ni ejemplos que no estén en el texto; nada de comillas alrededor del texto.",
      fuente, largo ? 300 : 200);
    // separar TITULAR / RESUMEN
    let titular = "", texto = out;
    const mt = out.match(/TITULAR:\s*(.+)/i);
    const mr = out.match(/RESUMEN:\s*([\s\S]+)/i);
    if (mt) titular = mt[1].split("\n")[0].replace(/^["'“”]|["'“”]$/g, "").trim();
    if (mr) texto = mr[1].replace(/^["'“”]|["'“”]$/g, "").trim();
    else texto = out.replace(/^TITULAR:.*$/im, "").trim();
    return jsonRes({ titular, texto }, 86400);
  } catch (e) { return jsonRes({ texto: "", error: String(e) }); }
}

addEventListener("fetch", event => {
  event.respondWith(handleRequest(event.request));
});

async function handleRequest(request) {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors() });

  const url = new URL(request.url);
  if (url.searchParams.has("version")) return jsonRes({
    version: WORKER_VER, tts: "azure",
    azure: !!(AZURE_KEY && AZURE_REGION),
    ia: !!(ACCOUNT_ID && API_TOKEN)
  });
  if (url.searchParams.has("catalogo")) return jsonRes({
    fuentes: FEEDS.map(f => ({ id:f.id, fuente:f.fuente, grupo:f.grupo, tema:f.tema })),
    intereses: Object.keys(INTERESES_PRESET).map(id => ({ id, label: INTERESES_PRESET[id].label })),
  });
  if (url.searchParams.has("diag")) {                           // diagnóstico: cuántas noticias da cada feed
    const pruebas = FEEDS.map(f => ({ id:f.id, fuente:f.fuente, tema:f.tema, url:f.url }));
    Object.keys(INTERESES_PRESET).forEach(id => { const p=INTERESES_PRESET[id]; pruebas.push({ id:"int:"+id, fuente:p.label, tema:p.tema, url:gnewsUrl(p) }); });
    const r = await Promise.allSettled(pruebas.map(async p => {
      const pre = INTERESES_PRESET[String(p.id).replace(/^int:/, "")];
      const f = FEEDS.find(x => x.id === p.id) || { url: pre ? bingUrl(pre) : p.url, tema:p.tema, fuente:p.fuente, dynamic:true, id:p.id };
      try {
        const res = await traerConInfo(f);
        const temas = {}; res.items.forEach(i => { temas[i.tema] = (temas[i.tema]||0) + 1; });
        return { id:p.id, fuente:p.fuente, status:res.status, items:res.items.length, url:res.url, temas };
      } catch (e) { return { id:p.id, fuente:p.fuente, status:"error", items:0, err:String(e).slice(0,60) }; }
    }));
    return jsonRes({ diag: r.map(x => x.value || x.reason) });
  }
  if (url.searchParams.has("explica")) return explicar(url);   // IA: contexto
  if (url.searchParams.has("historia")) return historiar(url); // IA: trasfondo histórico
  if (url.searchParams.has("tts")) return voz(url);            // voz neural (Azure)
  if (url.searchParams.has("resume")) return resumir(url);     // IA: reescribir/resumir

  // feed de noticias, con caché de borde de 15 min — la clave incluye la selección de fuentes/intereses
  const fuentesParam = url.searchParams.get("fuentes");      // csv de ids de FEEDS, vacío = todas
  const interesesParam = url.searchParams.get("intereses");  // csv de ids de INTERESES_PRESET
  const terminosParam = url.searchParams.get("terminos");    // csv de texto libre (encodeURIComponent cada uno)
  const sel = {
    fuentes: fuentesParam ? fuentesParam.split(",").filter(Boolean) : null,
    intereses: interesesParam ? interesesParam.split(",").filter(Boolean) : [],
    terminos: terminosParam ? terminosParam.split(",").map(decodeURIComponent).filter(Boolean) : [],
  };

  const cache = caches.default;
  const cacheKey = new Request(request.url, request);
  let hit = await cache.match(cacheKey);
  if (hit) return hit;

  let data;
  try { data = await construir(sel); }
  catch (e) { return jsonRes({ items: [], error: "construir: " + String(e.message || e).slice(0, 160) }); }
  const res = new Response(JSON.stringify(data), {
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "max-age=" + CACHE_SEG, ...cors() },
  });
  try { await cache.put(cacheKey, res.clone()); } catch (e) {}
  return res;
}
