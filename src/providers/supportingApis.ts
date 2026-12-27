import type { LyricsLine, LyricsState, Song } from '../types/music.ts';

// --- LRCLIB Lyrics ---
export function parseLrc(lrcText: string): LyricsLine[] {
  const lines: LyricsLine[] = [];
  const rows = lrcText.split(/\r?\n/);
  const tagRegex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;

  for (const row of rows) {
    const matches = [...row.matchAll(tagRegex)];
    if (matches.length === 0) continue;
    const text = row.replace(tagRegex, '').trim();
    if (!text) continue;
    for (const m of matches) {
      const min = Number(m[1]);
      const sec = Number(m[2]);
      const fracRaw = m[3] || '0';
      const ms = fracRaw.length === 2 ? Number(fracRaw) * 10 : Number(fracRaw.padEnd(3, '0'));
      lines.push({
        timeMs: min * 60_000 + sec * 1000 + ms,
        text,
      });
    }
  }
  return lines.sort((a, b) => a.timeMs - b.timeMs);
}

interface LrcLibResponse {
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
  instrumental?: boolean;
}

const lyricsCache = new Map<string, LyricsState>();

export async function fetchLyricsForSong(song: Song): Promise<LyricsState> {
  const trackKey = `${song.id}::${song.title}`;
  const cached = lyricsCache.get(trackKey);
  if (cached) return cached;

  const cleanTitle = song.title.replace(/\([^)]*\)|\[[^\]]*\]/g, '').trim();
  const cleanArtist = song.artist.split(',')[0].trim();

  try {
    const params = new URLSearchParams({
      track_name: cleanTitle,
      artist_name: cleanArtist,
    });
    if (song.album) params.set('album_name', song.album);
    if (song.durationMs > 0) params.set('duration', String(Math.round(song.durationMs / 1000)));

    let data: LrcLibResponse | null = null;
    const res = await fetch(`/api/lyrics/get?${params.toString()}`, {
      signal: AbortSignal.timeout(7000),
    });
    if (res.ok) {
      data = (await res.json()) as LrcLibResponse;
    } else {
      // Fallback to LRCLIB search endpoint
      const searchParams = new URLSearchParams({
        q: `${cleanTitle} ${cleanArtist}`,
      });
      const searchRes = await fetch(`/api/lyrics/search?${searchParams.toString()}`, {
        signal: AbortSignal.timeout(7000),
      });
      if (searchRes.ok) {
        const list = (await searchRes.json()) as LrcLibResponse[];
        data =
          list.find((item) => item.syncedLyrics) ||
          list.find((item) => item.plainLyrics) ||
          list[0] ||
          null;
      }
    }

    if (!data) {
      const empty: LyricsState = {
        status: 'empty',
        trackKey,
        syncedLines: [],
      };
      lyricsCache.set(trackKey, empty);
      return empty;
    }

    const syncedLines = data.syncedLyrics ? parseLrc(data.syncedLyrics) : [];
    const state: LyricsState = {
      status: syncedLines.length > 0 || data.plainLyrics || data.instrumental ? 'loaded' : 'empty',
      trackKey,
      syncedLines,
      plainLyrics: data.plainLyrics || undefined,
      instrumental: Boolean(data.instrumental),
      source: 'LRCLIB',
    };
    lyricsCache.set(trackKey, state);
    return state;
  } catch (err) {
    return {
      status: 'error',
      trackKey,
      syncedLines: [],
      error: err instanceof Error ? err.message : 'Unable to load lyrics',
    };
  }
}

// --- Wikipedia PageImages Artist Portrait ---
const wikiImageCache = new Map<string, string | null>();

