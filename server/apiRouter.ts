import type { IncomingMessage, ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import net from 'node:net';
import dotenv from 'dotenv';

dotenv.config();

// --- MusicBrainz 1.1s Rate Limiter & LRU Cache ---
const MB_USER_AGENT = 'BeatzzWeb/1.0.0 (https://beatzz.app; music-discovery)';
const MB_MIN_INTERVAL_MS = 1100;
let mbLastRequestAt = 0;
let mbQueue: Promise<void> = Promise.resolve();

interface CacheEntry {
  status: number;
  contentType: string;
  body: string;
  expiresAt: number;
}

class LRUCache {
  private map = new Map<string, CacheEntry>();
  private readonly maxEntries: number;

  constructor(maxEntries = 300) {
    this.maxEntries = maxEntries;
  }

  get(key: string): CacheEntry | undefined {
    const entry = this.map.get(key);
    if (!entry) return undefined;
    if (Date.now() > entry.expiresAt) {
      this.map.delete(key);
      return undefined;
    }
    this.map.delete(key);
    this.map.set(key, entry);
    return entry;
  }

  set(key: string, entry: CacheEntry) {
    if (this.map.has(key)) {
      this.map.delete(key);
    } else if (this.map.size >= this.maxEntries) {
      const oldestKey = this.map.keys().next().value;
      if (oldestKey !== undefined) this.map.delete(oldestKey);
    }
    this.map.set(key, entry);
  }
}

const mbCache = new LRUCache(300);

function scheduleMusicBrainz<T>(fn: () => Promise<T>): Promise<T> {
  const run = mbQueue.then(async () => {
    const now = Date.now();
    const waitMs = Math.max(0, mbLastRequestAt + MB_MIN_INTERVAL_MS - now);
    if (waitMs > 0) {
      await new Promise((r) => setTimeout(r, waitMs));
    }
    mbLastRequestAt = Date.now();
    return fn();
  });
  mbQueue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

// --- Audius Discovery Node Cache ---
let audiusNodes: string[] = [];
let audiusNodesFetchedAt = 0;
const AUDIUS_NODES_TTL = 5 * 60 * 1000;
const FALLBACK_AUDIUS_NODES = [
  'https://discoveryprovider.audius.co',
  'https://discoveryprovider2.audius.co',
  'https://discoveryprovider3.audius.co',
];

async function getAudiusNodes(): Promise<string[]> {
  if (audiusNodes.length > 0 && Date.now() - audiusNodesFetchedAt < AUDIUS_NODES_TTL) {
    return audiusNodes;
  }
  try {
    const res = await fetch('https://api.audius.co', {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(6000),
    });
    if (res.ok) {
      const data = (await res.json()) as { data?: string[] };
      if (Array.isArray(data?.data) && data.data.length > 0) {
        audiusNodes = data.data.filter((u) => typeof u === 'string' && u.startsWith('https://'));
        audiusNodesFetchedAt = Date.now();
        return audiusNodes;
      }
    }
  } catch {
    // Fallback to known discovery providers
  }
  return audiusNodes.length > 0 ? audiusNodes : FALLBACK_AUDIUS_NODES;
}

// --- Helpers ---
function sendJson(res: ServerResponse, status: number, payload: unknown) {
  const body = JSON.stringify(payload);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.end(body);
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString('utf8');
}

function isBlockedHostname(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (
    h === 'localhost' ||
    h === '0.0.0.0' ||
    h === '::1' ||
    h.endsWith('.local') ||
    h.endsWith('.internal')
  ) {
    return true;
  }
  const ipType = net.isIP(h);
  if (ipType === 4) {
    const parts = h.split('.').map(Number);
    if (parts[0] === 10 || parts[0] === 127 || parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
  } else if (ipType === 6) {
    if (h === '::1' || h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80')) {
      return true;
    }
  }
  return false;
}

async function proxyJsonOrText(
  res: ServerResponse,
  targetUrl: string,
  init?: RequestInit,
  timeoutMs = 12000
) {
  try {
    const upstream = await fetch(targetUrl, {
      ...init,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await upstream.text();
    res.statusCode = upstream.status;
    res.setHeader(
      'Content-Type',
      upstream.headers.get('content-type') || 'application/json; charset=utf-8'
    );
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.end(text);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Upstream proxy error';
    sendJson(res, 502, { error: message, targetUrl });
  }
}

interface SpotifyParsedTrack {
  title: string;
  artist: string;
  durationMs?: number;
  artworkUrl?: string;
  trackId?: string;
}

function extractSpotifyTrackId(uriOrId?: string): string | undefined {
  if (!uriOrId) return undefined;
  const match = uriOrId.match(/(?:spotify:track:|open\.spotify\.com\/track\/)([A-Za-z0-9]+)/i);
  if (match?.[1]) return match[1];
  if (/^[A-Za-z0-9]{15,}$/.test(uriOrId.trim())) return uriOrId.trim();
  return undefined;
}

function parseSpotifyEmbedTracks(html: string): {
  title: string;
  subtitle: string;
  coverUrl?: string;
  tracks: SpotifyParsedTrack[];
} {
  let title = 'Spotify Playlist';
  let subtitle = 'Imported Playlist';
  let coverUrl: string | undefined;
  const tracks: SpotifyParsedTrack[] = [];

  // Try __NEXT_DATA__ script JSON
  const nextMatch = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/i);
  if (nextMatch?.[1]) {
    try {
      const json = JSON.parse(nextMatch[1]);
      const entity =
        json?.props?.pageProps?.state?.data?.entity ??
        json?.props?.pageProps?.state?.data ??
        json?.props?.pageProps;
      if (entity) {
        if (typeof entity.name === 'string') title = entity.name;
        if (typeof entity.title === 'string') title = entity.title;
        if (typeof entity.subtitle === 'string') subtitle = entity.subtitle;
        const img =
          entity?.coverArt?.sources?.[0]?.url ||
          entity?.visualIdentity?.image?.[0]?.url ||
          entity?.images?.[0]?.url;
        if (typeof img === 'string') coverUrl = img;

        const list = entity?.trackList ?? entity?.tracks?.items ?? [];
        if (Array.isArray(list)) {
          for (const item of list) {
            const trackObj = item?.track ?? item;
            const tTitle = trackObj?.title || trackObj?.name;
            const tArtist =
              trackObj?.subtitle ||
              (Array.isArray(trackObj?.artists)
                ? trackObj.artists.map((a: { name?: string }) => a?.name).filter(Boolean).join(', ')
                : '');
            const durationMs =
              typeof trackObj?.duration === 'number'
                ? trackObj.duration
                : typeof trackObj?.duration_ms === 'number'
                  ? trackObj.duration_ms
                  : undefined;
            const trackImg =
              trackObj?.coverArt?.sources?.[0]?.url ||
              trackObj?.album?.images?.[0]?.url ||
              trackObj?.albumOfTrack?.coverArt?.sources?.[0]?.url ||
              trackObj?.visualIdentity?.image?.[0]?.url;
            const trackId = extractSpotifyTrackId(trackObj?.uri || trackObj?.id);
            if (typeof tTitle === 'string' && tTitle.trim()) {
              tracks.push({
                title: tTitle.trim(),
                artist: (typeof tArtist === 'string' ? tArtist : '').trim() || 'Unknown Artist',
                durationMs,
                artworkUrl: typeof trackImg === 'string' ? trackImg : undefined,
                trackId,
              });
            }
          }
        }
      }
    } catch {
      // Fallback below
    }
  }

  // Fallback: Spotify resource JSON script
  if (tracks.length === 0) {
    const resourceMatch = html.match(/Spotify\.Entity\s*=\s*(\{[\s\S]*?\});/);
    if (resourceMatch?.[1]) {
      try {
        const entity = JSON.parse(resourceMatch[1]);
        if (typeof entity.name === 'string') title = entity.name;
        const items = entity?.tracks?.items ?? [];
        for (const item of items) {
          const t = item?.track ?? item;
          if (t?.name) {
            const artist = Array.isArray(t.artists)
              ? t.artists.map((a: { name?: string }) => a?.name).filter(Boolean).join(', ')
              : 'Unknown Artist';
            const trackImg = t?.album?.images?.[0]?.url;
            const trackId = extractSpotifyTrackId(t?.uri || t?.id);
            tracks.push({
              title: String(t.name),
              artist: artist || 'Unknown Artist',
              durationMs: typeof t.duration_ms === 'number' ? t.duration_ms : undefined,
              artworkUrl: typeof trackImg === 'string' ? trackImg : undefined,
              trackId,
            });
          }
        }
      } catch {
        // Ignore
      }
    }
  }

  return { title, subtitle, coverUrl, tracks };
}

async function resolveSpotifyTrackThumbnails(tracks: SpotifyParsedTrack[]): Promise<void> {
  const missing = tracks.filter((t) => !t.artworkUrl && t.trackId);
  if (missing.length === 0) return;

  const batchSize = 8;
  for (let i = 0; i < missing.length; i += batchSize) {
    const batch = missing.slice(i, i + batchSize);
    await Promise.allSettled(
      batch.map(async (tr) => {
        try {
          const oembedRes = await fetch(
            `https://open.spotify.com/oembed?url=${encodeURIComponent(`https://open.spotify.com/track/${tr.trackId}`)}`,
            { signal: AbortSignal.timeout(3500) }
          );
          if (oembedRes.ok) {
            const data = (await oembedRes.json()) as { thumbnail_url?: string };
            if (typeof data.thumbnail_url === 'string' && data.thumbnail_url) {
              tr.artworkUrl = data.thumbnail_url;
            }
          }
        } catch {
          // Best-effort thumbnail resolution
        }
      })
    );
  }
}

export async function handleApiRequest(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
  const rawUrl = req.url || '/';
  if (!rawUrl.startsWith('/api/') && rawUrl !== '/api') {
    return false;
  }

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Range');
    res.end();
    return true;
  }

  const parsed = new URL(rawUrl, 'http://localhost');
  const pathname = parsed.pathname;

  // 1. Public Supabase config (env-configured only, never hardcoded)
  if (pathname === '/api/config') {
    sendJson(res, 200, {
      supabaseUrl: process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '',
      supabasePublishableKey:
        process.env.SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY || '',
    });
    return true;
  }

  // 2. JioSaavn API proxy
  if (pathname.startsWith('/api/saavn/')) {
    const subPath = pathname.slice('/api/saavn'.length); // e.g. /search/songs or /playlists
    const targetUrl = `https://saavn.sumit.co/api${subPath}${parsed.search}`;
    await proxyJsonOrText(
      res,
      targetUrl,
      {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'BeatzzWeb/1.0',
        },
      },
      10000
    );
    return true;
  }

  // 3. Audius discovery hosts & proxy with automatic failover
  if (pathname === '/api/audius/hosts') {
    const nodes = await getAudiusNodes();
    sendJson(res, 200, { data: nodes });
    return true;
  }

  if (pathname.startsWith('/api/audius/')) {
    const subPath = pathname.slice('/api/audius'.length); // e.g. /v1/tracks/search
    const nodes = await getAudiusNodes();
    let lastError = 'All Audius nodes failed';

    for (const node of nodes.slice(0, 5)) {
      const targetUrl = `${node.replace(/\/$/, '')}${subPath}${parsed.search}`;
      try {
        const upstream = await fetch(targetUrl, {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(7000),
        });
        if (upstream.ok) {
          const text = await upstream.text();
          res.statusCode = upstream.status;
          res.setHeader(
            'Content-Type',
            upstream.headers.get('content-type') || 'application/json; charset=utf-8'
          );
          res.setHeader('Access-Control-Allow-Origin', '*');
          res.end(text);
          return true;
        }
        lastError = `Node ${node} returned ${upstream.status}`;
      } catch (err) {
        lastError = err instanceof Error ? err.message : 'Network error';
      }
    }
    sendJson(res, 502, { error: lastError });
    return true;
  }

  // 4. Openverse Audio API (Jamendo music only)
  if (pathname === '/api/openverse/audio') {
    const params = new URLSearchParams(parsed.searchParams);
    params.set('category', 'music');
    params.set('source', 'jamendo');
    const targetUrl = `https://api.openverse.org/v1/audio/?${params.toString()}`;
    await proxyJsonOrText(res, targetUrl, {
      headers: {
        Accept: 'application/json',
        'User-Agent': MB_USER_AGENT,
      },
    });
    return true;
  }

  // 5. Internet Archive Audio API
  if (pathname === '/api/archive/search') {
    const targetUrl = `https://archive.org/advancedsearch.php${parsed.search}`;
    await proxyJsonOrText(res, targetUrl, {
      headers: { Accept: 'application/json', 'User-Agent': MB_USER_AGENT },
    });
    return true;
  }

  if (pathname.startsWith('/api/archive/metadata/')) {
    const identifier = decodeURIComponent(pathname.slice('/api/archive/metadata/'.length));
    if (!identifier || identifier.includes('/')) {
      sendJson(res, 400, { error: 'Invalid archive identifier' });
      return true;
    }
    const targetUrl = `https://archive.org/metadata/${encodeURIComponent(identifier)}`;
    await proxyJsonOrText(res, targetUrl, {
      headers: { Accept: 'application/json', 'User-Agent': MB_USER_AGENT },
    });
    return true;
  }

  // 6. YouTube Music InnerTube (metadata discovery & playlist import only)
  if (pathname === '/api/ytmusic/search' && req.method === 'POST') {
    const rawBody = await readBody(req);
    let bodyObj: Record<string, unknown> = {};
    try {
      bodyObj = rawBody ? (JSON.parse(rawBody) as Record<string, unknown>) : {};
    } catch {
      sendJson(res, 400, { error: 'Invalid JSON body' });
      return true;
    }
    const payload = {
      context: {
        client: {
          clientName: 'WEB_REMIX',
          clientVersion: '1.20241106.01.00',
          hl: 'en',
          gl: 'US',
        },
      },
      query: bodyObj.query ?? '',
      params: bodyObj.params ?? 'EgWKAQIIAWoKEAMQBBAJEAoQBQ%3D%3D',
    };
    await proxyJsonOrText(
      res,
      'https://music.youtube.com/youtubei/v1/search?prettyPrint=false',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://music.youtube.com',
          Referer: 'https://music.youtube.com/',
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        },
        body: JSON.stringify(payload),
      },
      12000
    );
    return true;
  }

  if (pathname === '/api/ytmusic/browse' && req.method === 'POST') {
    const rawBody = await readBody(req);
    let bodyObj: Record<string, unknown> = {};
    try {
      bodyObj = rawBody ? (JSON.parse(rawBody) as Record<string, unknown>) : {};
    } catch {
      sendJson(res, 400, { error: 'Invalid JSON body' });
      return true;
    }
    const payload = {
      context: {
        client: {
          clientName: 'WEB_REMIX',
          clientVersion: '1.20241106.01.00',
          hl: 'en',
          gl: 'US',
        },
      },
      browseId: bodyObj.browseId ?? '',
    };
    await proxyJsonOrText(
      res,
      'https://music.youtube.com/youtubei/v1/browse?prettyPrint=false',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://music.youtube.com',
          Referer: 'https://music.youtube.com/',
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        },
        body: JSON.stringify(payload),
      },
      12000
    );
    return true;
  }

  // 7. Spotify public embed playlist importer
  if (pathname === '/api/spotify/playlist') {
    const id = parsed.searchParams.get('id')?.trim();
    if (!id || !/^[A-Za-z0-9]+$/.test(id)) {
      sendJson(res, 400, { error: 'Invalid Spotify playlist ID' });
      return true;
    }
    try {
      const upstream = await fetch(`https://open.spotify.com/embed/playlist/${id}`, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          Accept: 'text/html,application/xhtml+xml',
        },
        signal: AbortSignal.timeout(12000),
      });
      if (!upstream.ok) {
        sendJson(res, upstream.status, { error: `Spotify returned HTTP ${upstream.status}` });
        return true;
      }
      const html = await upstream.text();
      const parsedPlaylist = parseSpotifyEmbedTracks(html);
      await resolveSpotifyTrackThumbnails(parsedPlaylist.tracks);
      sendJson(res, 200, parsedPlaylist);
    } catch (err) {
      sendJson(res, 502, {
        error: err instanceof Error ? err.message : 'Failed to fetch Spotify playlist',
      });
    }
    return true;
  }

  // 8. MusicBrainz WS/2 (1.1s rate limit + LRU cache + User-Agent)
  if (pathname.startsWith('/api/musicbrainz/')) {
    const subPath = pathname.slice('/api/musicbrainz'.length);
    const cacheKey = `${subPath}${parsed.search}`;
    const cached = mbCache.get(cacheKey);
    if (cached) {
      res.statusCode = cached.status;
      res.setHeader('Content-Type', cached.contentType);
      res.setHeader('X-Cache', 'HIT');
      res.end(cached.body);
      return true;
    }

    const targetUrl = `https://musicbrainz.org/ws/2${subPath}${parsed.search}`;
    try {
      const result = await scheduleMusicBrainz(async () => {
        const upstream = await fetch(targetUrl, {
          headers: {
            Accept: 'application/json',
            'User-Agent': MB_USER_AGENT,
          },
          signal: AbortSignal.timeout(12000),
        });
        const body = await upstream.text();
        return {
          status: upstream.status,
          contentType: upstream.headers.get('content-type') || 'application/json; charset=utf-8',
          body,
        };
      });
      if (result.status >= 200 && result.status < 300) {
        mbCache.set(cacheKey, {
          ...result,
          expiresAt: Date.now() + 30 * 60 * 1000,
        });
      }
      res.statusCode = result.status;
      res.setHeader('Content-Type', result.contentType);
      res.setHeader('X-Cache', 'MISS');
      res.end(result.body);
    } catch (err) {
      sendJson(res, 502, { error: err instanceof Error ? err.message : 'MusicBrainz proxy failed' });
    }
    return true;
  }

  // 9. Cover Art Archive
  if (pathname.startsWith('/api/coverart/')) {
    const subPath = pathname.slice('/api/coverart'.length);
    const targetUrl = `https://coverartarchive.org${subPath}${parsed.search}`;
    await proxyJsonOrText(res, targetUrl, {
      headers: {
        Accept: 'application/json',
        'User-Agent': MB_USER_AGENT,
      },
    });
    return true;
  }

  // 10. LRCLIB Lyrics
  if (pathname === '/api/lyrics/get' || pathname === '/api/lyrics/search') {
    const endpoint = pathname === '/api/lyrics/get' ? 'get' : 'search';
    const targetUrl = `https://lrclib.net/api/${endpoint}${parsed.search}`;
    await proxyJsonOrText(res, targetUrl, {
      headers: {
        Accept: 'application/json',
        'User-Agent': MB_USER_AGENT,
      },
    });
    return true;
  }

  // 11. Wikipedia PageImages
  if (pathname === '/api/wiki/image') {
    const name = parsed.searchParams.get('name')?.trim();
    if (!name) {
      sendJson(res, 400, { error: 'Missing name parameter' });
      return true;
    }
    const params = new URLSearchParams({
      action: 'query',
      titles: name,
      prop: 'pageimages',
      piprop: 'thumbnail',
      pithumbsize: '500',
      redirects: '1',
      format: 'json',
    });
    await proxyJsonOrText(res, `https://en.wikipedia.org/w/api.php?${params.toString()}`, {
      headers: {
        Accept: 'application/json',
        'User-Agent': MB_USER_AGENT,
      },
    });
    return true;
  }

  // 11b. Hearthis.at Music API
  if (pathname === '/api/hearthis/search') {
    const targetUrl = `https://api.hearthis.at/search/${parsed.search}`;
    await proxyJsonOrText(res, targetUrl, {
      headers: { Accept: 'application/json', 'User-Agent': MB_USER_AGENT },
    });
    return true;
  }

  if (pathname === '/api/hearthis/feed') {
    const targetUrl = `https://api.hearthis.at/feed/${parsed.search}`;
    await proxyJsonOrText(res, targetUrl, {
      headers: { Accept: 'application/json', 'User-Agent': MB_USER_AGENT },
    });
    return true;
  }

  if (pathname.startsWith('/api/hearthis/category/')) {
    const cat = encodeURIComponent(
      pathname.slice('/api/hearthis/category/'.length).replace(/[^a-z0-9_-]/gi, '')
    );
    const targetUrl = `https://api.hearthis.at/categories/${cat}/${parsed.search}`;
    await proxyJsonOrText(res, targetUrl, {
      headers: { Accept: 'application/json', 'User-Agent': MB_USER_AGENT },
    });
    return true;
  }

  // 11c. ccMixter Creative Commons Music API
  if (pathname === '/api/ccmixter/query') {
    const targetUrl = `https://ccmixter.org/api/query${parsed.search}`;
    await proxyJsonOrText(res, targetUrl, {
      headers: { Accept: 'application/json', 'User-Agent': MB_USER_AGENT },
    });
    return true;
  }

  // 11d. Radio Browser API (Bollywood / Hindi live radio failover)
  if (pathname === '/api/radio/search') {
    const hosts = [
      'https://de1.api.radio-browser.info',
      'https://nl1.api.radio-browser.info',
      'https://at1.api.radio-browser.info',
    ];
    let lastError = 'Radio Browser unavailable';
    for (const host of hosts) {
      try {
        const upstream = await fetch(`${host}/json/stations/search${parsed.search}`, {
          headers: { Accept: 'application/json', 'User-Agent': MB_USER_AGENT },
          signal: AbortSignal.timeout(7000),
        });
        if (upstream.ok) {
          const text = await upstream.text();
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Access-Control-Allow-Origin', '*');
          res.end(text);
          return true;
        }
        lastError = `Radio node ${host} returned ${upstream.status}`;
      } catch (err) {
        lastError = err instanceof Error ? err.message : 'Radio error';
      }
    }
    sendJson(res, 502, { error: lastError });
    return true;
  }

  // 12. Audio Stream Proxy (for Web Audio EQ + CORS-clean offline saving)
  if (pathname === '/api/audio-proxy') {
    const targetRaw = parsed.searchParams.get('url');
    if (!targetRaw) {
      sendJson(res, 400, { error: 'Missing url parameter' });
      return true;
    }
    let targetUrl: URL;
    try {
      targetUrl = new URL(targetRaw);
    } catch {
      sendJson(res, 400, { error: 'Invalid target URL' });
      return true;
    }
    if (targetUrl.protocol !== 'http:' && targetUrl.protocol !== 'https:') {
      sendJson(res, 400, { error: 'Unsupported protocol' });
      return true;
    }
    if (isBlockedHostname(targetUrl.hostname)) {
      sendJson(res, 403, { error: 'Blocked host' });
      return true;
    }

    try {
      const reqHeaders: Record<string, string> = {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      };
      if (targetUrl.hostname.toLowerCase().endsWith('ccmixter.org')) {
        reqHeaders['Referer'] = 'https://ccmixter.org/';
      }
      const rangeHeader = req.headers.range;
      if (rangeHeader) {
        reqHeaders['Range'] = rangeHeader;
      }

      const connectController = new AbortController();
      const connectTimer = setTimeout(() => connectController.abort(), 15000);

      let upstream: Response;
      try {
        upstream = await fetch(targetUrl.toString(), {
          headers: reqHeaders,
          redirect: 'follow',
          signal: connectController.signal,
        });
      } finally {
        clearTimeout(connectTimer);
      }

      res.statusCode = upstream.status;
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Accept-Ranges', upstream.headers.get('accept-ranges') || 'bytes');

      const passthroughHeaders = [
        'content-type',
        'content-length',
        'content-range',
        'cache-control',
        'etag',
      ];
      for (const h of passthroughHeaders) {
        const val = upstream.headers.get(h);
        if (val) res.setHeader(h, val);
      }

      if (!upstream.body) {
        res.end();
        return true;
      }

      const nodeStream = Readable.fromWeb(upstream.body as Parameters<typeof Readable.fromWeb>[0]);
      nodeStream.on('error', () => {
        if (!res.writableEnded) res.end();
      });
      nodeStream.pipe(res);
    } catch (err) {
      if (!res.headersSent) {
        sendJson(res, 502, {
          error: err instanceof Error ? err.message : 'Audio proxy stream failed',
        });
      }
    }
    return true;
  }

  sendJson(res, 404, { error: `Unknown API route: ${pathname}` });
  return true;
}
