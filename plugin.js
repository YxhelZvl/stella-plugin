// Stella TV para Kino.
// Habla con el servidor.

const URL_BASE = "https://homeless-wondering-pursuant-spread.trycloudflare.com";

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
// Pantalla propia (apiVersion 14)
// ---------------------------------------------------------------------------

function txt(value, style) {
  const node = { type: "Text", text: String(value) };
  if (style) node.style = style;
  return node;
}

function compactBar(title, opts) {
  const options = opts || {};
  return {
    type: "AppBar",
    mergeWithKinoBar: true,
    dense: true,
    title: title,
    leading: options.close
      ? { type: "IconButton", icon: "close", labelText: "Cerrar", labelTextEn: "Close", onPressed: { close: true } }
      : { type: "IconButton", icon: "arrow_back", labelText: "Atrás", labelTextEn: "Back", onPressed: { event: "back" } },
  };
}

function trimItem(x) {
  const out = { id: String(x.id || x.ref || ""), title: x.title || "", kind: x.kind === "series" ? "series" : "movie" };
  if (x.ref) out.ref = String(x.ref);
  if (x.poster) out.poster = String(x.poster);
  if (x.overview) out.overview = String(x.overview).slice(0, 300);
  if (x.source) out.source = String(x.source);
  return out;
}

function trimRows(rows) {
  return rows.slice(0, 6).map((row) => ({
    id: String(row.id),
    title: row.title || "",
    items: (row.items || []).slice(0, 15).map(trimItem),
  }));
}

function genreCard(label, icon, action, arg) {
  const tap = { event: action };
  if (arg !== undefined) tap.arg = arg;
  return {
    type: "Card",
    flush: true,
    onTap: tap,
    children: [
      {
        type: "Column",
        padding: 16,
        gap: 8,
        crossAxisAlignment: "start",
        children: [{ type: "Icon", name: icon }, txt(label, "h5")],
      },
    ],
  };
}

function genreCards(genres) {
  const shown = genres.length <= 24 ? genres.slice() : genres.slice(0, 23);
  const cards = shown.map((genre) => genreCard(genre, "movie", "genre", genre));
  if (genres.length > 24) cards.push(genreCard("Ver todas", "search", "genres"));
  return cards;
}

function mainScreen(state) {
  const rows = state.rows || [];
  const children = [
    {
      type: "TextField",
      key: "q",
      kind: "search",
      labelText: "Buscar en Stella",
      labelTextEn: "Search Stella",
      onSubmitted: "search",
    },
    txt("Categorías", "h5"),
    {
      type: "PageView",
      key: "genres",
      viewportFraction: 0.96,
      height: 96,
      children: genreCards(state.genres || []),
    },
  ];
  if (state.error) {
    children.push({
      type: "errorState",
      title: "No se pudo cargar",
      description: String(state.error),
      retry: { event: "reload" },
    });
  }
  for (const row of rows) {
    children.push({ type: "titleRail", title: row.title, items: row.items });
  }
  if (!rows.length && !state.error) {
    children.push({ type: "Skeleton", variant: "card", lines: 3 });
  }
  return {
    type: "Scaffold",
    appBar: compactBar("Stella TV", { close: true }),
    body: { type: "ListView", items: children },
  };
}

function listScreen(state) {
  const items = state.items || [];
  const children = items.map((x, index) => {
    const tile = {
      type: "ListTile",
      key: String(x.id || index),
      title: x.title || "",
      onTap: { event: "pick", arg: JSON.stringify(x) },
    };
    if (x.subtitle) tile.subtitle = x.subtitle;
    if (x.poster) tile.leading = { type: "Image", url: x.poster, aspect: "2:3", width: 40 };
    return tile;
  });
  if (!items.length) children.push({ type: "emptyState", title: "Sin resultados" });
  return {
    type: "Scaffold",
    appBar: compactBar(state.title || "Stella TV"),
    body: { type: "ListView", items: children },
  };
}

