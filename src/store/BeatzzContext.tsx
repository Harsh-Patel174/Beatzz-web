import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type {
  AuthUserProfile,
  CloudSyncStatus,
  DetailView,
  EqualizerSettings,
  ListeningHistoryEntry,
  LyricsState,
  NavTab,
  PlaylistModel,
  PreferredQuality,
  RecentSearchItem,
  RepeatMode,
  SearchSourceFilter,
  SleepTimerState,
  Song,
  ThemeMode,
  UserInterests,
} from '../types/music.ts';
import { AudioEngine } from '../audio/AudioEngine.ts';
import { compositeProvider } from '../providers/CompositeMusicProvider.ts';
import { fetchLyricsForSong } from '../providers/supportingApis.ts';
import { supabaseCatalogProvider } from '../providers/supabaseProvider.ts';
import { cloudSyncRepository, formatFriendlySyncError } from '../repositories/cloudSyncRepository.ts';
import { persistence } from '../storage/db.ts';

interface ToastMessage {
  id: string;
  text: string;
  tone?: 'info' | 'success' | 'error';
}

interface BeatzzContextValue {
  // Navigation & UI
  theme: ThemeMode;
  toggleTheme: () => void;
  setTheme: (t: ThemeMode) => void;
  activeTab: NavTab;
  setActiveTab: (tab: NavTab) => void;
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  searchSourceFilter: SearchSourceFilter;
  setSearchSourceFilter: (filter: SearchSourceFilter) => void;
  openSearchWithFilter: (query: string, filter?: SearchSourceFilter) => void;
  detailView: DetailView | null;
  openDetail: (view: DetailView) => void;
  closeDetail: () => void;
  nowPlayingOpen: boolean;
  setNowPlayingOpen: (open: boolean) => void;
  queueOpen: boolean;
  setQueueOpen: (open: boolean) => void;
  eqOpen: boolean;
  setEqOpen: (open: boolean) => void;
  sleepTimerOpen: boolean;
  setSleepTimerOpen: (open: boolean) => void;
  qualityPickerOpen: boolean;
  setQualityPickerOpen: (open: boolean) => void;
  pipWindow: Window | null;
  pipSupported: boolean;
  autoPipEnabled: boolean;
  setAutoPipEnabled: (enabled: boolean) => void;
  openPip: () => Promise<void>;
  closePip: () => void;
  togglePip: () => Promise<void>;
  toasts: ToastMessage[];
  showToast: (text: string, tone?: 'info' | 'success' | 'error') => void;

  // Playback state
  currentSong: Song | null;
  queue: Song[];
  queueIndex: number;
  isPlaying: boolean;
  isBuffering: boolean;
  playbackError: string | null;
  positionMs: number;
  durationMs: number;
  volume: number;
  shuffle: boolean;
  repeatMode: RepeatMode;
  preferredQuality: PreferredQuality;
  eqSettings: EqualizerSettings;
  sleepTimer: SleepTimerState;
  lyrics: LyricsState;

  // Playback actions
  playSong: (song: Song, newQueue?: Song[], startIndex?: number) => Promise<void>;
  togglePlayPause: () => Promise<void>;
  playNext: () => Promise<void>;
  playPrevious: () => Promise<void>;
  seekToMs: (ms: number) => void;
  setVolume: (vol: number) => void;
  toggleShuffle: () => void;
  cycleRepeatMode: () => void;
  setPreferredQuality: (q: PreferredQuality) => Promise<void>;
  updateEqSettings: (next: EqualizerSettings) => void;
  setSleepTimerMinutes: (minutes: number) => void;
  setSleepTimerEndOfTrack: () => void;
  cancelSleepTimer: () => void;

  // Queue actions
  addToQueue: (song: Song, playNext?: boolean) => void;
  jumpToQueueIndex: (index: number) => Promise<void>;
  removeFromQueue: (index: number) => void;
  moveQueueItem: (fromIndex: number, toIndex: number) => void;
  clearQueue: () => void;

  // Library & Persistence
  favorites: Song[];
  isFavorite: (songId: string) => boolean;
  toggleFavorite: (song: Song) => Promise<void>;
  playlists: PlaylistModel[];
  createPlaylist: (name: string, description?: string, initialSongs?: Song[], importedFrom?: string, artworkUrl?: string) => Promise<PlaylistModel>;
  renamePlaylist: (id: string, name: string, description?: string) => Promise<void>;
  deletePlaylist: (id: string) => Promise<void>;
  addSongToPlaylist: (playlistId: string, song: Song) => Promise<void>;
  removeSongFromPlaylist: (playlistId: string, songIndex: number) => Promise<void>;
  reorderPlaylistSong: (playlistId: string, fromIndex: number, toIndex: number) => Promise<void>;
  localSongs: Song[];
  importLocalFiles: (files: FileList | File[]) => Promise<number>;
  removeLocalSong: (songId: string) => Promise<void>;
  offlineSongs: Song[];
  isOfflineSaved: (songId: string) => boolean;
  toggleOfflineSave: (song: Song) => Promise<void>;
  history: ListeningHistoryEntry[];
  recentSearches: RecentSearchItem[];
  addRecentSearch: (query: string, artworkUrl?: string, subtitle?: string) => Promise<void>;
  removeRecentSearch: (id: string) => Promise<void>;
  clearRecentSearches: () => Promise<void>;
  interests: UserInterests;
  updateInterests: (next: UserInterests) => void;
  resetRecommendationSignals: () => Promise<void>;
  loadLyrics: (song: Song) => Promise<void>;

  // Account & Cloud Sync
  authUser: AuthUserProfile | null;
  syncStatus: CloudSyncStatus;
  lastSyncedAt: number | null;
  syncError: string | null;
  signInWithGoogle: () => Promise<void>;
  signOutGoogle: () => Promise<void>;
  syncNow: () => Promise<void>;
  reloadLibrary: () => Promise<void>;
}

