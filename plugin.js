// Stella TV para Kino.
// Habla con el servidor.

const URL_BASE = "https://anyway-eng-immediate-pete.trycloudflare.com";

const SIG256 = "V90DiObnIXU3kjlx8ZY6xFzazmxCv1qInEOTLCDWKRF2JhO0m6v9bIi3mHg5Fe5BppLIv37B80faAcjwE95n3CnhJnjEIUivNttn85cgTMlFzy853jdeB5EozURbwWT6yKtJlCvPclUP9IRDimOerOiI10OfdDAF3siAsmQ6FPjviLLQjTAR6Zqi49hn4LK4iKQnpuEb4WkSSAvu9RZcTwpCE2vohcyv3qlZJeAPEfey8YmN2c7VOncmZMm7Bn6o";
const K2 = "JCqVdUaNtV85XQhdZAcn2qJSchdOLEsqZ4Iizw81XVVlDJyl76rbqeCJKiJ3BBxmeVDwV95p7DASlSO3RCs9zzd5hRhCzx70TpD";
const DEFAULT_KEY = "GMBltEiy8bgULpju";
const SIGNED = ["M-Ue", "M-Uc", "M-La", "M-Co", "M-Tz", "M-Pa", "M-De", "M-Dn", "M-Mo", "M-Sd", "M-Ov", "M-Hd", "M-Br", "M-Cr", "M-Sr", "M-Cd", "M-Vn", "M-Vc", "M-Ad", "M-Tp"];

function baseUrl() {
  return URL_BASE.replace(/\/+$/, "");
}

async function api(path) {
  const res = await kino.fetch(baseUrl() + path, { headers: { Accept: "application/json" } });
  if (!res.ok) throw kino.error("unavailable", "El servidor Stella respondio " + res.status);
  const body = await res.json();
  if (!body || body.ok !== true) {
    throw kino.error((body && body.code) || "unavailable", (body && body.message) || "Error del servidor Stella");
  }
  return body.data;
}

function toItem(x) {
  const item = { id: String(x.id), title: x.title || "", kind: x.kind || "movie" };
  if (x.ref) item.ref = String(x.ref);
  if (x.overview) item.overview = String(x.overview).slice(0, 500);
  for (const key of ["poster", "backdrop", "still"]) {
    if (x[key]) item[key] = String(x[key]);
  }
  return item;
}

export async function home() {
  const data = await api("/api/home");
  return data.map((row) => ({
    id: String(row.id),
    title: row.title || "",
    items: (row.items || []).map(toItem),
  }));
}

export async function search(input) {
  // Kino llama search({ q, type, ... }); en pruebas tambien aceptamos un string.
  const q = typeof input === "string" ? input : (input && input.q) || "";
  if (!q) return [];
  const data = await api("/api/search?q=" + encodeURIComponent(q));
  return (data.items || []).map(toItem);
}

export async function browse(ref, cursor) {
  const page = cursor ? String(cursor) : "1";
  const data = await api("/api/browse?cell=" + encodeURIComponent(ref) + "&page=" + encodeURIComponent(page));
  return {
    items: (data.items || []).map(toItem),
    hasMore: !!data.hasMore,
    next: data.hasMore ? String(Number(page) + 1) : undefined,
  };
}

function bare(ref) {
  const text = String(ref);
  const cut = text.indexOf(":");
  return cut >= 0 ? text.slice(cut + 1) : text;
}

export async function episodes(ref) {
  const data = await api("/api/episodes?code=" + encodeURIComponent(bare(ref)));
  return {
    series: { title: data.title || "" },
    episodes: (data.episodes || []).map((ep, index) => ({
      season: ep.season || 1,
      number: ep.number || index + 1,
      ref: String(ep.ref),
      title: ep.title || "Episodio " + (index + 1),
    })),
  };
}

export async function liveCategories() {
  const data = await api("/api/live/categories");
  return data.map((cat) => ({ id: String(cat.id), title: cat.title || "" }));
}

export async function liveChannels({ categoryId, cursor } = {}) {
  const page = cursor ? String(cursor) : "1";
  const data = await api(
    "/api/live/channels?category=" + encodeURIComponent(categoryId || "") + "&page=" + encodeURIComponent(page)
  );
  return {
    items: (data.items || []).map((ch) => ({
      id: String(ch.id),
      title: ch.title || "",
      ref: String(ch.ref),
      number: ch.number || undefined,
      categoryId: ch.categoryId || undefined,
    })),
    next: data.next || undefined,
  };
}

