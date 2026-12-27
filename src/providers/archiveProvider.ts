import type { PreferredQuality, Song } from '../types/music.ts';
import type { MusicProvider, SearchPageResult } from './MusicProvider.ts';

interface ArchiveDoc {
  identifier?: string;
  title?: string;
  creator?: string | string[];
  year?: string | number;
  date?: string;
  licenseurl?: string;
  collection?: string | string[];
  subject?: string | string[];
}

interface ArchiveFile {
  name?: string;
  format?: string;
  length?: string | number;
  title?: string;
}

const EXCLUDED_KEYWORDS = [
  'podcast',
  'audiobook',
  'audio book',
  'radio drama',
  'old time radio',
  'lecture',
  'sermon',
  'librivox',
  'spoken word',
  'speech',
  'interview',
  'news broadcast',
  'air news',
  'all india radio',
  'news bulletin',
  'storytelling',
  'quran',
  'talk with',
];

function isNonMusicArchiveItem(doc: ArchiveDoc): boolean {
  const hay = [
    doc.title,
    Array.isArray(doc.collection) ? doc.collection.join(' ') : doc.collection,
    Array.isArray(doc.subject) ? doc.subject.join(' ') : doc.subject,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  return EXCLUDED_KEYWORDS.some((kw) => hay.includes(kw));
}

function simplifyLicense(licenseUrl?: string): string {
  if (!licenseUrl) return 'Open License';
  const lower = licenseUrl.toLowerCase();
  if (lower.includes('publicdomain') || lower.includes('/zero/')) return 'Public Domain';
  if (lower.includes('by-nc-sa')) return 'CC BY-NC-SA';
  if (lower.includes('by-nc-nd')) return 'CC BY-NC-ND';
  if (lower.includes('by-nc')) return 'CC BY-NC';
  if (lower.includes('by-sa')) return 'CC BY-SA';
  if (lower.includes('licenses/by/')) return 'CC BY';
  return 'Archive License';
}

function parseCreator(creator?: string | string[]): string {
  if (!creator) return 'Internet Archive Artist';
  if (Array.isArray(creator)) return creator[0]?.trim() || 'Internet Archive Artist';
  return creator.trim() || 'Internet Archive Artist';
}

export class ArchiveProvider implements MusicProvider {
  readonly id = 'ONLINE_ARCHIVE' as const;
  readonly displayName = 'Internet Archive';

  async searchSongs(query: string, page = 0, limit = 14): Promise<SearchPageResult> {
    try {
      const cleanQ = query.trim().replace(/[()"]/g, ' ');
      const luceneQuery = `(${cleanQ}) AND mediatype:audio AND -collection:(podcasts OR librivoxaudio OR oldtimeradio OR audio_bookspoetry OR spirituality OR newsandpublicaffairs)`;
      const params = new URLSearchParams({
        q: luceneQuery,
        output: 'json',
        rows: String(limit),
        page: String(page + 1),
      });
      ['identifier', 'title', 'creator', 'year', 'date', 'licenseurl', 'collection', 'subject'].forEach(
        (f) => params.append('fl[]', f)
      );

      const res = await fetch(`/api/archive/search?${params.toString()}`, {
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) {
        return { songs: [], hasMore: false, error: `Archive error (${res.status})` };
      }

      const json = (await res.json()) as {
        response?: { numFound?: number; docs?: ArchiveDoc[] };
      };
      const docs = json.response?.docs ?? [];
      const musicDocs = docs.filter((d) => d.identifier && d.title && !isNonMusicArchiveItem(d));

      const songs: Song[] = musicDocs.map((doc) => {
        const id = doc.identifier!;
        const yearMatch = String(doc.year || doc.date || '').match(/\d{4}/);
        return {
          id: `archive_${id}`,
          externalId: id,
          title: String(doc.title).trim(),
          artist: parseCreator(doc.creator),
          durationMs: 0,
          artworkUrl: `https://archive.org/services/img/${encodeURIComponent(id)}`,
          source: 'ONLINE_ARCHIVE',
          year: yearMatch?.[0],
          license: simplifyLicense(doc.licenseurl),
          needsResolution: true,
        };
      });

      const numFound = json.response?.numFound ?? 0;
      return { songs, hasMore: (page + 1) * limit < numFound };
    } catch (err) {
      return {
        songs: [],
        hasMore: false,
        error: err instanceof Error ? err.message : 'Internet Archive search failed',
      };
    }
  }

  async resolveStreamUrl(song: Song, quality: PreferredQuality): Promise<string | undefined> {
    if (song.streamUrl) return song.streamUrl;
    const identifier = song.externalId || song.id.replace(/^archive_/, '');
    if (!identifier) return undefined;

    try {
      const res = await fetch(`/api/archive/metadata/${encodeURIComponent(identifier)}`, {
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) return undefined;
      const json = (await res.json()) as { files?: ArchiveFile[] };
      const files = json.files ?? [];

      const flac = files.find((f) => f.name?.toLowerCase().endsWith('.flac'));
      const mp3 = files.find(
        (f) => f.name?.toLowerCase().endsWith('.mp3') && !f.name.toLowerCase().includes('64kb')
      );
      const ogg = files.find((f) => f.name?.toLowerCase().endsWith('.ogg'));
      const anyAudio = files.find((f) =>
        /\.(mp3|flac|ogg|m4a|wav)$/i.test(f.name || '')
      );

      const chosen =
        quality === 'MAX' ? flac || mp3 || ogg || anyAudio : mp3 || ogg || flac || anyAudio;
      if (!chosen?.name) return undefined;

      if (chosen.name.toLowerCase().endsWith('.flac')) {
        song.isLossless = true;
      }
      if (chosen.length) {
        const sec = Number(chosen.length);
        if (Number.isFinite(sec) && sec > 0) {
          if (sec <= 35) return undefined; // Skip short <=35s clips
          song.durationMs = sec * 1000;
        }
      }
      const encodedName = chosen.name
        .split('/')
        .map((seg) => encodeURIComponent(seg))
        .join('/');
      return `https://archive.org/download/${encodeURIComponent(identifier)}/${encodedName}`;
    } catch {
      return undefined;
    }
  }
}

export const archiveProvider = new ArchiveProvider();
