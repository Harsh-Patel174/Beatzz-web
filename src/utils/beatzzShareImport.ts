import type { PreferredQuality, Song } from '../types/music.ts';
import type { DecodedBeatzzPlaylist } from './beatzzShareLink.ts';
import { compositeProvider } from '../providers/CompositeMusicProvider.ts';

export interface BeatzzImportProgress {
  matched: number;
  processed: number;
  total: number;
  title?: string;
}

export async function resolveBeatzzPlaylistSongs(
  decoded: DecodedBeatzzPlaylist,
  quality: PreferredQuality,
  onProgress?: (progress: BeatzzImportProgress) => void
): Promise<Song[]> {
  const total = decoded.tracks.length;
  const resolvedList: Song[] = [];
  const seenIds = new Set<string>();
  let processed = 0;

  const pushUnique = (song: Song) => {
    if (seenIds.has(song.id)) return;
    seenIds.add(song.id);
    resolvedList.push(song);
  };

  // 1. Direct tracks (with valid i + o): copy immediately without unnecessary search calls
  const needsMatching: Array<{ song: Song }> = [];
  for (const item of decoded.tracks) {
    if (item.isDirectMatch) {
      pushUnique(item.song);
      processed += 1;
    } else {
      needsMatching.push({ song: item.song });
    }
  }

  onProgress?.({
    matched: resolvedList.length,
    processed,
    total,
    title: decoded.title,
  });

  // 2. Tracks missing i or o (e.g. local/catalog tracks): match against playable online sources
  for (let i = 0; i < needsMatching.length; i += 3) {
    const batch = needsMatching.slice(i, i + 3);
    const results = await Promise.allSettled(
      batch.map((entry) =>
        compositeProvider.matchPlayableTrack(
          entry.song.title,
          entry.song.artist,
          quality,
          entry.song.durationMs
        )
      )
    );
    results.forEach((res, idx) => {
      processed += 1;
      const orig = batch[idx].song;
      if (res.status === 'fulfilled' && res.value) {
        const matched = res.value;
        pushUnique({
          ...matched,
          title: orig.title || matched.title,
          artist: orig.artist !== 'Unknown Artist' ? orig.artist : matched.artist,
          album: orig.album || matched.album,
          durationMs: orig.durationMs || matched.durationMs,
          artworkUrl: orig.artworkUrl || matched.artworkUrl,
        });
      }
      onProgress?.({
        matched: resolvedList.length,
        processed,
        total,
        title: decoded.title,
      });
    });
  }

  return resolvedList;
}
