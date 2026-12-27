import type { Song } from '../types/music.ts';
import type { MusicProvider, SearchPageResult } from './MusicProvider.ts';
import { decodeHtmlEntities } from '../utils/normalize.ts';

interface HearthisTrackRaw {
  id?: string;
  title?: string;
  duration?: string | number;
  genre?: string;
  stream_url?: string;
  preview_url?: string;
  artwork_url_retina?: string;
  artwork_url?: string;
  thumb_hires?: string;
  thumb?: string;
  user?: {
    id?: string;
    username?: string;
    permalink?: string;
  };
}

function mapHearthisTrack(raw: HearthisTrackRaw): Song | null {
  const id = raw.id?.trim();
  const title = decodeHtmlEntities(raw.title);
  // Never use short preview_url clips; require full stream_url and duration > 35s
  const streamUrl = raw.stream_url;
  if (!id || !title || !streamUrl) return null;

  const durationSec = Number(raw.duration || 0);
  if (Number.isFinite(durationSec) && durationSec > 0 && durationSec <= 35) {
    return null;
  }
  const artworkUrl =
    raw.artwork_url_retina || raw.artwork_url || raw.thumb_hires || raw.thumb || undefined;

  return {
    id: `hearthis_${id}`,
    externalId: id,
    title,
    artist: decodeHtmlEntities(raw.user?.username) || raw.user?.permalink || 'Hearthis Artist',
    artistId: raw.user?.id ? `hearthis_user_${raw.user.id}` : undefined,
    durationMs: Number.isFinite(durationSec) && durationSec > 0 ? durationSec * 1000 : 0,
    artworkUrl,
    streamUrl,
    source: 'ONLINE_HEARTHIS',
    genre: raw.genre || undefined,
  };
}

export class HearthisProvider implements MusicProvider {
  readonly id = 'ONLINE_HEARTHIS' as const;
  readonly displayName = 'Hearthis';

  async searchSongs(query: string, page = 0, limit = 16): Promise<SearchPageResult> {
    try {
      const apiPage = page + 1;
      const params = new URLSearchParams({
        t: query.trim(),
        page: String(apiPage),
        count: String(limit),
      });
      const res = await fetch(`/api/hearthis/search?${params.toString()}`, {
        signal: AbortSignal.timeout(9000),
      });
      if (!res.ok) {
        return { songs: [], hasMore: false, error: `Hearthis error (${res.status})` };
      }
      const json = (await res.json()) as HearthisTrackRaw[];
      if (!Array.isArray(json)) {
        return { songs: [], hasMore: false };
      }
      const songs = json.map(mapHearthisTrack).filter((s): s is Song => s !== null);
      return { songs, hasMore: songs.length >= Math.min(limit, 8) };
    } catch (err) {
      return {
        songs: [],
        hasMore: false,
        error: err instanceof Error ? err.message : 'Hearthis search failed',
      };
    }
  }

  async getCategoryTracks(
    category: 'bollywood' | 'indian',
    page = 0,
    limit = 16
  ): Promise<Song[]> {
    try {
      const apiPage = page + 1;
      const res = await fetch(
        `/api/hearthis/category/${category}?page=${apiPage}&count=${limit}`,
        { signal: AbortSignal.timeout(8000) }
      );
      if (!res.ok) return [];
      const json = (await res.json()) as HearthisTrackRaw[];
      if (!Array.isArray(json)) return [];
      return json.map(mapHearthisTrack).filter((s): s is Song => s !== null);
    } catch {
      return [];
    }
  }

  async getPopular(limit = 14): Promise<Song[]> {
    try {
      const res = await fetch(`/api/hearthis/feed?type=popular&page=1&count=${limit}`, {
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) return [];
      const json = (await res.json()) as HearthisTrackRaw[];
      if (!Array.isArray(json)) return [];
      return json.map(mapHearthisTrack).filter((s): s is Song => s !== null);
    } catch {
      return [];
    }
  }
}

export const hearthisProvider = new HearthisProvider();
