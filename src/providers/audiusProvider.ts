import type { PreferredQuality, Song } from '../types/music.ts';
import type { MusicProvider, SearchPageResult } from './MusicProvider.ts';

interface AudiusTrackRaw {
  id?: string;
  title?: string;
  duration?: number;
  genre?: string;
  mood?: string;
  user?: {
    id?: string;
    name?: string;
    handle?: string;
  };
  artwork?: {
    '150x150'?: string;
    '480x480'?: string;
    '1000x1000'?: string;
  };
}

let cachedHosts: string[] = [];
let hostsFetchedAt = 0;

async function fetchHealthyHosts(): Promise<string[]> {
  if (cachedHosts.length > 0 && Date.now() - hostsFetchedAt < 5 * 60 * 1000) {
    return cachedHosts;
  }
  try {
    const res = await fetch('/api/audius/hosts', { signal: AbortSignal.timeout(5000) });
    if (res.ok) {
      const data = (await res.json()) as { data?: string[] };
      if (Array.isArray(data.data) && data.data.length > 0) {
        cachedHosts = data.data;
        hostsFetchedAt = Date.now();
        return cachedHosts;
      }
    }
  } catch {
    // Fallback
  }
  return ['https://discoveryprovider.audius.co'];
}

function buildStreamUrl(host: string, trackId: string): string {
  return `${host.replace(/\/$/, '')}/v1/tracks/${encodeURIComponent(trackId)}/stream?app_name=Beatzz`;
}

function mapAudiusTrack(raw: AudiusTrackRaw, host: string): Song | null {
  if (!raw.id || !raw.title) return null;
  const durationMs = typeof raw.duration === 'number' ? raw.duration * 1000 : 0;
  if (durationMs > 0 && durationMs <= 35_000) return null;
  const artwork =
    raw.artwork?.['480x480'] || raw.artwork?.['1000x1000'] || raw.artwork?.['150x150'];
  const streamUrl = buildStreamUrl(host, raw.id);
  return {
    id: `audius_${raw.id}`,
    externalId: raw.id,
    title: raw.title.trim(),
    artist: raw.user?.name?.trim() || raw.user?.handle || 'Audius Artist',
    artistId: raw.user?.id ? `audius_user_${raw.user.id}` : undefined,
    durationMs,
    artworkUrl: artwork,
    streamUrl,
    source: 'ONLINE_AUDIUS',
    genre: raw.genre,
  };
}

export class AudiusProvider implements MusicProvider {
  readonly id = 'ONLINE_AUDIUS' as const;
  readonly displayName = 'Audius';

  async searchSongs(query: string, page = 0, limit = 16): Promise<SearchPageResult> {
    try {
      const hosts = await fetchHealthyHosts();
      const host = hosts[0] || 'https://discoveryprovider.audius.co';
      const offset = page * limit;
      const params = new URLSearchParams({
        query: query.trim(),
        limit: String(limit),
        offset: String(offset),
        app_name: 'Beatzz',
      });
      const res = await fetch(`/api/audius/v1/tracks/search?${params.toString()}`, {
        signal: AbortSignal.timeout(9000),
      });
      if (!res.ok) {
        return { songs: [], hasMore: false, error: `Audius error (${res.status})` };
      }
      const json = (await res.json()) as { data?: AudiusTrackRaw[] };
      const songs = (json.data ?? [])
        .map((t) => mapAudiusTrack(t, host))
        .filter((s): s is Song => s !== null);
      return { songs, hasMore: songs.length >= limit };
    } catch (err) {
      return {
        songs: [],
        hasMore: false,
        error: err instanceof Error ? err.message : 'Audius search failed',
      };
    }
  }

  async getTrending(limit = 14): Promise<Song[]> {
    try {
      const hosts = await fetchHealthyHosts();
      const host = hosts[0] || 'https://discoveryprovider.audius.co';
      const res = await fetch(
        `/api/audius/v1/tracks/trending?limit=${limit}&app_name=Beatzz`,
        { signal: AbortSignal.timeout(8000) }
      );
      if (!res.ok) return [];
      const json = (await res.json()) as { data?: AudiusTrackRaw[] };
      return (json.data ?? [])
        .map((t) => mapAudiusTrack(t, host))
        .filter((s): s is Song => s !== null);
    } catch {
      return [];
    }
  }

  async resolveStreamUrl(song: Song, _quality: PreferredQuality): Promise<string | undefined> {
    if (!song.externalId) return song.streamUrl;
    const hosts = await fetchHealthyHosts();
    // Rotate host if current streamUrl failed
    const currentHost = song.streamUrl ? new URL(song.streamUrl).origin : '';
    const nextHost = hosts.find((h) => h !== currentHost) || hosts[0];
    return buildStreamUrl(nextHost, song.externalId);
  }
}

export const audiusProvider = new AudiusProvider();
