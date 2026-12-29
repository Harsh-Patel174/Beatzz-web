import type { Song } from '../types/music.ts';
import type { MusicProvider, SearchPageResult } from './MusicProvider.ts';

function parseDurationToMs(text?: string): number {
  if (!text) return 0;
  const parts = text.trim().split(':').map(Number);
  if (parts.some((n) => Number.isNaN(n))) return 0;
  if (parts.length === 2) return (parts[0] * 60 + parts[1]) * 1000;
  if (parts.length === 3) return (parts[0] * 3600 + parts[1] * 60 + parts[2]) * 1000;
  return 0;
}

function extractRunsText(runs?: Array<{ text?: string }>): string {
  if (!Array.isArray(runs)) return '';
  return runs.map((r) => r.text ?? '').join('');
}

interface YtRenderer {
  playlistItemData?: { videoId?: string };
  overlay?: {
    musicItemThumbnailOverlayRenderer?: {
      content?: {
        musicPlayButtonRenderer?: {
          playNavigationEndpoint?: { watchEndpoint?: { videoId?: string } };
        };
      };
    };
  };
  thumbnail?: {
    musicThumbnailRenderer?: {
      thumbnail?: { thumbnails?: Array<{ url?: string; width?: number }> };
    };
  };
  flexColumns?: Array<{
    musicResponsiveListItemFlexColumnRenderer?: {
      text?: { runs?: Array<{ text?: string }> };
    };
  }>;
}

function collectRenderers(node: unknown, out: YtRenderer[]) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) collectRenderers(item, out);
    return;
  }
  const obj = node as Record<string, unknown>;
  if (obj.musicResponsiveListItemRenderer && typeof obj.musicResponsiveListItemRenderer === 'object') {
    out.push(obj.musicResponsiveListItemRenderer as YtRenderer);
  }
  for (const val of Object.values(obj)) {
    if (val && typeof val === 'object') collectRenderers(val, out);
  }
}

export class YTMusicProvider implements MusicProvider {
  readonly id = 'ONLINE_YTMUSIC' as const;
  readonly displayName = 'YT Music';

  async searchSongs(query: string, page = 0, limit = 16): Promise<SearchPageResult> {
    if (page > 0) {
      return { songs: [], hasMore: false };
    }
    try {
      const res = await fetch('/api/ytmusic/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: query.trim(),
          params: 'EgWKAQIIAWoKEAMQBBAJEAoQBQ%3D%3D',
        }),
        signal: AbortSignal.timeout(10000),
      });
      if (res.status === 429) {
        return {
          songs: [],
          hasMore: false,
          rateLimited: true,
          error: 'YouTube Music rate limit reached (HTTP 429). Please retry in a moment.',
        };
      }
      if (res.status === 403) {
        return {
          songs: [],
          hasMore: false,
          error: 'YouTube Music blocked this request (HTTP 403). Please retry.',
        };
      }
      if (!res.ok) {
        return { songs: [], hasMore: false, error: `YouTube Music returned HTTP ${res.status}.` };
      }

      const rawText = await res.text();
      let json: unknown;
      try {
        json = JSON.parse(rawText);
      } catch {
        const looksLikeCaptchaOrHtml = /<html|captcha|consent\.youtube|<!doctype/i.test(rawText);
        return {
          songs: [],
          hasMore: false,
          error: looksLikeCaptchaOrHtml
            ? 'YouTube Music returned a verification/captcha page instead of JSON. Please retry.'
            : 'YouTube Music returned an invalid non-JSON response. Please retry.',
        };
      }

      const renderers: YtRenderer[] = [];
      collectRenderers(json, renderers);

      const songs: Song[] = [];
      for (const r of renderers) {
        const videoId =
          r.playlistItemData?.videoId ||
          r.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer
            ?.playNavigationEndpoint?.watchEndpoint?.videoId;

        const title = extractRunsText(
          r.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs
        ).trim();
        const metaRuns =
          r.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs ?? [];
        const metaParts = extractRunsText(metaRuns)
          .split('•')
          .map((p) => p.trim())
          .filter(Boolean);

        // Typical YT Music subtitle runs: "Artist • Album • 3:42" or "Song • Artist • 3:42"
        const filteredParts = metaParts.filter(
          (p) => p.toLowerCase() !== 'song' && p.toLowerCase() !== 'video'
        );
        const durationPart = filteredParts.find((p) => /^\d+:\d{2}(:\d{2})?$/.test(p));
        const nonDurationParts = filteredParts.filter((p) => p !== durationPart);
        const artist = nonDurationParts[0] || 'Unknown Artist';
        const album = nonDurationParts[1];

        const thumbs = r.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails ?? [];
        const artworkUrl = thumbs[thumbs.length - 1]?.url || thumbs[0]?.url;

        const durationMs = parseDurationToMs(durationPart);
        if (!title || (durationMs > 0 && durationMs <= 35_000)) continue;
        songs.push({
          id: `ytm_${videoId || `${title}_${artist}`}`,
          externalId: videoId,
          title,
          artist,
          album,
          durationMs,
          artworkUrl,
          source: 'ONLINE_YTMUSIC',
          needsResolution: true, // Metadata only; resolved to playable source on play
        });
        if (songs.length >= limit) break;
      }

      return { songs, hasMore: false };
    } catch (err) {
      return {
        songs: [],
        hasMore: false,
        error: err instanceof Error ? err.message : 'YT Music search failed',
      };
    }
  }
}

export const ytMusicProvider = new YTMusicProvider();
