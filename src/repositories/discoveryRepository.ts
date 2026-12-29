import type {
  AlbumSummary,
  ArtistSummary,
  FeaturedPlaylistSummary,
  Song,
} from '../types/music.ts';
import { deduplicateSongs, normalizeText } from '../utils/normalize.ts';
import { audiusProvider } from '../providers/audiusProvider.ts';
import { ccmixterProvider } from '../providers/ccmixterProvider.ts';
import { hearthisProvider } from '../providers/hearthisProvider.ts';
import {
  isJioSaavnRateLimited,
  jioSaavnProvider,
  resetJioSaavnCooldown,
} from '../providers/jiosaavnProvider.ts';
import { openverseProvider } from '../providers/openverseProvider.ts';
import { radioBrowserProvider } from '../providers/radioBrowserProvider.ts';
import {
  supabaseCatalogProvider,
  type BlompLibraryResult,
} from '../providers/supabaseProvider.ts';
import { fetchArtistPortrait } from '../providers/supportingApis.ts';
import { ytMusicProvider } from '../providers/ytmusicProvider.ts';
import { persistence } from '../storage/db.ts';

export interface YtMusicShelfConfig {
  id: string;
  title: string;
  query: string;
  queueLabel: string;
}

export interface YtMusicShelfResult extends YtMusicShelfConfig {
  songs: Song[];
  error?: string;
  rateLimited?: boolean;
}

export const YTMUSIC_HOME_SHELVES: YtMusicShelfConfig[] = [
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
];

export interface HomeDiscoveryBundle {
  trendingNow: {
    songs: Song[];
    error?: string;
    rateLimited?: boolean;
  };
  popularHindi: Song[];
  bollywoodRadio: Song[];
  trendingEnglish: Song[];
  blompLibrary: BlompLibraryResult;
  ytMusicShelves: YtMusicShelfResult[];
  newReleases: AlbumSummary[];
  popularPlaylists: FeaturedPlaylistSummary[];
  featuredArtists: ArtistSummary[];
}

export interface MoodCollection {
  id: string;
  title: string;
  subtitle: string;
  query: string;
  imageUrl: string;
  gradient: string;
}

export const MOOD_COLLECTIONS: MoodCollection[] = [
  {
    id: 'chill-lofi',
    title: 'Midnight Lo-Fi',
    subtitle: 'Warm beats for late-night focus',
    query: 'lofi chill beats',
    imageUrl: '/moods/midnight-lofi.jpg',
    gradient: 'from-[#1F334F] via-[#283B5B] to-[#181818]',
  },
  {
    id: 'bollywood-romance',
    title: 'Bollywood Soul',
    subtitle: 'Iconic Hindi melodies & acoustic gems',
    query: 'arijit singh romantic hindi',
    imageUrl: '/moods/bollywood-soul.jpg',
    gradient: 'from-[#4F1F3A] via-[#3A1E2E] to-[#181818]',
  },
  {
    id: 'edm-energy',
    title: 'Neon Pulse',
    subtitle: 'High-energy electronic & festival anthems',
    query: 'electronic edm dance',
    imageUrl: '/moods/neon-pulse.jpg',
    gradient: 'from-[#14453D] via-[#1C383A] to-[#181818]',
  },
  {
    id: 'indie-acoustic',
    title: 'Indie Unplugged',
    subtitle: 'Dreamy guitars & independent voices',
    query: 'indie acoustic folk',
    imageUrl: '/moods/indie-unplugged.jpg',
    gradient: 'from-[#4B3915] via-[#352A18] to-[#181818]',
  },
  {
    id: 'workout-pump',
    title: 'Beast Mode',
    subtitle: 'Driving bass & hip-hop momentum',
    query: 'hip hop workout pump',
    imageUrl: '/moods/beast-mode.jpg',
    gradient: 'from-[#4A1C24] via-[#301B22] to-[#181818]',
  },
  {
    id: 'focus-ambient',
    title: 'Deep Focus',
    subtitle: 'Instrumental soundscapes & ambient flow',
    query: 'ambient instrumental piano',
    imageUrl: '/moods/deep-focus.jpg',
    gradient: 'from-[#222B4A] via-[#1D2436] to-[#181818]',
  },
];

