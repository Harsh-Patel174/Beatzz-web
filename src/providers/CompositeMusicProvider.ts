import type { PreferredQuality, SearchSourceFilter, Song } from '../types/music.ts';
import {
  decodeHtmlEntities,
  deduplicateSongs,
  normalizeText,
  pickStreamUrlForQuality,
} from '../utils/normalize.ts';
import { archiveProvider } from './archiveProvider.ts';
import { audiusProvider } from './audiusProvider.ts';
import { isJioSaavnRateLimited, jioSaavnProvider } from './jiosaavnProvider.ts';
import { musicBrainzProvider } from './musicbrainzProvider.ts';
import { openverseProvider } from './openverseProvider.ts';
import { supabaseCatalogProvider } from './supabaseProvider.ts';
import { ytMusicProvider } from './ytmusicProvider.ts';
import { persistence } from '../storage/db.ts';

export interface CompositeSearchResult {
  songs: Song[];
  hasMore: boolean;
  warnings: string[];
}

export class CompositeMusicProvider {
  async search(
    query: string,
    filter: SearchSourceFilter = 'ALL',
    page = 0,
    limitPerSource = 14
  ): Promise<CompositeSearchResult> {
    const cleanQuery = query.trim();
    if (!cleanQuery) return { songs: [], hasMore: false, warnings: [] };

    const warnings: string[] = [];

    if (filter === 'JIOSAAVN') {
      const res = await jioSaavnProvider.searchSongs(cleanQuery, page, 20);
      if (res.error) warnings.push(res.error);
      return { songs: res.songs, hasMore: res.hasMore, warnings };
    }
    if (filter === 'AUDIUS') {
      const res = await audiusProvider.searchSongs(cleanQuery, page, 20);
      if (res.error) warnings.push(res.error);
      return { songs: res.songs, hasMore: res.hasMore, warnings };
    }
    if (filter === 'OPENVERSE') {
      const res = await openverseProvider.searchSongs(cleanQuery, page, 20);
      if (res.error) warnings.push(res.error);
      return { songs: res.songs, hasMore: res.hasMore, warnings };
    }
    if (filter === 'ARCHIVE') {
      const res = await archiveProvider.searchSongs(cleanQuery, page, 20);
      if (res.error) warnings.push(res.error);
      return { songs: res.songs, hasMore: res.hasMore, warnings };
    }
    if (filter === 'YTMUSIC') {
      const res = await ytMusicProvider.searchSongs(cleanQuery, page, 20);
      if (res.error) warnings.push(res.error);
      return { songs: res.songs, hasMore: res.hasMore, warnings };
    }
    if (filter === 'MUSICBRAINZ') {
      const res = await musicBrainzProvider.searchSongs(cleanQuery, page, 15);
      if (res.error) warnings.push(res.error);
      return { songs: res.songs, hasMore: res.hasMore, warnings };
    }

    // ALL: run concurrent search across playable sources + silent Supabase catalog inclusion
    const [saavnRes, audiusRes, openverseRes, archiveRes, supabaseRes, ytRes] =
      await Promise.allSettled([
        jioSaavnProvider.searchSongs(cleanQuery, page, limitPerSource),
        audiusProvider.searchSongs(cleanQuery, page, Math.min(limitPerSource, 10)),
        openverseProvider.searchSongs(cleanQuery, page, 8),
        archiveProvider.searchSongs(cleanQuery, page, 6),
        supabaseCatalogProvider.searchSongs(cleanQuery, page, 10),
        page === 0
          ? ytMusicProvider.searchSongs(cleanQuery, 0, 8)
          : Promise.resolve({ songs: [], hasMore: false }),
      ]);

    const allSongs: Song[] = [];
    let hasMore = false;

    const collect = (
      settled: PromiseSettledResult<{ songs: Song[]; hasMore: boolean; error?: string }>
    ) => {
      if (settled.status === 'fulfilled') {
        allSongs.push(...settled.value.songs);
        if (settled.value.hasMore) hasMore = true;
      }
    };

    // Priority ordering: Directly playable sources first, then metadata-only discovery sources
    collect(saavnRes);
    collect(supabaseRes);
    collect(audiusRes);
    collect(openverseRes);
    collect(archiveRes);
    collect(ytRes);

    const deduped = deduplicateSongs(allSongs);
    deduped.sort((a, b) => {
      const aMeta = a.source === 'ONLINE_YTMUSIC' || a.source === 'ONLINE_MUSICBRAINZ' ? 1 : 0;
      const bMeta = b.source === 'ONLINE_YTMUSIC' || b.source === 'ONLINE_MUSICBRAINZ' ? 1 : 0;
      return aMeta - bMeta;
    });

    return {
      songs: deduped,
      hasMore,
      warnings,
    };
  }

