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

const MAX_ITEMS = 100;
const PAGE_SIZE = 30;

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

function emptyBlock(title, text, icon) {
  return { type: "emptyState", title, text, icon };
}

function trimItem(x) {
  const out = { id: String(x.id || x.ref || ""), title: x.title || "", kind: x.kind === "series" ? "series" : "movie" };
  if (x.ref) out.ref = String(x.ref);
  if (x.poster) out.poster = String(x.poster);
  if (x.backdrop) out.backdrop = String(x.backdrop);
  if (x.overview) out.overview = String(x.overview).slice(0, 300);
  return out;
}

function safeItems(items) {
  return (Array.isArray(items) ? items : [])
    .filter((it) => it && it.id && it.title)
    .slice(0, MAX_ITEMS)
    .map(trimItem);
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

function resultsView(state) {
  const items = safeItems(state.items);
  const kids = items.map((it, i) => card(it, "r-" + i));
  if (state.next && items.length < MAX_ITEMS) {
    kids.push({
      type: "ElevatedButton",
      key: "moreBtn",
      labelText: "Ver más",
      icon: "expand_more",
      loading: state.loadingMore === true,
      onPressed: { event: "more" },
    });
  }
  const body = state.error
    ? errorBlock(state.error)
    : items.length
      ? {
          type: "Column",
          key: "results",
          padding: 12,
          gap: 12,
          children: [
            {
              type: "titleGrid",
              key: "resultsGrid",
              columns: { compact: 2, medium: 3, expanded: 4 },
              items,
            },
            ...kids.filter((k) => k.type === "ElevatedButton"),
          ],
        }
      : emptyBlock("Sin resultados", "No encontramos nada con esa búsqueda.", "search");
  return scaffold(
    bar({
      title: String(state.q || "Resultados").slice(0, 60),
      leading: iconButton("arrow_back", "Atrás", "Back", { event: "backHome" }),
    }),
    body,
    { event: "backHome" },
  );
}

export async function screen({ state }) {
  const s = state || {};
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

export async function screenEvent(ev) {
  const name = ev.name;
  const state = ev.state || {};
  const value = ev.value;
  const arg = ev.arg;

  if (name === "open" || name === "refresh") {
    try {
      return { state: Object.assign({ view: "main" }, await loadFront()) };
    } catch (e) {
      return { state: { error: String((e && e.message) || e) } };
    }
  }

  if (name === "backHome") return { state: { view: "main" } };

  if (name === "tab") {
    const tab = String(value || "inicio");
    try {
      const rows = await api(tab === "inicio" ? "/api/home" : "/api/home?section=" + tab);
      return { state: { tab, rows: trimRows(rows), view: "main" } };
    } catch (e) {
      return { state: { tab, error: String((e && e.message) || e) } };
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
      return {
        state: {
          view: "results",
          items: page.items.map(trimItem),
          q: title,
          listKind: kind,
          listArg: target,
          page: 1,
          next: page.items.length >= PAGE_SIZE,
          error: null,
        },
      };
    } catch (e) {
      return {
        state: { view: "results", items: [], q: title, error: String((e && e.message) || e) },
      };
    }
  }

  if (name === "more") {
    const page = Number(state.page || 1) + 1;
    const items = Array.isArray(state.items) ? state.items.slice() : [];
    try {
      const data = await loadPage(state.listKind || "search", state.listArg || state.q, page);
      const merged = items.concat(data.items.map(trimItem)).slice(0, MAX_ITEMS);
      return {
        state: {
          items: merged,
          page,
          next: data.items.length >= PAGE_SIZE && merged.length < MAX_ITEMS,
          loadingMore: false,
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
    const kind = item.kind === "series" ? "series" : "movie";
    return { go: { title: { ref: item.ref, kind, id: item.id, title: String(item.title || "").slice(0, 200) } } };
  }

  return null;
}
