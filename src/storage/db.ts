import type {
  EqualizerSettings,
  ListeningHistoryEntry,
  PlaylistModel,
  PreferredQuality,
  RecentSearchItem,
  RepeatMode,
  Song,
  ThemeMode,
  UserInterests,
} from '../types/music.ts';

const DB_NAME = 'beatzz_web_db';
const DB_VERSION = 1;

const STORES = {
  PLAYLISTS: 'playlists',
  FAVORITES: 'favorites',
  HISTORY: 'history',
  RECENT_SEARCHES: 'recentSearches',
  LOCAL_SONGS: 'localSongs',
  OFFLINE_SONGS: 'offlineSongs',
  AUDIO_BLOBS: 'audioBlobs',
  CATALOG_CACHE: 'catalogCache',
} as const;

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const storeName of Object.values(STORES)) {
        if (!db.objectStoreNames.contains(storeName)) {
          db.createObjectStore(storeName);
        }
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function idbGet<T>(storeName: string, key: string): Promise<T | undefined> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      const req = store.get(key);
      req.onsuccess = () => resolve(req.result as T | undefined);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return undefined;
  }
}

async function idbSet<T>(storeName: string, key: string, value: T): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      store.put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Best-effort persistence
  }
}

async function idbDelete(storeName: string, key: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      store.delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore
  }
}

async function idbGetAllValues<T>(storeName: string): Promise<T[]> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as T[]) || []);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

async function idbClear(storeName: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      store.clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore
  }
}

// --- Settings in localStorage ---
const LS_KEYS = {
  THEME: 'beatzz_theme',
  QUALITY: 'beatzz_quality',
  EQ: 'beatzz_eq',
  INTERESTS: 'beatzz_interests',
  REPEAT: 'beatzz_repeat',
  SHUFFLE: 'beatzz_shuffle',
  VOLUME: 'beatzz_volume',
} as const;

export const DEFAULT_EQ_BANDS = [
  { frequency: 60, label: '60 Hz', gainDb: 0 },
  { frequency: 230, label: '230 Hz', gainDb: 0 },
  { frequency: 910, label: '910 Hz', gainDb: 0 },
  { frequency: 3600, label: '3.6 kHz', gainDb: 0 },
  { frequency: 14000, label: '14 kHz', gainDb: 0 },
];

export const DEFAULT_EQ_SETTINGS: EqualizerSettings = {
  enabled: false,
  preset: 'Flat',
  bands: DEFAULT_EQ_BANDS,
  bassBoost: 0,
  loudnessCompressor: false,
};

export const DEFAULT_INTERESTS: UserInterests = {
  genres: ['Indie Pop', 'Bollywood', 'Lo-Fi', 'Electronic'],
  moods: ['Chill', 'Focus'],
  languages: ['Hindi', 'English'],
};

function lsRead<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function lsWrite<T>(key: string, val: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch {
    // Ignore quota errors
  }
}

function sanitizeSongForStorage(song: Song): Song {
  if (song.source !== 'ONLINE_SUPABASE') return song;
  // Never persist temporary signed URLs or storage keys for catalog tracks
  const { streamUrl: _s, streamUrlsByQuality: _q, storageKey: _k, storageBucket: _b, ...safe } = song;
  return { ...safe, needsResolution: true };
}

