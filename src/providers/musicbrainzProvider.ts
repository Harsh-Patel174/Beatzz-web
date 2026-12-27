import type { Song } from '../types/music.ts';
import type { MusicProvider, SearchPageResult } from './MusicProvider.ts';

interface MbRecordingRaw {
  id?: string;
  title?: string;
  length?: number;
  'artist-credit'?: Array<{
    name?: string;
    artist?: { id?: string; name?: string };
  }>;
  releases?: Array<{
    id?: string;
    title?: string;
    date?: string;
  }>;
}

export class MusicBrainzProvider implements MusicProvider {
  readonly id = 'ONLINE_MUSICBRAINZ' as const;
  readonly displayName = 'MusicBrainz';

  async searchSongs(query: string, page = 0, limit = 12): Promise<SearchPageResult> {
    try {
      const offset = page * limit;
      const params = new URLSearchParams({
        query: query.trim(),
        fmt: 'json',
        limit: String(limit),
        offset: String(offset),
      });
      const res = await fetch(`/api/musicbrainz/recording?${params.toString()}`, {
        signal: AbortSignal.timeout(12000),
      });
      if (!res.ok) {
        return { songs: [], hasMore: false, error: `MusicBrainz error (${res.status})` };
      }
      const json = (await res.json()) as {
        count?: number;
        recordings?: MbRecordingRaw[];
      };

      const recordings = json.recordings ?? [];
      const songs: Song[] = [];

      for (const rec of recordings) {
        if (!rec.id || !rec.title) continue;
        const artist =
          rec['artist-credit']
            ?.map((ac) => ac.name || ac.artist?.name)
            .filter(Boolean)
            .join(', ') || 'Unknown Artist';
        const release = rec.releases?.[0];
        const yearMatch = release?.date?.match(/\d{4}/);
        const artworkUrl = release?.id
          ? `https://coverartarchive.org/release/${encodeURIComponent(release.id)}/front-250`
          : undefined;

        const durationMs = typeof rec.length === 'number' ? rec.length : 0;
        if (durationMs > 0 && durationMs <= 35_000) continue;

        songs.push({
          id: `mb_${rec.id}`,
          externalId: rec.id,
          title: rec.title.trim(),
          artist,
          album: release?.title,
          durationMs,
          artworkUrl,
          year: yearMatch?.[0],
          source: 'ONLINE_MUSICBRAINZ',
          needsResolution: true, // Metadata only; matched to playable source on play
        });
      }

      const total = json.count ?? 0;
      return { songs, hasMore: offset + limit < total };
    } catch (err) {
      return {
        songs: [],
        hasMore: false,
        error: err instanceof Error ? err.message : 'MusicBrainz search failed',
      };
    }
  }
}

export const musicBrainzProvider = new MusicBrainzProvider();