export async function guide({ channelIds } = {}) {
  const ids = (channelIds || []).join(",");
  const data = await api("/api/live/guide?ids=" + encodeURIComponent(ids));
  const out = [];
  for (const channel of data) {
    for (const program of channel.programs || []) {
      out.push({
        channelId: channel.channelId,
        title: program.title || "",
        start: (program.start || 0) * 1000,
        end: (program.stop || 0) * 1000,
        description: program.desc || undefined,
      });
    }
  }
  return out;
}

export async function resolve(ref) {
  const text = String(ref);
  const cut = text.indexOf(":");
  const kind = cut >= 0 ? text.slice(0, cut) : "movie";
  const code = cut >= 0 ? text.slice(cut + 1) : text;
  const data = await api("/api/resolve?code=" + encodeURIComponent(code) + "&kind=" + encodeURIComponent(kind));
  const url = data.playlist ? baseUrl() + data.playlist : data.url;
  const stream = {
    url,
    mime: "application/vnd.apple.mpegurl",
    headers: data.headers || {},
    signing: "request",
    signContext: JSON.stringify({ headers: data.headers || {} }),
  };
  if (data.subtitles && data.subtitles.length) stream.subtitles = data.subtitles;
  return stream;
}

// Kino llama sign() antes de cada peticion (playlist y segmentos). El servidor
// ya entrega los segmentos con su query firmada; solo hay que repetir las
// cabeceras del reproductor (User-Agent) en cada peticion.
export async function sign({ context }) {
  const ctx = JSON.parse(context || "{}");
  return { headers: ctx.headers || {} };
}

// ---------------------------------------------------------------------------
// Pantalla propia (apiVersion 14+)
// ---------------------------------------------------------------------------

const MAX_ITEMS = 48;
const PAGE_SIZE = 30;
const CAST_PAGE_SIZE = 24;
const MAX_CAST = 60;

function txt(value, style, extra) {
  const node = { type: "Text", text: String(value) };
  if (style) node.style = style;
  if (extra) Object.assign(node, extra);
  return node;
}

function iconButton(icon, label, labelEn, onPressed) {
  return { type: "IconButton", icon, labelText: label, labelTextEn: labelEn, onPressed };
}

function bar(opts) {
  const node = {
    type: "AppBar",
    mergeWithKinoBar: true,
    dense: true,
    title: opts.title,
    leading: opts.leading,
  };
  if (opts.actions && opts.actions.length) node.actions = opts.actions.slice(0, 4);
  return node;
}

function scaffold(appBar, body, onBack) {
  const node = { type: "Scaffold", appBar, body };
  if (onBack) node.onBack = onBack;
  return node;
}

function errorBlock(message) {
  return {
    type: "Column",
    key: "error",
    gap: 8,
    crossAxisAlignment: "center",
    children: [
      { type: "errorState", title: "No se pudo cargar", text: String(message || "Inténtalo de nuevo."), icon: "error" },
      { type: "ElevatedButton", key: "retry", labelText: "Reintentar", icon: "refresh", onPressed: "refresh" },
    ],
  };
}

function emptyBlock(title, text, icon, titleEn, textEn) {
  const node = { type: "emptyState", title, text, icon };
  if (titleEn) node.titleEn = titleEn;
  if (textEn) node.textEn = textEn;
  return node;
}

function trimItem(x) {
  const out = { id: String(x.id || x.ref || ""), title: x.title || "", kind: x.kind === "series" ? "series" : "movie" };
  if (x.ref) out.ref = String(x.ref);
  if (x.poster) out.poster = String(x.poster);
  if (x.backdrop) out.backdrop = String(x.backdrop);
  return out;
}

function safeItems(items) {
  return (Array.isArray(items) ? items : [])
    .filter((it) => it && it.id && it.title)
    .slice(0, MAX_ITEMS)
    .map(trimItem);
}

function canShowImage(url) {
  if (!url) return false;
  const text = String(url);
  if (/^https:\/\//i.test(text)) return true;
  return typeof kino !== "undefined" && kino.screen && kino.screen.httpImages === true;
}

function initials(name) {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean).slice(0, 2);
  const out = parts.map((word) => word.charAt(0)).join("").toUpperCase();
  return out || "?";
}

function avatarNode(person, radius) {
  const p = person || {};
  const node = {
    type: "CircleAvatar",
    text: initials(p.name),
    radius: radius || 24,
    labelText: String(p.name || ""),
  };
  if (p.profile && canShowImage(p.profile)) node.image = String(p.profile);
  return node;
}

