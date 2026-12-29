import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ChevronRight,
  Disc3,
  Download,
  Flame,
  Library,
  Loader2,
  Pause,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Search as SearchIcon,
  Sparkles,
  X,
} from 'lucide-react';
import type { Song } from '../types/music.ts';
import { compositeProvider } from '../providers/CompositeMusicProvider.ts';
import { useBeatzz } from '../store/BeatzzContext.tsx';
import {
  clearDiscoveryCacheAndCooldown,
  FEATURED_ARTIST_NAMES,
  fetchBlompLibrary,
  fetchTrendingNowStrictlySaavn,
  fetchYtMusicShelf,
  loadHomeDiscovery,
  MOOD_COLLECTIONS,
  YTMUSIC_HOME_SHELVES,
  type HomeDiscoveryBundle,
  type YtMusicShelfConfig,
} from '../repositories/discoveryRepository.ts';
import {
  generateRecommendations,
  type ForYouShelves,
} from '../repositories/recommendationEngine.ts';
import { Artwork } from '../components/Artwork.tsx';
import { SongRow } from '../components/SongRow.tsx';

type HomeFilterChip = 'All' | 'Music' | 'Offline' | 'For You';

interface HomePageProps {
  onOpenMenu: (song: Song, anchorRect?: DOMRect) => void;
}

function SongCard({
  song,
  queueContext,
  index,
}: {
  song: Song;
  queueContext: Song[];
  index: number;
}) {
  const { currentSong, isPlaying, playSong, togglePlayPause } = useBeatzz();
  const active = currentSong?.id === song.id;

  return (
    <button
      type="button"
      onClick={() => {
        if (active) void togglePlayPause();
        else void playSong(song, queueContext, index);
      }}
      className="group w-40 sm:w-44 shrink-0 text-left bg-[var(--surface)] border border-[var(--stroke)]/70 rounded-2xl p-3 hover:bg-[var(--surface-elevated)] transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
    >
      <div className="relative">
        <Artwork src={song.artworkUrl} alt={song.title} className="w-full aspect-square" rounded="xl" />
        <span
          className={`absolute right-2 bottom-2 w-10 h-10 rounded-full bg-[var(--accent)] text-[var(--on-accent)] flex items-center justify-center shadow-lg transition-all ${
            active ? 'opacity-100 scale-100' : 'opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0'
          }`}
        >
          {active && isPlaying ? (
            <Pause className="w-4 h-4 fill-current" />
          ) : (
            <Play className="w-4 h-4 fill-current ml-0.5" />
          )}
        </span>
      </div>
      <p className="mt-2.5 font-semibold text-sm text-[var(--text-primary)] truncate">
        {song.title}
      </p>
      <p className="text-xs text-[var(--text-secondary)] truncate mt-0.5">{song.artist}</p>
    </button>
  );
}

function ShelfSkeleton() {
  return (
    <div className="flex gap-3 overflow-hidden">
      {Array.from({ length: 6 }).map((_, i) => (
        <div
          key={i}
          className="w-40 sm:w-44 shrink-0 rounded-2xl bg-[var(--surface)] border border-[var(--stroke)]/60 p-3 animate-pulse"
        >
          <div className="w-full aspect-square rounded-xl bg-[var(--surface-elevated)]" />
          <div className="mt-3 h-3.5 w-3/4 rounded bg-[var(--surface-elevated)]" />
          <div className="mt-1.5 h-3 w-1/2 rounded bg-[var(--surface-elevated)]" />
        </div>
      ))}
    </div>
  );
}

