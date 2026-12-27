import type { AudioSource, Song } from '../types/music.ts';

export const MAX_DECOMPRESSED_BYTES = 2 * 1024 * 1024; // 2 MB guard

export const SHAREABLE_SOURCES = new Set<string>([
  'ONLINE_JIOSAAVN',
  'ONLINE_AUDIUS',
  'ONLINE_OPENVERSE',
  'ONLINE_ARCHIVE',
  'ONLINE_YT_MUSIC',
  'ONLINE_MUSICBRAINZ',
]);

export interface CompactShareTrack {
  i?: string;
  o?: string;
  t: string;
  r?: string;
  b?: string;
  d?: number;
  u?: string;
}

export interface CompactSharePlaylistPayload {
  f: 'beatzz';
  v: 1;
  t: string;
  a?: string;
  s: CompactShareTrack[];
}

export interface DecodedShareTrack {
  song: Song;
  isDirectMatch: boolean;
}

export interface DecodedBeatzzPlaylist {
  title: string;
  coverUrl?: string;
  rawPayload: string;
  tracks: DecodedShareTrack[];
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(b64url: string): Uint8Array {
  let b64 = b64url.trim().replace(/-/g, '+').replace(/_/g, '/');
  const pad = b64.length % 4;
  if (pad === 2) b64 += '==';
  else if (pad === 3) b64 += '=';
  else if (pad === 1) throw new Error('Invalid Base64URL payload length');
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function gzipCompress(utf8Bytes: Uint8Array): Promise<Uint8Array> {
  if (typeof CompressionStream === 'undefined') {
    throw new Error('Browser CompressionStream("gzip") is unavailable');
  }
  const stream = new CompressionStream('gzip');
  const writer = stream.writable.getWriter();
  await writer.write(utf8Bytes as BufferSource);
  await writer.close();

  const reader = stream.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      total += value.byteLength;
    }
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

async function gzipDecompressWithLimit(
  compressedBytes: Uint8Array,
  maxBytes = MAX_DECOMPRESSED_BYTES
): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('Browser DecompressionStream("gzip") is unavailable');
  }
  const stream = new DecompressionStream('gzip');
  const writer = stream.writable.getWriter();
  const writePromise = writer
    .write(compressedBytes as BufferSource)
    .then(() => writer.close())
    .catch(() => {});

  const reader = stream.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new Error('Playlist payload exceeds maximum allowed size (2 MB)');
      }
      chunks.push(value);
    }
  }
  await writePromise;

  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

function sanitizeHttpsUrl(url?: string): string | undefined {
  if (!url) return undefined;
  const trimmed = url.trim();
  if (trimmed.startsWith('https://')) return trimmed;
  return undefined;
}

function mapSourceToShareOrigin(source: AudioSource): string | undefined {
  if (source === 'ONLINE_YTMUSIC') return 'ONLINE_YT_MUSIC';
  if (SHAREABLE_SOURCES.has(source)) return source;
  return undefined; // LOCAL, ONLINE_SUPABASE, etc. are omitted
}

function mapShareOriginToSource(origin?: string): AudioSource | null {
  if (!origin) return null;
  if (origin === 'ONLINE_YT_MUSIC' || origin === 'ONLINE_YTMUSIC') return 'ONLINE_YTMUSIC';
  if (SHAREABLE_SOURCES.has(origin)) return origin as AudioSource;
  return null;
}

function extractRawTrackId(song: Song): string | undefined {
  if (song.externalId?.trim()) return song.externalId.trim();
  const id = song.id?.trim();
  if (!id) return undefined;
  if (id.startsWith('saavn_')) return id.slice('saavn_'.length);
  if (id.startsWith('audius_')) return id.slice('audius_'.length);
  if (id.startsWith('openverse_')) return id.slice('openverse_'.length);
  if (id.startsWith('archive_')) return id.slice('archive_'.length);
  if (id.startsWith('ytm_')) return id.slice('ytm_'.length);
  if (id.startsWith('mb_')) return id.slice('mb_'.length);
  return id;
}