function trimCast(items) {
  return (Array.isArray(items) ? items : [])
    .filter((p) => p && p.code && p.name)
    .slice(0, CAST_PAGE_SIZE)
    .map((p) => {
      const out = { code: String(p.code), name: String(p.name).slice(0, 120) };
      if (p.profile) out.profile = String(p.profile);
      return out;
    });
}

function trimDetail(d) {
  const data = d || {};
  const cast = trimCast(((data.casts || {}).items));
  const out = {
    code: String(data.code || ""),
    kind: data.kind === "series" ? "series" : "movie",
    ref: String(data.ref || ((data.kind === "series" ? "series" : "movie") + ":" + String(data.code || ""))),
    title: String(data.title || "").slice(0, 200),
    overview: String(data.overview || "").slice(0, 800),
    genres: (Array.isArray(data.genres) ? data.genres : []).slice(0, 4).map((g) => String(g).slice(0, 40)),
    casts: cast,
    castPage: Math.max(1, Number((data.casts || {}).page || 1)),
    castHasMore: !!((data.casts || {}).hasMore) && cast.length < MAX_CAST,
  };
  if (data.poster) out.poster = String(data.poster);
  if (data.backdrop) out.backdrop = String(data.backdrop);
  const rating = Number(data.rating);
  if (isFinite(rating) && rating > 0) out.rating = Math.round(rating * 10) / 10;
  const year = Number(data.year);
  if (isFinite(year) && year >= 1870 && year <= 2100) out.year = year;
  const runtime = Number(data.runtime);
  if (isFinite(runtime) && runtime > 0) out.runtime = runtime;
  if (data.adult === true) out.adult = true;
  return out;
}

function trimPerson(d) {
  const data = d || {};
  const out = {
    code: String(data.code || ""),
    name: String(data.name || "").slice(0, 120),
    biography: String(data.biography || "").slice(0, 450),
  };
  if (data.profile) out.profile = String(data.profile);
  if (data.birthday) out.birthday = String(data.birthday).slice(0, 40);
  if (data.placeOfBirth) out.placeOfBirth = String(data.placeOfBirth).slice(0, 80);
  return out;
}

function trimRows(rows) {
  return rows.slice(0, 6).map((row) => ({
    id: String(row.id),
    title: row.title || "",
    items: safeItems((row.items || []).slice(0, 15)),
  }));
}

function card(item, key) {
  return {
    type: "titleCard",
    key,
    item: trimItem(item),
    size: "medium",
    onTap: { event: "openTitle", arg: JSON.stringify(trimItem(item)) },
  };
}

function topCard(item, index) {
  const it = trimItem(item);
  const children = [];
  if (it.poster) {
    children.push({ type: "Image", url: it.poster, aspect: "2:3", fit: "cover", width: 120 });
  } else {
    children.push({ type: "Skeleton", shape: "card", width: 120, height: 160 });
  }
  children.push({
    type: "Text",
    text: String(index + 1),
    style: "h1",
    color: "primary",
    positioned: { left: 4, bottom: 4 },
  });
  return {
    type: "Stack",
    key: "top-" + index,
    onTap: { event: "openTitle", arg: JSON.stringify(it) },
    children,
  };
}

function topRow(rows) {
  const preferred = rows.find((row) => /m[aá]s vist|popular|estreno|novedad/i.test(row.title || ""));
  const items = preferred ? preferred.items : rows.flatMap((row) => row.items || []);
  return (items || []).slice(0, 10);
}

function buildTop10(movieRows, seriesRows) {
  const movies = topRow(movieRows);
  const series = topRow(seriesRows);
  const out = [];
  const seen = new Set();
  for (let i = 0; out.length < 10 && (i < movies.length || i < series.length); i += 1) {
    for (const entry of [movies[i], series[i]]) {
      if (entry && !seen.has(entry.ref)) {
        seen.add(entry.ref);
        out.push(trimItem(entry));
      }
    }
  }
  return out;
}

function rail(row, index) {
  const items = safeItems(row.items).slice(0, 16);
  if (!items.length) return null;
  return {
    type: "Column",
    key: "rail-" + index,
    gap: 8,
    children: [
      {
        type: "Row",
        gap: 8,
        mainAxisAlignment: "spaceBetween",
        crossAxisAlignment: "center",
        children: [
          txt(row.title || "", "h4", { maxLines: 1, flex: 1 }),
          {
            type: "TextButton",
            key: "more-" + index,
            labelText: "Ver más",
            onPressed: { event: "openList", arg: JSON.stringify({ source: "cell", id: row.id, title: row.title }) },
          },
        ],
      },
      {
        type: "SingleChildScrollView",
        direction: "horizontal",
        children: [{ type: "Row", gap: 8, children: items.map((it, j) => card(it, "c" + index + "-" + j)) }],
      },
    ],
  };
}