export async function fetchArtistPortrait(artistName: string): Promise<string | undefined> {
  const key = artistName.trim().toLowerCase();
  if (!key) return undefined;
  if (wikiImageCache.has(key)) {
    return wikiImageCache.get(key) ?? undefined;
  }

  try {
    const res = await fetch(`/api/wiki/image?name=${encodeURIComponent(artistName.trim())}`, {
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) {
      wikiImageCache.set(key, null);
      return undefined;
    }
    const json = (await res.json()) as {
      query?: { pages?: Record<string, { thumbnail?: { source?: string } }> };
    };
    const pages = json.query?.pages ? Object.values(json.query.pages) : [];
    const url = pages.find((p) => p.thumbnail?.source)?.thumbnail?.source;
    wikiImageCache.set(key, url ?? null);
    return url;
  } catch {
    return undefined;
  }
}

// --- External Playlist Import (Spotify & YT Music) ---
export interface ImportedTrackRef {
  title: string;
  artist: string;
  durationMs?: number;
  artworkUrl?: string;
  videoId?: string;
}

export interface ImportedPlaylistPayload {
  title: string;
  subtitle?: string;
  coverUrl?: string;
  tracks: ImportedTrackRef[];
}

export function extractSpotifyPlaylistId(url: string): string | null {
  const match = url.match(/open\.spotify\.com\/(?:embed\/)?playlist\/([A-Za-z0-9]+)/i);
  return match?.[1] ?? null;
}

export function extractYouTubePlaylistId(url: string): string | null {
  try {
    const parsed = new URL(url.trim());
    const list = parsed.searchParams.get('list');
    if (list && /^[A-Za-z0-9_-]+$/.test(list)) return list;
  } catch {
    // Not a full URL
  }
  const match = url.match(/[?&]list=([A-Za-z0-9_-]+)/i);
  return match?.[1] ?? null;
}

export async function fetchSpotifyPublicPlaylist(
  playlistId: string
): Promise<ImportedPlaylistPayload> {
  const res = await fetch(`/api/spotify/playlist?id=${encodeURIComponent(playlistId)}`, {
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) {
    throw new Error(`Unable to fetch Spotify playlist (${res.status})`);
  }
  const data = (await res.json()) as ImportedPlaylistPayload & { error?: string };
  if (data.error) throw new Error(data.error);
  return data;
}

function collectYtPlaylistTracks(node: unknown, out: ImportedTrackRef[]) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) collectYtPlaylistTracks(item, out);
    return;
  }
  const obj = node as Record<string, unknown>;
  const r = obj.musicResponsiveListItemRenderer as
    | {
        playlistItemData?: { videoId?: string };
        overlay?: {
          musicItemThumbnailOverlayRenderer?: {
            content?: {
              musicPlayButtonRenderer?: {
                playNavigationEndpoint?: { watchEndpoint?: { videoId?: string } };
              };
            };
          };
        };
        thumbnail?: {
          musicThumbnailRenderer?: {
            thumbnail?: { thumbnails?: Array<{ url?: string; width?: number }> };
          };
        };
        flexColumns?: Array<{
          musicResponsiveListItemFlexColumnRenderer?: {
            text?: { runs?: Array<{ text?: string }> };
          };
        }>;
      }
    | undefined;
  if (r?.flexColumns) {
    const title = (r.flexColumns[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs ?? [])
      .map((x) => x.text ?? '')
      .join('')
      .trim();
    const metaParts = (r.flexColumns[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs ?? [])
      .map((x) => x.text ?? '')
      .join('')
      .split('•')
      .map((p) => p.trim())
      .filter(Boolean)
      .filter((p) => !/^(song|video|single|ep)$/i.test(p));
    const durationPart = metaParts.find((p) => /^\d+:\d{2}(:\d{2})?$/.test(p));
    const artist = metaParts.find((p) => p !== durationPart) || 'Unknown Artist';

    let durationMs: number | undefined;
    if (durationPart) {
      const nums = durationPart.split(':').map(Number);
      if (nums.length === 2) durationMs = (nums[0] * 60 + nums[1]) * 1000;
      else if (nums.length === 3) durationMs = (nums[0] * 3600 + nums[1] * 60 + nums[2]) * 1000;
    }

    const videoId =
      r.playlistItemData?.videoId ||
      r.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer
        ?.playNavigationEndpoint?.watchEndpoint?.videoId;

    const thumbs = r.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails ?? [];
    const artworkUrl = thumbs[thumbs.length - 1]?.url || thumbs[0]?.url;
    if (title) {
      out.push({ title, artist, durationMs, artworkUrl, videoId });
    }
    return;
  }
  for (const val of Object.values(obj)) {
    if (val && typeof val === 'object') collectYtPlaylistTracks(val, out);
  }
}

export async function fetchYouTubeMusicPublicPlaylist(
  playlistId: string
): Promise<ImportedPlaylistPayload> {
  const browseId = playlistId.startsWith('VL') ? playlistId : `VL${playlistId}`;
  const res = await fetch('/api/ytmusic/browse', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ browseId }),
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) {
    throw new Error(`Unable to fetch YouTube Music playlist (${res.status})`);
  }
  const json = (await res.json()) as {
    header?: {
      musicDetailHeaderRenderer?: {
        title?: { runs?: Array<{ text?: string }> };
        thumbnail?: {
          croppedSquareThumbnailRenderer?: {
            thumbnail?: { thumbnails?: Array<{ url?: string }> };
          };
        };
      };
      musicResponsiveHeaderRenderer?: {
        title?: { runs?: Array<{ text?: string }> };
        thumbnail?: {
          musicThumbnailRenderer?: {
            thumbnail?: { thumbnails?: Array<{ url?: string }> };
          };
        };
      };
    };
  };
  const headerTitle =
    json.header?.musicDetailHeaderRenderer?.title?.runs?.map((r) => r.text ?? '').join('') ||
    json.header?.musicResponsiveHeaderRenderer?.title?.runs?.map((r) => r.text ?? '').join('') ||
    'YouTube Music Playlist';

  const headerThumbs =
    json.header?.musicDetailHeaderRenderer?.thumbnail?.croppedSquareThumbnailRenderer?.thumbnail
      ?.thumbnails ||
    json.header?.musicResponsiveHeaderRenderer?.thumbnail?.musicThumbnailRenderer?.thumbnail
      ?.thumbnails ||
    [];
  const coverUrl = headerThumbs[headerThumbs.length - 1]?.url || headerThumbs[0]?.url;

  const tracks: ImportedTrackRef[] = [];
  collectYtPlaylistTracks(json, tracks);
  return {
    title: headerTitle.trim(),
    subtitle: 'Imported from YouTube Music',
    coverUrl: coverUrl || tracks[0]?.artworkUrl,
    tracks,
  };
}