function detailScreen(state) {
  const d = state.detail || {};
  const children = [];
  if (d.poster) children.push({ type: "Image", url: d.poster, aspect: "2:3", fit: "contain" });
  children.push(txt(d.title || "", "h4"));
  if (d.overview) children.push(txt(d.overview, "p"));
  children.push({
    type: "ElevatedButton",
    labelText: "Reproducir",
    labelTextEn: "Play",
    onPressed: { go: { play: { ref: d.ref, kind: d.kind || "movie", id: d.id, title: d.title } } },
  });
  if (d.kind === "series" && d.ref) {
    children.push({
      type: "ElevatedButton",
      labelText: "Episodios",
      labelTextEn: "Episodes",
      onPressed: { event: "episodes", arg: d.ref },
    });
  }
  return {
    type: "Scaffold",
    appBar: compactBar(d.title || "Detalle"),
    body: { type: "SingleChildScrollView", children },
  };
}

export async function screen({ state, route }) {
  const s = state || {};
  const name = (route && route.name) || "main";
  if (name === "list") return listScreen(s);
  if (name === "detail") return detailScreen(s);
  return mainScreen(s);
}

function openGenre(name) {
  if (!name) return null;
  // Kino abre su lista "Ver más" y pagina llamando a browse("genre:<nombre>", cursor).
  return { go: { browse: { ref: "genre:" + name, title: name } } };
}

export async function screenEvent(ev) {
  const name = ev.name;
  const value = ev.value;
  const arg = ev.arg;

  if (name === "open" || name === "reload") {
    try {
      const [rows, cats] = await Promise.all([api("/api/home"), api("/api/categories")]);
      return {
        state: { rows: trimRows(rows), genres: (cats.genres || []).slice(0, 60), error: null },
      };
    } catch (e) {
      return { state: { error: String((e && e.message) || e) } };
    }
  }

  if (name === "back") return { route: { pop: true } };

  if (name === "search") {
    const q = String(value || "").trim();
    if (!q) return null;
    try {
      const data = await api("/api/search?q=" + encodeURIComponent(q));
      const items = (data.items || []).map((x) => trimItem(Object.assign({ source: "vod" }, x)));
      const channels = await api("/api/live/channels?size=1000");
      for (const ch of channels.items || []) {
        if (String(ch.title).toLowerCase().includes(q.toLowerCase())) {
          items.push({ id: String(ch.id), ref: "live:" + ch.ref, title: ch.title, kind: "movie", source: "live" });
        }
      }
      return { state: { items: items.slice(0, 60), title: "Buscar: " + q }, route: { push: "list" } };
    } catch (e) {
      return { toast: String((e && e.message) || e) };
    }
  }

  if (name === "genre") {
    return openGenre(String(arg || ""));
  }

  if (name === "genres") {
    const genres = ((ev.state || {}).genres) || [];
    if (!genres.length) return null;
    return {
      state: { items: genres.map((g) => ({ id: g, title: g, source: "genre" })), title: "Categorías" },
      route: { push: "list" },
    };
  }

  if (name === "pick") {
    let picked;
    try {
      picked = JSON.parse(arg);
    } catch (e) {
      return null;
    }
    if (picked.source === "genre") return openGenre(picked.title);
    try {
      if (picked.source === "live-cat") {
        const page = await api("/api/live/channels?category=" + encodeURIComponent(picked.id) + "&size=500");
        return {
          state: {
            items: (page.items || []).map((ch) => ({ id: String(ch.id), ref: "live:" + ch.ref, title: ch.title, kind: "movie", source: "live" })),
            title: picked.title,
          },
          route: { push: "list" },
        };
      }
      if (picked.source === "cell") {
        const page = await api("/api/browse?cell=" + encodeURIComponent(picked.id));
        return {
          state: { items: (page.items || []).map((x) => trimItem(Object.assign({ source: "vod" }, x))), title: picked.title },
          route: { push: "list" },
        };
      }
      return { state: { detail: picked }, route: { push: "detail" } };
    } catch (e) {
      return { toast: String((e && e.message) || e) };
    }
  }

  if (name === "episodes") {
    try {
      const data = await api("/api/episodes?code=" + encodeURIComponent(arg));
      const items = (data.episodes || []).map((ep) => ({
        id: String(ep.ref),
        ref: "episode:" + ep.ref,
        title: "T" + ep.season + " E" + ep.number + " · " + ep.title,
        kind: "movie",
        source: "vod",
      }));
      return { state: { items, title: "Episodios" }, route: { push: "list" } };
    } catch (e) {
      return { toast: String((e && e.message) || e) };
    }
  }

  return null;
}
