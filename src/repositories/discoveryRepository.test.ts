import { describe, expect, it } from 'vitest';
import type { Song } from '../types/music.ts';
import {
  doesSongCreditArtist,
  isValidArtistPortraitUrl,
  upgradeStudioHeadshotUrl,
  YTMUSIC_HOME_SHELVES,
} from './discoveryRepository.ts';

function makeSong(title: string, artist: string): Song {
  return {
    id: `${title}_${artist}`,
    title,
    artist,
    durationMs: 210_000,
    source: 'ONLINE_JIOSAAVN',
  };
}

describe('YouTube Music Home shelves & Artist Profile helpers', () => {
  it('defines all 4 YouTube Music Home shelves with exact queries and queue labels', () => {
    expect(YTMUSIC_HOME_SHELVES).toEqual([
      {
        id: 'ytm-trending',
        title: 'YouTube Music Trending',
        query: 'trending songs 2025',
        queueLabel: 'YOUTUBE MUSIC',
      },
      {
        id: 'ytm-hindi',
        title: 'YouTube Music Hindi Hits',
        query: 'latest hindi bollywood songs',
        queueLabel: 'YT MUSIC HINDI',
      },
      {
        id: 'ytm-chill',
        title: 'YouTube Music Chill & Lo-Fi',
        query: 'chill lofi music hits',
        queueLabel: 'YT MUSIC CHILL',
      },
      {
        id: 'ytm-party',
        title: 'YouTube Music Party & Workout',
        query: 'party workout dance hits',
        queueLabel: 'YT MUSIC PARTY',
      },
    ]);
  });

  it('excludes Audius avatars & artist-default- placeholders and upgrades _50x50/_150x150 to _500x500', () => {
    expect(
      isValidArtistPortraitUrl('https://c.saavncdn.com/artists/Arijit_Singh_150x150.jpg')
    ).toBe(true);
    expect(
      isValidArtistPortraitUrl('https://www.jiosaavn.com/_i/3.0/artist-default-music.png')
    ).toBe(false);
    expect(
      isValidArtistPortraitUrl('https://creatornode.audius.co/content/abc/profile_picture.jpg')
    ).toBe(false);
    expect(isValidArtistPortraitUrl('')).toBe(false);

    expect(upgradeStudioHeadshotUrl('https://c.saavncdn.com/artists/Pritam_50x50.jpg')).toBe(
      'https://c.saavncdn.com/artists/Pritam_500x500.jpg'
    );
    expect(upgradeStudioHeadshotUrl('https://c.saavncdn.com/artists/Shreya_150x150.jpg')).toBe(
      'https://c.saavncdn.com/artists/Shreya_500x500.jpg'
    );
  });

  it('filters artist profile songs to tracks that actually credit the artist', () => {
    expect(doesSongCreditArtist(makeSong('Zara Sa', 'Pritam, KK, Sayeed Quadri'), 'KK')).toBe(true);
    expect(doesSongCreditArtist(makeSong('Softly', 'Karan Aujla & Ikky'), 'KK')).toBe(false);
    expect(doesSongCreditArtist(makeSong('Tum Hi Ho', 'Mithoon feat. Arijit Singh'), 'Arijit Singh')).toBe(
      true
    );
    expect(doesSongCreditArtist(makeSong('Kesariya', 'Arijit Singh'), 'Shreya Ghoshal')).toBe(false);
  });
});
