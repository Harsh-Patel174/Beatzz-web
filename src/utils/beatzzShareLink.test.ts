import { describe, expect, it } from 'vitest';
import {
  buildCompactPlaylistPayload,
  decodeBeatzzPlaylistLink,
  encodeBeatzzPlaylistLink,
  isBeatzzPlaylistLink,
  MAX_DECOMPRESSED_BYTES,
} from './beatzzShareLink.ts';
import type { Song } from '../types/music.ts';

describe('Cross-platform Beatzz Playlist Share Link', () => {
  it('encodes exact compact JSON schema and round-trips canonical URL', async () => {
    const songs: Song[] = [
      {
        id: 'saavn_xyz123',
        externalId: 'xyz123',
        title: 'Kesariya',
        artist: 'Arijit Singh',
        album: 'Brahmastra',
        durationMs: 268000,
        artworkUrl: 'https://c.saavncdn.com/kesariya.jpg',
        source: 'ONLINE_JIOSAAVN',
      },
      {
        id: 'ytm_vid999',
        externalId: 'vid999',
        title: 'Blinding Lights',
        artist: 'The Weeknd',
        durationMs: 200400,
        artworkUrl: 'https://lh3.googleusercontent.com/blinding.jpg',
        source: 'ONLINE_YTMUSIC',
      },
    ];

    const compact = buildCompactPlaylistPayload({
      name: 'Road Trip Mix',
      artworkUrl: 'https://c.saavncdn.com/cover.jpg',
      songs,
    });

    expect(compact).toEqual({
      f: 'beatzz',
      v: 1,
      t: 'Road Trip Mix',
      a: 'https://c.saavncdn.com/cover.jpg',
      s: [
        {
          i: 'xyz123',
          o: 'ONLINE_JIOSAAVN',
          t: 'Kesariya',
          r: 'Arijit Singh',
          b: 'Brahmastra',
          d: 268,
          u: 'https://c.saavncdn.com/kesariya.jpg',
        },
        {
          i: 'vid999',
          o: 'ONLINE_YT_MUSIC',
          t: 'Blinding Lights',
          r: 'The Weeknd',
          d: 200,
          u: 'https://lh3.googleusercontent.com/blinding.jpg',
        },
      ],
    });

    const url = await encodeBeatzzPlaylistLink(
      { name: 'Road Trip Mix', artworkUrl: 'https://c.saavncdn.com/cover.jpg', songs },
      'https://beatzz.example'
    );
    expect(url.startsWith('https://beatzz.example/playlist#v=1&d=')).toBe(true);
    expect(url.split('#v=1&d=')[1]).not.toMatch(/[+/=]/);

    const decoded = await decodeBeatzzPlaylistLink(url);
    expect(decoded.title).toBe('Road Trip Mix');
    expect(decoded.coverUrl).toBe('https://c.saavncdn.com/cover.jpg');
    expect(decoded.tracks).toHaveLength(2);
    expect(decoded.tracks[0].isDirectMatch).toBe(true);
    expect(decoded.tracks[0].song.source).toBe('ONLINE_JIOSAAVN');
    expect(decoded.tracks[0].song.externalId).toBe('xyz123');
    expect(decoded.tracks[0].song.durationMs).toBe(268000);
    expect(decoded.tracks[1].isDirectMatch).toBe(true);
    expect(decoded.tracks[1].song.source).toBe('ONLINE_YTMUSIC');
  });

  it('strips local, Supabase IDs, and non-https artwork for privacy', async () => {
    const songs: Song[] = [
      {
        id: 'local_123',
        title: 'Voice Note Jam',
        artist: 'Me',
        durationMs: 95000,
        artworkUrl: 'blob:http://localhost:5173/abc',
        source: 'LOCAL',
        isLocal: true,
      },
      {
        id: 'cat_db_secret',
        externalId: 'db_row_99',
        title: 'Catalog Gem',
        artist: 'Indie Star',
        album: 'Midnight',
        durationMs: 180000,
        artworkUrl: 'http://insecure.example/art.jpg',
        streamUrl: 'https://example.supabase.co/signed-secret',
        source: 'ONLINE_SUPABASE',
      },
    ];

    const compact = buildCompactPlaylistPayload({ name: 'Private Mix', songs });
    expect(compact.s[0].i).toBeUndefined();
    expect(compact.s[0].o).toBeUndefined();
    expect(compact.s[0].u).toBeUndefined();
    expect(compact.s[1].i).toBeUndefined();
    expect(compact.s[1].o).toBeUndefined();
    expect(compact.s[1].u).toBeUndefined();

    const url = await encodeBeatzzPlaylistLink({ name: 'Private Mix', songs }, 'https://beatzz.app');
    const decoded = await decodeBeatzzPlaylistLink(url);
    expect(decoded.tracks[0].isDirectMatch).toBe(false);
    expect(decoded.tracks[1].isDirectMatch).toBe(false);
    expect(decoded.tracks[1].song.title).toBe('Catalog Gem');
  });

  it('accepts all cross-platform URL variants and multi-line share messages', async () => {
    const url = await encodeBeatzzPlaylistLink(
      {
        name: 'Vibes',
        songs: [
          {
            id: 'audius_abc',
            externalId: 'abc',
            title: 'Sunset',
            artist: 'Lofi',
            durationMs: 120000,
            source: 'ONLINE_AUDIUS',
          },
        ],
      },
      'https://any-host.org'
    );
    const token = url.split('#v=1&d=')[1];

    const variants = [
      `https://other.domain/playlist?v=1&d=${token}`,
      `https://other.domain/share#d=${token}`,
      `https://other.domain/open?beatzz=${token}`,
      `https://other.domain/open?p=${token}`,
      `beatzz://playlist#v=1&d=${token}`,
      `Check out my Beatzz playlist!\n🎵 Vibes\nhttps://other.domain/playlist#v=1&d=${token}\nEnjoy!`,
    ];

    for (const v of variants) {
      expect(isBeatzzPlaylistLink(v)).toBe(true);
      const decoded = await decodeBeatzzPlaylistLink(v);
      expect(decoded.title).toBe('Vibes');
      expect(decoded.tracks[0].song.externalId).toBe('abc');
      expect(decoded.tracks[0].song.source).toBe('ONLINE_AUDIUS');
    }
  });

  it('rejects oversized decompressed payloads (> 2 MB) and invalid format markers', async () => {
    const bigPayload = JSON.stringify({
      f: 'beatzz',
      v: 1,
      t: 'Huge',
      s: [{ t: 'X'.repeat(MAX_DECOMPRESSED_BYTES + 1024) }],
    });
    const stream = new CompressionStream('gzip');
    const writer = stream.writable.getWriter();
    await writer.write(new TextEncoder().encode(bigPayload));
    await writer.close();
    const gzBytes = new Uint8Array(await new Response(stream.readable).arrayBuffer());
    let bin = '';
    for (let i = 0; i < gzBytes.length; i += 0x8000) {
      bin += String.fromCharCode(...gzBytes.subarray(i, i + 0x8000));
    }
    const token = btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');

    await expect(
      decodeBeatzzPlaylistLink(`https://beatzz.app/playlist#v=1&d=${token}`)
    ).rejects.toThrow(/2 MB/i);

    const badFormat = JSON.stringify({ f: 'other', v: 1, t: 'Bad', s: [{ t: 'Song' }] });
    const badStream = new CompressionStream('gzip');
    const badWriter = badStream.writable.getWriter();
    await badWriter.write(new TextEncoder().encode(badFormat));
    await badWriter.close();
    const badGz = new Uint8Array(await new Response(badStream.readable).arrayBuffer());
    const badToken = btoa(String.fromCharCode(...badGz))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '');

    await expect(
      decodeBeatzzPlaylistLink(`https://beatzz.app/playlist#v=1&d=${badToken}`)
    ).rejects.toThrow(/format/i);
  });
});
