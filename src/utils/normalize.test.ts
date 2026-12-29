import { describe, expect, it } from 'vitest';
import { deduplicateSongs, getSongBadge, makeTrackDedupeKey } from '../utils/normalize.ts';
import { parseLrc } from '../providers/supportingApis.ts';
import { parseBeatzzImportFile } from '../components/SharePlaylistModal.tsx';
import type { Song } from '../types/music.ts';

describe('Beatzz core utilities', () => {
  it('deduplicates tracks by normalized title + artist and prefers higher-priority sources', () => {
    const songs: Song[] = [
      {
        id: 'yt_1',
        title: 'Midnight City (Official Audio)',
        artist: 'M83',
        durationMs: 243000,
        source: 'ONLINE_YTMUSIC',
      },
      {
        id: 'saavn_1',
        title: 'Midnight City',
        artist: 'M83',
        durationMs: 243000,
        streamUrl: 'https://example.com/320.mp4',
        source: 'ONLINE_JIOSAAVN',
      },
    ];
    expect(makeTrackDedupeKey(songs[0].title, songs[0].artist)).toBe(
      makeTrackDedupeKey(songs[1].title, songs[1].artist)
    );
    const deduped = deduplicateSongs(songs);
    expect(deduped).toHaveLength(1);
    expect(deduped[0].id).toBe('saavn_1');
  });

  it('never leaks Supabase label in UI badges', () => {
    const supaSong: Song = {
      id: 'cat_db_1',
      title: 'Hidden Gem',
      artist: 'Indie Artist',
      durationMs: 180000,
      source: 'ONLINE_SUPABASE',
    };
    const badge = getSongBadge(supaSong);
    expect(badge).toBeNull();

    const losslessSupa: Song = { ...supaSong, isLossless: true };
    const losslessBadge = getSongBadge(losslessSupa);
    expect(losslessBadge?.label).toBe('LOSSLESS');
    expect(losslessBadge?.label.toLowerCase()).not.toContain('supabase');

    expect(
      getSongBadge({
        id: 'saavn_2',
        title: 'Track',
        artist: 'Artist',
        durationMs: 200000,
        source: 'ONLINE_JIOSAAVN',
      })
    ).toBeNull();
  });

  it('parses LRC synced lyrics timestamps accurately', () => {
    const lrc = '[00:12.50]First line\n[01:05.200]Second line';
    const parsed = parseLrc(lrc);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toEqual({ timeMs: 12500, text: 'First line' });
    expect(parsed[1]).toEqual({ timeMs: 65200, text: 'Second line' });
  });

  it('parses portable .beatzz.json playlist import files', () => {
    const raw = JSON.stringify({
      format: 'beatzz-playlist-v1',
      exportedAt: '2026-12-27T00:00:00.000Z',
      playlist: {
        name: 'Roadtrip',
        description: 'Cruising',
        songs: [
          {
            id: 's1',
            title: 'Track One',
            artist: 'Artist One',
            durationMs: 200000,
            source: 'ONLINE_AUDIUS',
          },
        ],
      },
    });
    const imported = parseBeatzzImportFile(raw);
    expect(imported.name).toBe('Roadtrip');
    expect(imported.songs).toHaveLength(1);
    expect(imported.importedFrom).toBe('.beatzz.json');
  });

  it('filters out 30-second and <= 35s online clips during deduplication', () => {
    const songs: Song[] = [
      {
        id: 'short_30s',
        title: 'Preview Clip',
        artist: 'Artist',
        durationMs: 30_000,
        source: 'ONLINE_AUDIUS',
      },
      {
        id: 'full_song',
        title: 'Full Song',
        artist: 'Artist',
        durationMs: 210_000,
        source: 'ONLINE_AUDIUS',
      },
    ];
    const filtered = deduplicateSongs(songs);
    expect(filtered).toHaveLength(1);
    expect(filtered[0].id).toBe('full_song');
  });
});
