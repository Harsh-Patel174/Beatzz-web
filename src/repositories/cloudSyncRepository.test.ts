import { describe, expect, it } from 'vitest';
import type { PlaylistModel, Song } from '../types/music.ts';
import {
  favoriteRowToSong,
  formatFriendlySyncError,
  mergeFavoritesForSync,
  mergePlaylistsForSync,
  playlistSongRowToSong,
  playlistToRow,
  songToFavoriteRow,
  songToPlaylistSongRow,
} from './cloudSyncRepository.ts';

function makeSong(overrides: Partial<Song> = {}): Song {
  return {
    id: 'saavn_123',
    title: 'Kesariya',
    artist: 'Arijit Singh',
    album: 'Brahmastra',
    durationMs: 268_000,
    artworkUrl: 'https://c.saavncdn.com/kesariya.jpg',
    streamUrl: 'https://aac.saavncdn.com/kesariya.mp4',
    source: 'ONLINE_JIOSAAVN',
    year: '2022',
    language: 'hindi',
    ...overrides,
  };
}

describe('Cross-platform cloud sync repository', () => {
  it('omits stream_url completely from synced rows and includes all required NOT NULL fields', () => {
    const supaSong = makeSong({
      id: 'supa_uuid-1',
      title: 'Zara Sa',
      artist: '',
      album: undefined,
      source: 'ONLINE_SUPABASE',
      streamUrl: 'https://storage.blomp.com/temporary-signed-url',
    });

    const plRow = songToPlaylistSongRow('user-1', 'pl-1', supaSong);
    expect('stream_url' in plRow).toBe(false);
    expect(plRow.artist).toBe('');
    expect(plRow.album).toBe('');
    expect(plRow.duration_sec).toBe(268);
    expect(plRow.artwork_url).toBe('https://c.saavncdn.com/kesariya.jpg');

    const favRow = songToFavoriteRow('user-1', supaSong);
    expect('stream_url' in favRow).toBe(false);
    expect(favRow.year).toBe(2022);
    expect(favRow.artist_id).toBe('');
    expect(favRow.album).toBe('');

    const mappedPlaylistRow = playlistToRow('user-1', {
      id: 'pl-1',
      name: 'Morning',
      songs: [],
      createdAt: 1000,
      updatedAt: 2000,
    });
    expect(mappedPlaylistRow.subtitle).toBe('Custom Playlist');
    expect(mappedPlaylistRow.artwork_url).toBe('');

    const roundTrip = playlistSongRowToSong(plRow);
    expect(roundTrip.source).toBe('ONLINE_SUPABASE');
    expect(roundTrip.externalId).toBe('uuid-1');
    expect(roundTrip.streamUrl).toBeUndefined();
    expect(roundTrip.needsResolution).toBe(true);
  });

  it('normalizes Android ONLINE_YT_MUSIC favorite rows cleanly', () => {
    const song = favoriteRowToSong({
      user_id: 'u1',
      song_id: 'ytm_abc123',
      title: 'Night Changes',
      artist: 'One Direction',
      artist_id: '',
      album: 'FOUR',
      duration_sec: 226,
      year: 2014,
      language: 'english',
      artwork_url: 'https://lh3.googleusercontent.com/cover.jpg',
      source: 'ONLINE_YT_MUSIC',
      added_at: '2026-01-01T00:00:00Z',
    });
    expect(song.source).toBe('ONLINE_YTMUSIC');
    expect(song.year).toBe('2014');
    expect(song.durationMs).toBe(226_000);
  });

  it('merges local-only and remote playlists/favorites and formats friendly errors', () => {
    const localOnlyPl: PlaylistModel = {
      id: 'pl_local_1',
      name: 'Gym Mix',
      songs: [
        makeSong({ id: 'saavn_99', title: 'Apna Time Aayega' }),
        makeSong({ id: 'saavn_99', title: 'Apna Time Aayega' }),
      ],
      createdAt: 1000,
      updatedAt: 2000,
    };
    const remotePlRow = {
      id: 'pl_android_1',
      user_id: 'u1',
      title: 'Android Drive',
      subtitle: 'From phone',
      artwork_url: 'https://example.com/a.jpg',
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-02T00:00:00Z',
    };
    const remoteSongRow = songToPlaylistSongRow(
      'u1',
      'pl_android_1',
      makeSong({ id: 'saavn_200', title: 'Tum Hi Ho' })
    );

    const { mergedPlaylists, playlistRowsToUpsert, playlistSongRowsToUpsert } =
      mergePlaylistsForSync('u1', [localOnlyPl], [remotePlRow], [remoteSongRow]);

    expect(mergedPlaylists.map((p) => p.id)).toContain('pl_local_1');
    expect(mergedPlaylists.map((p) => p.id)).toContain('pl_android_1');
    expect(playlistRowsToUpsert.map((r) => r.id)).toEqual(['pl_local_1']);
    expect(playlistSongRowsToUpsert.map((s) => s.song_id)).toEqual(['saavn_99']);

    const favMerge = mergeFavoritesForSync(
      'u1',
      [makeSong({ id: 'saavn_local_fav' }), makeSong({ id: 'saavn_local_fav' })],
      [songToFavoriteRow('u1', makeSong({ id: 'saavn_remote_fav' }))]
    );
    expect(favMerge.mergedFavorites.map((f) => f.id)).toEqual([
      'saavn_local_fav',
      'saavn_remote_fav',
    ]);
    expect(favMerge.favoriteRowsToUpsert.map((f) => f.song_id)).toEqual(['saavn_local_fav']);

    const friendly = formatFriendlySyncError(new Error('HTTP 401 Bearer secret-token-xyz'));
    expect(friendly).not.toContain('secret-token');
    expect(friendly).toContain('Session expired');

    const rlsFriendly = formatFriendlySyncError(
      new Error('[42501] new row violates row-level security policy for table "user_playlists"')
    );
    expect(rlsFriendly).toContain('account permissions');
  });
});