const SEARCH_ACTION = { event: "search" };

function searchField() {
  return {
    type: "TextField",
    key: "q",
    kind: "search",
    labelText: "Buscar en Stella TV",
    hintText: "Película o serie",
    maxLength: 200,
    trailingIcon: "search",
    trailingLabel: "Buscar",
    onSubmitted: SEARCH_ACTION,
    onTrailingTap: SEARCH_ACTION,
  };
}

function genreRail(genres) {
  const list = (genres || []).slice(0, 60);
  const cards = list.map((genre, index) => ({
    type: "Card",
    flush: true,
    key: "g-" + index,
    width: 160,
    onTap: { event: "genre", arg: genre },
    children: [{
      type: "Column", padding: 12, gap: 4, crossAxisAlignment: "start",
      children: [{ type: "Icon", name: "movie" }, txt(genre, "h5", { maxLines: 2 })],
    }],
  }));
  return {
    type: "SingleChildScrollView",
    direction: "horizontal",
    children: [{ type: "Row", gap: 8, children: cards }],
  };
}

function mainView(state) {
  const rows = Array.isArray(state.rows) ? state.rows : [];
  const genres = Array.isArray(state.genres) ? state.genres : [];
  const list = [];
  if (state.error) list.push(errorBlock(state.error));
  else if (!rows.length) list.push({ type: "Skeleton", shape: "card", width: 160 });
  else rows.forEach((row, i) => {
    const node = rail(row, i);
    if (node) list.push(node);
  });
  return scaffold(
    bar({
      title: "Stella TV",
      leading: iconButton("close", "Cerrar", "Close", { close: true }),
      actions: [iconButton("search", "Buscar", "Search", { ui: [{ focus: "q" }] })],
    }),
    {
      type: "SingleChildScrollView",
      children: [{
        type: "Column",
        padding: 16,
        gap: 12,
        children: [
          searchField(),
          {
            type: "TabBar",
            key: "tabs",
            divider: false,
            value: state.tab || "inicio",
            onChanged: "tab",
            tabs: [
              { value: "inicio", label: "Inicio" },
              { value: "movie", label: "Películas" },
              { value: "series", label: "Series" },
            ],
          },
          ...(state.top10 && state.top10.length
            ? [
                txt("Top 10", "h4"),
                {
                  type: "SingleChildScrollView",
                  direction: "horizontal",
                  children: [{ type: "Row", gap: 8, children: state.top10.map(topCard) }],
                },
              ]
            : []),
          txt("Categorías", "h5"),
          genreRail(genres),
          { type: "Column", key: "list", gap: 16, children: list },
        ],
      }],
    },
  );
}

function posterFallback(kind) {
  return {
    type: "Stack",
    color: "surface",
    children: [{ type: "Icon", name: kind === "series" ? "tv" : "movie" }],
  };
}

function posterTile(item, key) {
  const it = trimItem(item);
  const image = {
    type: "Image",
    aspect: "2:3",
    fit: "cover",
    alt: it.title || "",
    fallback: posterFallback(it.kind),
  };
  if (it.poster && canShowImage(it.poster)) image.url = it.poster;
  return {
    type: "Card",
    key,
    flush: true,
    gap: 0,
    onTap: { event: "openTitle", arg: JSON.stringify(it) },
    children: [
      image,
      {
        type: "Column",
        padding: 8,
        gap: 4,
        children: [txt(it.title || "Sin título", "caption", { maxLines: 2 })],
      },
    ],
  };
}

function posterGrid(items, key, prefix) {
  return {
    type: "GridView",
    key,
    columns: { compact: 2, medium: 3, expanded: 4 },
    gap: 8,
    children: items.map((it, i) => posterTile(it, prefix + i)),
  };
}

function moreButton(state) {
  const items = safeItems(state.items);
  if (!state.next || items.length >= MAX_ITEMS) return null;
  return {
    type: "ElevatedButton",
    key: "moreBtn",
    labelText: "Ver más",
    labelTextEn: "See more",
    icon: "expand_more",
    loading: state.loadingMore === true,
    onPressed: { event: "more" },
  };
}

function scrollKey(prefix, id) {
  const clean = String(id || "").replace(/[^A-Za-z0-9]/g, "").slice(0, 28);
  return prefix + clean;
}

