import type {
  AlbumSummary,
  ArtistSummary,
  FeaturedPlaylistSummary,
  PreferredQuality,
  Song,
} from '../types/music.ts';
import type { MusicProvider, SearchPageResult } from './MusicProvider.ts';
import { decodeHtmlEntities } from '../utils/normalize.ts';

const COOLDOWN_MS = 60_000;
let cooldownUntil = 0;

export function isJioSaavnRateLimited(): boolean {
  return Date.now() < cooldownUntil;
}

export function getJioSaavnCooldownRemainingSec(): number {
  return Math.max(0, Math.ceil((cooldownUntil - Date.now()) / 1000));
}

export function resetJioSaavnCooldown(): void {
  cooldownUntil = 0;
}

function triggerCooldown(): void {
  cooldownUntil = Date.now() + COOLDOWN_MS;
}

interface SaavnImage {
  quality?: string;
  url?: string;
  link?: string;
}

interface SaavnDownloadUrl {
  quality?: string;
  url?: string;
  link?: string;
}

interface SaavnArtistRef {
  id?: string;
  name?: string;
  image?: SaavnImage[];
  role?: string;
}

interface SaavnSongRaw {
  id?: string;
  name?: string;
  title?: string;
  duration?: number | string;
  language?: string;
  year?: string | number;
  album?: { id?: string; name?: string };
  artists?: {
    primary?: SaavnArtistRef[];
    featured?: SaavnArtistRef[];
    all?: SaavnArtistRef[];
  };
  primaryArtists?: string;
  image?: SaavnImage[] | string;
  downloadUrl?: SaavnDownloadUrl[];
}

function upgradeStudioImage(url?: string): string | undefined {
  if (!url) return undefined;
  const trimmed = url.trim();
  if (!trimmed || /artist-default-/i.test(trimmed)) return undefined;
  return trimmed.replace(/_(50x50|150x150)\./gi, '_500x500.');
}

function pickBestImage(images?: SaavnImage[] | string): string | undefined {
  if (!images) return undefined;
  if (typeof images === 'string') return upgradeStudioImage(images);
  if (!Array.isArray(images) || images.length === 0) return undefined;
  const preferred = ['500x500', '150x150', '50x50'];
  for (const q of preferred) {
    const match = images.find((img) => img.quality === q);
    const candidate = upgradeStudioImage(match?.url || match?.link);
    if (candidate) return candidate;
  }
  const last = images[images.length - 1];
  return upgradeStudioImage(last?.url || last?.link);
}

function mapDownloadUrls(urls?: SaavnDownloadUrl[]): {
  byQuality: Partial<Record<PreferredQuality, string>>;
  defaultUrl?: string;
} {
  const byQuality: Partial<Record<PreferredQuality, string>> = {};
  if (!Array.isArray(urls)) return { byQuality };

  for (const entry of urls) {
    const link = entry.url || entry.link;
    if (!link) continue;
    const q = (entry.quality || '').toLowerCase();
    if (q.includes('320')) {
      byQuality.HIGH_320 = link;
      byQuality.MAX = link;
    } else if (q.includes('160')) {
      byQuality.MEDIUM_160 = link;
    } else if (q.includes('96') || q.includes('48') || q.includes('12')) {
      if (!byQuality.LOW_96 || q.includes('96')) {
        byQuality.LOW_96 = link;
      }
    }
  }
  const defaultUrl =
    byQuality.HIGH_320 || byQuality.MEDIUM_160 || byQuality.LOW_96 || urls[urls.length - 1]?.url;
  return { byQuality, defaultUrl };
}

