import { describe, expect, it, vi } from 'vitest';
import {
  inferAudioMimeFromKey,
  mapBlompSongRow,
  normalizeSupabaseUrl,
  parseEdgeSongUrlPayload,
  stripSupaPrefix,
  SupabaseCatalogProvider,
} from './supabaseProvider.ts';

describe('Blomp Library catalog mapping & auth helpers', () => {
  it('maps Supabase songs rows with embedded artists/albums and omits streamUrl', () => {
    const mapped = mapBlompSongRow({
      id: '123e4567-e89b-12d3-a456-426614174000',
      title: 'Tum Hi Ho',
      artist_id: 'art-1',
      album_id: 'alb-1',
      storage_key: 'tracks/tum_hi_ho.flac',
      duration_seconds: 262,
      cover_url: null,
      genre: 'Romantic',
      release_date: '2013-04-08',
      created_at: '2026-01-10T10:00:00Z',
      artists: {
        id: 'art-1',
        name: 'Arijit Singh',
        bio: null,
        image_url: 'https://example.com/arijit.jpg',
        created_at: '2026-01-01T00:00:00Z',
      },
      albums: {
        id: 'alb-1',
        title: 'Aashiqui 2',
        artist_id: 'art-1',
        cover_url: 'https://example.com/aashiqui2.jpg',
        release_date: '2013-04-08',
        created_at: '2026-01-01T00:00:00Z',
        artists: {
          id: 'art-1',
          name: 'Mithoon',
          image_url: null,
        },
      },
    });

    expect(mapped.song.id).toBe('supa_123e4567-e89b-12d3-a456-426614174000');
    expect(mapped.song.externalId).toBe('123e4567-e89b-12d3-a456-426614174000');
    expect(mapped.song.title).toBe('Tum Hi Ho');
    expect(mapped.song.artist).toBe('Arijit Singh');
    expect(mapped.song.album).toBe('Aashiqui 2');
    expect(mapped.song.artworkUrl).toBe('https://example.com/aashiqui2.jpg');
    expect(mapped.song.durationMs).toBe(262000);
    expect(mapped.song.streamUrl).toBeUndefined();
    expect(mapped.song.isLossless).toBe(true);
    expect(mapped.song.mimeType).toBe('audio/flac');
    expect(mapped.storageKey).toBe('tracks/tum_hi_ho.flac');
  });

  it('applies safe fallbacks for missing title, artist, album, and artwork', () => {
    const mapped = mapBlompSongRow({
      id: 'row-2',
      title: '',
      duration_seconds: null,
      storage_key: 'demo.mp3',
      artists: null,
      albums: {
        id: 'alb-2',
        title: null,
        artists: {
          id: 'art-2',
          name: 'Album Fallback Artist',
        },
      },
    });

    expect(mapped.song.title).toBe('Untitled Song');
    expect(mapped.song.artist).toBe('Album Fallback Artist');
    expect(mapped.song.album).toBe('');
    expect(mapped.song.artworkUrl).toBe('');
    expect(mapped.song.durationMs).toBe(0);
    expect(inferAudioMimeFromKey('demo.mp3')).toBe('audio/mpeg');

    const mappedNoArtist = mapBlompSongRow({ id: 'row-3', title: 'Track Three' });
    expect(mappedNoArtist.song.artist).toBe('Beatzz Library');
    expect(stripSupaPrefix('supa_row-3')).toBe('row-3');
  });

  it('returns friendly non-crashing error state when env vars are missing without mentioning Supabase', async () => {
    const provider = new SupabaseCatalogProvider(async () => null);
    const result = await provider.getBlompLibrary(true);

    expect(result.configured).toBe(false);
    expect(result.songs).toEqual([]);
    expect(result.error).toBeTruthy();
    expect(result.error?.toLowerCase()).not.toContain('supabase');
  });

  it('invokes get-song-url with raw UUID and retries once on 401/403/400 after re-auth', async () => {
    const provider = new SupabaseCatalogProvider();
    const invokeMock = vi
      .fn()
      .mockResolvedValueOnce({
        data: null,
        error: { message: 'Edge Function returned 401', context: { status: 401 } },
      })
      .mockResolvedValueOnce({
        data: { url: 'https://cdn.example.com/signed-audio.mp3?token=abc' },
        error: null,
      });

    const getSessionMock = vi.fn().mockResolvedValue({
      data: { session: { access_token: 'anon-token-1' } },
    });
    const refreshSessionMock = vi.fn().mockResolvedValue({
      data: { session: { access_token: 'anon-token-2' } },
      error: null,
    });

    Object.assign(provider as unknown as Record<string, unknown>, {
      client: {
        auth: {
          getSession: getSessionMock,
          refreshSession: refreshSessionMock,
          signInAnonymously: vi.fn(),
        },
        functions: {
          invoke: invokeMock,
        },
      },
      initPromise: Promise.resolve(true),
      configured: true,
      catalogLoaded: true,
    });

    const mapped = mapBlompSongRow({
      id: 'uuid-999',
      title: 'Blomp Track',
      storage_key: 'songs/blomp.mp3',
    });

    const resolvedUrl = await provider.resolveStreamUrl(mapped.song);

    expect(resolvedUrl).toBe('https://cdn.example.com/signed-audio.mp3?token=abc');
    expect(invokeMock).toHaveBeenCalledTimes(2);
    expect(invokeMock).toHaveBeenNthCalledWith(1, 'get-song-url', {
      body: { songId: 'uuid-999' },
    });
    expect(invokeMock).toHaveBeenNthCalledWith(2, 'get-song-url', {
      body: { songId: 'uuid-999' },
    });
    expect(refreshSessionMock).toHaveBeenCalledTimes(1);
    expect(mapped.song.streamUrl).toBeUndefined();
  });

  it('normalizes /object/ & /render/image/ paths, encodes spaces, and upgrades http to https', () => {
    const base = 'https://dvyuayxugriymziiciam.supabase.co';
    expect(normalizeSupabaseUrl('/object/public/music/my track.mp3', base)).toBe(
      'https://dvyuayxugriymziiciam.supabase.co/storage/v1/object/public/music/my%20track.mp3'
    );
    expect(
      normalizeSupabaseUrl('http://dvyuayxugriymziiciam.supabase.co/render/image/public/covers/a b.jpg', base)
    ).toBe(
      'https://dvyuayxugriymziiciam.supabase.co/storage/v1/render/image/public/covers/a%20b.jpg'
    );
  });

  it('parses alternate get-song-url response fields and diagnostic errors', () => {
    const base = 'https://dvyuayxugriymziiciam.supabase.co';
    expect(parseEdgeSongUrlPayload({ signed_url: 'https://cdn.example.com/a.mp3' }, base).url).toBe(
      'https://cdn.example.com/a.mp3'
    );
    expect(parseEdgeSongUrlPayload({ audioUrl: 'https://cdn.example.com/b.mp3', success: null }, base).url).toBe(
      'https://cdn.example.com/b.mp3'
    );
    expect(parseEdgeSongUrlPayload({ data: { audio_url: '/object/public/song/x y.mp3' } }, base).url).toBe(
      'https://dvyuayxugriymziiciam.supabase.co/storage/v1/object/public/song/x%20y.mp3'
    );
    const errRes = parseEdgeSongUrlPayload(
      { success: false, diagnostic: 'token expired', stage: 'sign', message: 'Denied' },
      base
    );
    expect(errRes.url).toBeUndefined();
    expect(errRes.errorDetail).toContain('token expired');
    expect(errRes.errorDetail).toContain('sign');
    expect(errRes.errorDetail).toContain('Denied');
  });

  it('evicts stale cached URLs when forceRefresh is true', async () => {
    const provider = new SupabaseCatalogProvider();
    const invokeMock = vi
      .fn()
      .mockResolvedValueOnce({ data: { signedUrl: 'https://cdn.example.com/v1.mp3' }, error: null })
      .mockResolvedValueOnce({ data: { audio_url: 'https://cdn.example.com/v2.mp3' }, error: null });

    Object.assign(provider as unknown as Record<string, unknown>, {
      client: {
        auth: {
          getSession: vi.fn().mockResolvedValue({ data: { session: { access_token: 'tok' } } }),
        },
        functions: { invoke: invokeMock },
      },
      initPromise: Promise.resolve(true),
      configured: true,
      catalogLoaded: true,
    });

    const song = mapBlompSongRow({ id: 'uuid-cache-test', title: 'Cache Song' }).song;
    expect(await provider.resolveStreamUrl(song, 'HIGH_320', false)).toBe(
      'https://cdn.example.com/v1.mp3'
    );
    // Cached hit
    expect(await provider.resolveStreamUrl(song, 'HIGH_320', false)).toBe(
      'https://cdn.example.com/v1.mp3'
    );
    expect(invokeMock).toHaveBeenCalledTimes(1);

    // Force refresh evicts cache and fetches fresh URL
    expect(await provider.resolveStreamUrl(song, 'HIGH_320', true)).toBe(
      'https://cdn.example.com/v2.mp3'
    );
    expect(invokeMock).toHaveBeenCalledTimes(2);
  });
});
