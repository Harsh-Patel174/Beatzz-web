import type { Song } from '../types/music.ts';
import type { MusicProvider, SearchPageResult } from './MusicProvider.ts';

interface OpenverseAudioRaw {
  id?: string;
  title?: string;
  url?: string;
  creator?: string;
  thumbnail?: string;
  duration?: number; // milliseconds
  license?: string;
  source?: string;
  audio_set?: {
    title?: string;
    thumbnail?: string;
  };
  genres?: string[];
}

let openverseCooldownUntil = 0;

export class OpenverseProvider implements MusicProvider {
  readonly id = 'ONLINE_OPENVERSE' as const;
  readonly displayName = 'Openverse';

  async searchSongs(query: string, page = 0, limit = 16): Promise<SearchPageResult> {
    if (Date.now() < openverseCooldownUntil) {
      return { songs: [], hasMore: false, rateLimited: true };
    }
    try {
      const apiPage = page + 1; // Openverse uses 1-indexed pages
      const params = new URLSearchParams({
        q: query.trim(),
        category: 'music',
        source: 'jamendo',
        page: String(apiPage),
        page_size: String(limit),
      });
      const res = await fetch(`/api/openverse/audio?${params.toString()}`, {
        signal: AbortSignal.timeout(9500),
      });
      if (res.status === 429) {
        openverseCooldownUntil = Date.now() + 60_000;
        return { songs: [], hasMore: false, rateLimited: true, error: 'Openverse rate-limited (429)' };
      }
      if (!res.ok) {
        return { songs: [], hasMore: false, error: `Openverse error (${res.status})` };
      }
      const json = (await res.json()) as {
        results?: OpenverseAudioRaw[];
        page_count?: number;
      };
      const rawResults = json.results ?? [];
      const songs: Song[] = [];

      for (const item of rawResults) {
        if (!item.id || !item.title || !item.url) continue;
        const title = item.title.trim();
        // Filter out Wikimedia audio, LL-Q pronunciation clips, and tracks < 30s
        if (title.toUpperCase().startsWith('LL-Q')) continue;
        if (
          item.source?.toLowerCase().includes('wikimedia') ||
          item.url.toLowerCase().includes('wikimedia')
        ) {
          continue;
        }
        const durationMs = typeof item.duration === 'number' ? item.duration : 0;
        if (durationMs > 0 && durationMs <= 35_000) continue;

        songs.push({
          id: `openverse_${item.id}`,
          externalId: item.id,
          title,
          artist: item.creator?.trim() || 'Jamendo Artist',
          album: item.audio_set?.title?.trim(),
          durationMs,
          artworkUrl: item.thumbnail || item.audio_set?.thumbnail,
          streamUrl: item.url,
          source: 'ONLINE_OPENVERSE',
          license: item.license ? item.license.toUpperCase() : 'CC',
          genre: item.genres?.[0],
        });
      }

      const pageCount = json.page_count ?? 1;
      return { songs, hasMore: apiPage < pageCount };
    } catch (err) {
      return {
        songs: [],
        hasMore: false,
        error: err instanceof Error ? err.message : 'Openverse search failed',
      };
    }
  }
}

export const openverseProvider = new OpenverseProvider();
