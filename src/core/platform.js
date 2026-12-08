// Adaptador de plataforma: escritorio (Electron), Android (Capacitor) y navegador
// MultimediaMX — Copyright (C) 2026 Santiago Miguel — GPL-3.0-or-later
import { isUrl, parseM3U, writeM3U } from './m3u.js';
import { registerPlugin, CapacitorHttp } from '@capacitor/core';

const MediaLibrary = registerPlugin('MediaLibrary');

const AUDIO_EXT = ['mp3', 'flac', 'ogg', 'oga', 'opus', 'm4a', 'm4b', 'aac', 'wav', 'wma', 'ape', 'aif', 'aiff', 'aifc', 'alac', 'mka', 'ac3', 'eac3', 'dts', 'wv', 'tta', 'mpc', 'amr', 'au', 'caf', 'spx', 'mp2', 'mid', 'midi', 'weba', 'dsf', 'dff'];
const VIDEO_EXT = ['mp4', 'm4v', 'mkv', 'webm', 'avi', 'mov', 'qt', 'wmv', 'asf', 'flv', 'f4v', 'mpg', 'mpeg', 'mpe', 'm2v', 'ts', 'm2ts', 'mts', 'vob', '3gp', '3g2', 'ogv', 'rm', 'rmvb', 'divx', 'xvid', 'dv', 'mxf'];
export const extOf = (p) => (String(p).split(/[?#]/)[0].match(/\.([a-z0-9]+)$/i)?.[1] || '').toLowerCase();
export const kindOf = (p) => VIDEO_EXT.includes(extOf(p)) ? 'video' : AUDIO_EXT.includes(extOf(p)) ? 'audio' : (isUrl(p) ? 'stream' : null);
export const baseName = (p) => decodeURIComponent(String(p).split(/[?#]/)[0].split(/[\\/]/).pop() || p);
export const ACCEPT = [...AUDIO_EXT, ...VIDEO_EXT].map((e) => '.' + e).join(',') + ',audio/*,video/*';

function pickFiles(accept, multiple = true) {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = multiple;
    input.style.display = 'none';
    document.body.appendChild(input);
    input.addEventListener('change', () => { resolve([...input.files]); input.remove(); }, { once: true });
    input.addEventListener('cancel', () => { resolve([]); input.remove(); }, { once: true });
    input.click();
  });
}

/** Convierte el contenido de un archivo .m3u en una lista; con path, las rutas relativas se resuelven desde su carpeta. */
function playlistFromBytes(buf, fileName, path) {
  let text = new TextDecoder('utf-8').decode(buf);
  if (text.includes('\uFFFD')) text = new TextDecoder('latin1').decode(buf);
  const parsed = parseM3U(text);
  const dir = path ? path.replace(/[\\/][^\\/]*$/, '') : null;
  const items = parsed.items.map((it) => {
    let location = it.location.replace(/^file:\/\//i, '');
    if (dir && !isUrl(location) && !location.startsWith('/')) location = `${dir}/${location.replace(/\\/g, '/').replace(/^\.\//, '')}`;
    return { ...it, location, remote: isUrl(location), exists: isUrl(location) || location.startsWith('/') };
  });
  return { name: parsed.name || fileName.replace(/\.m3u8?$/i, ''), path, items };
}

function download(name, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'audio/x-mpegurl' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// Lectura de etiquetas en el navegador / Android
async function parseBlobMeta(blob) {
  try {
    const mm = await import('music-metadata');
    const meta = await mm.parseBlob(blob, { duration: false, skipCovers: false });
    const c = meta.common;
    let cover = null;
    const pic = c.picture?.[0];
    if (pic) {
      const b = new Blob([pic.data], { type: pic.format });
      cover = await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.onerror = () => r(null); fr.readAsDataURL(b); });
    }
    const l = c.lyrics?.[0];
    return {
      title: c.title || null, artist: c.artist || null, album: c.album || null, year: c.year || null,
      duration: meta.format.duration || null, cover,
      lyrics: typeof l === 'string' ? l : l?.text || null
    };
  } catch {
    return {};
  }
}

// Lee solo el principio del archivo (etiquetas) sin descargarlo completo
async function parseStreamMeta(url) {
  const ctrl = new AbortController();
  const res = await fetch(url, { signal: ctrl.signal });
  if (!res.ok || !res.body) { ctrl.abort(); return {}; }
  try {
    const mm = await import('music-metadata');
    const size = Number(res.headers.get('content-length')) || undefined;
    const meta = await mm.parseWebStream(res.body, { mimeType: res.headers.get('content-type') || undefined, size }, { duration: false, skipPostHeaders: true });
    const c = meta.common;
    let cover = null;
    const pic = c.picture?.[0];
    if (pic) {
      const b = new Blob([pic.data], { type: pic.format });
      cover = await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.onerror = () => r(null); fr.readAsDataURL(b); });
    }
    const l = c.lyrics?.[0];
    return { title: c.title || null, artist: c.artist || null, album: c.album || null, year: c.year || null, duration: meta.format.duration || null, cover, lyrics: typeof l === 'string' ? l : l?.text || null };
  } finally {
    ctrl.abort();
  }
}

// ------------------------------------------------------------------ Escritorio
function desktop() {
  const m = window.mmx;
  const scanCb = new Map();
  m.onScanProgress?.((p) => scanCb.get(p.id)?.(p.found, p.dir));
  return {
    name: 'desktop',
    canTranscode: true,
    canScanFolders: true,
    canRevealFiles: true,
    async pickMedia() { return (await m.openFiles()).map((p) => ({ src: p })); },
    async pickFolder() { return (await m.openFolder()).map((p) => ({ src: p })); },
    async scanDevice() { return null; },
    canScanDrives: true,
    canTrash: true,
    async listDrives() { return m.listDrives(); },
    async findMedia(roots, onProgress) {
      const id = Math.random().toString(36).slice(2);
      scanCb.set(id, onProgress);
      try { return (await m.findMedia({ id, roots })).map((p) => ({ src: p })); } finally { scanCb.delete(id); }
    },
    cancelScan: () => m.cancelScan(),
    trash: (paths) => m.trashFiles(paths),
    onDrivesChanged() {},
    scanFolderPath: async (p) => (await m.scanFolder(p)).map((src) => ({ src })),
    async importPlaylists() { return m.openPlaylist(); },
    async readPlaylistPath(p) { return m.readPlaylist(p); },
    async savePlaylist(name, items, relative) { return m.savePlaylist({ name, items, relative }); },
    probe: (src) => m.probe(src),
    sourceUrl: (opts) => m.sourceUrl(opts),
    meta: (src) => m.meta(src),
    sidecars: (src) => m.sidecars(src),
    extractSubtitle: (input, index) => m.extractSubtitle({ input, index }),
    exists: (src) => m.exists(src),
    reveal: (src) => m.reveal(src),
    openExternal: (url) => m.openExternal(url),
    async httpGet(url) { return m.httpGet(url); },
    peek: (url) => m.httpPeek(url),
    proxyUrl: null,
    pathForFile: (f) => m.pathForFile(f),
    takePending: () => m.takePending(),
    onOpenFiles: (cb) => m.onOpenFiles(cb),
    info: () => m.appInfo(),
    setFullscreen: (v) => m.setFullscreen(v),
    setMini: (v) => m.setMini(v),
    setAlwaysOnTop: (v) => m.setAlwaysOnTop(v)
  };
}

// ------------------------------------------------------------------ Navegador / Android
const blobs = new Map(); // id efímero -> File

function web(cap) {
  const native = !!cap;
  let srv = null;
  // En Android los archivos se sirven desde un servidor local del complemento nativo (con soporte de Range)
  const fileSrc = async (p) => {
    srv = srv || await MediaLibrary.server();
    return `http://127.0.0.1:${srv.port}/f?k=${srv.token}&p=${encodeURIComponent(p.replace(/^file:\/\//, ''))}`;
  };

  const urlFor = async (src) => {
    if (isUrl(src)) return src;
    if (src.startsWith('blob:') || src.startsWith('data:')) return src;
    if (src.startsWith('mem:')) { const f = blobs.get(src); return f ? URL.createObjectURL(f) : null; }
    return native ? fileSrc(src) : src;
  };

  const fromFiles = (files) => files.map((f) => {
    const id = `mem:${crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36)}`;
    blobs.set(id, f);
    return { src: id, name: f.name, ephemeral: true };
  });

  return {
    name: native ? 'android' : 'web',
    canTranscode: false,
    canScanFolders: false,
    canScanDevice: native,
    canRevealFiles: false,
    async pickMedia() { return fromFiles(await pickFiles(ACCEPT)); },
    async pickFolder() { return []; },
    async scanDevice() {
      const ML = MediaLibrary;
      const perm = await ML.requestAccess().catch(() => null);
      if (!perm || (perm.audio !== 'granted' && perm.video !== 'granted')) return { denied: true };
      const r = await ML.scan();
      return (r.items || []).map((it) => ({
        src: it.path, title: it.title || null, artist: it.artist && it.artist !== '<unknown>' ? it.artist : null,
        album: it.album || null, duration: it.duration ? it.duration / 1000 : null, kind: it.isVideo ? 'video' : 'audio'
      }));
    },
    canScanDrives: native,
    canTrash: false,
    async listDrives() {
      if (!native) return [];
      const r = await MediaLibrary.volumes().catch(() => ({ volumes: [] }));
      return (r.volumes || []).map((v) => ({ path: v.path, label: v.label || v.path, type: 'drive', removable: !!v.removable, primary: !!v.primary }));
    },
    async findMedia(roots, onProgress) {
      if (!native) return [];
      const perm = await MediaLibrary.requestAccess().catch(() => null);
      if (!perm || (perm.audio !== 'granted' && perm.video !== 'granted')) return { denied: true };
      const h = onProgress ? await MediaLibrary.addListener('scanProgress', (p) => onProgress(p.found, '')) : null;
      try {
        // 1) índice de medios del sistema (rápido, con etiquetas) y 2) recorrido de las unidades elegidas
        const idx = roots.includes('*mediastore') ? await this.scanDevice() : [];
        const r = await MediaLibrary.scanFolders({ paths: roots.filter((x) => x !== '*mediastore') });
        const walked = (r.items || []).map((it) => ({ src: it.path, kind: it.isVideo ? 'video' : 'audio' }));
        return [...(Array.isArray(idx) ? idx : []), ...walked];
      } finally { h?.remove(); }
    },
    async cancelScan() {},
    async trash() { return { ok: [], failed: [] }; },
    onDrivesChanged(cb) { if (native) MediaLibrary.addListener('volumesChanged', cb).catch?.(() => {}); },
    scanFolderPath: null,
    async importPlaylists() {
      const files = await pickFiles('.m3u,.m3u8,audio/x-mpegurl,application/vnd.apple.mpegurl,audio/mpegurl');
      const out = [];
      for (const f of files) out.push(playlistFromBytes(new Uint8Array(await f.arrayBuffer()), f.name, null));
      return out;
    },
    /** Android: busca archivos .m3u / .m3u8 en el índice del sistema y en las unidades (sin abrir el selector del sistema). */
    canBrowsePlaylists: native,
    async findPlaylists() {
      if (!native) return [];
      const perm = await MediaLibrary.requestAccess().catch(() => null);
      if (!perm || (perm.audio !== 'granted' && perm.video !== 'granted')) return { denied: true };
      const vols = await this.listDrives().catch(() => []);
      const r = await MediaLibrary.findPlaylists({ paths: vols.map((v) => v.path) }).catch(() => ({ items: [] }));
      return (r.items || []).sort((a, b) => (b.modified || 0) - (a.modified || 0));
    },
    async readPlaylistPath(p) {
      if (!native) return null;
      const res = await fetch(await fileSrc(p));
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return playlistFromBytes(new Uint8Array(await res.arrayBuffer()), baseName(p), p);
    },
    async savePlaylist(name, items) {
      const text = writeM3U(name, items);
      const fname = `${(name || 'Lista').replace(/[\\/:*?"<>|]/g, '_')}.m3u8`;
      if (native) {
        const { Filesystem } = await import('@capacitor/filesystem');
        await Filesystem.writeFile({ path: `MultimediaMX/${fname}`, data: text, directory: 'DOCUMENTS', encoding: 'utf8', recursive: true });
        return `Documents/MultimediaMX/${fname}`;
      }
      download(fname, text);
      return fname;
    },
    async probe(src) {
      const k = kindOf(src) || (blobs.get(src)?.type?.startsWith('video') ? 'video' : 'audio');
      return { ok: false, decision: { mode: 'native', audioOnly: k !== 'video' }, audio: [], subtitles: [] };
    },
    async sourceUrl({ input }) { return urlFor(input); },
    async meta(src) {
      if (isUrl(src)) return {};
      try {
        if (src.startsWith('mem:')) return parseBlobMeta(blobs.get(src));
        if (kindOf(src) === 'video') return {};
        return parseStreamMeta(await urlFor(src));
      } catch { return {}; }
    },
    async sidecars(src) {
      const out = { lrc: null, subtitles: [] };
      if (!native || isUrl(src) || src.startsWith('mem:')) return out;
      const stem = src.replace(/\.[^./]+$/, '');
      for (const [e, key] of [['lrc', 'lrc'], ['srt', 'sub'], ['vtt', 'sub']]) {
        try {
          const r = await fetch(await fileSrc(`${stem}.${e}`));
          if (!r.ok) continue;
          const text = await r.text();
          if (key === 'lrc') out.lrc = text; else out.subtitles.push({ label: 'Externo', format: e, text });
        } catch { /* no existe */ }
      }
      return out;
    },
    async extractSubtitle() { return null; },
    async exists(src) { return !src.startsWith('mem:') || blobs.has(src); },
    async reveal() {},
    openExternal: (url) => window.open(url, '_blank'),
    async peek(url) {
      if (native) return MediaLibrary.peek({ url });
      try {
        const r = await fetch(url);
        const ct = r.headers.get('content-type') || '';
        if (/^(audio|video)\//.test(ct) && !/mpegurl/.test(ct)) return { ok: r.ok, status: r.status, contentType: ct, finalUrl: r.url, text: null, binary: true };
        return { ok: r.ok, status: r.status, contentType: ct, finalUrl: r.url, text: await r.text(), binary: false };
      } catch (e) { return { ok: false, status: 0, error: String(e) }; }
    },
    proxyUrl: native ? async (url) => {
      srv = srv || await MediaLibrary.server();
      return `http://127.0.0.1:${srv.port}/p?k=${srv.token}&u=${encodeURIComponent(url)}`;
    } : null,
    async deviceInfo() { return native ? MediaLibrary.deviceInfo().catch(() => ({})) : {}; },
    keepAwake(on) { if (native) MediaLibrary.keepAwake({ on: !!on }).catch(() => {}); },
    async httpGet(url) {
      try {
        if (native) {
          const r = await CapacitorHttp.get({ url, headers: { 'User-Agent': `MultimediaMX/${__APP_VERSION__} (https://github.com/chago2850-blip/MultimediaMX)` }, responseType: 'text' });
          return { ok: r.status >= 200 && r.status < 300, status: r.status, text: typeof r.data === 'string' ? r.data : JSON.stringify(r.data) };
        }
        const r = await fetch(url);
        return { ok: r.ok, status: r.status, text: await r.text() };
      } catch (e) {
        return { ok: false, status: 0, error: String(e) };
      }
    },
    pathForFile: () => null,
    adoptFiles: (files) => fromFiles(files),
    async takePending() { return []; },
    onOpenFiles() {},
    async info() { return { version: __APP_VERSION__, platform: native ? 'android' : 'web' }; },
    async setFullscreen(v) {
      try { if (v) await document.documentElement.requestFullscreen(); else if (document.fullscreenElement) await document.exitFullscreen(); } catch {}
    },
    async setMini() {},
    async setAlwaysOnTop() {}
  };
}

export const platform = window.mmx ? desktop() : web(window.Capacitor?.isNativePlatform?.() ? window.Capacitor : null);