function parseSaavnSong(raw: SaavnSongRaw): Song | null {
  const id = raw.id?.trim();
  const title = decodeHtmlEntities(raw.name || raw.title);
  if (!id || !title) return null;

  const primaryArtists = raw.artists?.primary
    ?.map((a) => decodeHtmlEntities(a.name))
    .filter(Boolean)
    .join(', ');
  const artist =
    primaryArtists || decodeHtmlEntities(raw.primaryArtists) || 'Unknown Artist';
  const durationSec = Number(raw.duration || 0);
  if (Number.isFinite(durationSec) && durationSec > 0 && durationSec <= 35) return null;
  const { byQuality, defaultUrl } = mapDownloadUrls(raw.downloadUrl);

  return {
    id: `saavn_${id}`,
    externalId: id,
    title,
    artist,
    album: decodeHtmlEntities(raw.album?.name) || undefined,
    albumId: raw.album?.id ? `saavn_album_${raw.album.id}` : undefined,
    artistId: raw.artists?.primary?.[0]?.id
      ? `saavn_artist_${raw.artists.primary[0].id}`
      : undefined,
    durationMs: Number.isFinite(durationSec) ? durationSec * 1000 : 0,
    artworkUrl: pickBestImage(raw.image),
    streamUrl: defaultUrl,
    streamUrlsByQuality: byQuality,
    source: 'ONLINE_JIOSAAVN',
    language: raw.language ? decodeHtmlEntities(raw.language) : undefined,
    year: raw.year ? String(raw.year) : undefined,
  };
}

async function saavnFetchJson<T>(pathWithQuery: string): Promise<{
  ok: boolean;
  status: number;
  rateLimited: boolean;
  data?: T;
  error?: string;
}> {
  if (isJioSaavnRateLimited()) {
    return {
      ok: false,
      status: 429,
      rateLimited: true,
      error: `Rate-limited. Retry in ${getJioSaavnCooldownRemainingSec()}s`,
    };
  }

  try {
    const res = await fetch(`/api/saavn${pathWithQuery}`, {
      signal: AbortSignal.timeout(9500),
    });
    if (res.status === 429) {
      triggerCooldown();
      return {
        ok: false,
        status: 429,
        rateLimited: true,
        error: 'JioSaavn rate limit reached (HTTP 429). Cooling down for 60s.',
      };
    }
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        rateLimited: false,
        error: `JioSaavn returned HTTP ${res.status}`,
      };
    }
    const json = (await res.json()) as T;
    return { ok: true, status: res.status, rateLimited: false, data: json };
  } catch (err) {
    return {
      ok: false,
      status: 502,
      rateLimited: false,
      error: err instanceof Error ? err.message : 'JioSaavn request failed',
    };
  }
}

export class JioSaavnProvider implements MusicProvider {
  readonly id = 'ONLINE_JIOSAAVN' as const;
  readonly displayName = 'Featured';

  async searchSongs(query: string, page = 0, limit = 20): Promise<SearchPageResult> {
    const params = new URLSearchParams({
      query: query.trim(),
      page: String(page),
      limit: String(limit),
    });
    const res = await saavnFetchJson<{
      success?: boolean;
      data?: { total?: number; start?: number; results?: SaavnSongRaw[] };
    }>(`/search/songs?${params.toString()}`);

    if (!res.ok) {
      return { songs: [], hasMore: false, rateLimited: res.rateLimited, error: res.error };
    }
    const rawResults = res.data?.data?.results ?? [];
    const songs = rawResults.map(parseSaavnSong).filter((s): s is Song => s !== null);
    const total = res.data?.data?.total ?? songs.length;
    const hasMore = (page + 1) * limit < total && songs.length >= Math.min(limit, 5);
    return { songs, hasMore };
  }

  async resolveStreamUrl(song: Song, quality: PreferredQuality): Promise<string | undefined> {
    if (song.streamUrlsByQuality?.[quality]) return song.streamUrlsByQuality[quality];
    if (song.streamUrl) return song.streamUrl;
    if (!song.externalId) return undefined;
    const res = await saavnFetchJson<{ data?: SaavnSongRaw[] }>(
      `/songs/${encodeURIComponent(song.externalId)}`
    );
    const first = res.data?.data?.[0];
    if (!first) return undefined;
    const parsed = parseSaavnSong(first);
    return parsed?.streamUrlsByQuality?.[quality] || parsed?.streamUrl;
  }

