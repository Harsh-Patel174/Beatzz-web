import type {
  ListeningHistoryEntry,
  PlaylistModel,
  RecentSearchItem,
  Song,
  UserInterests,
} from '../types/music.ts';
import { deduplicateSongs } from '../utils/normalize.ts';
import { audiusProvider } from '../providers/audiusProvider.ts';
import { ccmixterProvider } from '../providers/ccmixterProvider.ts';
import { hearthisProvider } from '../providers/hearthisProvider.ts';
import { isJioSaavnRateLimited, jioSaavnProvider } from '../providers/jiosaavnProvider.ts';
import { openverseProvider } from '../providers/openverseProvider.ts';
import { supabaseCatalogProvider } from '../providers/supabaseProvider.ts';
import { persistence } from '../storage/db.ts';

export interface RecommendationSignals {
  interests: UserInterests;
  favorites: Song[];
  playlists: PlaylistModel[];
  history: ListeningHistoryEntry[];
  recentSearches: RecentSearchItem[];
}

export interface ScoredSeed {
  query: string;
  weight: number;
  kind: 'artist' | 'language' | 'genre' | 'mood' | 'search';
}

const DECAY_HOURS = 72;

export function buildWeightedSeeds(signals: RecommendationSignals): ScoredSeed[] {
  const artistScores = new Map<string, number>();
  const addScore = (map: Map<string, number>, rawKey: string, weight: number) => {
    const key = rawKey.trim();
    if (!key || key.toLowerCase() === 'unknown artist') return;
    map.set(key, (map.get(key) ?? 0) + weight);
  };

  // 1. Favorite artists: 2.5x weight
  for (const song of signals.favorites.slice(0, 30)) {
    const primary = song.artist.split(',')[0].trim();
    addScore(artistScores, primary, 2.5);
  }

  // 2. Playlist artists: 1.8x weight
  for (const pl of signals.playlists) {
    for (const song of pl.songs.slice(0, 25)) {
      const primary = song.artist.split(',')[0].trim();
      addScore(artistScores, primary, 1.8);
    }
  }

  // 3. Listening history with 72h recency decay
  const now = Date.now();
  for (const entry of signals.history.slice(0, 50)) {
    const ageHours = Math.max(0, (now - entry.playedAt) / (1000 * 60 * 60));
    const decay = Math.exp(-ageHours / DECAY_HOURS);
    const freqBoost = Math.min(2.2, 1 + Math.log1p(entry.playCount) * 0.4);
    const primary = entry.song.artist.split(',')[0].trim();
    addScore(artistScores, primary, decay * freqBoost * 1.5);
  }

  const seeds: ScoredSeed[] = [];

  const topArtists = [...artistScores.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5);
  for (const [artist, weight] of topArtists) {
    seeds.push({ query: artist, weight, kind: 'artist' });
  }

  // 4. Recent searches
  for (const item of signals.recentSearches.slice(0, 3)) {
    if (item.query.trim().length > 1) {
      seeds.push({ query: item.query.trim(), weight: 1.2, kind: 'search' });
    }
  }

  // 5. Explicit user interests (genres, moods, languages)
  for (const lang of signals.interests.languages.slice(0, 3)) {
    seeds.push({ query: `${lang} hits`, weight: 1.35, kind: 'language' });
  }
  for (const genre of signals.interests.genres.slice(0, 3)) {
    seeds.push({ query: genre, weight: 1.15, kind: 'genre' });
  }
  for (const mood of signals.interests.moods.slice(0, 2)) {
    seeds.push({ query: `${mood} music`, weight: 1.05, kind: 'mood' });
  }

  // Always include safe fallback queries
  seeds.push({ query: 'indie pop chill', weight: 0.4, kind: 'genre' });
  seeds.push({ query: 'pop hits', weight: 0.3, kind: 'genre' });

  // Deduplicate by lowercase query keeping highest weight
  const unique = new Map<string, ScoredSeed>();
  for (const s of seeds) {
    const k = s.query.toLowerCase();
    const existing = unique.get(k);
    if (!existing || s.weight > existing.weight) {
      unique.set(k, s);
    }
  }
  return [...unique.values()].sort((a, b) => b.weight - a.weight);
}