  /**
   * Matches metadata-only tracks (YT Music, MusicBrainz, Spotify/YT imported tracks)
   * to a playable audio stream from JioSaavn, Audius, Openverse, Archive, or Supabase catalog.
   */
  async matchPlayableTrack(
    title: string,
    artist: string,
    quality: PreferredQuality = 'HIGH_320'
  ): Promise<Song | null> {
    const cleanTitle =
      decodeHtmlEntities(title)
        .replace(/\([^)]*\)|\[[^\]]*\]/g, '')
        .split(/\s+[-|•]\s+/)[0]
        .trim() || title.trim();
    const primaryArtist = decodeHtmlEntities(artist)
      .split(/[,&]|feat\.|ft\./i)[0]
      .trim();
    const hasKnownArtist =
      Boolean(primaryArtist) && primaryArtist.toLowerCase() !== 'unknown artist';
    const fullQuery = hasKnownArtist ? `${cleanTitle} ${primaryArtist}` : cleanTitle;

    const normTargetTitle = normalizeText(cleanTitle);
    const normTargetArtist = normalizeText(primaryArtist);

    const scoreCandidate = (cand: Song): number => {
      const ct = normalizeText(cand.title);
      const ca = normalizeText(cand.artist);
      let score = 0;
      if (ct === normTargetTitle) score += 60;
      else if (ct.includes(normTargetTitle) || normTargetTitle.includes(ct)) score += 32;
      if (hasKnownArtist) {
        if (ca === normTargetArtist) score += 30;
        else if (
          ca.includes(normTargetArtist) ||
          normTargetArtist.includes(ca) ||
          ct.includes(normTargetArtist)
        ) {
          score += 18;
        }
      }
      if (cand.source === 'ONLINE_JIOSAAVN' || cand.source === 'ONLINE_SUPABASE') score += 12;
      if (cand.source === 'ONLINE_AUDIUS') score += 6;
      return score;
    };

    const runQuery = async (q: string): Promise<Song[]> => {
      const [supaRes, saavnRes, audiusRes, archiveRes] = await Promise.allSettled([
        supabaseCatalogProvider.searchSongs(q, 0, 5),
        !isJioSaavnRateLimited()
          ? jioSaavnProvider.searchSongs(q, 0, 6)
          : Promise.resolve({ songs: [], hasMore: false }),
        audiusProvider.searchSongs(q, 0, 6),
        archiveProvider.searchSongs(q, 0, 5),
      ]);

      const found: Song[] = [];
      if (supaRes.status === 'fulfilled') found.push(...supaRes.value.songs);
      if (saavnRes.status === 'fulfilled') found.push(...saavnRes.value.songs);
      if (audiusRes.status === 'fulfilled') found.push(...audiusRes.value.songs);
      if (archiveRes.status === 'fulfilled') found.push(...archiveRes.value.songs);
      return found;
    };

    let candidates = await runQuery(fullQuery);
    const hasStrongMatch = candidates.some((c) => scoreCandidate(c) >= 32);

    // Fallback 1: title-only query (handles multi-artist or soundtrack subtitle mismatches)
    if ((!hasStrongMatch || candidates.length === 0) && cleanTitle !== fullQuery) {
      const titleCandidates = await runQuery(cleanTitle);
      candidates = [...candidates, ...titleCandidates];
    }

    // Fallback 2: Openverse Jamendo search
    if (candidates.length === 0) {
      const ovRes = await openverseProvider.searchSongs(cleanTitle, 0, 5);
      candidates.push(...ovRes.songs);
    }

    if (candidates.length === 0) return null;

    candidates.sort((a, b) => scoreCandidate(b) - scoreCandidate(a));

    // Try top candidates in order until one resolves a valid playable stream URL
    for (const candidate of candidates.slice(0, 4)) {
      const resolved = await this.resolvePlayableUrl(candidate, quality);
      if (resolved.url) {
        return resolved.resolvedSong;
      }
    }
    return null;
  }

  /**
   * Resolves a playable URL for any Song (local Blob, offline cached Blob,
   * direct stream, Archive metadata, Supabase signed URL, or metadata-only match).
   */
  async resolvePlayableUrl(
    song: Song,
    quality: PreferredQuality,
    forceRefresh = false
  ): Promise<{ url?: string; resolvedSong: Song; error?: string }> {
    // 1. Check offline saved Blob first
    if (song.isOfflineSaved) {
      const offlineBlob = await persistence.getAudioBlob(`offline_${song.id}`);
      if (offlineBlob) {
        return { url: URL.createObjectURL(offlineBlob), resolvedSong: song };
      }
    }

    // 2. Check local Blob
    if (song.isLocal || song.source === 'LOCAL') {
      const localBlob = await persistence.getAudioBlob(song.id);
      if (localBlob) {
        return { url: URL.createObjectURL(localBlob), resolvedSong: song };
      }
      if (song.streamUrl) {
        return { url: song.streamUrl, resolvedSong: song };
      }
      return { resolvedSong: song, error: 'Local audio file is no longer available.' };
    }

    // 3. Metadata-only sources (YT Music / MusicBrainz) -> match to playable provider
    if (song.source === 'ONLINE_YTMUSIC' || song.source === 'ONLINE_MUSICBRAINZ') {
      const matched = await this.matchPlayableTrack(song.title, song.artist, quality);
      if (!matched) {
        return {
          resolvedSong: song,
          error: `No playable stream found for "${song.title}".`,
        };
      }
      const url = pickStreamUrlForQuality(matched, quality) || matched.streamUrl;
      return {
        url,
        resolvedSong: {
          ...song,
          streamUrl: url,
          streamUrlsByQuality: matched.streamUrlsByQuality,
          artworkUrl: song.artworkUrl || matched.artworkUrl,
          durationMs: song.durationMs || matched.durationMs,
        },
      };
    }

    // 4. Supabase catalog (refresh signed URL if expired or forced)
    if (song.source === 'ONLINE_SUPABASE') {
      const url = await supabaseCatalogProvider.resolveStreamUrl(song, quality, forceRefresh);
      if (!url) {
        return { resolvedSong: song, error: 'Unable to resolve catalog stream URL.' };
      }
      return { url, resolvedSong: { ...song, streamUrl: url } };
    }

    // 5. Internet Archive (lazy metadata resolution)
    if (song.source === 'ONLINE_ARCHIVE') {
      const url =
        !forceRefresh && song.streamUrl
          ? song.streamUrl
          : await archiveProvider.resolveStreamUrl(song, quality);
      if (!url) {
        return { resolvedSong: song, error: 'No playable audio file found in Archive item.' };
      }
      return { url, resolvedSong: { ...song, streamUrl: url } };
    }

    // 6. Audius (supports failover to another healthy node on forceRefresh)
    if (song.source === 'ONLINE_AUDIUS') {
      const url =
        !forceRefresh && song.streamUrl
          ? song.streamUrl
          : await audiusProvider.resolveStreamUrl(song, quality);
      return { url, resolvedSong: { ...song, streamUrl: url } };
    }

    // 7. JioSaavn / Openverse (with fallback matching for shared link tracks)
    if (song.source === 'ONLINE_JIOSAAVN') {
      const preferred = pickStreamUrlForQuality(song, quality);
      if (preferred && !forceRefresh) {
        return { url: preferred, resolvedSong: song };
      }
      const resolved = await jioSaavnProvider.resolveStreamUrl(song, quality);
      if (resolved) {
        return { url: resolved, resolvedSong: { ...song, streamUrl: resolved } };
      }
      const matched = await this.matchPlayableTrack(song.title, song.artist, quality);
      if (matched?.streamUrl) {
        return {
          url: matched.streamUrl,
          resolvedSong: {
            ...song,
            streamUrl: matched.streamUrl,
            streamUrlsByQuality: matched.streamUrlsByQuality,
            artworkUrl: song.artworkUrl || matched.artworkUrl,
          },
        };
      }
      return { resolvedSong: song, error: `No playable stream found for "${song.title}".` };
    }

    const url = pickStreamUrlForQuality(song, quality) || song.streamUrl;
    if (url) {
      return { url, resolvedSong: song };
    }

    const fallbackMatched = await this.matchPlayableTrack(song.title, song.artist, quality);
    if (fallbackMatched?.streamUrl) {
      return {
        url: fallbackMatched.streamUrl,
        resolvedSong: {
          ...song,
          streamUrl: fallbackMatched.streamUrl,
          artworkUrl: song.artworkUrl || fallbackMatched.artworkUrl,
        },
      };
    }
    return { resolvedSong: song, error: `No playable stream found for "${song.title}".` };
  }
}

export const compositeProvider = new CompositeMusicProvider();