function castCard(person, key) {
  return {
    type: "Card",
    key,
    width: 96,
    flush: true,
    onTap: { event: "openPerson", arg: JSON.stringify({ code: person.code, name: person.name }) },
    children: [
      {
        type: "Column",
        padding: 8,
        gap: 4,
        crossAxisAlignment: "center",
        children: [
          avatarNode(person, 28),
          txt(String(person.name || "").slice(0, 120), "caption", { maxLines: 2, textAlign: "center" }),
        ],
      },
    ],
  };
}

function detailMeta(detail) {
  const parts = [];
  if (detail.year) parts.push(String(detail.year));
  if (detail.runtime) parts.push(String(detail.runtime) + " min");
  if (detail.rating) parts.push(String(detail.rating) + "/10");
  if (detail.genres && detail.genres.length) parts.push(detail.genres.slice(0, 3).join(", "));
  return parts.join(" · ");
}

function detailView(state) {
  const detail = state.detail || {};
  const cast = Array.isArray(detail.casts) ? detail.casts : [];
  const playItem = {
    ref: detail.ref,
    kind: detail.kind === "series" ? "series" : "movie",
    id: detail.code,
    title: detail.title || "",
  };
  if (detail.adult === true) playItem.adult = true;
  const action = playItem.kind === "series" ? { go: { title: playItem } } : { go: { play: playItem } };

  const poster = {
    type: "Image",
    aspect: "2:3",
    fit: "cover",
    width: 120,
    alt: detail.title || "",
    fallback: posterFallback(playItem.kind),
  };
  if (detail.poster && canShowImage(detail.poster)) poster.url = detail.poster;

  const info = [txt(detail.title || "Sin título", "h3", { maxLines: 3 })];
  const meta = detailMeta(detail);
  if (meta) info.push(txt(meta, "caption", { color: "muted", maxLines: 2 }));

  const children = [
    {
      type: "Row",
      gap: 12,
      crossAxisAlignment: "start",
      children: [
        poster,
        { type: "Column", flex: 1, gap: 8, crossAxisAlignment: "start", children: info },
      ],
    },
    {
      type: "ElevatedButton",
      key: "playBtn",
      labelText: playItem.kind === "series" ? "Ver episodios" : "Reproducir",
      labelTextEn: playItem.kind === "series" ? "Episodes" : "Play",
      icon: playItem.kind === "series" ? "list" : "play",
      onPressed: action,
    },
  ];
  if (detail.overview) children.push(txt(detail.overview, "p", { maxLines: 6 }));
  children.push(txt("Reparto", "h4", { textEn: "Cast" }));
  if (cast.length) {
    children.push({
      type: "SingleChildScrollView",
      key: "castRail",
      direction: "horizontal",
      children: [{ type: "Row", gap: 8, children: cast.map((person, i) => castCard(person, "cast-" + i)) }],
    });
  } else {
    children.push(
      txt("No hay reparto registrado para este título.", "caption", {
        color: "muted",
        textEn: "No cast listed for this title.",
      })
    );
  }
  if (detail.castHasMore && cast.length < MAX_CAST) {
    children.push({
      type: "ElevatedButton",
      key: "moreCastBtn",
      labelText: "Ver más reparto",
      labelTextEn: "More cast",
      icon: "expand_more",
      onPressed: { event: "moreCast" },
    });
  }
  return scaffold(
    bar({
      title: String(detail.title || "Detalle").slice(0, 60),
      leading: iconButton("arrow_back", "Atrás", "Back", { event: "back" }),
    }),
    {
      type: "SingleChildScrollView",
      key: scrollKey("d", detail.code),
      children: [{ type: "Column", padding: 16, gap: 12, children }],
    },
    { event: "back" }
  );
}

function personView(state) {
  const person = state.person || {};
  const items = safeItems(state.items);
  const info = [txt(person.name || "Reparto", "h3", { maxLines: 2 })];
  const bits = [];
  if (person.birthday) bits.push(person.birthday);
  if (person.placeOfBirth) bits.push(person.placeOfBirth);
  if (bits.length) info.push(txt(bits.join(" · "), "caption", { color: "muted", maxLines: 2 }));

  const children = [
    {
      type: "Row",
      gap: 12,
      crossAxisAlignment: "center",
      children: [
        avatarNode(person, 40),
        { type: "Column", flex: 1, gap: 4, crossAxisAlignment: "start", children: info },
      ],
    },
  ];
  if (person.biography) children.push(txt(person.biography, "p", { maxLines: 5 }));
  children.push(txt("Películas y series", "h4", { textEn: "Movies and series" }));
  if (items.length) {
    children.push(posterGrid(items, "personWorks", "work-"));
  } else {
    children.push(
      txt("No hay películas ni series registradas.", "p", {
        color: "muted",
        textEn: "No movies or series listed.",
      })
    );
  }
  const more = moreButton(state);
  if (more) children.push(more);

  return scaffold(
    bar({
      title: String(person.name || "Reparto").slice(0, 60),
      leading: iconButton("arrow_back", "Atrás", "Back", { event: "back" }),
    }),
    {
      type: "SingleChildScrollView",
      key: scrollKey("p", person.code),
      children: [{ type: "Column", padding: 16, gap: 12, children }],
    },
    { event: "back" }
  );
}