function buildPrefixedWebId(source: AudioSource, rawId: string): string {
  switch (source) {
    case 'ONLINE_JIOSAAVN':
      return rawId.startsWith('saavn_') ? rawId : `saavn_${rawId}`;
    case 'ONLINE_AUDIUS':
      return rawId.startsWith('audius_') ? rawId : `audius_${rawId}`;
    case 'ONLINE_OPENVERSE':
      return rawId.startsWith('openverse_') ? rawId : `openverse_${rawId}`;
    case 'ONLINE_ARCHIVE':
      return rawId.startsWith('archive_') ? rawId : `archive_${rawId}`;
    case 'ONLINE_YTMUSIC':
      return rawId.startsWith('ytm_') ? rawId : `ytm_${rawId}`;
    case 'ONLINE_MUSICBRAINZ':
      return rawId.startsWith('mb_') ? rawId : `mb_${rawId}`;
    default:
      return rawId;
  }
}

export function buildCompactPlaylistPayload(playlist: {
  name: string;
  artworkUrl?: string;
  songs: Song[];
}): CompactSharePlaylistPayload {
  const title = playlist.name.trim() || 'Beatzz Playlist';
  const coverHttps = sanitizeHttpsUrl(playlist.artworkUrl);

  const tracks: CompactShareTrack[] = [];
  for (const song of playlist.songs) {
    const t = song.title?.trim();
    if (!t) continue;

    const shareOrigin = mapSourceToShareOrigin(song.source);
    const rawId = shareOrigin ? extractRawTrackId(song) : undefined;

    const item: CompactShareTrack = { t };

    // Security/Privacy: only attach i + o for allowed shareable online sources
    if (shareOrigin && rawId) {
      item.i = rawId;
      item.o = shareOrigin;
    }

    const r = song.artist?.trim();
    if (r && r.toLowerCase() !== 'unknown artist') {
      item.r = r;
    }
    const b = song.album?.trim();
    if (b) {
      item.b = b;
    }
    const dSec = song.durationMs > 0 ? Math.round(song.durationMs / 1000) : 0;
    if (dSec > 0) {
      item.d = dSec;
    }
    const u = sanitizeHttpsUrl(song.artworkUrl);
    if (u) {
      item.u = u;
    }

    tracks.push(item);
  }

  const payload: CompactSharePlaylistPayload = {
    f: 'beatzz',
    v: 1,
    t: title,
    s: tracks,
  };
  if (coverHttps) {
    payload.a = coverHttps;
  }
  return payload;
}

export async function encodeBeatzzPayloadToken(playlist: {
  name: string;
  artworkUrl?: string;
  songs: Song[];
}): Promise<string> {
  const payload = buildCompactPlaylistPayload(playlist);
  if (payload.s.length === 0) {
    throw new Error('Cannot create a share link for an empty playlist');
  }
  const json = JSON.stringify(payload);
  const utf8 = new TextEncoder().encode(json);
  const gzipped = await gzipCompress(utf8);
  return toBase64Url(gzipped);
}

export async function encodeBeatzzPlaylistLink(
  playlist: {
    name: string;
    artworkUrl?: string;
    songs: Song[];
  },
  origin?: string
): Promise<string> {
  const token = await encodeBeatzzPayloadToken(playlist);
  const baseOrigin =
    origin ||
    (typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://beatzz.app');
  return `${baseOrigin.replace(/\/$/, '')}/playlist#v=1&d=${token}`;
}

export function extractFirstShareUrl(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const match = trimmed.match(/(?:https?:\/\/|beatzz:\/\/)\S+/i);
  if (match?.[0]) {
    // Strip trailing punctuation if pasted in prose
    return match[0].replace(/[),.;!?]+$/, '');
  }
  return null;
}

