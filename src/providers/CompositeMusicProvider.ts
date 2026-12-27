import type { PreferredQuality, SearchSourceFilter, Song } from '../types/music.ts';
import {
  decodeHtmlEntities,
  deduplicateSongs,
  isFullLengthSong,
  normalizeText,
  pickStreamUrlForQuality,
} from '../utils/normalize.ts';
import { archiveProvider } from './archiveProvider.ts';
import { audiusProvider } from './audiusProvider.ts';
import { ccmixterProvider } from './ccmixterProvider.ts';
import { hearthisProvider } from './hearthisProvider.ts';
import { isJioSaavnRateLimited, jioSaavnProvider } from './jiosaavnProvider.ts';
import { musicBrainzProvider } from './musicbrainzProvider.ts';
import { openverseProvider } from './openverseProvider.ts';
import { radioBrowserProvider } from './radioBrowserProvider.ts';
import { supabaseCatalogProvider } from './supabaseProvider.ts';
import { ytMusicProvider } from './ytmusicProvider.ts';
import { persistence } from '../storage/db.ts';

export interface CompositeSearchResult {
  songs: Song[];
  hasMore: boolean;
  warnings: string[];
}

const REMIX_OR_VARIANT_RE =
  /\b(remix|mashup|non[- ]?stop|jukebox|megamix|dj\s+\w+|slowed|reverb|lofi|lo-fi|fingerstyle|cover|karaoke|instrumental|8d\s+audio|nightcore|sped\s+up|bootleg|club\s+mix|revisit(?:ed)?|unplugged|ringtone)\b/i;

const COMPILATION_RE =
  /\b(all songs|back to back|top \d+|best of|1 hour|audio jukebox|full album|radio ceylon|vividh bharati)\b/i;

const MIN_MATCH_SCORE = 70;