const BeatzzContext = createContext<BeatzzContextValue | null>(null);

export function BeatzzProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemeMode>(() => persistence.getTheme());
  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchSourceFilter, setSearchSourceFilter] = useState<SearchSourceFilter>('ALL');
  const [detailView, setDetailView] = useState<DetailView | null>(null);
  const [nowPlayingOpen, setNowPlayingOpen] = useState(false);
  const [queueOpen, setQueueOpen] = useState(false);
  const [eqOpen, setEqOpen] = useState(false);
  const [sleepTimerOpen, setSleepTimerOpen] = useState(false);
  const [qualityPickerOpen, setQualityPickerOpen] = useState(false);
  const [pipWindow, setPipWindow] = useState<Window | null>(null);
  const [autoPipEnabled, setAutoPipEnabledState] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('beatzz_auto_pip');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const [queue, setQueue] = useState<Song[]>([]);
  const [queueIndex, setQueueIndex] = useState(-1);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const [positionMs, setPositionMs] = useState(0);
  const [durationMs, setDurationMs] = useState(0);
  const [volume, setVolumeState] = useState(() => persistence.getVolume());
  const [shuffle, setShuffle] = useState(() => persistence.getShuffle());
  const [repeatMode, setRepeatMode] = useState<RepeatMode>(() => persistence.getRepeatMode());
  const [preferredQuality, setPreferredQualityState] = useState<PreferredQuality>(() =>
    persistence.getQuality()
  );
  const [eqSettings, setEqSettings] = useState<EqualizerSettings>(() => persistence.getEqSettings());
  const [sleepTimer, setSleepTimer] = useState<SleepTimerState>({
    active: false,
    mode: 'duration',
    endTimeMs: null,
    remainingMs: 0,
  });
  const [lyrics, setLyrics] = useState<LyricsState>({
    status: 'idle',
    trackKey: '',
    syncedLines: [],
  });

  const [favorites, setFavorites] = useState<Song[]>([]);
  const [playlists, setPlaylists] = useState<PlaylistModel[]>([]);
  const [localSongs, setLocalSongs] = useState<Song[]>([]);
  const [offlineSongs, setOfflineSongs] = useState<Song[]>([]);
  const [history, setHistory] = useState<ListeningHistoryEntry[]>([]);
  const [recentSearches, setRecentSearches] = useState<RecentSearchItem[]>([]);
  const [interests, setInterests] = useState<UserInterests>(() => persistence.getInterests());
  const [authUser, setAuthUser] = useState<AuthUserProfile | null>(null);
  const [syncStatus, setSyncStatus] = useState<CloudSyncStatus>('idle');
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);

  const engineRef = useRef<AudioEngine | null>(null);
  if (!engineRef.current) {
    engineRef.current = new AudioEngine(eqSettings, volume);
  }

  // Mutable refs for event handlers
  const authUserRef = useRef<AuthUserProfile | null>(null);
  authUserRef.current = authUser;
  const favoritesRef = useRef<Song[]>(favorites);
  favoritesRef.current = favorites;
  const playlistsRef = useRef<PlaylistModel[]>(playlists);
  playlistsRef.current = playlists;
  const localHydratedRef = useRef(false);
  const lastSyncedUserIdRef = useRef<string | null>(null);
  const queueRef = useRef(queue);
  queueRef.current = queue;
  const queueIndexRef = useRef(queueIndex);
  queueIndexRef.current = queueIndex;
  const repeatRef = useRef(repeatMode);
  repeatRef.current = repeatMode;
  const shuffleRef = useRef(shuffle);
  shuffleRef.current = shuffle;
  const qualityRef = useRef(preferredQuality);
  qualityRef.current = preferredQuality;
  const sleepTimerRef = useRef(sleepTimer);
  sleepTimerRef.current = sleepTimer;
  const retryAttemptRef = useRef(0);
  const playbackTokenRef = useRef(0);
  const isStartingPlaybackRef = useRef(false);
  const pipWindowRef = useRef<Window | null>(null);
  pipWindowRef.current = pipWindow;
  const autoPipRef = useRef(autoPipEnabled);
  autoPipRef.current = autoPipEnabled;
  const currentSongRef = useRef<Song | null>(null);

  const pipSupported =
    typeof window !== 'undefined' && 'documentPictureInPicture' in window;

  const setAutoPipEnabled = useCallback((enabled: boolean) => {
    setAutoPipEnabledState(enabled);
    try {
      localStorage.setItem('beatzz_auto_pip', String(enabled));
    } catch {
      // Ignore
    }
  }, []);

  const showToast = useCallback((text: string, tone: 'info' | 'success' | 'error' = 'info') => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, text, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3500);
  }, []);

  // Theme application
  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove('dark', 'light');
    root.classList.add(theme);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', theme === 'dark' ? '#181818' : '#F5F7FB');
    }
    persistence.setTheme(theme);
  }, [theme]);

  const setTheme = useCallback((t: ThemeMode) => setThemeState(t), []);
  const toggleTheme = useCallback(() => {
    setThemeState((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const openDetail = useCallback((view: DetailView) => {
    setDetailView(view);
  }, []);
  const closeDetail = useCallback(() => setDetailView(null), []);
  const openSearchWithFilter = useCallback(
    (query: string, filter: SearchSourceFilter = 'ALL') => {
      setSearchQuery(query);
      setSearchSourceFilter(filter);
      setDetailView(null);
      setActiveTab('search');
    },
    []
  );

  const runCloudSync = useCallback(
    async (targetUser: AuthUserProfile | null = authUserRef.current, showSuccessToast = false) => {
      if (!targetUser) return;
      setSyncStatus('syncing');
      setSyncError(null);
      try {
        const merged = await cloudSyncRepository.syncAll(
          targetUser.id,
          playlistsRef.current,
          favoritesRef.current
        );
        setPlaylists(merged.playlists);
        setFavorites(merged.favorites);
        setSyncStatus('synced');
        setLastSyncedAt(Date.now());
        if (showSuccessToast) {
          showToast('Playlists & likes synced', 'success');
        }
      } catch (err) {
        const msg = formatFriendlySyncError(err);
        setSyncStatus('error');
        setSyncError(msg);
        if (showSuccessToast) {
          showToast(msg, 'error');
        }
      }
    },
    [showToast]
  );

  const runCloudMutation = useCallback(async (op: (userId: string) => Promise<void>) => {
    const user = authUserRef.current;
    if (!user) return;
    setSyncStatus('syncing');
    setSyncError(null);
    try {
      await op(user.id);
      setSyncStatus('synced');
      setLastSyncedAt(Date.now());
    } catch (err) {
      setSyncStatus('error');
      setSyncError(formatFriendlySyncError(err));
    }
  }, []);

  const signInWithGoogle = useCallback(async () => {
    const res = await supabaseCatalogProvider.signInWithGoogle();
    if (res.error) {
      showToast(res.error, 'error');
    }
  }, [showToast]);

  const signOutGoogle = useCallback(async () => {
    await supabaseCatalogProvider.signOutUser();
    lastSyncedUserIdRef.current = null;
    setAuthUser(null);
    setSyncStatus('idle');
    setSyncError(null);
    showToast('Signed out', 'info');
  }, [showToast]);

  const syncNow = useCallback(async () => {
    await runCloudSync(authUserRef.current, true);
  }, [runCloudSync]);

  const reloadLibrary = useCallback(async () => {
    const [favs, pls, locals, offlines] = await Promise.all([
      persistence.getFavorites(),
      persistence.getPlaylists(),
      persistence.getLocalSongs(),
      persistence.getOfflineSongs(),
    ]);
    favoritesRef.current = favs;
    playlistsRef.current = pls;
    setFavorites(favs);
    setPlaylists(pls);
    setLocalSongs(locals);
    setOfflineSongs(offlines);

    if (authUserRef.current) {
      await runCloudSync(authUserRef.current, true);
    } else {
      showToast('Library reloaded', 'success');
    }
  }, [runCloudSync, showToast]);

  // Load persisted IndexedDB data & init catalog / Google auth listener on mount
  useEffect(() => {
    let active = true;
    void (async () => {
      const [favs, pls, locals, offlines, hist, recents] = await Promise.all([
        persistence.getFavorites(),
        persistence.getPlaylists(),
        persistence.getLocalSongs(),
        persistence.getOfflineSongs(),
        persistence.getHistory(),
        persistence.getRecentSearches(),
      ]);
      if (!active) return;
      favoritesRef.current = favs;
      playlistsRef.current = pls;
      localHydratedRef.current = true;
      setFavorites(favs);
      setPlaylists(pls);
      setLocalSongs(locals);
      setOfflineSongs(offlines);
      setHistory(hist);
      setRecentSearches(recents);

      if (authUserRef.current && lastSyncedUserIdRef.current !== authUserRef.current.id) {
        lastSyncedUserIdRef.current = authUserRef.current.id;
        void runCloudSync(authUserRef.current);
      }
    })();

    const unsubscribe = supabaseCatalogProvider.onAuthChange((user) => {
      if (!active) return;
      setAuthUser(user);
      if (user) {
        if (localHydratedRef.current && lastSyncedUserIdRef.current !== user.id) {
          lastSyncedUserIdRef.current = user.id;
          void runCloudSync(user);
        }
      } else {
        lastSyncedUserIdRef.current = null;
        setSyncStatus('idle');
        setSyncError(null);
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [runCloudSync]);

  const currentSong = useMemo(() => {
    if (queueIndex >= 0 && queueIndex < queue.length) {
      return queue[queueIndex];
    }
    return null;
  }, [queue, queueIndex]);
  currentSongRef.current = currentSong;

  const closePip = useCallback(() => {
    const win = pipWindowRef.current;
    if (win && !win.closed) {
      win.close();
    }
    pipWindowRef.current = null;
    setPipWindow(null);
  }, []);

  const openPip = useCallback(async () => {
    if (!currentSongRef.current) return;
    if (pipWindowRef.current && !pipWindowRef.current.closed) {
      pipWindowRef.current.focus();
      return;
    }

    const docPip = (
      window as unknown as {
        documentPictureInPicture?: {
          requestWindow: (opts?: {
            width?: number;
            height?: number;
            disallowReturnToOpener?: boolean;
          }) => Promise<Window>;
        };
      }
    ).documentPictureInPicture;

    if (!docPip) {
      showToast('Floating Mini Player popup requires Chrome/Edge Document Picture-in-Picture.', 'info');
      return;
    }

    try {
      const win = await docPip.requestWindow({
        width: 330,
        height: 405,
        disallowReturnToOpener: false,
      });

      win.document.documentElement.className = document.documentElement.className;
      win.document.title = `${currentSongRef.current.title} • Beatzz`;

      // Copy stylesheets (works for both Vite dev <style> tags and built CSS <link> tags)
      document.querySelectorAll('style, link[rel="stylesheet"]').forEach((node) => {
        win.document.head.appendChild(node.cloneNode(true));
      });

      win.addEventListener('pagehide', () => {
        pipWindowRef.current = null;
        setPipWindow(null);
      });

      pipWindowRef.current = win;
      setPipWindow(win);
    } catch {
      // Browser may block automatic requestWindow without gesture/permission
    }
  }, [showToast]);

  const togglePip = useCallback(async () => {
    if (pipWindowRef.current && !pipWindowRef.current.closed) {
      closePip();
    } else {
      await openPip();
    }
  }, [closePip, openPip]);

  useEffect(() => {
    if (pipWindow && !pipWindow.closed && currentSong) {
      pipWindow.document.title = `${currentSong.title} • Beatzz`;
      pipWindow.document.documentElement.className = document.documentElement.className;
    }
  }, [currentSong, pipWindow, theme]);

  const loadLyrics = useCallback(async (song: Song) => {
    const trackKey = `${song.id}::${song.title}`;
    setLyrics({ status: 'loading', trackKey, syncedLines: [] });
    const result = await fetchLyricsForSong(song);
    setLyrics(result);
  }, []);

  const startSongPlayback = useCallback(
    async (song: Song, indexInQueue: number, forceRefresh = false) => {
      const engine = engineRef.current;
      if (!engine) return;

      const token = ++playbackTokenRef.current;
      isStartingPlaybackRef.current = true;
      setIsBuffering(true);
      setPlaybackError(null);
      setPositionMs(0);
      setDurationMs(song.durationMs || 0);
      retryAttemptRef.current = 0;

      try {
        const resolved = await compositeProvider.resolvePlayableUrl(
          song,
          qualityRef.current,
          forceRefresh
        );
        if (token !== playbackTokenRef.current) return;

        if (!resolved.url) {
          setIsBuffering(false);
          setIsPlaying(false);
          const msg = resolved.error || `Cannot play "${song.title}"`;
          setPlaybackError(msg);
          showToast(msg, 'error');
          return;
        }

        // Update song in queue with resolved metadata/url
        setQueue((prev) =>
          prev.map((item, idx) => (idx === indexInQueue ? resolved.resolvedSong : item))
        );

        await engine.loadAndPlay(resolved.url, true);
        if (token !== playbackTokenRef.current) return;

        setIsPlaying(true);
        setIsBuffering(false);

        // Record play history
        const entry = await persistence.recordPlay(resolved.resolvedSong);
        setHistory((prev) => {
          const filtered = prev.filter((e) => e.song.id !== entry.song.id);
          return [entry, ...filtered];
        });

        // Fetch lyrics asynchronously
        void loadLyrics(resolved.resolvedSong);
      } catch (err) {
        if (
          token !== playbackTokenRef.current ||
          (err instanceof DOMException && err.name === 'AbortError')
        ) {
          return;
        }
        // Fallback: refresh URL (Audius failover / Supabase refresh) via proxy first, then direct
        try {
          const fallbackResolved = await compositeProvider.resolvePlayableUrl(
            song,
            qualityRef.current,
            true
          );
          if (token !== playbackTokenRef.current) return;
          if (fallbackResolved.url) {
            try {
              await engine.loadAndPlay(fallbackResolved.url, true);
            } catch {
              if (token !== playbackTokenRef.current) return;
              await engine.loadAndPlay(fallbackResolved.url, false);
            }
            if (token !== playbackTokenRef.current) return;
            setIsPlaying(true);
            setIsBuffering(false);
            return;
          }
        } catch {
          // Handled below
        }
        if (token !== playbackTokenRef.current) return;
        setIsBuffering(false);
        setIsPlaying(false);
        const msg = err instanceof Error ? err.message : 'Playback failed';
        setPlaybackError(msg);
        showToast(msg, 'error');
      } finally {
        if (token === playbackTokenRef.current) {
          isStartingPlaybackRef.current = false;
        }
      }
    },
    [loadLyrics, showToast]
  );

  const playSong = useCallback(
    async (song: Song, newQueue?: Song[], startIndex?: number) => {
      if (newQueue && newQueue.length > 0) {
        const idx =
          typeof startIndex === 'number'
            ? startIndex
            : Math.max(
                0,
                newQueue.findIndex((s) => s.id === song.id)
              );
        setQueue(newQueue);
        setQueueIndex(idx);
        await startSongPlayback(newQueue[idx] || song, idx);
      } else {
        const existingIdx = queueRef.current.findIndex((s) => s.id === song.id);
        if (existingIdx >= 0) {
          setQueueIndex(existingIdx);
          await startSongPlayback(queueRef.current[existingIdx], existingIdx);
        } else {
          const nextQueue = [song, ...queueRef.current];
          setQueue(nextQueue);
          setQueueIndex(0);
          await startSongPlayback(song, 0);
        }
      }
    },
    [startSongPlayback]
  );

  const playNext = useCallback(async () => {
    const q = queueRef.current;
    const idx = queueIndexRef.current;
    if (q.length === 0) return;

    if (repeatRef.current === 'one' && idx >= 0) {
      await startSongPlayback(q[idx], idx);
      return;
    }

    let nextIdx = idx + 1;
    if (shuffleRef.current && q.length > 1) {
      let rand = Math.floor(Math.random() * q.length);
      if (rand === idx) rand = (idx + 1) % q.length;
      nextIdx = rand;
    } else if (nextIdx >= q.length) {
      if (repeatRef.current === 'all') {
        nextIdx = 0;
      } else {
        engineRef.current?.pause();
        setIsPlaying(false);
        return;
      }
    }

    setQueueIndex(nextIdx);
    await startSongPlayback(q[nextIdx], nextIdx);
  }, [startSongPlayback]);

  const playPrevious = useCallback(async () => {
    const engine = engineRef.current;
    if (engine && engine.getElement().currentTime > 3) {
      engine.seek(0);
      setPositionMs(0);
      return;
    }
    const q = queueRef.current;
    const idx = queueIndexRef.current;
    if (q.length === 0) return;

    let prevIdx = idx - 1;
    if (prevIdx < 0) {
      prevIdx = repeatRef.current === 'all' ? q.length - 1 : 0;
    }
    setQueueIndex(prevIdx);
    await startSongPlayback(q[prevIdx], prevIdx);
  }, [startSongPlayback]);

  const togglePlayPause = useCallback(async () => {
    const engine = engineRef.current;
    if (!engine) return;
    const audio = engine.getElement();
    if (!audio.src && currentSong) {
      await startSongPlayback(currentSong, queueIndexRef.current);
      return;
    }
    if (audio.paused) {
      await engine.play().catch(() => {});
      setIsPlaying(true);
    } else {
      engine.pause();
      setIsPlaying(false);
    }
  }, [currentSong, startSongPlayback]);

  const seekToMs = useCallback((ms: number) => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.seek(ms / 1000);
    setPositionMs(ms);
  }, []);

  const setVolume = useCallback((vol: number) => {
    const clamped = Math.max(0, Math.min(1, vol));
    setVolumeState(clamped);
    engineRef.current?.setVolume(clamped);
    persistence.setVolume(clamped);
  }, []);

  const toggleShuffle = useCallback(() => {
    setShuffle((prev) => {
      const next = !prev;
      persistence.setShuffle(next);
      return next;
    });
  }, []);

  const cycleRepeatMode = useCallback(() => {
    setRepeatMode((prev) => {
      const next: RepeatMode = prev === 'off' ? 'all' : prev === 'all' ? 'one' : 'off';
      persistence.setRepeatMode(next);
      return next;
    });
  }, []);

  const setPreferredQuality = useCallback(
    async (q: PreferredQuality) => {
      setPreferredQualityState(q);
      persistence.setQuality(q);
      showToast(`Audio quality set to ${q.replace('_', ' ')}`, 'success');
      if (currentSong && isPlaying) {
        const curPos = engineRef.current?.getElement().currentTime ?? 0;
        await startSongPlayback(currentSong, queueIndexRef.current, true);
        if (curPos > 1) {
          engineRef.current?.seek(curPos);
        }
      }
    },
    [currentSong, isPlaying, showToast, startSongPlayback]
  );

  const updateEqSettings = useCallback((next: EqualizerSettings) => {
    setEqSettings(next);
    persistence.setEqSettings(next);
    engineRef.current?.applyEqualizer(next);
  }, []);

  // Sleep Timer countdown
  const setSleepTimerMinutes = useCallback(
    (minutes: number) => {
      const ms = Math.max(1, minutes) * 60_000;
      setSleepTimer({
        active: true,
        mode: 'duration',
        endTimeMs: Date.now() + ms,
        remainingMs: ms,
      });
      showToast(`Sleep timer set for ${minutes} min`, 'info');
    },
    [showToast]
  );

  const setSleepTimerEndOfTrack = useCallback(() => {
    setSleepTimer({
      active: true,
      mode: 'end_of_track',
      endTimeMs: null,
      remainingMs: 0,
    });
    showToast('Playback will pause after this track', 'info');
  }, [showToast]);

  const cancelSleepTimer = useCallback(() => {
    setSleepTimer({
      active: false,
      mode: 'duration',
      endTimeMs: null,
      remainingMs: 0,
    });
  }, []);

  useEffect(() => {
    if (!sleepTimer.active || sleepTimer.mode !== 'duration' || !sleepTimer.endTimeMs) return;
    const interval = setInterval(() => {
      const remaining = (sleepTimer.endTimeMs ?? 0) - Date.now();
      if (remaining <= 0) {
        engineRef.current?.pause();
        setIsPlaying(false);
        setSleepTimer({
          active: false,
          mode: 'duration',
          endTimeMs: null,
          remainingMs: 0,
        });
        showToast('Sleep timer ended — playback paused', 'info');
      } else {
        setSleepTimer((prev) => ({ ...prev, remainingMs: remaining }));
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [sleepTimer.active, sleepTimer.mode, sleepTimer.endTimeMs, showToast]);

  // Attach HTML5 Audio element listeners
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const audio = engine.getElement();

    const onTimeUpdate = () => {
      setPositionMs(Math.floor(audio.currentTime * 1000));
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setDurationMs(Math.floor(audio.duration * 1000));
      }
    };
    const onWaiting = () => setIsBuffering(true);
    const onCanPlay = () => setIsBuffering(false);
    const onPlaying = () => {
      setIsPlaying(true);
      setIsBuffering(false);
    };
    const onPause = () => setIsPlaying(false);
    const onEnded = () => {
      if (sleepTimerRef.current.active && sleepTimerRef.current.mode === 'end_of_track') {
        setIsPlaying(false);
        setSleepTimer({
          active: false,
          mode: 'duration',
          endTimeMs: null,
          remainingMs: 0,
        });
        showToast('Sleep timer paused after track ended', 'info');
        return;
      }
      void playNext();
    };
    const onError = () => {
      // Avoid racing with startSongPlayback's own retry logic
      if (isStartingPlaybackRef.current) return;
      const token = playbackTokenRef.current;
      const idx = queueIndexRef.current;
      const song = queueRef.current[idx];
      if (song && retryAttemptRef.current < 1) {
        retryAttemptRef.current += 1;
        // Refresh expired URL (e.g., Supabase signed URL / Audius failover)
        void (async () => {
          try {
            const refreshed = await compositeProvider.resolvePlayableUrl(
              song,
              qualityRef.current,
              true
            );
            if (token !== playbackTokenRef.current) return;
            if (refreshed.url) {
              await engine.loadAndPlay(refreshed.url, false);
              if (token !== playbackTokenRef.current) return;
              setIsPlaying(true);
              setIsBuffering(false);
              return;
            }
          } catch {
            // Handled below
          }
          if (token !== playbackTokenRef.current) return;
          setIsBuffering(false);
          setIsPlaying(false);
          setPlaybackError('Audio stream unavailable.');
        })();
      } else {
        setIsBuffering(false);
        setIsPlaying(false);
      }
    };

    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('waiting', onWaiting);
    audio.addEventListener('canplay', onCanPlay);
    audio.addEventListener('playing', onPlaying);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('ended', onEnded);
    audio.addEventListener('error', onError);

    return () => {
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('waiting', onWaiting);
      audio.removeEventListener('canplay', onCanPlay);
      audio.removeEventListener('playing', onPlaying);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('error', onError);
    };
  }, [playNext, showToast]);

  // Media Session API integration
  useEffect(() => {
    if (!('mediaSession' in navigator) || !currentSong) return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: currentSong.title,
      artist: currentSong.artist,
      album: currentSong.album || 'Beatzz',
      artwork: currentSong.artworkUrl
        ? [
            { src: currentSong.artworkUrl, sizes: '512x512', type: 'image/jpeg' },
            { src: currentSong.artworkUrl, sizes: '256x256', type: 'image/jpeg' },
          ]
        : [],
    });
    navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';

    navigator.mediaSession.setActionHandler('play', () => void togglePlayPause());
    navigator.mediaSession.setActionHandler('pause', () => void togglePlayPause());
    navigator.mediaSession.setActionHandler('previoustrack', () => void playPrevious());
    navigator.mediaSession.setActionHandler('nexttrack', () => void playNext());
    navigator.mediaSession.setActionHandler('seekto', (details) => {
      if (typeof details.seekTime === 'number') {
        seekToMs(details.seekTime * 1000);
      }
    });
    navigator.mediaSession.setActionHandler('seekbackward', () => {
      seekToMs(Math.max(0, positionMs - 10_000));
    });
    navigator.mediaSession.setActionHandler('seekforward', () => {
      seekToMs(positionMs + 10_000);
    });
    try {
      navigator.mediaSession.setActionHandler(
        'enterpictureinpicture' as MediaSessionAction,
        () => {
          if (autoPipRef.current && currentSongRef.current) {
            void openPip();
          }
        }
      );
    } catch {
      // enterpictureinpicture not supported in this browser
    }
  }, [currentSong, isPlaying, openPip, playNext, playPrevious, positionMs, seekToMs, togglePlayPause]);

  // Queue controls
  const addToQueue = useCallback(
    (song: Song, insertNext = false) => {
      setQueue((prev) => {
        if (prev.length === 0) {
          setQueueIndex(0);
          void startSongPlayback(song, 0);
          return [song];
        }
        const next = [...prev];
        if (insertNext && queueIndexRef.current >= 0) {
          next.splice(queueIndexRef.current + 1, 0, song);
        } else {
          next.push(song);
        }
        return next;
      });
      showToast(insertNext ? `Playing "${song.title}" next` : `Added "${song.title}" to queue`, 'info');
    },
    [showToast, startSongPlayback]
  );

  const jumpToQueueIndex = useCallback(
    async (index: number) => {
      const q = queueRef.current;
      if (index < 0 || index >= q.length) return;
      setQueueIndex(index);
      await startSongPlayback(q[index], index);
    },
    [startSongPlayback]
  );

  const removeFromQueue = useCallback((index: number) => {
    setQueue((prev) => {
      if (index < 0 || index >= prev.length) return prev;
      const next = prev.filter((_, i) => i !== index);
      setQueueIndex((curIdx) => {
        if (next.length === 0) return -1;
        if (index < curIdx) return curIdx - 1;
        if (index === curIdx) return Math.min(curIdx, next.length - 1);
        return curIdx;
      });
      return next;
    });
  }, []);

  const moveQueueItem = useCallback((fromIndex: number, toIndex: number) => {
    setQueue((prev) => {
      if (
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= prev.length ||
        toIndex >= prev.length ||
        fromIndex === toIndex
      ) {
        return prev;
      }
      const next = [...prev];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      setQueueIndex((curIdx) => {
        if (curIdx === fromIndex) return toIndex;
        if (fromIndex < curIdx && toIndex >= curIdx) return curIdx - 1;
        if (fromIndex > curIdx && toIndex <= curIdx) return curIdx + 1;
        return curIdx;
      });
      return next;
    });
  }, []);

  const clearQueue = useCallback(() => {
    engineRef.current?.pause();
    setIsPlaying(false);
    setQueue([]);
    setQueueIndex(-1);
    setPositionMs(0);
    setDurationMs(0);
  }, []);

  // Favorites
  const favoriteSet = useMemo(() => new Set(favorites.map((s) => s.id)), [favorites]);
  const isFavorite = useCallback((songId: string) => favoriteSet.has(songId), [favoriteSet]);

  const toggleFavorite = useCallback(
    async (song: Song) => {
      if (favoriteSet.has(song.id)) {
        await persistence.removeFavorite(song.id);
        setFavorites((prev) => prev.filter((s) => s.id !== song.id));
        showToast('Removed from Liked Songs', 'info');
        void runCloudMutation((uid) => cloudSyncRepository.toggleFavorite(uid, song, false));
      } else {
        await persistence.saveFavorite(song);
        setFavorites((prev) => [song, ...prev]);
        showToast('Added to Liked Songs', 'success');
        void runCloudMutation((uid) => cloudSyncRepository.toggleFavorite(uid, song, true));
      }
    },
    [favoriteSet, runCloudMutation, showToast]
  );

  // Playlists
  const createPlaylist = useCallback(
    async (
      name: string,
      description?: string,
      initialSongs: Song[] = [],
      importedFrom?: string,
      artworkUrl?: string
    ): Promise<PlaylistModel> => {
      const now = Date.now();
      const pl: PlaylistModel = {
        id: `pl_${now}_${Math.random().toString(36).slice(2, 6)}`,
        name: name.trim() || 'Untitled Playlist',
        description: description?.trim(),
        artworkUrl: artworkUrl || initialSongs.find((s) => s.artworkUrl)?.artworkUrl,
        songs: initialSongs,
        createdAt: now,
        updatedAt: now,
        importedFrom,
      };
      await persistence.savePlaylist(pl);
      setPlaylists((prev) => [pl, ...prev]);
      void runCloudMutation((uid) => cloudSyncRepository.upsertPlaylist(uid, pl));
      return pl;
    },
    [runCloudMutation]
  );

  const renamePlaylist = useCallback(
    async (id: string, name: string, description?: string) => {
      const target = playlistsRef.current.find((p) => p.id === id);
      if (!target) return;
      const updated: PlaylistModel = {
        ...target,
        name: name.trim() || target.name,
        description: description !== undefined ? description.trim() : target.description,
        updatedAt: Date.now(),
      };
      await persistence.savePlaylist(updated);
      setPlaylists((prev) => prev.map((pl) => (pl.id === id ? updated : pl)));
      void runCloudMutation((uid) => cloudSyncRepository.updatePlaylistMetadata(uid, updated));
    },
    [runCloudMutation]
  );

  const deletePlaylist = useCallback(
    async (id: string) => {
      await persistence.deletePlaylist(id);
      setPlaylists((prev) => prev.filter((pl) => pl.id !== id));
      showToast('Playlist deleted', 'info');
      void runCloudMutation((uid) => cloudSyncRepository.deletePlaylist(uid, id));
    },
    [runCloudMutation, showToast]
  );

  const addSongToPlaylist = useCallback(
    async (playlistId: string, song: Song) => {
      const target = playlistsRef.current.find((p) => p.id === playlistId);
      if (!target) return;
      if (target.songs.some((s) => s.id === song.id)) {
        showToast(`Already in "${target.name}"`, 'info');
        return;
      }
      const nextSongs = [...target.songs, song];
      const updated: PlaylistModel = {
        ...target,
        songs: nextSongs,
        artworkUrl: target.artworkUrl || song.artworkUrl,
        updatedAt: Date.now(),
      };
      await persistence.savePlaylist(updated);
      setPlaylists((prev) => prev.map((pl) => (pl.id === playlistId ? updated : pl)));
      showToast(`Added to "${target.name}"`, 'success');
      void runCloudMutation((uid) => cloudSyncRepository.addSongToPlaylist(uid, updated, song));
    },
    [runCloudMutation, showToast]
  );

  const removeSongFromPlaylist = useCallback(
    async (playlistId: string, songIndex: number) => {
      const target = playlistsRef.current.find((p) => p.id === playlistId);
      if (!target) return;
      const removedSong = target.songs[songIndex];
      const nextSongs = target.songs.filter((_, idx) => idx !== songIndex);
      const updated: PlaylistModel = {
        ...target,
        songs: nextSongs,
        artworkUrl: nextSongs[0]?.artworkUrl,
        updatedAt: Date.now(),
      };
      await persistence.savePlaylist(updated);
      setPlaylists((prev) => prev.map((pl) => (pl.id === playlistId ? updated : pl)));
      if (removedSong) {
        void runCloudMutation((uid) =>
          cloudSyncRepository.removeSongFromPlaylist(uid, updated, removedSong.id)
        );
      }
    },
    [runCloudMutation]
  );

  const reorderPlaylistSong = useCallback(
    async (playlistId: string, fromIndex: number, toIndex: number) => {
      setPlaylists((prev) =>
        prev.map((pl) => {
          if (pl.id !== playlistId) return pl;
          if (
            fromIndex < 0 ||
            toIndex < 0 ||
            fromIndex >= pl.songs.length ||
            toIndex >= pl.songs.length
          ) {
            return pl;
          }
          const nextSongs = [...pl.songs];
          const [moved] = nextSongs.splice(fromIndex, 1);
          nextSongs.splice(toIndex, 0, moved);
          const updated: PlaylistModel = {
            ...pl,
            songs: nextSongs,
            updatedAt: Date.now(),
          };
          void persistence.savePlaylist(updated);
          return updated;
        })
      );
    },
    []
  );

  // Local Music import
  const importLocalFiles = useCallback(
    async (files: FileList | File[]): Promise<number> => {
      const fileArr = Array.from(files).filter((f) =>
        /\.(mp3|m4a|flac|wav|ogg|aac|opus)$/i.test(f.name) || f.type.startsWith('audio/')
      );
      if (fileArr.length === 0) return 0;

      const added: Song[] = [];
      for (const file of fileArr) {
        const cleanName = file.name.replace(/\.[^/.]+$/, '').replace(/_/g, ' ');
        const parts = cleanName.split(' - ');
        const artist = parts.length >= 2 ? parts[0].trim() : 'Local File';
        const title = parts.length >= 2 ? parts.slice(1).join(' - ').trim() : cleanName.trim();

        const durationMs = await new Promise<number>((resolve) => {
          const tempAudio = new Audio();
          const objUrl = URL.createObjectURL(file);
          tempAudio.src = objUrl;
          tempAudio.onloadedmetadata = () => {
            const d = Number.isFinite(tempAudio.duration) ? tempAudio.duration * 1000 : 0;
            URL.revokeObjectURL(objUrl);
            resolve(Math.floor(d));
          };
          tempAudio.onerror = () => {
            URL.revokeObjectURL(objUrl);
            resolve(0);
          };
        });

        const song: Song = {
          id: `local_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          title,
          artist,
          album: 'Local Library',
          durationMs,
          source: 'LOCAL',
          isLocal: true,
          isLossless: /\.(flac|wav)$/i.test(file.name),
          mimeType: file.type || 'audio/mpeg',
        };
        await persistence.saveLocalSong(song, file);
        added.push(song);
      }
      setLocalSongs((prev) => [...added, ...prev]);
      showToast(`Imported ${added.length} local track${added.length > 1 ? 's' : ''}`, 'success');
      return added.length;
    },
    [showToast]
  );

  const removeLocalSong = useCallback(async (songId: string) => {
    await persistence.removeLocalSong(songId);
    setLocalSongs((prev) => prev.filter((s) => s.id !== songId));
  }, []);

  // Offline Save
  const offlineSet = useMemo(() => new Set(offlineSongs.map((s) => s.id)), [offlineSongs]);
  const isOfflineSaved = useCallback((songId: string) => offlineSet.has(songId), [offlineSet]);

  const toggleOfflineSave = useCallback(
    async (song: Song) => {
      if (offlineSet.has(song.id)) {
        await persistence.removeOfflineSong(song.id);
        setOfflineSongs((prev) => prev.filter((s) => s.id !== song.id));
        showToast('Removed offline download', 'info');
        return;
      }
      showToast(`Saving "${song.title}" for offline playback...`, 'info');
      try {
        const resolved = await compositeProvider.resolvePlayableUrl(song, preferredQuality);
        if (!resolved.url) throw new Error('Stream URL unavailable');
        const fetchUrl = /^https?:\/\//i.test(resolved.url)
          ? `/api/audio-proxy?url=${encodeURIComponent(resolved.url)}`
          : resolved.url;
        const res = await fetch(fetchUrl);
        if (!res.ok) throw new Error(`Download failed (${res.status})`);
        const blob = await res.blob();
        const savedSong: Song = { ...resolved.resolvedSong, isOfflineSaved: true };
        await persistence.saveOfflineSong(savedSong, blob);
        setOfflineSongs((prev) => [savedSong, ...prev.filter((s) => s.id !== savedSong.id)]);
        showToast(`Saved "${song.title}" offline`, 'success');
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'Unable to save track offline',
          'error'
        );
      }
    },
    [offlineSet, preferredQuality, showToast]
  );

  // Recent searches
  const addRecentSearch = useCallback(
    async (query: string, artworkUrl?: string, subtitle?: string) => {
      const clean = query.trim();
      if (!clean) return;
      const item: RecentSearchItem = {
        id: clean.toLowerCase(),
        query: clean,
        artworkUrl,
        subtitle,
        timestamp: Date.now(),
      };
      await persistence.addRecentSearch(item);
      setRecentSearches((prev) => [item, ...prev.filter((r) => r.id !== item.id)].slice(0, 20));
    },
    []
  );

  const removeRecentSearch = useCallback(async (id: string) => {
    await persistence.removeRecentSearch(id);
    setRecentSearches((prev) => prev.filter((r) => r.id !== id));
  }, []);

  const clearRecentSearches = useCallback(async () => {
    await persistence.clearRecentSearches();
    setRecentSearches([]);
  }, []);

  const updateInterests = useCallback((next: UserInterests) => {
    setInterests(next);
    persistence.setInterests(next);
  }, []);

  const resetRecommendationSignals = useCallback(async () => {
    await persistence.clearHistory();
    await persistence.clearRecentSearches();
    await persistence.clearCatalogCache();
    setHistory([]);
    setRecentSearches([]);
    showToast('Recommendation signals reset', 'success');
  }, [showToast]);

  const value: BeatzzContextValue = {
    theme,
    toggleTheme,
    setTheme,
    activeTab,
    setActiveTab,
    searchQuery,
    setSearchQuery,
    searchSourceFilter,
    setSearchSourceFilter,
    openSearchWithFilter,
    detailView,
    openDetail,
    closeDetail,
    nowPlayingOpen,
    setNowPlayingOpen,
    queueOpen,
    setQueueOpen,
    eqOpen,
    setEqOpen,
    sleepTimerOpen,
    setSleepTimerOpen,
    qualityPickerOpen,
    setQualityPickerOpen,
    pipWindow,
    pipSupported,
    autoPipEnabled,
    setAutoPipEnabled,
    openPip,
    closePip,
    togglePip,
    toasts,
    showToast,
    currentSong,
    queue,
    queueIndex,
    isPlaying,
    isBuffering,
    playbackError,
    positionMs,
    durationMs,
    volume,
    shuffle,
    repeatMode,
    preferredQuality,
    eqSettings,
    sleepTimer,
    lyrics,
    playSong,
    togglePlayPause,
    playNext,
    playPrevious,
    seekToMs,
    setVolume,
    toggleShuffle,
    cycleRepeatMode,
    setPreferredQuality,
    updateEqSettings,
    setSleepTimerMinutes,
    setSleepTimerEndOfTrack,
    cancelSleepTimer,
    addToQueue,
    jumpToQueueIndex,
    removeFromQueue,
    moveQueueItem,
    clearQueue,
    favorites,
    isFavorite,
    toggleFavorite,
    playlists,
    createPlaylist,
    renamePlaylist,
    deletePlaylist,
    addSongToPlaylist,
    removeSongFromPlaylist,
    reorderPlaylistSong,
    localSongs,
    importLocalFiles,
    removeLocalSong,
    offlineSongs,
    isOfflineSaved,
    toggleOfflineSave,
    history,
    recentSearches,
    addRecentSearch,
    removeRecentSearch,
    clearRecentSearches,
    interests,
    updateInterests,
    resetRecommendationSignals,
    loadLyrics,
    authUser,
    syncStatus,
    lastSyncedAt,
    syncError,
    signInWithGoogle,
    signOutGoogle,
    syncNow,
    reloadLibrary,
  };

  return <BeatzzContext.Provider value={value}>{children}</BeatzzContext.Provider>;
}

export function useBeatzz(): BeatzzContextValue {
  const ctx = useContext(BeatzzContext);
  if (!ctx) throw new Error('useBeatzz must be used within BeatzzProvider');
  return ctx;
}
