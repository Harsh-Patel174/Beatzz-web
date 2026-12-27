import type { Song } from '../types/music.ts';
import type { MusicProvider, SearchPageResult } from './MusicProvider.ts';

interface RadioStationRaw {
  stationuuid?: string;
  name?: string;
  url_resolved?: string;
  url?: string;
  favicon?: string;
  tags?: string;
  country?: string;
  language?: string;
  codec?: string;
  bitrate?: number;
}

function mapStationToSong(st: RadioStationRaw): Song | null {
  const id = st.stationuuid?.trim();
  const title = st.name?.trim();
  const streamUrl = st.url_resolved || st.url;
  if (!id || !title || !streamUrl) return null;

  const isHttps = streamUrl.startsWith('https://');
  if (!isHttps) return null; // Prefer HTTPS streams for reliable playback

  return {
    id: `radio_${id}`,
    externalId: id,
    title,
    artist: st.tags
      ? st.tags
          .split(',')
          .slice(0, 3)
          .map((t) => t.trim())
          .filter(Boolean)
          .join(' · ')
      : 'Bollywood & Hindi Radio',
    album: 'Live Radio',
    durationMs: 0,
    artworkUrl: st.favicon?.startsWith('https://') ? st.favicon : undefined,
    streamUrl,
    source: 'ONLINE_RADIO',
    language: st.language || 'hindi',
    genre: 'Live Radio',
  };
}

export class RadioBrowserProvider implements MusicProvider {
  readonly id = 'ONLINE_RADIO' as const;
  readonly displayName = 'Live Radio';

  async searchSongs(query: string, page = 0, limit = 12): Promise<SearchPageResult> {
    if (page > 0) return { songs: [], hasMore: false };
    try {
      const clean = query.trim();
      const params = new URLSearchParams({
        name: clean,
        hidebroken: 'true',
        order: 'clickcount',
        reverse: 'true',
        limit: String(limit),
      });
      const res = await fetch(`/api/radio/search?${params.toString()}`, {
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) {
        return { songs: [], hasMore: false, error: `Radio error (${res.status})` };
      }
      const data = (await res.json()) as RadioStationRaw[];
      const songs = (Array.isArray(data) ? data : [])
        .map(mapStationToSong)
        .filter((s): s is Song => s !== null);
      return { songs, hasMore: false };
    } catch (err) {
      return {
        songs: [],
        hasMore: false,
        error: err instanceof Error ? err.message : 'Radio search failed',
      };
    }
  }

  async getBollywoodHindiStations(limit = 12): Promise<Song[]> {
    try {
      const params = new URLSearchParams({
        tag: 'bollywood',
        hidebroken: 'true',
        order: 'clickcount',
        reverse: 'true',
        limit: String(limit * 2),
      });
      const res = await fetch(`/api/radio/search?${params.toString()}`, {
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) return [];
      const data = (await res.json()) as RadioStationRaw[];
      return (Array.isArray(data) ? data : [])
        .map(mapStationToSong)
        .filter((s): s is Song => s !== null)
        .slice(0, limit);
    } catch {
      return [];
    }
  }
}

export const radioBrowserProvider = new RadioBrowserProvider();
