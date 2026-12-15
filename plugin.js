// Stella TV para Kino.
// Habla con el servidor.

const URL_BASE = "https://find-pillow-tone-porcelain.trycloudflare.com";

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
