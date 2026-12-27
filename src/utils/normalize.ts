import type { AudioSource, PreferredQuality, Song } from '../types/music.ts';

const HTML_ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#039;': "'",
  '&#39;': "'",
  '&apos;': "'",
};

export function decodeHtmlEntities(input?: string | null): string {
  if (!input) return '';
  return input
    .replace(/&(amp|lt|gt|quot|#039|#39|apos);/g, (m) => HTML_ENTITIES[m] ?? m)
    .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(Number(num)))
    .trim();
}

export function normalizeText(str?: string): string {
  if (!str) return '';
  return decodeHtmlEntities(str)
    .toLowerCase()
    .replace(/\(feat\.?[^)]*\)/gi, '')
    .replace(/\[feat\.?[^\]]*\]/gi, '')
    .replace(/\(official[^)]*\)/gi, '')
    .replace(/\(audio[^)]*\)/gi, '')
    .replace(/\(lyrics[^)]*\)/gi, '')
    .replace(/[^a-z0-9\u0900-\u097f]+/gi, ' ')
    .trim();
}

export function makeTrackDedupeKey(title: string, artist: string): string {
  const normTitle = normalizeText(title);
  const firstArtist = normalizeText(artist.split(',')[0] || artist);
  return `${normTitle}::${firstArtist}`;
}

const SOURCE_PRIORITY: Record<AudioSource, number> = {
  LOCAL: 100,
  ONLINE_SUPABASE: 90,
  ONLINE_JIOSAAVN: 85,
  ONLINE_AUDIUS: 75,
  ONLINE_HEARTHIS: 72,
  ONLINE_CCMIXTER: 68,
  ONLINE_OPENVERSE: 65,
  ONLINE_ARCHIVE: 60,
  ONLINE_RADIO: 50,
  ONLINE_YTMUSIC: 35,
  ONLINE_MUSICBRAINZ: 30,
};

export const MIN_FULL_SONG_MS = 35_000;

export function isFullLengthSong(song: Song): boolean {
  if (song.isLocal || song.source === 'LOCAL' || song.source === 'ONLINE_RADIO') return true;
  if (song.durationMs > 0 && song.durationMs <= MIN_FULL_SONG_MS) return false;
  return true;
}

export function deduplicateSongs(songs: Song[]): Song[] {
  const map = new Map<string, Song>();
  for (const song of songs) {
    if (!song.title?.trim()) continue;
    if (!isFullLengthSong(song)) continue;
    const key = makeTrackDedupeKey(song.title, song.artist || 'unknown');
    const existing = map.get(key);
    if (!existing) {
      map.set(key, song);
      continue;
    }
    const existingScore = SOURCE_PRIORITY[existing.source] + (existing.streamUrl ? 10 : 0);
    const nextScore = SOURCE_PRIORITY[song.source] + (song.streamUrl ? 10 : 0);
    if (nextScore > existingScore) {
      map.set(key, {
        ...song,
        artworkUrl: song.artworkUrl || existing.artworkUrl,
        durationMs: song.durationMs || existing.durationMs,
      });
    }
  }
  return Array.from(map.values());
}

export function formatDuration(ms?: number): string {
  if (!ms || !Number.isFinite(ms) || ms <= 0) return '0:00';
  const totalSec = Math.floor(ms / 1000);
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function pickStreamUrlForQuality(song: Song, quality: PreferredQuality): string | undefined {
  const map = song.streamUrlsByQuality;
  if (!map) return song.streamUrl;

  const orderByPref: Record<PreferredQuality, PreferredQuality[]> = {
    MAX: ['MAX', 'HIGH_320', 'MEDIUM_160', 'LOW_96'],
    HIGH_320: ['HIGH_320', 'MAX', 'MEDIUM_160', 'LOW_96'],
    MEDIUM_160: ['MEDIUM_160', 'HIGH_320', 'LOW_96', 'MAX'],
    LOW_96: ['LOW_96', 'MEDIUM_160', 'HIGH_320', 'MAX'],
  };

  for (const q of orderByPref[quality]) {
    if (map[q]) return map[q];
  }
  return song.streamUrl;
}

export interface SourceBadgeInfo {
  label: string;
  tone: 'emerald' | 'accent' | 'amber' | 'neutral';
}

/**
 * Maps internal AudioSource to UI badge metadata.
 * STRICT RULE: Never surface "Supabase" anywhere in UI badges or labels.
 */
export function getSongBadge(song: Song): SourceBadgeInfo | null {
  if (song.isOfflineSaved) {
    return { label: 'OFFLINE', tone: 'emerald' };
  }
  if (song.isLocal || song.source === 'LOCAL') {
    return { label: 'LOCAL', tone: 'emerald' };
  }
  if (song.isLossless) {
    return { label: 'LOSSLESS', tone: 'emerald' };
  }
  switch (song.source) {
    case 'ONLINE_JIOSAAVN':
      return { label: '320 KBPS', tone: 'accent' };
    case 'ONLINE_AUDIUS':
      return { label: 'AUDIUS', tone: 'accent' };
    case 'ONLINE_HEARTHIS':
      return { label: 'HEARTHIS', tone: 'accent' };
    case 'ONLINE_RADIO':
      return { label: 'LIVE RADIO', tone: 'emerald' };
    case 'ONLINE_CCMIXTER':
      return {
        label: song.license ? `CCMIXTER · ${song.license}` : 'CCMIXTER',
        tone: 'amber',
      };
    case 'ONLINE_OPENVERSE':
      return { label: 'OPENVERSE', tone: 'neutral' };
    case 'ONLINE_ARCHIVE':
      return {
        label: song.license ? `ARCHIVE · ${song.license}` : 'ARCHIVE',
        tone: 'amber',
      };
    case 'ONLINE_YTMUSIC':
      return { label: 'YT MUSIC', tone: 'neutral' };
    case 'ONLINE_MUSICBRAINZ':
      return { label: 'MUSICBRAINZ', tone: 'neutral' };
    case 'ONLINE_SUPABASE':
      // Deliberately omit any Supabase branding; display audio quality if lossless or omit badge
      return song.isLossless ? { label: 'LOSSLESS', tone: 'emerald' } : null;
    default:
      return null;
  }
}

export function getTimeGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  if (hour < 22) return 'Good evening';
  return 'Late night vibes';
}