export function extractBeatzzPayloadFromInput(input: string): string | null {
  const rawUrl = extractFirstShareUrl(input) || input.trim();
  if (!rawUrl) return null;

  // Handle raw URL or custom beatzz:// scheme
  let hashStr = '';
  let searchStr = '';

  try {
    // URL parses beatzz://playlist#v=1&d=... cleanly in modern JS runtimes
    const parsed = new URL(rawUrl);
    hashStr = parsed.hash.replace(/^#/, '');
    searchStr = parsed.search.replace(/^\?/, '');
  } catch {
    // Relative path or malformed string fallback
    const hashIdx = rawUrl.indexOf('#');
    const queryIdx = rawUrl.indexOf('?');
    if (hashIdx >= 0) {
      hashStr = rawUrl.slice(hashIdx + 1);
    }
    if (queryIdx >= 0 && (hashIdx < 0 || queryIdx < hashIdx)) {
      searchStr = rawUrl.slice(queryIdx + 1, hashIdx >= 0 ? hashIdx : undefined);
    }
  }

  const hashParams = new URLSearchParams(hashStr);
  const queryParams = new URLSearchParams(searchStr);

  const candidates = [
    hashParams.get('d'),
    queryParams.get('d'),
    queryParams.get('beatzz'),
    queryParams.get('p'),
    hashParams.get('beatzz'),
    hashParams.get('p'),
  ];

  for (const cand of candidates) {
    if (cand && cand.trim().length > 0) {
      return cand.trim();
    }
  }
  return null;
}

export function isBeatzzPlaylistLink(input: string): boolean {
  const url = extractFirstShareUrl(input) || input.trim();
  if (!url) return false;
  if (/^beatzz:\/\/playlist/i.test(url)) return Boolean(extractBeatzzPayloadFromInput(url));
  if (/\/playlist(?:[#?]|$)/i.test(url) && Boolean(extractBeatzzPayloadFromInput(url))) {
    return true;
  }
  try {
    const parsed = new URL(url);
    const q = new URLSearchParams(parsed.search);
    const h = new URLSearchParams(parsed.hash.replace(/^#/, ''));
    return Boolean(q.get('beatzz') || q.get('p') || h.get('d'));
  } catch {
    return false;
  }
}

export async function decodeBeatzzPlaylistLink(input: string): Promise<DecodedBeatzzPlaylist> {
  const token = extractBeatzzPayloadFromInput(input);
  if (!token) {
    throw new Error('No valid Beatzz playlist payload found in link');
  }

  const compressed = fromBase64Url(token);
  const decompressed = await gzipDecompressWithLimit(compressed, MAX_DECOMPRESSED_BYTES);
  const jsonText = new TextDecoder('utf-8', { fatal: true }).decode(decompressed);

  let parsed: Partial<CompactSharePlaylistPayload>;
  try {
    parsed = JSON.parse(jsonText) as Partial<CompactSharePlaylistPayload>;
  } catch {
    throw new Error('Invalid Beatzz playlist JSON payload');
  }

  if (parsed.f !== undefined && parsed.f !== 'beatzz') {
    throw new Error('Unsupported Beatzz playlist format marker');
  }
  if (!Array.isArray(parsed.s)) {
    throw new Error('Playlist payload contains no tracks');
  }

  const validRawTracks = parsed.s.filter(
    (item): item is CompactShareTrack =>
      Boolean(item && typeof item.t === 'string' && item.t.trim().length > 0)
  );
  if (validRawTracks.length === 0) {
    throw new Error('Playlist must contain at least one valid track');
  }

  const tracks: DecodedShareTrack[] = validRawTracks.map((item, idx) => {
    const mappedSource = mapShareOriginToSource(item.o);
    const hasDirectId = Boolean(item.i && item.i.trim() && mappedSource);
    const title = item.t.trim();
    const artist = item.r?.trim() || 'Unknown Artist';
    const album = item.b?.trim() || undefined;
    const durationMs = typeof item.d === 'number' && item.d > 0 ? Math.round(item.d * 1000) : 0;
    const artworkUrl = sanitizeHttpsUrl(item.u);

    if (hasDirectId && mappedSource) {
      const rawId = item.i!.trim();
      const song: Song = {
        id: buildPrefixedWebId(mappedSource, rawId),
        externalId: rawId,
        title,
        artist,
        album,
        durationMs,
        artworkUrl,
        source: mappedSource,
        needsResolution: true,
      };
      return { song, isDirectMatch: true };
    }

    // Track omitted i/o (e.g. local or catalog track) -> needs online search matching
    const placeholderSong: Song = {
      id: `match_pending_${idx}_${title.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
      title,
      artist,
      album,
      durationMs,
      artworkUrl,
      source: 'ONLINE_JIOSAAVN',
      needsResolution: true,
    };
    return { song: placeholderSong, isDirectMatch: false };
  });

  return {
    title: parsed.t?.trim() || 'Shared Beatzz Playlist',
    coverUrl: sanitizeHttpsUrl(parsed.a),
    rawPayload: token,
    tracks,
  };
}
