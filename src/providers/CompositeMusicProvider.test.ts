import { describe, expect, it } from 'vitest';
import { scorePlayableMatch } from './CompositeMusicProvider.ts';
import type { Song } from '../types/music.ts';

describe('scorePlayableMatch strict anti-remix & anti-random matching', () => {
  it('accepts an exact original track match with high score', () => {
    const candidate: Song = {
      id: 'saavn_1',
      title: 'Kesariya (From "Brahmastra")',
      artist: 'Arijit Singh, Pritam',
      durationMs: 268000,
      source: 'ONLINE_JIOSAAVN',
    };
    const score = scorePlayableMatch(candidate, 'Kesariya', 'Arijit Singh', 268000);
    expect(score).toBeGreaterThanOrEqual(70);
  });

  it('rejects DJ remixes, mashups, slowed/reverb, and cover versions when original was requested', () => {
    const remix: Song = {
      id: 'hearthis_1',
      title: 'Kesariya (DJ Saad Hard Trap Remix)',
      artist: 'DJ Saad',
      durationMs: 240000,
      source: 'ONLINE_HEARTHIS',
    };
    const mashup: Song = {
      id: 'audius_1',
      title: 'Kesariya X Saibo Mashup Slowed Reverb',
      artist: 'Arijit Singh',
      durationMs: 260000,
      source: 'ONLINE_AUDIUS',
    };
    const cover: Song = {
      id: 'audius_2',
      title: 'Kesariya (Fingerstyle Guitar Cover)',
      artist: 'Acoustic Cover',
      durationMs: 210000,
      source: 'ONLINE_AUDIUS',
    };

    expect(scorePlayableMatch(remix, 'Kesariya', 'Arijit Singh', 268000)).toBeLessThan(0);
    expect(scorePlayableMatch(mashup, 'Kesariya', 'Arijit Singh', 268000)).toBeLessThan(0);
    expect(scorePlayableMatch(cover, 'Kesariya', 'Arijit Singh', 268000)).toBeLessThan(0);
  });

  it('rejects completely unrelated random songs', () => {
    const randomSong: Song = {
      id: 'audius_99',
      title: 'Breaking The Rules',
      artist: 'Atlest12',
      durationMs: 224000,
      source: 'ONLINE_AUDIUS',
    };
    expect(scorePlayableMatch(randomSong, 'Tum Hi Ho', 'Arijit Singh', 262000)).toBeLessThan(0);
  });

  it('allows a remix if the imported track title explicitly requested a remix', () => {
    const remix: Song = {
      id: 'audius_5',
      title: 'Apna Bana Le Remix',
      artist: 'DJ Chetas',
      durationMs: 210000,
      source: 'ONLINE_AUDIUS',
    };
    const score = scorePlayableMatch(remix, 'Apna Bana Le Remix', 'DJ Chetas', 210000);
    expect(score).toBeGreaterThanOrEqual(70);
  });

  it('accepts full-length Audius songs with uploader-style singer/movie credits in title', () => {
    const audiusTrack: Song = {
      id: 'audius_khushi',
      title:
        'Khushi Jab Bhi Teri Main Kam Dekhta Hun _ Jubin Nautiyal_ Khushali Kumar _ Khushi Jab Bhi Teri Song(MP3_70K)',
      artist: 'Anik',
      durationMs: 266000,
      source: 'ONLINE_AUDIUS',
    };
    const score = scorePlayableMatch(audiusTrack, 'Khushi Jab Bhi Teri', 'Jubin Nautiyal');
    expect(score).toBeGreaterThanOrEqual(70);
  });

  it('rejects same-title songs by a different artist and similar-title different songs', () => {
    const sameTitleWrongArtist: Song = {
      id: 'audius_other',
      title: 'Believer',
      artist: 'Random Beatmaker',
      durationMs: 204000,
      source: 'ONLINE_AUDIUS',
    };
    const similarTitleSameArtist: Song = {
      id: 'saavn_diff',
      title: 'Dil Mein Ho Tum',
      artist: 'Shreya Ghoshal',
      durationMs: 240000,
      source: 'ONLINE_JIOSAAVN',
    };
    expect(
      scorePlayableMatch(sameTitleWrongArtist, 'Believer', 'Imagine Dragons', 204000)
    ).toBeLessThan(0);
    expect(
      scorePlayableMatch(similarTitleSameArtist, 'Dil', 'Shreya Ghoshal', 240000)
    ).toBeLessThan(0);
  });
});