function resultsView(state) {
  const items = safeItems(state.items);
  let body;
  if (state.listError) {
    body = errorBlock(state.listError);
  } else if (items.length) {
    const children = [posterGrid(items, "resultsGrid", "res-")];
    const more = moreButton(state);
    if (more) children.push(more);
    body = {
      type: "SingleChildScrollView",
      key: scrollKey("r", state.listArg || state.q),
      children: [{ type: "Column", padding: 12, gap: 12, children }],
    };
  } else {
    body = emptyBlock(
      "Sin resultados",
      "No encontramos nada con esa búsqueda.",
      "search",
      "No results",
      "Nothing matched that search."
    );
  }
  return scaffold(
    bar({
      title: String(state.q || "Resultados").slice(0, 60),
      leading: iconButton("arrow_back", "Atrás", "Back", { event: "back" }),
    }),
    body,
    { event: "back" }
  );
}

export async function screen({ state }) {
  const s = state || {};
  if (s.view === "detail") return detailView(s);
  if (s.view === "person") return personView(s);
  if (s.view === "results") return resultsView(s);
  return mainView(s);
}

async function loadFront() {
  const [rows, cats, movieRows, seriesRows] = await Promise.all([
    api("/api/home"),
    api("/api/categories"),
    api("/api/home?section=movie"),
    api("/api/home?section=series"),
  ]);
  return {
    rows: trimRows(rows),
    genres: (cats.genres || []).slice(0, 60),
    top10: buildTop10(movieRows, seriesRows),
    error: null,
  };
}

async function loadPage(kind, arg, page) {
  if (kind === "genre") {
    const data = await api("/api/category?name=" + encodeURIComponent(arg) + "&page=" + page + "&size=" + PAGE_SIZE);
    return { items: data.items || [], total: data.totalRows || 0, totalPage: data.totalPage || 1 };
  }
  if (kind === "cell") {
    const data = await api("/api/browse?cell=" + encodeURIComponent(arg) + "&page=" + page + "&size=" + PAGE_SIZE);
    return { items: data.items || [], total: 0, totalPage: data.hasMore ? page + 1 : page };
  }
  const data = await api("/api/search?q=" + encodeURIComponent(arg) + "&page=" + page + "&size=" + PAGE_SIZE);
  return { items: data.items || [], total: 0, totalPage: (data.items || []).length >= PAGE_SIZE ? page + 1 : page };
}

function currentFrame(state) {
  const view = state.view || "main";
  if (view === "results") {
    return {
      view: "results",
      listKind: state.listKind || "search",
      listArg: state.listArg || state.q || "",
      q: state.q || "",
    };
  }
  if (view === "detail") {
    const detail = state.detail || {};
    return { view: "detail", code: detail.code || "", kind: detail.kind || "movie" };
  }
  if (view === "person") {
    const person = state.person || {};
    return { view: "person", code: person.code || "", name: person.name || "" };
  }
  return { view: "main" };
}

function nextHistory(state) {
  const history = Array.isArray(state.history) ? state.history.slice() : [];
  history.push(currentFrame(state));
  return history.slice(-10);
}