async function queryBestPlayable(query: string, limit = 10): Promise<Song[]> {
  if (!isJioSaavnRateLimited()) {
    const saavn = await jioSaavnProvider.searchSongs(query, 0, limit);
    if (saavn.songs.length > 0) return saavn.songs;
  }
  const [audius, hearthis, ccmixter, openverse, catalog] = await Promise.allSettled([
    audiusProvider.searchSongs(query, 0, Math.min(limit, 8)),
    hearthisProvider.searchSongs(query, 0, Math.min(limit, 8)),
    ccmixterProvider.searchSongs(query, 0, 6),
    openverseProvider.searchSongs(query, 0, 6),
    supabaseCatalogProvider.searchSongs(query, 0, 6),
  ]);
  const out: Song[] = [];
  if (catalog.status === 'fulfilled') out.push(...catalog.value.songs);
  if (audius.status === 'fulfilled') out.push(...audius.value.songs);
  if (hearthis.status === 'fulfilled') out.push(...hearthis.value.songs);
  if (ccmixter.status === 'fulfilled') out.push(...ccmixter.value.songs);
  if (openverse.status === 'fulfilled') out.push(...openverse.value.songs);
  return out;
}

export interface ForYouShelves {
  yourVibeTitle: string;
  yourVibeSongs: Song[];
  pickedForVibeSongs: Song[];
  forYouSongs: Song[];
}

export async function generateRecommendations(
  signals: RecommendationSignals
): Promise<ForYouShelves> {
  const seeds = buildWeightedSeeds(signals);
  const primarySeeds = seeds.slice(0, 4);
  const topArtistSeed = seeds.find((s) => s.kind === 'artist');
  const langSeed = seeds.find((s) => s.kind === 'language');

  // Run seed queries concurrently with automatic simpler fallback queries
  const settled = await Promise.allSettled(
    primarySeeds.map((seed) => queryBestPlayable(seed.query, 10))
  );

  let collected: Song[] = [];
  for (const res of settled) {
    if (res.status === 'fulfilled') collected.push(...res.value);
  }

  // Fallback chain: language -> "indie pop chill" -> "pop hits" -> cached/synced catalog
  if (collected.length < 8 && langSeed) {
    collected.push(...(await queryBestPlayable(langSeed.query, 10)));
  }
  if (collected.length < 8) {
    collected.push(...(await queryBestPlayable('indie pop chill', 12)));
  }
  if (collected.length < 6) {
    collected.push(...(await queryBestPlayable('pop hits', 12)));
  }

  // Merge catalog tracks & cached tracks so recommendations never go silently blank
  const [catalogSongs, cachedRecs] = await Promise.all([
    supabaseCatalogProvider.getAllCatalogSongs().catch(() => []),
    persistence.getCatalogCache('recommendations').catch(() => undefined),
  ]);

  if (collected.length === 0 && cachedRecs?.length) {
    collected = cachedRecs;
  }
  if (catalogSongs.length > 0) {
    collected = [...collected, ...catalogSongs.slice(0, 10)];
  }

  const deduped = deduplicateSongs(collected);
  if (deduped.length > 0) {
    void persistence.setCatalogCache('recommendations', deduped.slice(0, 40));
  }

  // Rotate "Your Vibe" based on top artist/mood or hour
  const yourVibeTitle = topArtistSeed
    ? `Your Vibe · Inspired by ${topArtistSeed.query}`
    : signals.interests.moods[0]
      ? `Your Vibe · ${signals.interests.moods[0]}`
      : 'Your Vibe';

  const historyIds = new Set(signals.history.slice(0, 5).map((h) => h.song.id));
  const freshMix = deduped.filter((s) => !historyIds.has(s.id));
  const pool = freshMix.length >= 10 ? freshMix : deduped;

  const yourVibeSongs = pool.slice(0, 12);
  const pickedForVibeSongs = pool.slice(6, 18).length >= 6 ? pool.slice(6, 18) : pool.slice(0, 12);
  const forYouSongs = pool.slice(10, 24).length >= 6 ? pool.slice(10, 24) : [...pool].reverse().slice(0, 14);

  return {
    yourVibeTitle,
    yourVibeSongs,
    pickedForVibeSongs,
    forYouSongs,
  };
}

/**
 * AI-free smart suggestions for a user playlist ("More for this playlist")
 * based on existing playlist artists, languages, and genres.
 */
export async function getPlaylistSmartSuggestions(
  playlist: PlaylistModel,
  limit = 10
): Promise<Song[]> {
  const existingIds = new Set(playlist.songs.map((s) => s.id));
  const artistCounts = new Map<string, number>();
  for (const s of playlist.songs) {
    const a = s.artist.split(',')[0].trim();
    if (a && a !== 'Unknown Artist') {
      artistCounts.set(a, (artistCounts.get(a) ?? 0) + 1);
    }
  }
  const topArtists = [...artistCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([a]) => a);

  const queries = topArtists.length > 0 ? topArtists : [playlist.name || 'chill indie pop'];
  const results = await Promise.allSettled(queries.map((q) => queryBestPlayable(q, 10)));

  const candidates: Song[] = [];
  for (const r of results) {
    if (r.status === 'fulfilled') candidates.push(...r.value);
  }
  return deduplicateSongs(candidates)
    .filter((s) => !existingIds.has(s.id))
    .slice(0, limit);
}