export const persistence = {
  // Theme
  getTheme(): ThemeMode {
    const t = lsRead<string>(LS_KEYS.THEME, 'dark');
    return t === 'light' ? 'light' : 'dark';
  },
  setTheme(mode: ThemeMode) {
    lsWrite(LS_KEYS.THEME, mode);
  },

  // Quality
  getQuality(): PreferredQuality {
    return lsRead<PreferredQuality>(LS_KEYS.QUALITY, 'HIGH_320');
  },
  setQuality(q: PreferredQuality) {
    lsWrite(LS_KEYS.QUALITY, q);
  },

  // Repeat / Shuffle / Volume
  getRepeatMode(): RepeatMode {
    return lsRead<RepeatMode>(LS_KEYS.REPEAT, 'off');
  },
  setRepeatMode(r: RepeatMode) {
    lsWrite(LS_KEYS.REPEAT, r);
  },
  getShuffle(): boolean {
    return lsRead<boolean>(LS_KEYS.SHUFFLE, false);
  },
  setShuffle(s: boolean) {
    lsWrite(LS_KEYS.SHUFFLE, s);
  },
  getVolume(): number {
    return lsRead<number>(LS_KEYS.VOLUME, 0.9);
  },
  setVolume(v: number) {
    lsWrite(LS_KEYS.VOLUME, v);
  },

  // EQ
  getEqSettings(): EqualizerSettings {
    return lsRead<EqualizerSettings>(LS_KEYS.EQ, DEFAULT_EQ_SETTINGS);
  },
  setEqSettings(eq: EqualizerSettings) {
    lsWrite(LS_KEYS.EQ, eq);
  },

  // Interests
  getInterests(): UserInterests {
    return lsRead<UserInterests>(LS_KEYS.INTERESTS, DEFAULT_INTERESTS);
  },
  setInterests(interests: UserInterests) {
    lsWrite(LS_KEYS.INTERESTS, interests);
  },

  // Favorites
  async getFavorites(): Promise<Song[]> {
    const items = await idbGetAllValues<Song & { _savedAt?: number }>(STORES.FAVORITES);
    return items.sort((a, b) => (b._savedAt ?? 0) - (a._savedAt ?? 0));
  },
  async saveFavorite(song: Song) {
    await idbSet(STORES.FAVORITES, song.id, { ...sanitizeSongForStorage(song), _savedAt: Date.now() });
  },
  async removeFavorite(songId: string) {
    await idbDelete(STORES.FAVORITES, songId);
  },

  // Playlists
  async getPlaylists(): Promise<PlaylistModel[]> {
    const items = await idbGetAllValues<PlaylistModel>(STORES.PLAYLISTS);
    return items.sort((a, b) => b.updatedAt - a.updatedAt);
  },
  async savePlaylist(playlist: PlaylistModel) {
    await idbSet(STORES.PLAYLISTS, playlist.id, {
      ...playlist,
      songs: playlist.songs.map(sanitizeSongForStorage),
    });
  },
  async deletePlaylist(id: string) {
    await idbDelete(STORES.PLAYLISTS, id);
  },

  // Listening History
  async getHistory(): Promise<ListeningHistoryEntry[]> {
    const items = await idbGetAllValues<ListeningHistoryEntry>(STORES.HISTORY);
    return items.sort((a, b) => b.playedAt - a.playedAt);
  },
  async recordPlay(song: Song): Promise<ListeningHistoryEntry> {
    const safeSong = sanitizeSongForStorage(song);
    const existing = await idbGet<ListeningHistoryEntry>(STORES.HISTORY, safeSong.id);
    const entry: ListeningHistoryEntry = {
      song: safeSong,
      playedAt: Date.now(),
      playCount: (existing?.playCount ?? 0) + 1,
    };
    await idbSet(STORES.HISTORY, safeSong.id, entry);
    return entry;
  },
  async clearHistory() {
    await idbClear(STORES.HISTORY);
  },

  // Recent Searches
  async getRecentSearches(): Promise<RecentSearchItem[]> {
    const items = await idbGetAllValues<RecentSearchItem>(STORES.RECENT_SEARCHES);
    return items.sort((a, b) => b.timestamp - a.timestamp).slice(0, 20);
  },
  async addRecentSearch(item: RecentSearchItem) {
    await idbSet(STORES.RECENT_SEARCHES, item.id, item);
  },
  async removeRecentSearch(id: string) {
    await idbDelete(STORES.RECENT_SEARCHES, id);
  },
  async clearRecentSearches() {
    await idbClear(STORES.RECENT_SEARCHES);
  },

  // Local Music & Offline Saved Tracks + Audio Blobs
  async getLocalSongs(): Promise<Song[]> {
    return idbGetAllValues<Song>(STORES.LOCAL_SONGS);
  },
  async saveLocalSong(song: Song, blob: Blob) {
    await idbSet(STORES.AUDIO_BLOBS, song.id, blob);
    await idbSet(STORES.LOCAL_SONGS, song.id, song);
  },
  async removeLocalSong(songId: string) {
    await idbDelete(STORES.LOCAL_SONGS, songId);
    await idbDelete(STORES.AUDIO_BLOBS, songId);
  },

  async getOfflineSongs(): Promise<Song[]> {
    return idbGetAllValues<Song>(STORES.OFFLINE_SONGS);
  },
  async saveOfflineSong(song: Song, blob: Blob) {
    await idbSet(STORES.AUDIO_BLOBS, `offline_${song.id}`, blob);
    await idbSet(STORES.OFFLINE_SONGS, song.id, { ...sanitizeSongForStorage(song), isOfflineSaved: true });
  },
  async removeOfflineSong(songId: string) {
    await idbDelete(STORES.OFFLINE_SONGS, songId);
    await idbDelete(STORES.AUDIO_BLOBS, `offline_${songId}`);
  },
  async getAudioBlob(key: string): Promise<Blob | undefined> {
    return idbGet<Blob>(STORES.AUDIO_BLOBS, key);
  },

  // Catalog / Discovery Cache
  async getCatalogCache(key: string): Promise<Song[] | undefined> {
    const entry = await idbGet<{ songs: Song[]; updatedAt: number }>(STORES.CATALOG_CACHE, key);
    return entry?.songs;
  },
  async setCatalogCache(key: string, songs: Song[]) {
    await idbSet(STORES.CATALOG_CACHE, key, {
      songs: songs.map(sanitizeSongForStorage),
      updatedAt: Date.now(),
    });
  },
  async clearCatalogCache() {
    await idbClear(STORES.CATALOG_CACHE);
  },
};
