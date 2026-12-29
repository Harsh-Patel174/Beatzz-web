import { useCallback, useEffect, useRef, useState } from 'react';
import { Clock, Search as SearchIcon, Trash2, X } from 'lucide-react';
import type { SearchSourceFilter, Song } from '../types/music.ts';
import { compositeProvider } from '../providers/CompositeMusicProvider.ts';
import { MOOD_COLLECTIONS } from '../repositories/discoveryRepository.ts';
import { useBeatzz } from '../store/BeatzzContext.tsx';
import { Artwork } from '../components/Artwork.tsx';
import { SongRow } from '../components/SongRow.tsx';

// STRICT RULE: Do NOT include a "Supabase" filter chip!
const SOURCE_CHIPS: Array<{ id: SearchSourceFilter; label: string }> = [
  { id: 'ALL', label: 'All' },
  { id: 'JIOSAAVN', label: 'Featured' },
  { id: 'AUDIUS', label: 'Audius' },
  { id: 'HEARTHIS', label: 'Hearthis' },
  { id: 'CCMIXTER', label: 'ccMixter' },
  { id: 'RADIO', label: 'Live Radio' },
  { id: 'OPENVERSE', label: 'Openverse' },
  { id: 'YTMUSIC', label: 'YT Music' },
  { id: 'MUSICBRAINZ', label: 'MusicBrainz' },
];

interface SearchPageProps {
  onOpenMenu: (song: Song, anchorRect?: DOMRect) => void;
}