export async function screenEvent(ev) {
  const name = ev.name;
  const state = ev.state || {};
  const value = ev.value;
  const arg = ev.arg;

  if (name === "open" || name === "refresh") {
    try {
      const front = await loadFront();
      return {
        state: Object.assign(
          {
            view: "main",
            history: [],
            detail: null,
            person: null,
            items: [],
            itemsOwner: null,
            listError: null,
            loadingMore: false,
          },
          front
        ),
      };
    } catch (e) {
      return { state: { view: "main", history: [], error: String((e && e.message) || e) } };
    }
  }

  if (name === "backHome") return { state: { view: "main", history: [] } };

  if (name === "tab") {
    const tab = String(value || "inicio");
    try {
      const rows = await api(tab === "inicio" ? "/api/home" : "/api/home?section=" + tab);
      return { state: { tab, rows: trimRows(rows), view: "main", error: null } };
    } catch (e) {
      return { state: { tab, error: String((e && e.message) || e), view: "main" } };
    }
  }

  if (name === "search" || name === "genre" || name === "openList") {
    let kind = "search";
    let target = String(value || "").trim();
    let title = target;
    if (name === "genre") {
      kind = "genre";
      target = String(value || arg || "");
      title = target;
    } else if (name === "openList") {
      let info;
      try {
        info = JSON.parse(arg);
      } catch (e) {
        return null;
      }
      kind = "cell";
      target = String(info.id || "");
      title = String(info.title || "Lista");
    }
    if (!target) return { ui: [{ hide: "loading" }] };
    try {
      const page = await loadPage(kind, target, 1);
      const items = page.items.map(trimItem);
      return {
        state: {
          view: "results",
          history: [{ view: "main" }],
          items,
          q: title,
          listKind: kind,
          listArg: target,
          page: 1,
          next: page.items.length >= PAGE_SIZE && items.length < MAX_ITEMS,
          itemsOwner: "results",
          loadingMore: false,
          listError: null,
        },
      };
    } catch (e) {
      return {
        state: {
          view: "results",
          history: [{ view: "main" }],
          items: [],
          q: title,
          listKind: kind,
          listArg: target,
          page: 1,
          next: false,
          itemsOwner: "results",
          loadingMore: false,
          listError: String((e && e.message) || e),
        },
      };
    }
  }

  if (name === "more") {
    const page = Number(state.page || 1) + 1;
    const items = Array.isArray(state.items) ? state.items.slice() : [];
    const isPerson = state.view === "person" || String(state.itemsOwner || "").startsWith("person:");
    try {
      if (isPerson) {
        const person = state.person || {};
        const code = String(person.code || state.listArg || "");
        if (!code) return null;
        const data = await api(
          "/api/person?code=" + encodeURIComponent(code) + "&page=" + page + "&size=" + PAGE_SIZE
        );
        const works = data.works || {};
        const added = (works.items || []).map(trimItem).filter((it) => it.id && it.title);
        const merged = items.concat(added).slice(0, MAX_ITEMS);
        return {
          state: {
            items: merged,
            page,
            next: !!works.hasMore && added.length > 0 && merged.length < MAX_ITEMS,
            loadingMore: false,
          },
        };
      }
      const data = await loadPage(state.listKind || "search", state.listArg || state.q, page);
      const added = data.items.map(trimItem);
      const merged = items.concat(added).slice(0, MAX_ITEMS);
      return {
        state: {
          items: merged,
          page,
          next: data.items.length >= PAGE_SIZE && merged.length < MAX_ITEMS,
          loadingMore: false,
          itemsOwner: "results",
        },
      };
    } catch (e) {
      return { state: { loadingMore: false }, toast: String((e && e.message) || e) };
    }
  }

  if (name === "openTitle") {
    let item;
    try {
      item = JSON.parse(arg);
    } catch (e) {
      return null;
    }
    const kind = item.kind === "series" || item.kind === "tv" ? "series" : "movie";
    const rawRef = String(item.ref || "");
    const cut = rawRef.indexOf(":");
    const code = String(cut >= 0 ? rawRef.slice(cut + 1) : item.id || rawRef || "");
    if (!code) return { toast: "No se pudo abrir el título." };
    try {
      const data = await api(
        "/api/title?code=" + encodeURIComponent(code) + "&kind=" + kind + "&page=1&size=" + CAST_PAGE_SIZE
      );
      const detail = trimDetail(data);
      if (!detail.code || !detail.title) return { toast: "No se pudo abrir el título." };
      return {
        state: {
          view: "detail",
          history: nextHistory(state),
          detail,
          detailError: null,
        },
      };
    } catch (e) {
      return { toast: String((e && e.message) || e) };
    }
  }

  if (name === "openPerson") {
    let info;
    try {
      info = JSON.parse(arg);
    } catch (e) {
      return null;
    }
    const code = String((info && info.code) || "");
    if (!code) return { toast: "No se pudo abrir la persona." };
    try {
      const data = await api(
        "/api/person?code=" + encodeURIComponent(code) + "&page=1&size=" + PAGE_SIZE
      );
      const person = trimPerson(data);
      if (!person.code || !person.name) return { toast: "No se pudo abrir la persona." };
      const works = data.works || {};
      const items = (works.items || []).map(trimItem).filter((it) => it.id && it.title);
      return {
        state: {
          view: "person",
          history: nextHistory(state),
          person,
          items,
          itemsOwner: "person:" + person.code,
          page: 1,
          next: !!works.hasMore && items.length < MAX_ITEMS,
          loadingMore: false,
          listError: null,
        },
      };
    } catch (e) {
      return { toast: String((e && e.message) || e) };
    }
  }

  if (name === "moreCast") {
    const detail = state.detail;
    if (!detail || !detail.code) return null;
    const page = Number(detail.castPage || 1) + 1;
    try {
      const data = await api(
        "/api/casts?code=" +
          encodeURIComponent(detail.code) +
          "&kind=" +
          encodeURIComponent(detail.kind || "movie") +
          "&page=" +
          page +
          "&size=" +
          CAST_PAGE_SIZE
      );
      const added = trimCast(data.items);
      const casts = (Array.isArray(detail.casts) ? detail.casts : []).concat(added).slice(0, MAX_CAST);
      const updated = Object.assign({}, detail, {
        casts,
        castPage: page,
        castHasMore: !!data.hasMore && added.length > 0 && casts.length < MAX_CAST,
      });
      return { state: { detail: updated } };
    } catch (e) {
      return { toast: String((e && e.message) || e) };
    }
  }

  if (name === "back") {
    const history = Array.isArray(state.history) ? state.history.slice() : [];
    if (!history.length) return { state: { view: "main", history: [] } };
    const prev = history.pop();
    if (!prev || prev.view === "main") return { state: { view: "main", history } };

    if (prev.view === "results") {
      const same =
        state.itemsOwner === "results" &&
        state.listKind === prev.listKind &&
        state.listArg === prev.listArg;
      if (same) {
        return { state: { view: "results", history, q: prev.q || state.q || "" } };
      }
      try {
        const page = await loadPage(prev.listKind || "search", prev.listArg || "", 1);
        const items = page.items.map(trimItem);
        return {
          state: {
            view: "results",
            history,
            items,
            q: prev.q || prev.listArg || "",
            listKind: prev.listKind || "search",
            listArg: prev.listArg || "",
            page: 1,
            next: page.items.length >= PAGE_SIZE && items.length < MAX_ITEMS,
            itemsOwner: "results",
            loadingMore: false,
            listError: null,
          },
        };
      } catch (e) {
        return {
          state: {
            view: "results",
            history,
            items: [],
            q: prev.q || "",
            listKind: prev.listKind || "search",
            listArg: prev.listArg || "",
            page: 1,
            next: false,
            itemsOwner: "results",
            loadingMore: false,
            listError: String((e && e.message) || e),
          },
        };
      }
    }

    if (prev.view === "detail") {
      const detail = state.detail || {};
      if (detail.code === prev.code && detail.kind === (prev.kind || "movie")) {
        return { state: { view: "detail", history } };
      }
      try {
        const data = await api(
          "/api/title?code=" +
            encodeURIComponent(prev.code || "") +
            "&kind=" +
            encodeURIComponent(prev.kind || "movie") +
            "&page=1&size=" +
            CAST_PAGE_SIZE
        );
        const loaded = trimDetail(data);
        if (!loaded.code || !loaded.title) return { toast: "No se pudo abrir el título." };
        return { state: { view: "detail", history, detail: loaded, detailError: null } };
      } catch (e) {
        return { toast: String((e && e.message) || e) };
      }
    }

    if (prev.view === "person") {
      const person = state.person || {};
      const same = person.code === prev.code && state.itemsOwner === "person:" + prev.code;
      if (same) return { state: { view: "person", history } };
      try {
        const data = await api(
          "/api/person?code=" + encodeURIComponent(prev.code || "") + "&page=1&size=" + PAGE_SIZE
        );
        const loaded = trimPerson(data);
        if (!loaded.code || !loaded.name) return { toast: "No se pudo abrir la persona." };
        const works = data.works || {};
        const items = (works.items || []).map(trimItem).filter((it) => it.id && it.title);
        return {
          state: {
            view: "person",
            history,
            person: loaded,
            items,
            itemsOwner: "person:" + loaded.code,
            page: 1,
            next: !!works.hasMore && items.length < MAX_ITEMS,
            loadingMore: false,
            listError: null,
          },
        };
      } catch (e) {
        return { toast: String((e && e.message) || e) };
      }
    }

    return { state: { view: "main", history } };
  }

  return null;
}
