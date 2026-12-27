import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ChevronRight,
  Disc3,
  Flame,
  Pause,
  Play,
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
  fetchTrendingNowStrictlySaavn,
  loadHomeDiscovery,
  MOOD_COLLECTIONS,
  type HomeDiscoveryBundle,
} from '../repositories/discoveryRepository.ts';
import {
  generateRecommendations,
  type ForYouShelves,
} from '../repositories/recommendationEngine.ts';
import { Artwork } from '../components/Artwork.tsx';
import { SongRow } from '../components/SongRow.tsx';

type HomeFilterChip = 'All' | 'For You' | 'Trending' | 'Moods' | 'Artists';

interface HomePageProps {
  onOpenMenu: (song: Song) => void;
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
    setActiveTab,
    openDetail,
    playSong,
    showToast,
  } = useBeatzz();

  const [homeResults, setHomeResults] = useState<Song[]>([]);
  const [searchingHome, setSearchingHome] = useState(false);
  const homeSearchTokenRef = useRef(0);

  useEffect(() => {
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
          const res = await compositeProvider.search(clean, 'ALL', 0, 12);
          if (token !== homeSearchTokenRef.current) return;
          setHomeResults(res.songs);
          if (res.songs.length > 0) {
            void addRecentSearch(clean, res.songs[0].artworkUrl, res.songs[0].artist);
          }
        } finally {
          if (token === homeSearchTokenRef.current) {
            setSearchingHome(false);
          }
        }
      })();
    }, 350);
    return () => clearTimeout(timer);
  }, [searchQuery, addRecentSearch]);

  const [filterChip, setFilterChip] = useState<HomeFilterChip>('All');
  const [bundle, setBundle] = useState<HomeDiscoveryBundle | null>(null);
  const [loadingDiscovery, setLoadingDiscovery] = useState(true);
  const [discoveryError, setDiscoveryError] = useState<string | null>(null);

  const [recs, setRecs] = useState<ForYouShelves | null>(null);
  const [loadingRecs, setLoadingRecs] = useState(true);
  const [recsError, setRecsError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const fetchDiscovery = useCallback(async () => {
    setLoadingDiscovery(true);
    setDiscoveryError(null);
    try {
      const data = await loadHomeDiscovery();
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
    await Promise.all([fetchDiscovery(), fetchRecs()]);
    setRefreshing(false);
    showToast('Discovery feed refreshed', 'success');
  };

  const handleRetryTrending = async () => {
    await clearDiscoveryCacheAndCooldown();
    const trending = await fetchTrendingNowStrictlySaavn();
    setBundle((prev) => (prev ? { ...prev, trendingNow: trending } : prev));
  };

  const showSection = (section: HomeFilterChip) =>
    filterChip === 'All' || filterChip === section;

  return (
    <div className="space-y-8 pb-8">
      {/* Top Search Bar + Refresh */}
      <div className="flex items-center gap-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (searchQuery.trim()) {
              setActiveTab('search');
            }
          }}
          className="relative flex-1"
        >
          <SearchIcon className="w-5 h-5 text-[var(--text-muted)] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search songs, artists, albums, or moods..."
            aria-label="Search music"
            className="w-full min-h-[48px] pl-12 pr-12 rounded-2xl bg-[var(--surface)] border border-[var(--stroke)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] text-sm sm:text-base focus:outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent)]/20"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search query"
              className="min-w-[44px] min-h-[44px] flex items-center justify-center absolute right-1 top-1/2 -translate-y-1/2 rounded-full text-[var(--text-muted)] hover:text-[var(--text-primary)]"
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
          className="min-h-[48px] px-4 rounded-2xl bg-[var(--surface)] border border-[var(--stroke)] text-sm font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] flex items-center gap-2 shrink-0 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] disabled:opacity-60"
        >
          <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin text-[var(--accent)]' : ''}`} />
          <span className="hidden sm:inline">Refresh</span>
        </button>
      </div>

      {/* Inline Live Search Results when typing in Home Search Bar */}
      {searchQuery.trim() ? (
        <section aria-label="Search results" className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
              Results for &ldquo;{searchQuery.trim()}&rdquo;
            </h2>
            <button
              type="button"
              onClick={() => setActiveTab('search')}
              className="min-h-[40px] px-3 rounded-xl text-xs font-semibold text-[var(--accent)] hover:bg-[var(--accent-container)]/40 flex items-center gap-1"
            >
              Open Full Search <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {searchingHome ? (
            <div className="space-y-2">
              {Array.from({ length: 6 }).map((_, i) => (
                <div
                  key={i}
                  className="h-16 rounded-xl bg-[var(--surface)] border border-[var(--stroke)]/50 animate-pulse"
                />
              ))}
            </div>
          ) : homeResults.length === 0 ? (
            <div className="rounded-2xl bg-[var(--surface)] border border-[var(--stroke)] p-6 text-center">
              <p className="font-semibold text-sm text-[var(--text-primary)]">
                No tracks found for &ldquo;{searchQuery.trim()}&rdquo;
              </p>
              <p className="text-xs text-[var(--text-secondary)] mt-1">
                Try another keyword or open full Search to switch source filters.
              </p>
            </div>
          ) : (
            <div className="bg-[var(--surface)] border border-[var(--stroke)]/70 rounded-2xl p-2 space-y-1">
              {homeResults.map((song, idx) => (
                <SongRow
                  key={song.id}
                  song={song}
                  index={idx}
                  queueContext={homeResults}
                  onOpenMenu={onOpenMenu}
                  showAlbum
                />
              ))}
            </div>
          )}
        </section>
      ) : (
        <>

      {/* Filter Chips */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Home sections">
        {(['All', 'For You', 'Trending', 'Moods', 'Artists'] as HomeFilterChip[]).map((chip) => {
          const active = filterChip === chip;
          return (
            <button
              key={chip}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setFilterChip(chip)}
              className={`min-h-[44px] px-4 rounded-full text-sm font-semibold whitespace-nowrap transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                active
                  ? 'bg-[var(--accent)] text-[var(--on-accent)]'
                  : 'bg-[var(--surface)] border border-[var(--stroke)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-elevated)]'
              }`}
            >
              {chip}
            </button>
          );
        })}
      </div>

      {/* 1. FEATURED ARTISTS + SEE ALL ARTISTS */}
      {showSection('Artists') && (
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
                  className="w-32 sm:w-36 shrink-0 flex flex-col items-center text-center p-3 rounded-2xl bg-[var(--surface)] border border-[var(--stroke)]/70 hover:bg-[var(--surface-elevated)] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                >
                  <Artwork
                    src={artist.imageUrl}
                    alt={artist.name}
                    className="w-24 h-24"
                    rounded="full"
                    isArtist
                  />
                  <span className="mt-2.5 text-sm font-semibold text-[var(--text-primary)] truncate w-full">
                    {artist.name}
                  </span>
                  <span className="text-[11px] text-[var(--text-muted)]">Artist</span>
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {/* 2. TRENDING NOW — STRICTLY JIOSAAVN ONLY */}
      {showSection('Trending') && (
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
      {showSection('For You') && (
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
      {filterChip === 'All' && (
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
      {showSection('Moods') && (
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
                    gradient: col.gradient,
                  })
                }
                className={`min-h-[96px] p-4 rounded-2xl bg-gradient-to-br ${col.gradient} border border-white/10 text-left flex items-center justify-between gap-3 hover:scale-[1.01] transition-transform focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]`}
              >
                <div>
                  <h3 className="font-display font-bold text-base text-white">{col.title}</h3>
                  <p className="text-xs text-white/75 mt-1">{col.subtitle}</p>
                </div>
                <Disc3 className="w-8 h-8 text-white/60 shrink-0" />
              </button>
            ))}
          </div>
        </section>
      )}
        </>
      )}
    </div>
  );
}
