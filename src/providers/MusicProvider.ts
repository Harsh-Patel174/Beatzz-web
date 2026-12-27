import type { AudioSource, PreferredQuality, Song } from '../types/music.ts';

export interface SearchPageResult {
  songs: Song[];
  hasMore: boolean;
  rateLimited?: boolean;
  error?: string;
}

export interface MusicProvider {
  readonly id: AudioSource;
  readonly displayName: string;
  searchSongs(query: string, page: number, limit: number): Promise<SearchPageResult>;
  resolveStreamUrl?(song: Song, quality: PreferredQuality): Promise<string | undefined>;
}