  async searchAlbums(query: string, page = 0, limit = 12): Promise<AlbumSummary[]> {
    const params = new URLSearchParams({ query, page: String(page), limit: String(limit) });
    const res = await saavnFetchJson<{
      data?: {
        results?: Array<{
          id?: string;
          name?: string;
          year?: string | number;
          language?: string;
          image?: SaavnImage[];
          artists?: { primary?: SaavnArtistRef[] };
        }>;
      };
    }>(`/search/albums?${params.toString()}`);

    if (!res.ok || !res.data?.data?.results) return [];
    return res.data.data.results
      .filter((a) => a.id && a.name)
      .map((a) => ({
        id: `saavn_album_${a.id}`,
        title: decodeHtmlEntities(a.name),
        artist:
          a.artists?.primary?.map((ar) => decodeHtmlEntities(ar.name)).filter(Boolean).join(', ') ||
          'Various Artists',
        artworkUrl: pickBestImage(a.image),
        year: a.year ? String(a.year) : undefined,
        language: a.language,
        source: 'ONLINE_JIOSAAVN' as const,
      }));
  }

  async searchPlaylists(
    query: string,
    page = 0,
    limit = 12
  ): Promise<FeaturedPlaylistSummary[]> {
    const params = new URLSearchParams({ query, page: String(page), limit: String(limit) });
    const res = await saavnFetchJson<{
      data?: {
        results?: Array<{
          id?: string;
          name?: string;
          songCount?: number;
          image?: SaavnImage[];
        }>;
      };
    }>(`/search/playlists?${params.toString()}`);

    if (!res.ok || !res.data?.data?.results) return [];
    return res.data.data.results
      .filter((p) => p.id && p.name)
      .map((p) => ({
        id: `saavn_playlist_${p.id}`,
        title: decodeHtmlEntities(p.name),
        subtitle: p.songCount ? `${p.songCount} tracks` : 'Curated Playlist',
        artworkUrl: pickBestImage(p.image),
        songCount: p.songCount,
        source: 'ONLINE_JIOSAAVN' as const,
      }));
  }

  async searchArtists(query: string, page = 0, limit = 12): Promise<ArtistSummary[]> {
    const params = new URLSearchParams({ query, page: String(page), limit: String(limit) });
    const res = await saavnFetchJson<{
      data?: {
        results?: Array<{
          id?: string;
          name?: string;
          role?: string;
          image?: SaavnImage[];
        }>;
      };
    }>(`/search/artists?${params.toString()}`);

    if (!res.ok || !res.data?.data?.results) return [];
    return res.data.data.results
      .filter((a) => a.id && a.name)
      .map((a) => ({
        id: `saavn_artist_${a.id}`,
        name: decodeHtmlEntities(a.name),
        role: a.role || 'Artist',
        imageUrl: pickBestImage(a.image),
        source: 'ONLINE_JIOSAAVN' as const,
      }));
  }

  async getPlaylistDetails(rawOrPrefixedId: string): Promise<{
    title: string;
    subtitle?: string;
    artworkUrl?: string;
    songs: Song[];
  } | null> {
    const id = rawOrPrefixedId.replace(/^saavn_playlist_/, '');
    const res = await saavnFetchJson<{
      data?: {
        name?: string;
        description?: string;
        image?: SaavnImage[];
        songs?: SaavnSongRaw[];
      };
    }>(`/playlists?id=${encodeURIComponent(id)}&limit=50`);
    const data = res.data?.data;
    if (!res.ok || !data) return null;
    const songs = (data.songs ?? []).map(parseSaavnSong).filter((s): s is Song => s !== null);
    return {
      title: decodeHtmlEntities(data.name) || 'Playlist',
      subtitle: decodeHtmlEntities(data.description) || `${songs.length} songs`,
      artworkUrl: pickBestImage(data.image) || songs[0]?.artworkUrl,
      songs,
    };
  }

