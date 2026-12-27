import type { PreferredQuality, Song } from '../types/music.ts';
import type { MusicProvider, SearchPageResult } from './MusicProvider.ts';
import { decodeHtmlEntities } from '../utils/normalize.ts';

interface CcMixterFile {
  file_name?: string;
  file_nicname?: string;
  download_url?: string;
  file_format_info?: {
    'media-type'?: string;
    'default-ext'?: string;
    mime_type?: string;
    ps?: string; // e.g. "4:31"
  };
}

interface CcMixterUploadRaw {
  upload_id?: number | string;
  upload_name?: string;
  user_name?: string;
  user_real_name?: string;
  license_name?: string;
  license_url?: string;
  upload_tags?: string;
  files?: CcMixterFile[];
}

function parsePsDurationMs(ps?: string): number {
  if (!ps) return 0;
  const parts = ps.trim().split(':').map(Number);
  if (parts.some((n) => Number.isNaN(n))) return 0;
  if (parts.length === 2) return (parts[0] * 60 + parts[1]) * 1000;
  if (parts.length === 3) return (parts[0] * 3600 + parts[1] * 60 + parts[2]) * 1000;
  return 0;
}

function simplifyCcLicense(url?: string, name?: string): string {
  const hay = `${url || ''} ${name || ''}`.toLowerCase();
  if (hay.includes('by-nc-sa')) return 'CC BY-NC-SA';
  if (hay.includes('by-nc')) return 'CC BY-NC';
  if (hay.includes('by-sa')) return 'CC BY-SA';
  if (hay.includes('licenses/by/') || hay.includes('attribution')) return 'CC BY';
  return 'CC';
}

function mapCcMixterUpload(raw: CcMixterUploadRaw): Song | null {
  if (!raw.upload_id || !raw.upload_name || !Array.isArray(raw.files)) return null;

  const mp3File = raw.files.find(
    (f) =>
      f.download_url &&
      (f.file_format_info?.['default-ext'] === 'mp3' ||
        f.download_url.toLowerCase().endsWith('.mp3'))
  );
  const flacFile = raw.files.find(
    (f) =>
      f.download_url &&
      (f.file_format_info?.['default-ext'] === 'flac' ||
        f.download_url.toLowerCase().endsWith('.flac'))
  );

  const primary = mp3File || flacFile;
  if (!primary?.download_url) return null;

  const byQuality: Partial<Record<PreferredQuality, string>> = {};
  if (flacFile?.download_url) byQuality.MAX = flacFile.download_url;
  if (mp3File?.download_url) {
    byQuality.HIGH_320 = mp3File.download_url;
    byQuality.MEDIUM_160 = mp3File.download_url;
    byQuality.LOW_96 = mp3File.download_url;
    if (!byQuality.MAX) byQuality.MAX = mp3File.download_url;
  }

  const durationMs = parsePsDurationMs(primary.file_format_info?.ps);
  if (durationMs > 0 && durationMs <= 35_000) return null;

  const title = decodeHtmlEntities(raw.upload_name).replace(/_/g, ' ').trim();
  const artist =
    decodeHtmlEntities(raw.user_real_name || raw.user_name) || 'ccMixter Artist';

  return {
    id: `ccmixter_${raw.upload_id}`,
    externalId: String(raw.upload_id),
    title,
    artist,
    durationMs,
    streamUrl: mp3File?.download_url || flacFile?.download_url,
    streamUrlsByQuality: byQuality,
    source: 'ONLINE_CCMIXTER',
    license: simplifyCcLicense(raw.license_url, raw.license_name),
    isLossless: Boolean(flacFile),
  };
}

export class CcMixterProvider implements MusicProvider {
  readonly id = 'ONLINE_CCMIXTER' as const;
  readonly displayName = 'ccMixter';

  async searchSongs(query: string, page = 0, limit = 14): Promise<SearchPageResult> {
    try {
      const offset = page * limit;
      const params = new URLSearchParams({
        f: 'json',
        search: query.trim(),
        limit: String(limit),
        offset: String(offset),
      });
      const res = await fetch(`/api/ccmixter/query?${params.toString()}`, {
        signal: AbortSignal.timeout(9500),
      });
      if (!res.ok) {
        return { songs: [], hasMore: false, error: `ccMixter error (${res.status})` };
      }
      const json = (await res.json()) as CcMixterUploadRaw[];
      if (!Array.isArray(json)) return { songs: [], hasMore: false };
      const songs = json.map(mapCcMixterUpload).filter((s): s is Song => s !== null);
      return { songs, hasMore: json.length >= limit };
    } catch (err) {
      return {
        songs: [],
        hasMore: false,
        error: err instanceof Error ? err.message : 'ccMixter search failed',
      };
    }
  }
}

export const ccmixterProvider = new CcMixterProvider();