export const PRIMARY_FEATURED_ARTISTS = [
  'Arijit Singh',
  'Shreya Ghoshal',
  'Pritam',
  'Sonu Nigam',
  'Atif Aslam',
  'Jubin Nautiyal',
  'Sunidhi Chauhan',
  'A.R. Rahman',
  'Neha Kakkar',
  'KK',
];

export const INTERNATIONAL_FEATURED_ARTISTS = [
  'The Weeknd',
  'Taylor Swift',
  'Ed Sheeran',
  'Dua Lipa',
  'Billie Eilish',
  'Bruno Mars',
  'Ariana Grande',
  'Drake',
  'Coldplay',
  'Justin Bieber',
  'Rihanna',
  'Adele',
  'Post Malone',
  'Sabrina Carpenter',
  'Olivia Rodrigo',
  'SZA',
  'Shawn Mendes',
  'Charlie Puth',
  'Eminem',
  'Imagine Dragons',
  'BTS',
  'BLACKPINK',
  'Jungkook',
  'Bad Bunny',
  'Shakira',
  'Rema',
  'Burna Boy',
  'Tyla',
  'Stromae',
  'Kenshi Yonezu',
];

export const EXTENDED_INDIAN_ARTISTS = [
  'Rahat Fateh Ali Khan',
  'Nusrat Fateh Ali Khan',
  'Ali Zafar',
  'Shafqat Amanat Ali',
  'Asim Azhar',
  'Ali Sethi',
  'Momina Mustehsan',
  'Bilal Saeed',
  'Abida Parveen',
  'Shaan',
  'Udit Narayan',
  'Alka Yagnik',
  'Mohit Chauhan',
  'Armaan Malik',
  'Darshan Raval',
  'Vishal-Shekhar',
  'Badshah',
  'Yo Yo Honey Singh',
  'Diljit Dosanjh',
  'B Praak',
  'Asees Kaur',
  'Aastha Gill',
  'Mika Singh',
  'Stebin Ben',
  'Palak Muchhal',
  'Kumar Sanu',
  'Kishore Kumar',
  'Lata Mangeshkar',
  'Asha Bhosle',
  'Mohammed Rafi',
  'S. P. Balasubrahmanyam',
  'Sid Sriram',
  'Anirudh Ravichander',
  'Prateek Kuhad',
  'Anuv Jain',
  'King',
  'AP Dhillon',
  'Karan Aujla',
  'Shubh',
  'Monali Thakur',
  'Jonita Gandhi',
  'Himesh Reshammiya',
  'Kailash Kher',
  'Rekha Bhardwaj',
  'Shankar Mahadevan',
];

const INTERNATIONAL_SET = new Set(INTERNATIONAL_FEATURED_ARTISTS);

export const FEATURED_ARTIST_NAMES = [
  ...PRIMARY_FEATURED_ARTISTS,
  ...INTERNATIONAL_FEATURED_ARTISTS.slice(0, 8),
  ...EXTENDED_INDIAN_ARTISTS,
  ...INTERNATIONAL_FEATURED_ARTISTS.slice(8),
];

const WIKI_TITLE_OVERRIDES: Record<string, string> = {
  Pritam: 'Pritam Chakraborty',
  'A.R. Rahman': 'A. R. Rahman',
  KK: 'KK (singer)',
  Shaan: 'Shaan (singer)',
  Badshah: 'Badshah (rapper)',
  'Vishal-Shekhar': 'Vishal–Shekhar',
  King: 'King (Indian singer)',
  Shubh: 'Shubh (singer)',
  SZA: 'SZA (singer)',
  Rema: 'Rema (musician)',
  Tyla: 'Tyla (singer)',
};