export function SearchPage({ onOpenMenu }: SearchPageProps) {
  const {
    searchQuery: query,
    setSearchQuery: setQuery,
    searchSourceFilter: sourceFilter,
    setSearchSourceFilter: setSourceFilter,
    recentSearches,
    addRecentSearch,
    removeRecentSearch,
    clearRecentSearches,
    openDetail,
  } = useBeatzz();

  const [results, setResults] = useState<Song[]>([]);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [warnings, setWarnings] = useState<string[]>([]);

  const searchTokenRef = useRef(0);

  const runSearch = useCallback(
    async (searchQuery: string, filter: SearchSourceFilter, pageNum: number, append: boolean) => {
      const clean = searchQuery.trim();
      if (!clean) {
        setResults([]);
        setHasMore(false);
        setWarnings([]);
        return;
      }

      const token = ++searchTokenRef.current;
      if (append) setLoadingMore(true);
      else setLoading(true);

      try {
        const res = await compositeProvider.search(clean, filter, pageNum);
        if (token !== searchTokenRef.current) return;

        setWarnings(res.warnings);
        setHasMore(res.hasMore);
        setPage(pageNum);
        setResults((prev) => {
          if (!append) return res.songs;
          const existingIds = new Set(prev.map((s) => s.id));
          return [...prev, ...res.songs.filter((s) => !existingIds.has(s.id))];
        });

        if (!append && res.songs.length > 0) {
          void addRecentSearch(clean, res.songs[0].artworkUrl, res.songs[0].artist);
        }
      } finally {
        if (token === searchTokenRef.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [addRecentSearch]
  );

  // Debounced live search
  useEffect(() => {
    const clean = query.trim();
    if (!clean) {
      setResults([]);
      setHasMore(false);
      setWarnings([]);
      return;
    }
    const timer = setTimeout(() => {
      void runSearch(clean, sourceFilter, 0, false);
    }, 380);
    return () => clearTimeout(timer);
  }, [query, sourceFilter, runSearch]);

  return (
    <div className="space-y-6 pb-8">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-[var(--text-primary)]">
          Search
        </h1>
        <p className="text-sm text-[var(--text-secondary)] mt-0.5">
          Search tracks across streaming catalogs and independent artist platforms
        </p>
      </div>

      {/* Search Bar */}
      <div className="relative">
        <SearchIcon className="w-5 h-5 text-[var(--text-muted)] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search songs, artists, albums, or moods..."
          aria-label="Search music"
          className="w-full min-h-[50px] pl-12 pr-12 rounded-2xl bg-[var(--surface)] border border-[var(--stroke)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] text-sm sm:text-base focus:outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent)]/20"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            aria-label="Clear search query"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center absolute right-1.5 top-1/2 -translate-y-1/2 rounded-full text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Source Filter Chips */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Music sources">
        {SOURCE_CHIPS.map((chip) => {
          const active = sourceFilter === chip.id;
          return (
            <button
              key={chip.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSourceFilter(chip.id)}
              className={`min-h-[44px] px-4 rounded-full text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                active
                  ? 'bg-[var(--accent)] text-[var(--on-accent)]'
                  : 'bg-[var(--surface)] border border-[var(--stroke)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-elevated)]'
              }`}
            >
              {chip.label}
            </button>
          );
        })}
      </div>

      {/* Empty Query: Recent Searches + Browse Categories */}
      {!query.trim() ? (
        <div className="space-y-8">
          {recentSearches.length > 0 && (
            <section className="space-y-3" aria-labelledby="heading-recent-searches">
              <div className="flex items-center justify-between">
                <h2
                  id="heading-recent-searches"
                  className="font-display text-lg font-bold text-[var(--text-primary)] flex items-center gap-2"
                >
                  <Clock className="w-4 h-4 text-[var(--accent)]" />
                  Recent Searches
                </h2>
                <button
                  type="button"
                  onClick={() => void clearRecentSearches()}
                  className="min-h-[40px] px-3 rounded-lg text-xs font-semibold text-[var(--rose)] hover:bg-[var(--rose)]/10 flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Clear All
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {recentSearches.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center gap-3 p-2 rounded-xl bg-[var(--surface)] border border-[var(--stroke)]/70 hover:bg-[var(--surface-elevated)]"
                  >
                    <button
                      type="button"
                      onClick={() => setQuery(item.query)}
                      className="flex-1 min-w-0 flex items-center gap-3 text-left min-h-[44px]"
                    >
                      <Artwork src={item.artworkUrl} alt={item.query} className="w-11 h-11" rounded="lg" />
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[var(--text-primary)] truncate">
                          {item.query}
                        </p>
                        {item.subtitle && (
                          <p className="text-xs text-[var(--text-muted)] truncate">{item.subtitle}</p>
                        )}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => void removeRecentSearch(item.id)}
                      aria-label={`Remove ${item.query} from search history`}
                      className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="space-y-3" aria-labelledby="heading-browse-cats">
            <h2 id="heading-browse-cats" className="font-display text-lg font-bold text-[var(--text-primary)]">
              Browse Categories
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
                  className="group relative overflow-hidden min-h-[100px] p-4 rounded-2xl bg-[var(--surface)] border border-white/10 text-left flex items-end transition-transform hover:scale-[1.01] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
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
                  <div className="relative z-10">
                    <p className="font-display font-bold text-white drop-shadow-sm">{col.title}</p>
                    <p className="text-xs text-white/85 mt-1 drop-shadow-sm">{col.subtitle}</p>
                  </div>
                </button>
              ))}
            </div>
          </section>
        </div>
      ) : (
        /* Live Results */
        <div className="space-y-4">
          {warnings.length > 0 && (
            <div className="px-4 py-3 rounded-xl bg-[var(--amber)]/15 border border-[var(--amber)]/35 text-xs text-[var(--text-primary)] flex items-center justify-between gap-3">
              <span>{warnings.join(' · ')}</span>
              <button
                type="button"
                onClick={() => void runSearch(query, sourceFilter, 0, false)}
                className="min-h-[36px] px-3 rounded-lg bg-[var(--accent)] text-[var(--on-accent)] font-semibold shrink-0"
              >
                Retry
              </button>
            </div>
          )}

          {loading ? (
            <div className="space-y-2">
              {Array.from({ length: 8 }).map((_, i) => (
                <div
                  key={i}
                  className="h-16 rounded-xl bg-[var(--surface)] border border-[var(--stroke)]/50 animate-pulse"
                />
              ))}
            </div>
          ) : results.length === 0 ? (
            <div className="rounded-2xl bg-[var(--surface)] border border-[var(--stroke)] p-8 text-center">
              <p className="font-semibold text-[var(--text-primary)]">
                No tracks found for &ldquo;{query}&rdquo;
              </p>
              <p className="text-sm text-[var(--text-secondary)] mt-1">
                Try switching source chips or searching a different keyword.
              </p>
            </div>
          ) : (
            <>
              <div className="bg-[var(--surface)] border border-[var(--stroke)]/70 rounded-2xl p-2 space-y-1">
                {results.map((song, idx) => (
                  <SongRow
                    key={song.id}
                    song={song}
                    index={idx}
                    queueContext={results}
                    onOpenMenu={onOpenMenu}
                    showAlbum
                  />
                ))}
              </div>

              {hasMore && (
                <div className="flex justify-center pt-2">
                  <button
                    type="button"
                    disabled={loadingMore}
                    onClick={() => void runSearch(query, sourceFilter, page + 1, true)}
                    className="min-h-[44px] px-6 rounded-xl bg-[var(--surface)] border border-[var(--stroke)] text-sm font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] disabled:opacity-60"
                  >
                    {loadingMore ? 'Loading more...' : 'Load More'}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