export function HomePage({ onOpenMenu }: HomePageProps) {
  const {
    interests,
    favorites,
    playlists,
    history,
    recentSearches,
    addRecentSearch,
    searchQuery,
    setSearchQuery,
    openSearchWithFilter,
    setActiveTab,
    addToQueue,
    offlineSongs,
    localSongs,
    openDetail,
    playSong,
    showToast,
  } = useBeatzz();

  const [homeResults, setHomeResults] = useState<Song[]>([]);
  const [searchingHome, setSearchingHome] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [highlightedIdx, setHighlightedIdx] = useState(-1);
  const homeSearchTokenRef = useRef(0);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  useEffect(() => {
    setHighlightedIdx(-1);
    const clean = searchQuery.trim();
    if (!clean) {
      setHomeResults([]);
      setSearchingHome(false);
      return;
    }
    const token = ++homeSearchTokenRef.current;
    setSearchingHome(true);
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const res = await compositeProvider.search(clean, 'ALL', 0, 8);
          if (token !== homeSearchTokenRef.current) return;
          setHomeResults(res.songs.slice(0, 6));
        } finally {
          if (token === homeSearchTokenRef.current) {
            setSearchingHome(false);
          }
        }
      })();
    }, 280);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const querySuggestions = useMemo(() => {
    const clean = searchQuery.trim().toLowerCase();
    const seen = new Set<string>();
    const list: string[] = [];

    const addIfMatch = (candidate: string) => {
      const trimmed = candidate.trim();
      const key = trimmed.toLowerCase();
      if (!trimmed || seen.has(key)) return;
      if (!clean || key.includes(clean)) {
        seen.add(key);
        list.push(trimmed);
      }
    };

    for (const r of recentSearches) addIfMatch(r.query);
    for (const artist of FEATURED_ARTIST_NAMES) addIfMatch(artist);
    for (const song of homeResults) addIfMatch(song.title);

    return list.slice(0, 4);
  }, [searchQuery, recentSearches, homeResults]);

  const [filterChip, setFilterChip] = useState<HomeFilterChip>('All');
  const [bundle, setBundle] = useState<HomeDiscoveryBundle | null>(null);
  const [loadingDiscovery, setLoadingDiscovery] = useState(true);
  const [discoveryError, setDiscoveryError] = useState<string | null>(null);

  const [recs, setRecs] = useState<ForYouShelves | null>(null);
  const [loadingRecs, setLoadingRecs] = useState(true);
  const [recsError, setRecsError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [retryingBlomp, setRetryingBlomp] = useState(false);
  const [retryingYtShelves, setRetryingYtShelves] = useState<Record<string, boolean>>({});
  const pullStartYRef = useRef<number | null>(null);

  const fetchDiscovery = useCallback(async (forceRefreshBlomp = false) => {
    setLoadingDiscovery(true);
    setDiscoveryError(null);
    try {
      const data = await loadHomeDiscovery(forceRefreshBlomp);
      setBundle(data);
    } catch (err) {
      setDiscoveryError(err instanceof Error ? err.message : 'Unable to load discovery feed');
    } finally {
      setLoadingDiscovery(false);
    }
  }, []);

  const fetchRecs = useCallback(async () => {
    setLoadingRecs(true);
    setRecsError(null);
    try {
      const data = await generateRecommendations({
        interests,
        favorites,
        playlists,
        history,
        recentSearches,
      });
      setRecs(data);
    } catch (err) {
      setRecsError(err instanceof Error ? err.message : 'Unable to build recommendations');
    } finally {
      setLoadingRecs(false);
    }
  }, [interests, favorites, playlists, history, recentSearches]);

  useEffect(() => {
    void fetchDiscovery();
  }, [fetchDiscovery]);

  useEffect(() => {
    void fetchRecs();
  }, [fetchRecs]);

  const handleManualRefresh = async () => {
    setRefreshing(true);
    await clearDiscoveryCacheAndCooldown();
    await Promise.all([fetchDiscovery(true), fetchRecs()]);
    setRefreshing(false);
    showToast('Discovery feed refreshed', 'success');
  };

  const handleRetryTrending = async () => {
    await clearDiscoveryCacheAndCooldown();
    const trending = await fetchTrendingNowStrictlySaavn();
    setBundle((prev) => (prev ? { ...prev, trendingNow: trending } : prev));
  };

  const handleRetryBlomp = async () => {
    setRetryingBlomp(true);
    try {
      const blompLibrary = await fetchBlompLibrary(true);
      setBundle((prev) =>
        prev
          ? { ...prev, blompLibrary }
          : {
              trendingNow: { songs: [] },
              popularHindi: [],
              bollywoodRadio: [],
              trendingEnglish: [],
              blompLibrary,
              ytMusicShelves: [],
              newReleases: [],
              popularPlaylists: [],
              featuredArtists: [],
            }
      );
    } finally {
      setRetryingBlomp(false);
    }
  };

  const handleRetryYtShelf = async (config: YtMusicShelfConfig) => {
    setRetryingYtShelves((prev) => ({ ...prev, [config.id]: true }));
    try {
      const updated = await fetchYtMusicShelf(config, true);
      setBundle((prev) => {
        if (!prev) return prev;
        const exists = prev.ytMusicShelves.some((s) => s.id === config.id);
        const nextShelves = exists
          ? prev.ytMusicShelves.map((s) => (s.id === config.id ? updated : s))
          : [...prev.ytMusicShelves, updated];
        return { ...prev, ytMusicShelves: nextShelves };
      });
    } finally {
      setRetryingYtShelves((prev) => ({ ...prev, [config.id]: false }));
    }
  };

  const showMusic = filterChip === 'All' || filterChip === 'Music';
  const showForYou = filterChip === 'All' || filterChip === 'For You';
  const showOffline = filterChip === 'Offline';
  const offlineAndLocal = [...offlineSongs, ...localSongs];
  const totalDropdownItems = querySuggestions.length + homeResults.length;

  const renderHighlightedSuggestion = (text: string) => {
    const clean = searchQuery.trim();
    if (!clean) return <span>{text}</span>;
    const idx = text.toLowerCase().indexOf(clean.toLowerCase());
    if (idx < 0) return <span>{text}</span>;
    return (
      <span>
        {text.slice(0, idx)}
        <strong className="font-bold text-[var(--text-primary)]">
          {text.slice(idx, idx + clean.length)}
        </strong>
        <span className="text-[var(--text-secondary)]">{text.slice(idx + clean.length)}</span>
      </span>
    );
  };

  return (
    <div
      className="space-y-6 pb-8"
      onTouchStart={(e) => {
        if (window.scrollY <= 0 && e.touches.length === 1) {
          pullStartYRef.current = e.touches[0].clientY;
        } else {
          pullStartYRef.current = null;
        }
      }}
      onTouchEnd={(e) => {
        if (pullStartYRef.current === null || refreshing) return;
        const endY = e.changedTouches[0]?.clientY ?? 0;
        const delta = endY - pullStartYRef.current;
        pullStartYRef.current = null;
        if (window.scrollY <= 0 && delta > 76) {
          void handleManualRefresh();
        }
      }}
    >
      {/* Sticky Top Bar: Filter Chips (left) + Pill Search Bar Popover & Refresh (right) */}
      <div className="sticky top-0 z-30 -mx-4 sm:-mx-6 lg:-mx-8 px-4 sm:px-6 lg:px-8 py-3 -mt-4 md:-mt-6 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        {/* Separate backdrop layer so child search popover can blur page content behind it */}
        <div
          aria-hidden="true"
          className="absolute inset-0 -z-10 border-b border-[var(--stroke)]/40 pointer-events-none"
          style={{
            backgroundColor: 'color-mix(in srgb, var(--bg) 82%, transparent)',
            backdropFilter: 'blur(20px)',
            WebkitBackdropFilter: 'blur(20px)',
          }}
        />
        <div className="flex items-center gap-2 overflow-x-auto pb-1 md:pb-0" role="tablist" aria-label="Home sections">
          {(['All', 'Music', 'Offline', 'For You'] as HomeFilterChip[]).map((chip) => {
            const active = filterChip === chip;
            return (
              <button
                key={chip}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setDropdownOpen(false);
                  setFilterChip(chip);
                }}
                className={`min-h-[40px] px-4 rounded-full text-sm font-semibold whitespace-nowrap transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                  active
                    ? 'bg-[var(--accent)] text-[var(--on-accent)]'
                    : 'bg-[var(--surface-elevated)] text-[var(--text-primary)]/90 hover:bg-[var(--surface-high)]'
                }`}
              >
                {chip}
              </button>
            );
          })}
        </div>

        <div ref={searchBoxRef} className="relative flex items-center gap-2 w-full md:w-auto">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (highlightedIdx >= 0 && highlightedIdx < querySuggestions.length) {
                const chosen = querySuggestions[highlightedIdx];
                setSearchQuery(chosen);
                void addRecentSearch(chosen);
                setDropdownOpen(false);
                setActiveTab('search');
                return;
              }
              if (
                highlightedIdx >= querySuggestions.length &&
                highlightedIdx < totalDropdownItems
              ) {
                const chosenSong = homeResults[highlightedIdx - querySuggestions.length];
                if (chosenSong) {
                  void playSong(chosenSong, homeResults, highlightedIdx - querySuggestions.length);
                  void addRecentSearch(chosenSong.title, chosenSong.artworkUrl, chosenSong.artist);
                  setDropdownOpen(false);
                  return;
                }
              }
              if (searchQuery.trim()) {
                setDropdownOpen(false);
                setActiveTab('search');
              }
            }}
            className="relative flex-1 md:w-72 lg:w-80"
          >
            <SearchIcon className="w-4 h-4 text-[var(--text-muted)] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onFocus={() => setDropdownOpen(true)}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setDropdownOpen(true);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setDropdownOpen(false);
                } else if (e.key === 'ArrowDown' && totalDropdownItems > 0) {
                  e.preventDefault();
                  setDropdownOpen(true);
                  setHighlightedIdx((prev) => (prev + 1) % totalDropdownItems);
                } else if (e.key === 'ArrowUp' && totalDropdownItems > 0) {
                  e.preventDefault();
                  setDropdownOpen(true);
                  setHighlightedIdx((prev) => (prev <= 0 ? totalDropdownItems - 1 : prev - 1));
                }
              }}
              placeholder="Search songs, artists..."
              aria-label="Search music"
              aria-expanded={dropdownOpen}
              className={`w-full min-h-[42px] pl-10 pr-10 rounded-full bg-[var(--surface-elevated)] border text-[var(--text-primary)] placeholder:text-[var(--text-muted)] text-sm focus:outline-none transition-colors ${
                dropdownOpen
                  ? 'border-white/70 ring-2 ring-white/15'
                  : 'border-[var(--stroke)]/60 focus:border-[var(--accent)]'
              }`}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setHomeResults([]);
                }}
                aria-label="Clear search query"
                className="min-w-[38px] min-h-[38px] flex items-center justify-center absolute right-1 top-1/2 -translate-y-1/2 rounded-full text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </form>

          <button
            type="button"
            onClick={() => void handleManualRefresh()}
            disabled={refreshing}
            aria-label="Refresh discovery feed"
            title="Refresh discovery feed"
            className="min-w-[42px] min-h-[42px] flex items-center justify-center rounded-full bg-[var(--surface-elevated)] border border-[var(--stroke)]/60 text-[var(--text-primary)] hover:bg-[var(--surface-high)] shrink-0 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] disabled:opacity-60"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin text-[var(--accent)]' : ''}`} />
          </button>

          {/* Floating Search Popover (does NOT cover the whole Home screen) */}
          {dropdownOpen && (querySuggestions.length > 0 || homeResults.length > 0 || searchingHome || searchQuery.trim()) && (
            <div
              role="listbox"
              aria-label="Search suggestions and results"
              className="absolute right-0 top-full mt-2 w-full sm:w-[440px] max-h-[70vh] overflow-y-auto z-40 rounded-2xl border border-white/15 shadow-[0_20px_50px_rgba(0,0,0,0.55)]"
              style={{
                backgroundColor: 'color-mix(in srgb, var(--surface-elevated) 68%, transparent)',
                backdropFilter: 'blur(28px) saturate(160%)',
                WebkitBackdropFilter: 'blur(28px) saturate(160%)',
              }}
            >
              {/* Keyboard Hint Header */}
              <div className="flex items-center justify-between px-4 py-2.5 border-b border-[var(--stroke)]/60 text-[11px] text-[var(--text-muted)]">
                <span className="flex items-center gap-1.5">
                  <kbd className="px-1.5 py-0.5 rounded bg-[var(--surface)] border border-[var(--stroke)] text-[10px]">
                    ↑
                  </kbd>
                  <kbd className="px-1.5 py-0.5 rounded bg-[var(--surface)] border border-[var(--stroke)] text-[10px]">
                    ↓
                  </kbd>
                  <span>Navigate</span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    if (searchQuery.trim()) {
                      setDropdownOpen(false);
                      setActiveTab('search');
                    }
                  }}
                  className="flex items-center gap-1.5 hover:text-[var(--text-primary)]"
                >
                  <kbd className="px-1.5 py-0.5 rounded bg-[var(--surface)] border border-[var(--stroke)] text-[10px]">
                    Enter
                  </kbd>
                  <span>Search</span>
                </button>
              </div>

              {/* Query Suggestions */}
              {querySuggestions.length > 0 && (
                <div className="py-1">
                  {querySuggestions.map((suggestion, idx) => {
                    const active = highlightedIdx === idx;
                    return (
                      <button
                        key={suggestion}
                        type="button"
                        onClick={() => {
                          setSearchQuery(suggestion);
                          void addRecentSearch(suggestion);
                          setDropdownOpen(true);
                        }}
                        className={`w-full min-h-[44px] px-4 py-2 flex items-center gap-3 text-left text-sm transition-colors ${
                          active ? 'bg-white/10' : 'hover:bg-white/5'
                        }`}
                      >
                        <SearchIcon className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                        {renderHighlightedSuggestion(suggestion)}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Loading Indicator */}
              {searchingHome && (
                <div className="px-4 py-3 flex items-center gap-2 text-xs text-[var(--text-secondary)] border-t border-[var(--stroke)]/40">
                  <Loader2 className="w-4 h-4 animate-spin text-[var(--accent)]" />
                  <span>Searching tracks...</span>
                </div>
              )}

              {/* Song Results */}
              {homeResults.length > 0 && (
                <div className="py-1 border-t border-[var(--stroke)]/50">
                  {homeResults.map((song, sIdx) => {
                    const globalIdx = querySuggestions.length + sIdx;
                    const active = highlightedIdx === globalIdx;
                    return (
                      <div
                        key={song.id}
                        className={`flex items-center gap-3 px-3 py-1.5 transition-colors ${
                          active ? 'bg-white/10' : 'hover:bg-white/5'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            void playSong(song, homeResults, sIdx);
                            void addRecentSearch(song.title, song.artworkUrl, song.artist);
                            setDropdownOpen(false);
                          }}
                          className="flex-1 min-w-0 flex items-center gap-3 text-left min-h-[44px]"
                        >
                          <Artwork
                            src={song.artworkUrl}
                            alt={song.title}
                            className="w-10 h-10"
                            rounded="md"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium text-[var(--text-primary)] truncate">
                              {song.title}
                            </p>
                            <p className="text-xs text-[var(--text-secondary)] truncate">
                              Song • {song.artist}
                            </p>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => addToQueue(song)}
                          aria-label={`Add ${song.title} to queue`}
                          title="Add to queue"
                          className="w-8 h-8 rounded-full border border-[var(--stroke)] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-white/60 shrink-0"
                        >
                          <Plus className="w-4 h-4" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}

              {!searchingHome && searchQuery.trim() && homeResults.length === 0 && (
                <div className="px-4 py-4 text-xs text-[var(--text-muted)] text-center border-t border-[var(--stroke)]/40">
                  No direct song matches — press Enter to search all sources.
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Offline Tab View */}
      {showOffline && (
        <section aria-labelledby="heading-home-offline" className="space-y-3">
          <div className="flex items-center justify-between">
            <h2
              id="heading-home-offline"
              className="font-display text-xl font-bold text-[var(--text-primary)] flex items-center gap-2"
            >
              <Download className="w-5 h-5 text-[var(--emerald)]" />
              Offline &amp; Local Music ({offlineAndLocal.length})
            </h2>
            {offlineAndLocal.length > 0 && (
              <button
                type="button"
                onClick={() => void playSong(offlineAndLocal[0], offlineAndLocal, 0)}
                className="min-h-[40px] px-4 rounded-full bg-[var(--accent)] text-[var(--on-accent)] text-xs font-bold flex items-center gap-1.5"
              >
                <Play className="w-3.5 h-3.5 fill-current" /> Play All
              </button>
            )}
          </div>
          {offlineAndLocal.length === 0 ? (
            <div className="rounded-2xl bg-[var(--surface)] border border-[var(--stroke)] p-8 text-center space-y-3">
              <p className="font-semibold text-[var(--text-primary)]">
                No offline or local tracks yet
              </p>
              <p className="text-sm text-[var(--text-secondary)]">
                Download songs for offline listening or import local audio files in your Library.
              </p>
              <button
                type="button"
                onClick={() => setActiveTab('library')}
                className="min-h-[44px] px-5 rounded-xl bg-[var(--accent)] text-[var(--on-accent)] text-sm font-semibold"
              >
                Go to Library
              </button>
            </div>
          ) : (
            <div className="bg-[var(--surface)] border border-[var(--stroke)]/70 rounded-2xl p-2 space-y-1">
              {offlineAndLocal.map((song, idx) => (
                <SongRow
                  key={song.id}
                  song={song}
                  index={idx}
                  queueContext={offlineAndLocal}
                  onOpenMenu={onOpenMenu}
                />
              ))}
            </div>
          )}
        </section>
      )}

      {/* 1. FEATURED ARTISTS + SEE ALL ARTISTS */}
      {showMusic && (
        <section aria-labelledby="heading-artists" className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 id="heading-artists" className="font-display text-xl font-bold text-[var(--text-primary)]">
              Featured Artists
            </h2>
            <button
              type="button"
              onClick={() => openDetail({ type: 'all_artists' })}
              className="min-h-[44px] px-3 rounded-xl text-sm font-semibold text-[var(--accent)] hover:bg-[var(--accent-container)]/40 flex items-center gap-1"
            >
              See All ({FEATURED_ARTIST_NAMES.length}) <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {loadingDiscovery ? (
            <ShelfSkeleton />
          ) : (
            <div className="flex gap-4 overflow-x-auto pb-2">
              {(bundle?.featuredArtists ?? []).map((artist) => (
                <button
                  key={artist.id}
                  type="button"
                  onClick={() => openDetail({ type: 'artist', id: artist.id, summary: artist })}
                  className="group w-28 sm:w-32 shrink-0 flex flex-col items-center text-center p-1.5 rounded-2xl transition-transform hover:scale-[1.03] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                >
                  <Artwork
                    src={artist.imageUrl}
                    alt={artist.name}
                    className="w-24 h-24 sm:w-28 sm:h-28 shadow-md group-hover:shadow-lg transition-shadow"
                    rounded="full"
                    isArtist
                  />
                  <span className="mt-2.5 text-sm font-semibold text-[var(--text-primary)] truncate w-full">
                    {artist.name}
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {/* 2. TRENDING NOW — STRICTLY JIOSAAVN ONLY */}
      {showMusic && (
        <section aria-labelledby="heading-trending-now" className="space-y-3">
          <div className="flex items-center justify-between">
            <h2
              id="heading-trending-now"
              className="font-display text-xl font-bold text-[var(--text-primary)] flex items-center gap-2"
            >
              <Flame className="w-5 h-5 text-[var(--accent)]" />
              Trending Now
            </h2>
          </div>

          {loadingDiscovery ? (
            <ShelfSkeleton />
          ) : bundle?.trendingNow.songs && bundle.trendingNow.songs.length > 0 ? (
            <div className="flex gap-3 overflow-x-auto pb-2">
              {bundle.trendingNow.songs
                .filter((s) => s.source === 'ONLINE_JIOSAAVN')
                .map((song, idx, arr) => (
                  <SongCard key={song.id} song={song} queueContext={arr} index={idx} />
                ))}
            </div>
          ) : (
            <div className="rounded-2xl bg-[var(--surface)] border border-[var(--stroke)] p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <AlertCircle className="w-5 h-5 text-[var(--amber)] shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold text-sm text-[var(--text-primary)]">
                    {bundle?.trendingNow.rateLimited
                      ? 'Trending Now is temporarily rate-limited'
                      : 'Trending Now unavailable'}
                  </p>
                  <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                    {bundle?.trendingNow.error ||
                      discoveryError ||
                      'Could not load JioSaavn Trending charts right now.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleRetryTrending()}
                className="min-h-[44px] px-4 rounded-xl bg-[var(--accent)] text-[var(--on-accent)] text-sm font-semibold shrink-0"
              >
                Retry
              </button>
            </div>
          )}
        </section>
      )}

      {/* 2. YOUR VIBE + PICKED FOR YOUR VIBE + FOR YOU */}
      {showForYou && (
        <section aria-labelledby="heading-for-you" className="space-y-6">
          {/* Your Vibe */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2
                id="heading-for-you"
                className="font-display text-xl font-bold text-[var(--text-primary)] flex items-center gap-2"
              >
                <Sparkles className="w-5 h-5 text-[var(--accent)]" />
                {recs?.yourVibeTitle || 'Your Vibe'}
              </h2>
            </div>

            {loadingRecs ? (
              <ShelfSkeleton />
            ) : recsError ? (
              <div className="rounded-2xl bg-[var(--surface)] border border-[var(--stroke)] p-5 flex items-center justify-between gap-4">
                <p className="text-sm text-[var(--text-secondary)]">{recsError}</p>
                <button
                  type="button"
                  onClick={() => void fetchRecs()}
                  className="min-h-[44px] px-4 rounded-xl bg-[var(--accent)] text-[var(--on-accent)] text-sm font-semibold"
                >
                  Retry
                </button>
              </div>
            ) : recs?.yourVibeSongs.length ? (
              <div className="flex gap-3 overflow-x-auto pb-2">
                {recs.yourVibeSongs.map((song, idx) => (
                  <SongCard
                    key={song.id}
                    song={song}
                    queueContext={recs.yourVibeSongs}
                    index={idx}
                  />
                ))}
              </div>
            ) : (
              <div className="rounded-2xl bg-[var(--surface)] border border-[var(--stroke)] p-5 flex items-center justify-between">
                <p className="text-sm text-[var(--text-secondary)]">
                  No personalized tracks loaded yet.
                </p>
                <button
                  type="button"
                  onClick={() => void fetchRecs()}
                  className="min-h-[44px] px-4 rounded-xl bg-[var(--accent)] text-[var(--on-accent)] text-sm font-semibold"
                >
                  Retry
                </button>
              </div>
            )}
          </div>

          {/* Picked for your vibe (compact 2-column grid) */}
          {recs?.pickedForVibeSongs && recs.pickedForVibeSongs.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-lg font-bold text-[var(--text-primary)]">
                  Picked for your vibe
                </h3>
                <button
                  type="button"
                  onClick={() => void playSong(recs.pickedForVibeSongs[0], recs.pickedForVibeSongs, 0)}
                  className="min-h-[40px] px-3 rounded-lg text-xs font-semibold text-[var(--accent)] hover:bg-[var(--accent-container)]/50"
                >
                  Play All
                </button>
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-1 bg-[var(--surface)] border border-[var(--stroke)]/70 rounded-2xl p-2">
                {recs.pickedForVibeSongs.slice(0, 8).map((song, idx) => (
                  <SongRow
                    key={song.id}
                    song={song}
                    index={idx}
                    queueContext={recs.pickedForVibeSongs}
                    onOpenMenu={onOpenMenu}
                  />
                ))}
              </div>
            </div>
          )}

          {/* For You shelf */}
          {recs?.forYouSongs && recs.forYouSongs.length > 0 && (
            <div className="space-y-3">
              <h3 className="font-display text-lg font-bold text-[var(--text-primary)]">
                For You
              </h3>
              <div className="flex gap-3 overflow-x-auto pb-2">
                {recs.forYouSongs.map((song, idx) => (
                  <SongCard key={song.id} song={song} queueContext={recs.forYouSongs} index={idx} />
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* 3. POPULAR HINDI & TRENDING ENGLISH */}
      {showMusic && (
        <>
          {bundle?.popularHindi && bundle.popularHindi.length > 0 && (
            <section aria-labelledby="heading-hindi" className="space-y-3">
              <h2 id="heading-hindi" className="font-display text-xl font-bold text-[var(--text-primary)]">
                Popular Hindi Songs
              </h2>
              <div className="flex gap-3 overflow-x-auto pb-2">
                {bundle.popularHindi.map((song, idx) => (
                  <SongCard key={song.id} song={song} queueContext={bundle.popularHindi} index={idx} />
                ))}
              </div>
            </section>
          )}

          {bundle?.bollywoodRadio && bundle.bollywoodRadio.length > 0 && (
            <section aria-labelledby="heading-bollywood-radio" className="space-y-3">
              <h2
                id="heading-bollywood-radio"
                className="font-display text-xl font-bold text-[var(--text-primary)] flex items-center gap-2"
              >
                <Radio className="w-5 h-5 text-[var(--emerald)]" />
                Bollywood &amp; Hindi Live Radio
              </h2>
              <div className="flex gap-3 overflow-x-auto pb-2">
                {bundle.bollywoodRadio.map((station, idx) => (
                  <SongCard
                    key={station.id}
                    song={station}
                    queueContext={bundle.bollywoodRadio}
                    index={idx}
                  />
                ))}
              </div>
            </section>
          )}

          {bundle?.trendingEnglish && bundle.trendingEnglish.length > 0 && (
            <section aria-labelledby="heading-english" className="space-y-3">
              <h2 id="heading-english" className="font-display text-xl font-bold text-[var(--text-primary)]">
                Trending English Songs
              </h2>
              <div className="flex gap-3 overflow-x-auto pb-2">
                {bundle.trendingEnglish.map((song, idx) => (
                  <SongCard
                    key={song.id}
                    song={song}
                    queueContext={bundle.trendingEnglish}
                    index={idx}
                  />
                ))}
              </div>
            </section>
          )}

          {/* Beatzz Library */}
          <section aria-labelledby="heading-beatzz-library" className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <h2
                  id="heading-beatzz-library"
                  className="font-display text-xl font-bold text-[var(--text-primary)] flex items-center gap-2 truncate"
                >
                  <Library className="w-5 h-5 text-[var(--accent)] shrink-0" />
                  Beatzz Library
                </h2>
                {bundle?.blompLibrary?.songs && bundle.blompLibrary.songs.length > 0 && (
                  <span className="text-xs font-medium text-[var(--text-muted)] shrink-0">
                    {bundle.blompLibrary.songs.length} tracks
                  </span>
                )}
              </div>

              {bundle?.blompLibrary?.songs && bundle.blompLibrary.songs.length > 0 && (
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      void playSong(
                        bundle.blompLibrary.songs[0],
                        bundle.blompLibrary.songs,
                        0
                      )
                    }
                    className="min-h-[40px] px-3 rounded-lg text-xs font-semibold text-[var(--accent)] hover:bg-[var(--accent-container)]/50"
                  >
                    Play All
                  </button>
                  <button
                    type="button"
                    onClick={() => openDetail({ type: 'blomp_library' })}
                    className="min-h-[44px] px-3 rounded-xl text-sm font-semibold text-[var(--accent)] hover:bg-[var(--accent-container)]/40 flex items-center gap-1"
                  >
                    See All ({bundle.blompLibrary.songs.length}) <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>

            {loadingDiscovery || retryingBlomp ? (
              <ShelfSkeleton />
            ) : bundle?.blompLibrary?.songs && bundle.blompLibrary.songs.length > 0 ? (
              <div className="flex gap-3 overflow-x-auto pb-2">
                {bundle.blompLibrary.songs.slice(0, 30).map((song, idx) => (
                  <SongCard
                    key={song.id}
                    song={song}
                    queueContext={bundle.blompLibrary.songs}
                    index={idx}
                  />
                ))}
              </div>
            ) : (
              <div className="rounded-2xl bg-[var(--surface)] border border-[var(--stroke)] p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                  <AlertCircle className="w-5 h-5 text-[var(--amber)] shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold text-sm text-[var(--text-primary)]">
                      {bundle?.blompLibrary?.error
                        ? 'Beatzz Library unavailable'
                        : 'No Beatzz Library tracks loaded yet'}
                    </p>
                    <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                      {bundle?.blompLibrary?.error ||
                        'Could not load tracks from your catalog right now.'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleRetryBlomp()}
                  className="min-h-[44px] px-4 rounded-xl bg-[var(--accent)] text-[var(--on-accent)] text-sm font-semibold shrink-0"
                >
                  Retry
                </button>
              </div>
            )}
          </section>

          {/* 4 YouTube Music Home Sections */}
          {YTMUSIC_HOME_SHELVES.map((config) => {
            const shelf = bundle?.ytMusicShelves?.find((s) => s.id === config.id);
            const isShelfLoading = loadingDiscovery || Boolean(retryingYtShelves[config.id]);
            const songs = shelf?.songs ?? [];
            return (
              <section
                key={config.id}
                aria-labelledby={`heading-${config.id}`}
                className="space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <h2
                      id={`heading-${config.id}`}
                      className="font-display text-xl font-bold text-[var(--text-primary)] truncate"
                    >
                      {config.title}
                    </h2>
                    <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold tracking-wider uppercase bg-[var(--accent-container)] text-[var(--accent-soft)] shrink-0">
                      {config.queueLabel}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => openSearchWithFilter(config.query, 'YTMUSIC')}
                    className="min-h-[44px] px-3 rounded-xl text-sm font-semibold text-[var(--accent)] hover:bg-[var(--accent-container)]/40 flex items-center gap-1 shrink-0"
                  >
                    See All <ChevronRight className="w-4 h-4" />
                  </button>
                </div>

                {isShelfLoading ? (
                  <ShelfSkeleton />
                ) : songs.length > 0 ? (
                  <div className="flex gap-3 overflow-x-auto pb-2">
                    {songs.map((song, idx) => (
                      <SongCard key={song.id} song={song} queueContext={songs} index={idx} />
                    ))}
                  </div>
                ) : (
                  <div className="rounded-2xl bg-[var(--surface)] border border-[var(--stroke)] p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                    <div className="flex items-start gap-3">
                      <AlertCircle className="w-5 h-5 text-[var(--amber)] shrink-0 mt-0.5" />
                      <div>
                        <p className="font-semibold text-sm text-[var(--text-primary)]">
                          {shelf?.rateLimited
                            ? `${config.title} is temporarily rate-limited`
                            : `${config.title} unavailable`}
                        </p>
                        <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                          {shelf?.error || 'Could not load tracks from YouTube Music right now.'}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleRetryYtShelf(config)}
                      className="min-h-[44px] px-4 rounded-xl bg-[var(--accent)] text-[var(--on-accent)] text-sm font-semibold shrink-0"
                    >
                      Retry
                    </button>
                  </div>
                )}
              </section>
            );
          })}

          {/* New Releases Albums */}
          {bundle?.newReleases && bundle.newReleases.length > 0 && (
            <section aria-labelledby="heading-releases" className="space-y-3">
              <h2 id="heading-releases" className="font-display text-xl font-bold text-[var(--text-primary)]">
                New Releases
              </h2>
              <div className="flex gap-3 overflow-x-auto pb-2">
                {bundle.newReleases.map((album) => (
                  <button
                    key={album.id}
                    type="button"
                    onClick={() => openDetail({ type: 'album', id: album.id, summary: album })}
                    className="w-40 sm:w-44 shrink-0 text-left bg-[var(--surface)] border border-[var(--stroke)]/70 rounded-2xl p-3 hover:bg-[var(--surface-elevated)] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                  >
                    <Artwork src={album.artworkUrl} alt={album.title} className="w-full aspect-square" rounded="xl" />
                    <p className="mt-2.5 font-semibold text-sm text-[var(--text-primary)] truncate">
                      {album.title}
                    </p>
                    <p className="text-xs text-[var(--text-secondary)] truncate mt-0.5">
                      {album.artist}
                    </p>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Popular Playlists */}
          {bundle?.popularPlaylists && bundle.popularPlaylists.length > 0 && (
            <section aria-labelledby="heading-playlists" className="space-y-3">
              <h2 id="heading-playlists" className="font-display text-xl font-bold text-[var(--text-primary)]">
                Popular Playlists
              </h2>
              <div className="flex gap-3 overflow-x-auto pb-2">
                {bundle.popularPlaylists.map((pl) => (
                  <button
                    key={pl.id}
                    type="button"
                    onClick={() => openDetail({ type: 'playlist', id: pl.id, summary: pl })}
                    className="w-40 sm:w-44 shrink-0 text-left bg-[var(--surface)] border border-[var(--stroke)]/70 rounded-2xl p-3 hover:bg-[var(--surface-elevated)] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                  >
                    <Artwork src={pl.artworkUrl} alt={pl.title} className="w-full aspect-square" rounded="xl" />
                    <p className="mt-2.5 font-semibold text-sm text-[var(--text-primary)] truncate">
                      {pl.title}
                    </p>
                    <p className="text-xs text-[var(--text-secondary)] truncate mt-0.5">
                      {pl.subtitle || 'Playlist'}
                    </p>
                  </button>
                ))}
              </div>
            </section>
          )}
        </>
      )}

      {/* 4. MOOD / BROWSE COLLECTIONS */}
      {showMusic && (
        <section aria-labelledby="heading-moods" className="space-y-3">
          <h2 id="heading-moods" className="font-display text-xl font-bold text-[var(--text-primary)]">
            Moods & Collections
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {MOOD_COLLECTIONS.map((col) => (
              <button
                key={col.id}
                type="button"
                onClick={() =>
                  openDetail({
                    type: 'collection',
                    title: col.title,
                    subtitle: col.subtitle,
                    query: col.query,
                    imageUrl: col.imageUrl,
                    gradient: col.gradient,
                  })
                }
                className="group relative overflow-hidden min-h-[108px] p-4 rounded-2xl bg-[var(--surface)] border border-white/10 text-left flex items-center justify-between gap-3 transition-transform hover:scale-[1.01] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                <img
                  src={col.imageUrl}
                  alt={col.title}
                  loading="lazy"
                  className="absolute inset-0 w-full h-full object-cover object-center transition-transform duration-500 group-hover:scale-105"
                />
                <div
                  aria-hidden="true"
                  className="absolute inset-0 bg-gradient-to-r from-black/80 via-black/50 to-black/25"
                />
                <div className="relative z-10 pr-2">
                  <h3 className="font-display font-bold text-base text-white drop-shadow-sm">
                    {col.title}
                  </h3>
                  <p className="text-xs text-white/85 mt-1 drop-shadow-sm">{col.subtitle}</p>
                </div>
                <Disc3 className="relative z-10 w-8 h-8 text-white/75 shrink-0 drop-shadow-sm" />
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