const artistProfileCache = new Map<string, ArtistSummary>();

const memoryCache = new Map<string, { data: unknown; expiresAt: number }>();

function getMemCache<T>(key: string): T | undefined {
  const entry = memoryCache.get(key);
  if (!entry) return undefined;
  if (Date.now() > entry.expiresAt) {
    memoryCache.delete(key);
    return undefined;
  }
  return entry.data as T;
}

function setMemCache(key: string, data: unknown, ttlMs = 10 * 60 * 1000) {
  memoryCache.set(key, { data, expiresAt: Date.now() + ttlMs });
}

export async function clearDiscoveryCacheAndCooldown(): Promise<void> {
  memoryCache.clear();
  artistProfileCache.clear();
  resetJioSaavnCooldown();
  await persistence.clearCatalogCache();
}

export async function fetchTrendingNowStrictlySaavn(): Promise<HomeDiscoveryBundle['trendingNow']> {
  const cached = getMemCache<HomeDiscoveryBundle['trendingNow']>('trending_saavn');
  if (cached && cached.songs.length > 0) return cached;

  const res = await jioSaavnProvider.getTrendingNowSongs();
  const result: HomeDiscoveryBundle['trendingNow'] = {
    songs: res.songs.filter((s) => s.source === 'ONLINE_JIOSAAVN'),
    error: res.error,
    rateLimited: res.rateLimited,
  };
  if (result.songs.length > 0) {
    setMemCache('trending_saavn', result, 8 * 60 * 1000);
  }
  return result;
}

async function fetchWithCompositeFallback(
  cacheKey: string,
  saavnQuery: string,
  fallbackQuery: string
): Promise<Song[]> {
  const mem = getMemCache<Song[]>(cacheKey);
  if (mem?.length) return mem;

  let songs: Song[] = [];
  if (!isJioSaavnRateLimited()) {
    const res = await jioSaavnProvider.searchSongs(saavnQuery, 0, 14);
    songs = res.songs;
  }
  if (songs.length === 0) {
    const [audius, hearthis, ccmixter, openverse, supa] = await Promise.allSettled([
      audiusProvider.searchSongs(fallbackQuery, 0, 10),
      hearthisProvider.searchSongs(fallbackQuery, 0, 8),
      ccmixterProvider.searchSongs(fallbackQuery, 0, 6),
      openverseProvider.searchSongs(fallbackQuery, 0, 6),
      supabaseCatalogProvider.searchSongs(fallbackQuery, 0, 6),
    ]);
    const combined: Song[] = [];
    if (supa.status === 'fulfilled') combined.push(...supa.value.songs);
    if (audius.status === 'fulfilled') combined.push(...audius.value.songs);
    if (hearthis.status === 'fulfilled') combined.push(...hearthis.value.songs);
    if (ccmixter.status === 'fulfilled') combined.push(...ccmixter.value.songs);
    if (openverse.status === 'fulfilled') combined.push(...openverse.value.songs);
    songs = deduplicateSongs(combined);
  }
  if (songs.length > 0) {
    setMemCache(cacheKey, songs, 10 * 60 * 1000);
    void persistence.setCatalogCache(cacheKey, songs);
  } else {
    const disk = await persistence.getCatalogCache(cacheKey);
    if (disk?.length) return disk;
  }
  return songs;
}

const PORTRAIT_STORAGE_KEY = 'beatzz_artist_portraits_v1';

export function isValidArtistPortraitUrl(url?: string | null): boolean {
  if (!url) return false;
  const cleaned = url.trim();
  if (!cleaned) return false;
  const lower = cleaned.toLowerCase();
  if (lower.includes('artist-default-') || lower.includes('default-artist')) return false;
  // Exclude Audius avatars/nodes so portraits stay studio-grade
  if (
    lower.includes('audius.co') ||
    lower.includes('audius') ||
    lower.includes('profile_picture')
  ) {
    return false;
  }
  return cleaned.startsWith('http://') || cleaned.startsWith('https://');
}