  async getAlbumDetails(rawOrPrefixedId: string): Promise<{
    title: string;
    subtitle?: string;
    artworkUrl?: string;
    songs: Song[];
  } | null> {
    const id = rawOrPrefixedId.replace(/^saavn_album_/, '');
    const res = await saavnFetchJson<{
      data?: {
        name?: string;
        description?: string;
        year?: string | number;
        image?: SaavnImage[];
        artists?: { primary?: SaavnArtistRef[] };
        songs?: SaavnSongRaw[];
      };
    }>(`/albums?id=${encodeURIComponent(id)}`);
    const data = res.data?.data;
    if (!res.ok || !data) return null;
    const songs = (data.songs ?? []).map(parseSaavnSong).filter((s): s is Song => s !== null);
    const artistNames = data.artists?.primary
      ?.map((a) => decodeHtmlEntities(a.name))
      .filter(Boolean)
      .join(', ');
    return {
      title: decodeHtmlEntities(data.name) || 'Album',
      subtitle:
        [artistNames, data.year ? String(data.year) : ''].filter(Boolean).join(' · ') ||
        decodeHtmlEntities(data.description),
      artworkUrl: pickBestImage(data.image) || songs[0]?.artworkUrl,
      songs,
    };
  }

  async getArtistDetails(rawOrPrefixedId: string): Promise<{
    name: string;
    imageUrl?: string;
    songs: Song[];
    albums: AlbumSummary[];
  } | null> {
    const id = rawOrPrefixedId.replace(/^saavn_artist_/, '');
    const res = await saavnFetchJson<{
      data?: {
        name?: string;
        image?: SaavnImage[];
        topSongs?: SaavnSongRaw[];
        topAlbums?: Array<{
          id?: string;
          name?: string;
          year?: string | number;
          image?: SaavnImage[];
        }>;
      };
    }>(`/artists?id=${encodeURIComponent(id)}`);
    const data = res.data?.data;
    if (!res.ok || !data) return null;
    const songs = (data.topSongs ?? []).map(parseSaavnSong).filter((s): s is Song => s !== null);
    const albums: AlbumSummary[] = (data.topAlbums ?? [])
      .filter((a) => a.id && a.name)
      .map((a) => ({
        id: `saavn_album_${a.id}`,
        title: decodeHtmlEntities(a.name),
        artist: decodeHtmlEntities(data.name) || 'Artist',
        artworkUrl: pickBestImage(a.image),
        year: a.year ? String(a.year) : undefined,
        source: 'ONLINE_JIOSAAVN' as const,
      }));
    return {
      name: decodeHtmlEntities(data.name) || 'Artist',
      imageUrl: pickBestImage(data.image),
      songs,
      albums,
    };
  }

  /**
   * Strictly fetches JioSaavn songs ONLY for the Home "Trending Now" shelf.
   */
  async getTrendingNowSongs(): Promise<SearchPageResult> {
    if (isJioSaavnRateLimited()) {
      return {
        songs: [],
        hasMore: false,
        rateLimited: true,
        error: `Trending Now is temporarily rate-limited. Retry in ${getJioSaavnCooldownRemainingSec()}s.`,
      };
    }

    const res = await this.searchSongs('trending hits 2025', 0, 18);
    if (res.rateLimited) {
      return {
        songs: [],
        hasMore: false,
        rateLimited: true,
        error: res.error || 'JioSaavn rate-limited (429). Please retry in a moment.',
      };
    }
    const filtered = res.songs.filter((s) => s.source === 'ONLINE_JIOSAAVN');
    if (filtered.length === 0 && !res.error) {
      const secondary = await this.searchSongs('top 50', 0, 18);
      return {
        ...secondary,
        songs: secondary.songs.filter((s) => s.source === 'ONLINE_JIOSAAVN'),
      };
    }
    return { ...res, songs: filtered };
  }
}

export const jioSaavnProvider = new JioSaavnProvider();