export function scorePlayableMatch(
  cand: Song,
  targetTitle: string,
  targetArtist: string,
  expectedDurationMs?: number
): number {
  if (cand.source === 'ONLINE_RADIO') return -100;

  const cleanTitle =
    decodeHtmlEntities(targetTitle)
      .replace(/\([^)]*\)|\[[^\]]*\]/g, '')
      .split(/\s+[-|•]\s+/)[0]
      .trim() || targetTitle.trim();

  const targetArtists = decodeHtmlEntities(targetArtist)
    .split(/[,&]|feat\.|ft\./i)
    .map((a) => normalizeText(a))
    .filter((a) => a && a !== 'unknown artist');
  const hasKnownArtist = targetArtists.length > 0;

  const normTargetTitle = normalizeText(cleanTitle);
  const targetWantsVariant = REMIX_OR_VARIANT_RE.test(targetTitle);

  const candCleanTitle =
    decodeHtmlEntities(cand.title)
      .replace(/\([^)]*\)|\[[^\]]*\]/g, '')
      .split(/\s+[-|•_]\s+|\s*_\s*/)[0]
      .trim() || cand.title;
  const ct = normalizeText(candCleanTitle);
  const ctFull = normalizeText(cand.title);
  const ca = normalizeText(cand.artist);

  if (!ctFull || !normTargetTitle) return -100;

  // 1. Strict Remix / Mashup / Cover / Ringtone / Compilation rejection
  if (
    !targetWantsVariant &&
    (REMIX_OR_VARIANT_RE.test(cand.title) || REMIX_OR_VARIANT_RE.test(cand.artist))
  ) {
    return -80;
  }
  if (COMPILATION_RE.test(cand.title)) {
    return -80;
  }

  // 2. Title similarity
  let score = 0;
  const targetTokens = normTargetTitle.split(' ').filter((w) => w.length >= 2);
  const candCleanTokens = ct.split(' ').filter((w) => w.length >= 2);
  const candFullTokenSet = new Set(ctFull.split(' ').filter(Boolean));
  const matchedTokens = targetTokens.filter((w) => candFullTokenSet.has(w));
  const tokenCoverage = targetTokens.length > 0 ? matchedTokens.length / targetTokens.length : 0;

  if (ct === normTargetTitle || ctFull === normTargetTitle) {
    score += 65;
  } else if (ct.startsWith(normTargetTitle) && tokenCoverage === 1) {
    // Handles uploader titles like "Khushi Jab Bhi Teri Main Kam Dekhta Hun _ Jubin Nautiyal"
    // while rejecting short-title collisions like "Dil" matching "Dil Mein Ho Tum"
    const extraRatio =
      candCleanTokens.length > 0 ? targetTokens.length / candCleanTokens.length : 0;
    if (targetTokens.length <= 2 && extraRatio < 0.65) {
      return -40;
    }
    score += 52;
  } else if (
    (ct.includes(normTargetTitle) || normTargetTitle.includes(ct)) &&
    tokenCoverage === 1 &&
    targetTokens.length >= 2
  ) {
    const extraRatio =
      candCleanTokens.length > 0 ? targetTokens.length / candCleanTokens.length : 0;
    if (extraRatio < 0.5) {
      return -40;
    }
    score += 48;
  } else {
    // Reject partial/loose title matches ("similar" or random songs)
    return -40;
  }

  // 3. Mandatory Artist Verification when artist is known
  if (hasKnownArtist) {
    let exactArtist = false;
    let partialArtist = false;

    for (const ta of targetArtists) {
      const taTokens = ta.split(' ').filter((w) => w.length >= 2);
      if (ca === ta) {
        exactArtist = true;
        break;
      }
      if (
        ca.includes(ta) ||
        ta.includes(ca) ||
        ctFull.includes(ta) ||
        (taTokens.length >= 2 && taTokens.every((t) => ca.includes(t) || ctFull.includes(t)))
      ) {
        partialArtist = true;
      }
    }

    if (exactArtist) {
      score += 35;
    } else if (partialArtist) {
      score += 24;
    } else {
      // Same title by a different artist -> reject instead of playing wrong song
      return -50;
    }
  }

  // 4. Duration sanity check (reject >30s mismatch when duration is known)
  if (expectedDurationMs && expectedDurationMs > 0 && cand.durationMs > 0) {
    const diffMs = Math.abs(expectedDurationMs - cand.durationMs);
    if (diffMs > 30_000) return -40;
    if (diffMs < 8_000) score += 8;
  }

  // 5. Official catalog bonus
  if (cand.source === 'ONLINE_JIOSAAVN' || cand.source === 'ONLINE_SUPABASE') score += 12;
  if (cand.source === 'ONLINE_AUDIUS') score += 4;

  return score;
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
    if (filter === 'HEARTHIS') {
      const res = await hearthisProvider.searchSongs(cleanQuery, page, 20);
      if (res.error) warnings.push(res.error);
      return { songs: res.songs, hasMore: res.hasMore, warnings };
    }
    if (filter === 'CCMIXTER') {
      const res = await ccmixterProvider.searchSongs(cleanQuery, page, 20);
      if (res.error) warnings.push(res.error);
      return { songs: res.songs, hasMore: res.hasMore, warnings };
    }
    if (filter === 'RADIO') {
      const res = await radioBrowserProvider.searchSongs(cleanQuery, page, 20);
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

    const wantsHindiRadio =
      page === 0 && /\b(bollywood|hindi|punjabi|radio|desi|90s|arijit|kishore|kumar sanu)\b/i.test(cleanQuery);

    // ALL: run concurrent search across playable sources + silent Supabase catalog inclusion
    const [
      saavnRes,
      audiusRes,
      hearthisRes,
      ccmixterRes,
      openverseRes,
      archiveRes,
      supabaseRes,
      radioRes,
      ytRes,
    ] = await Promise.allSettled([
      jioSaavnProvider.searchSongs(cleanQuery, page, limitPerSource),
      audiusProvider.searchSongs(cleanQuery, page, Math.min(limitPerSource, 10)),
      hearthisProvider.searchSongs(cleanQuery, page, Math.min(limitPerSource, 10)),
      ccmixterProvider.searchSongs(cleanQuery, page, 8),
      openverseProvider.searchSongs(cleanQuery, page, 8),
      archiveProvider.searchSongs(cleanQuery, page, 6),
      supabaseCatalogProvider.searchSongs(cleanQuery, page, 10),
      wantsHindiRadio
        ? radioBrowserProvider.searchSongs(cleanQuery, 0, 4)
        : Promise.resolve({ songs: [], hasMore: false }),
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
    collect(hearthisRes);
    collect(ccmixterRes);
    collect(openverseRes);
    collect(archiveRes);
    collect(radioRes);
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
   * to an authentic playable audio stream without substituting random songs or remixes.
   */
  async matchPlayableTrack(
    title: string,
    artist: string,
    quality: PreferredQuality = 'HIGH_320',
    expectedDurationMs?: number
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

    const scoreCandidate = (cand: Song): number =>
      scorePlayableMatch(cand, title, artist, expectedDurationMs);

    const runQuery = async (q: string): Promise<Song[]> => {
      const [supaRes, saavnRes, audiusRes, hearthisRes, ccmixterRes, archiveRes] =
        await Promise.allSettled([
          supabaseCatalogProvider.searchSongs(q, 0, 5),
          !isJioSaavnRateLimited()
            ? jioSaavnProvider.searchSongs(q, 0, 6)
            : Promise.resolve({ songs: [], hasMore: false }),
          audiusProvider.searchSongs(q, 0, 6),
          hearthisProvider.searchSongs(q, 0, 5),
          ccmixterProvider.searchSongs(q, 0, 4),
          archiveProvider.searchSongs(q, 0, 5),
        ]);

      const found: Song[] = [];
      if (supaRes.status === 'fulfilled') found.push(...supaRes.value.songs);
      if (saavnRes.status === 'fulfilled') found.push(...saavnRes.value.songs);
      if (audiusRes.status === 'fulfilled') found.push(...audiusRes.value.songs);
      if (hearthisRes.status === 'fulfilled') found.push(...hearthisRes.value.songs);
      if (ccmixterRes.status === 'fulfilled') found.push(...ccmixterRes.value.songs);
      if (archiveRes.status === 'fulfilled') found.push(...archiveRes.value.songs);
      return found;
    };

    let candidates = await runQuery(fullQuery);
    const hasStrongMatch = candidates.some((c) => scoreCandidate(c) >= MIN_MATCH_SCORE);

    // Fallback 1: title-only query (handles multi-artist or soundtrack subtitle mismatches)
    if (!hasStrongMatch && cleanTitle !== fullQuery) {
      const titleCandidates = await runQuery(cleanTitle);
      candidates = [...candidates, ...titleCandidates];
    }

    // Fallback 2: Openverse Jamendo search
    if (!candidates.some((c) => scoreCandidate(c) >= MIN_MATCH_SCORE)) {
      const ovRes = await openverseProvider.searchSongs(cleanTitle, 0, 5);
      candidates = [...candidates, ...ovRes.songs];
    }

    // Filter out random songs, DJ mashups, remixes, and short <=35s clips
    const qualified = candidates
      .filter((cand) => isFullLengthSong(cand))
      .map((cand) => ({ cand, score: scoreCandidate(cand) }))
      .filter((entry) => entry.score >= MIN_MATCH_SCORE)
      .sort((a, b) => b.score - a.score);

    if (qualified.length === 0) return null;

    // Try top qualified candidates in order until one resolves a valid playable stream URL
    for (const { cand } of qualified.slice(0, 4)) {
      const resolved = await this.resolvePlayableUrl(cand, quality);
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
      const matched = await this.matchPlayableTrack(
        song.title,
        song.artist,
        quality,
        song.durationMs
      );
      if (!matched) {
        return {
          resolvedSong: song,
          error: `Exact full-length stream for "${song.title}" is currently unavailable.`,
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