export function upgradeStudioHeadshotUrl(url: string): string {
  return url.trim().replace(/_(50x50|150x150)\./gi, '_500x500.');
}

function readPortraitCache(): Record<string, { imageUrl: string; artistId?: string }> {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(PORTRAIT_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, { imageUrl: string; artistId?: string }>) : {};
  } catch {
    return {};
  }
}

function writePortraitCacheEntry(artistName: string, imageUrl: string, artistId?: string) {
  try {
    if (typeof localStorage === 'undefined') return;
    if (!isValidArtistPortraitUrl(imageUrl)) return;
    const map = readPortraitCache();
    map[artistName.trim().toLowerCase()] = { imageUrl, artistId };
    localStorage.setItem(PORTRAIT_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

export function doesSongCreditArtist(song: Song, targetArtistName: string): boolean {
  const normTarget = normalizeText(targetArtistName);
  if (!normTarget) return true;
  const creditedList = song.artist
    .split(/,|&|\bfeat\.?\b|\bft\.?\b|\bwith\b|\bx\b|\//i)
    .map((p) => normalizeText(p))
    .filter(Boolean);

  if (creditedList.some((c) => c === normTarget)) return true;

  // Multi-word target names: allow substring when full target phrase appears cleanly
  const targetTokens = normTarget.split(/\s+/).filter(Boolean);
  if (targetTokens.length >= 2) {
    return creditedList.some(
      (c) => c.includes(normTarget) || normTarget.includes(c)
    );
  }
  return false;
}

async function resolveFeaturedArtist(name: string, idx: number): Promise<ArtistSummary> {
  const cached = artistProfileCache.get(name);
  if (cached) return cached;

  const persistedMap = readPortraitCache();
  const persisted = persistedMap[name.trim().toLowerCase()];
  if (persisted && isValidArtistPortraitUrl(persisted.imageUrl)) {
    const upgraded = upgradeStudioHeadshotUrl(persisted.imageUrl);
    const summary: ArtistSummary = {
      id:
        persisted.artistId ||
        `artist_${idx}_${name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
      name,
      imageUrl: upgraded,
      role: INTERNATIONAL_SET.has(name) ? 'International Artist' : 'Indian & South Asian Artist',
      region: INTERNATIONAL_SET.has(name) ? 'International' : 'India & South Asia',
      source: persisted.artistId?.startsWith('saavn_artist_') ? 'ONLINE_JIOSAAVN' : 'ONLINE_SUPABASE',
    };
    artistProfileCache.set(name, summary);
    return summary;
  }

  let imageUrl: string | undefined;
  let id = `wiki_artist_${idx}_${name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;

  // 1. Prefer studio headshots from Beatzz Library artists or JioSaavn /artists/
  const catArtist = supabaseCatalogProvider
    .getCatalogArtists()
    .find((a) => normalizeText(a.name) === normalizeText(name));
  if (catArtist?.imageUrl && isValidArtistPortraitUrl(catArtist.imageUrl)) {
    imageUrl = upgradeStudioHeadshotUrl(catArtist.imageUrl);
    id = catArtist.id;
  }

  if (!imageUrl && !isJioSaavnRateLimited()) {
    const saavnArtists = await jioSaavnProvider.searchArtists(name, 0, 3);
    const exactMatch =
      saavnArtists.find((a) => normalizeText(a.name) === normalizeText(name)) || saavnArtists[0];
    if (exactMatch) {
      id = exactMatch.id;
      if (exactMatch.imageUrl && isValidArtistPortraitUrl(exactMatch.imageUrl)) {
        const upgraded = upgradeStudioHeadshotUrl(exactMatch.imageUrl);
        // Prefer official /artists/ studio headshots
        if (upgraded.includes('/artists/') || !imageUrl) {
          imageUrl = upgraded;
        }
      }
    }
  }

  // 2. Fallback to Wikipedia pageimages API (pithumbsize=640, redirects=1)
  if (!imageUrl) {
    const wikiLookup = WIKI_TITLE_OVERRIDES[name] || name;
    const wikiPrimary = await fetchArtistPortrait(wikiLookup);
    const wikiFallback =
      !wikiPrimary && wikiLookup !== name ? await fetchArtistPortrait(name) : undefined;
    const candidate = wikiPrimary || wikiFallback;
    if (candidate && isValidArtistPortraitUrl(candidate)) {
      imageUrl = candidate;
    }
  }

  if (imageUrl) {
    writePortraitCacheEntry(name, imageUrl, id);
  }

  const summary: ArtistSummary = {
    id,
    name,
    imageUrl,
    role: INTERNATIONAL_SET.has(name) ? 'International Artist' : 'Indian & South Asian Artist',
    region: INTERNATIONAL_SET.has(name) ? 'International' : 'India & South Asia',
    source: id.startsWith('saavn_artist_') ? 'ONLINE_JIOSAAVN' : 'ONLINE_SUPABASE',
  };
  artistProfileCache.set(name, summary);
  return summary;
}

export async function fetchFeaturedArtists(
  limit = FEATURED_ARTIST_NAMES.length
): Promise<ArtistSummary[]> {
  const cacheKey = `featured_artists_${limit}`;
  const mem = getMemCache<ArtistSummary[]>(cacheKey);
  if (mem?.length) return mem;

  const targetNames = FEATURED_ARTIST_NAMES.slice(0, limit);
  const artists: ArtistSummary[] = [];

  // Chunk artist lookups 5 at a time to avoid upstream rate limits
  const batchSize = 5;
  for (let i = 0; i < targetNames.length; i += batchSize) {
    const batch = targetNames.slice(i, i + batchSize);
    const results = await Promise.allSettled(
      batch.map((name, offset) => resolveFeaturedArtist(name, i + offset))
    );
    for (const r of results) {
      if (r.status === 'fulfilled') artists.push(r.value);
    }
  }

  // Merge catalog artists silently if present (also validating portrait URLs)
  const catalogArtists = supabaseCatalogProvider.getCatalogArtists();
  const seen = new Set(artists.map((a) => a.name.toLowerCase()));
  for (const ca of catalogArtists) {
    if (!seen.has(ca.name.toLowerCase())) {
      artists.push({
        ...ca,
        imageUrl: isValidArtistPortraitUrl(ca.imageUrl)
          ? upgradeStudioHeadshotUrl(ca.imageUrl!)
          : undefined,
      });
      seen.add(ca.name.toLowerCase());
    }
  }

  setMemCache(cacheKey, artists, 20 * 60 * 1000);
  return artists;
}

async function fetchPopularHindiFallback(): Promise<Song[]> {
  const mem = getMemCache<Song[]>('popular_hindi');
  if (mem?.length) return mem;

  let songs: Song[] = [];
  if (!isJioSaavnRateLimited()) {
    const res = await jioSaavnProvider.searchSongs('bollywood top hindi 2025', 0, 14);
    songs = res.songs;
  }
  if (songs.length === 0) {
    const [htBollywood, htIndian, audius, supa] = await Promise.allSettled([
      hearthisProvider.getCategoryTracks('bollywood', 0, 10),
      hearthisProvider.getCategoryTracks('indian', 0, 6),
      audiusProvider.searchSongs('bollywood hindi', 0, 10),
      supabaseCatalogProvider.searchSongs('hindi bollywood', 0, 6),
    ]);
    const combined: Song[] = [];
    if (supa.status === 'fulfilled') combined.push(...supa.value.songs);
    if (htBollywood.status === 'fulfilled') combined.push(...htBollywood.value);
    if (audius.status === 'fulfilled') combined.push(...audius.value.songs);
    if (htIndian.status === 'fulfilled') combined.push(...htIndian.value);
    songs = deduplicateSongs(combined);
  }
  if (songs.length > 0) {
    setMemCache('popular_hindi', songs, 10 * 60 * 1000);
    void persistence.setCatalogCache('popular_hindi', songs);
  } else {
    const disk = await persistence.getCatalogCache('popular_hindi');
    if (disk?.length) return disk;
  }
  return songs;
}

export async function fetchBlompLibrary(forceRefresh = false): Promise<BlompLibraryResult> {
  return supabaseCatalogProvider.getBlompLibrary(forceRefresh);
}

export async function fetchYtMusicShelf(
  config: YtMusicShelfConfig,
  forceRefresh = false
): Promise<YtMusicShelfResult> {
  const cacheKey = `ytmusic_shelf_${config.id}`;
  if (!forceRefresh) {
    const cached = getMemCache<YtMusicShelfResult>(cacheKey);
    if (cached && cached.songs.length > 0) return cached;
  }

  const res = await ytMusicProvider.searchSongs(config.query, 0, 14);
  const shelf: YtMusicShelfResult = {
    ...config,
    songs: res.songs,
    error: res.error,
    rateLimited: res.rateLimited,
  };
  if (shelf.songs.length > 0) {
    setMemCache(cacheKey, shelf, 10 * 60 * 1000);
  }
  return shelf;
}

export async function fetchAllYtMusicShelves(
  forceRefresh = false
): Promise<YtMusicShelfResult[]> {
  return Promise.all(
    YTMUSIC_HOME_SHELVES.map((config) => fetchYtMusicShelf(config, forceRefresh))
  );
}

export async function loadHomeDiscovery(forceRefresh = false): Promise<HomeDiscoveryBundle> {
  const [
    trendingNow,
    popularHindi,
    bollywoodRadio,
    trendingEnglish,
    blompLibrary,
    ytMusicShelves,
    newReleases,
    popularPlaylists,
    featuredArtists,
  ] = await Promise.all([
    fetchTrendingNowStrictlySaavn(),
    fetchPopularHindiFallback(),
    (async () => {
      const mem = getMemCache<Song[]>('bollywood_radio');
      if (mem?.length) return mem;
      const stations = await radioBrowserProvider.getBollywoodHindiStations(12);
      if (stations.length) setMemCache('bollywood_radio', stations, 10 * 60 * 1000);
      return stations;
    })(),
    fetchWithCompositeFallback('trending_english', 'english pop top hits', 'pop electronic'),
    fetchBlompLibrary(forceRefresh),
    fetchAllYtMusicShelves(forceRefresh),
    (async () => {
      const mem = getMemCache<AlbumSummary[]>('new_releases');
      if (mem?.length) return mem;
      const albums = await jioSaavnProvider.searchAlbums('2025', 0, 12);
      const catAlbums = supabaseCatalogProvider.getCatalogAlbums();
      const merged = [...albums, ...catAlbums].slice(0, 12);
      if (merged.length) setMemCache('new_releases', merged, 12 * 60 * 1000);
      return merged;
    })(),
    (async () => {
      const mem = getMemCache<FeaturedPlaylistSummary[]>('popular_playlists');
      if (mem?.length) return mem;
      const playlists = await jioSaavnProvider.searchPlaylists('top hits', 0, 12);
      if (playlists.length) setMemCache('popular_playlists', playlists, 12 * 60 * 1000);
      return playlists;
    })(),
    fetchFeaturedArtists(18),
  ]);

  return {
    trendingNow,
    popularHindi,
    bollywoodRadio,
    trendingEnglish,
    blompLibrary,
    ytMusicShelves,
    newReleases,
    popularPlaylists,
    featuredArtists,
  };
}
