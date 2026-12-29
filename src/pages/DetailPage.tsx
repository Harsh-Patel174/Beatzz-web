import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Edit3,
  Play,
  Plus,
  Search,
  Share2,
  Shuffle,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { AlbumSummary, ArtistSummary, Song } from '../types/music.ts';
import { compositeProvider } from '../providers/CompositeMusicProvider.ts';
import { jioSaavnProvider } from '../providers/jiosaavnProvider.ts';
import { supabaseCatalogProvider } from '../providers/supabaseProvider.ts';
import {
  doesSongCreditArtist,
  FEATURED_ARTIST_NAMES,
  fetchBlompLibrary,
  fetchFeaturedArtists,
} from '../repositories/discoveryRepository.ts';
import { getPlaylistSmartSuggestions } from '../repositories/recommendationEngine.ts';
import { deduplicateSongs } from '../utils/normalize.ts';
import { useBeatzz } from '../store/BeatzzContext.tsx';
import { Artwork } from '../components/Artwork.tsx';
import { SongRow } from '../components/SongRow.tsx';
import { SharePlaylistModal } from '../components/SharePlaylistModal.tsx';

type SortMode = 'default' | 'title' | 'artist' | 'duration';

interface DetailPageProps {
  onOpenMenu: (song: Song, anchorRect?: DOMRect) => void;
}

export function DetailPage({ onOpenMenu }: DetailPageProps) {
  const {
    detailView,
    closeDetail,
    openDetail,
    playlists,
    renamePlaylist,
    deletePlaylist,
    addSongToPlaylist,
    removeSongFromPlaylist,
    reorderPlaylistSong,
    playSong,
    showToast,
  } = useBeatzz();

  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const requestSeqRef = useRef(0);
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [artworkUrl, setArtworkUrl] = useState<string | undefined>(undefined);
  const [songs, setSongs] = useState<Song[]>([]);
  const [artistAlbums, setArtistAlbums] = useState<AlbumSummary[]>([]);
  const [allArtists, setAllArtists] = useState<ArtistSummary[]>([]);
  const [suggestions, setSuggestions] = useState<Song[]>([]);
  const [filterText, setFilterText] = useState('');
  const [sortMode, setSortMode] = useState<SortMode>('default');
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState('');
  const [shareOpen, setShareOpen] = useState(false);
  const [artistRegionFilter, setArtistRegionFilter] = useState<
    'ALL' | 'India & South Asia' | 'International'
  >('ALL');

  const userPlaylist = useMemo(() => {
    if (detailView?.type === 'playlist' && detailView.isUserPlaylist) {
      return playlists.find((p) => p.id === detailView.id) || null;
    }
    return null;
  }, [detailView, playlists]);

  useEffect(() => {
    if (!detailView) return;
    setFilterText('');
    setSortMode('default');
    setSuggestions([]);
    setArtistAlbums([]);
    setLoadError(null);

    if (detailView.type === 'playlist' && detailView.isUserPlaylist) {
      if (userPlaylist) {
        setTitle(userPlaylist.name);
        setSubtitle(userPlaylist.description || `${userPlaylist.songs.length} tracks`);
        setArtworkUrl(userPlaylist.artworkUrl || userPlaylist.songs[0]?.artworkUrl);
        setSongs(userPlaylist.songs);
        void getPlaylistSmartSuggestions(userPlaylist).then(setSuggestions);
      }
      return;
    }

    let cancelled = false;
    const seq = ++requestSeqRef.current;
    setLoading(true);
    setSongs([]);

    const isStale = () => cancelled || seq !== requestSeqRef.current;

    void (async () => {
      try {
        if (detailView.type === 'playlist') {
          setTitle(detailView.summary?.title || 'Playlist');
          setSubtitle(detailView.summary?.subtitle || '');
          setArtworkUrl(detailView.summary?.artworkUrl);
          const data = await jioSaavnProvider.getPlaylistDetails(detailView.id);
          if (!isStale() && data) {
            setTitle(data.title);
            setSubtitle(data.subtitle || '');
            setArtworkUrl(data.artworkUrl);
            setSongs(data.songs);
          }
        } else if (detailView.type === 'album') {
          setTitle(detailView.summary?.title || 'Album');
          setSubtitle(detailView.summary?.artist || '');
          setArtworkUrl(detailView.summary?.artworkUrl);
          const data = await jioSaavnProvider.getAlbumDetails(detailView.id);
          if (!isStale() && data) {
            setTitle(data.title);
            setSubtitle(data.subtitle || '');
            setArtworkUrl(data.artworkUrl);
            setSongs(data.songs);
          }
        } else if (detailView.type === 'artist') {
          const summary = detailView.summary;
          const artistName = (summary?.name || 'Artist').trim();
          setTitle(artistName);
          setSubtitle('Artist');
          setArtworkUrl(summary?.imageUrl);

          const [libRes, saavnDetailsRes, onlineSearchRes] = await Promise.allSettled([
            supabaseCatalogProvider.searchSongs(artistName, 0, 100),
            detailView.id.startsWith('saavn_artist_')
              ? jioSaavnProvider.getArtistDetails(detailView.id)
              : Promise.resolve(null),
            compositeProvider.search(artistName, 'ALL', 0, 20),
          ]);

          if (isStale()) return;

          const collected: Song[] = [];
          if (libRes.status === 'fulfilled') {
            collected.push(...libRes.value.songs);
          }
          if (saavnDetailsRes.status === 'fulfilled' && saavnDetailsRes.value) {
            const d = saavnDetailsRes.value;
            setTitle(d.name || artistName);
            setArtworkUrl(d.imageUrl || summary?.imageUrl);
            setArtistAlbums(d.albums);
            collected.push(...d.songs);
          }
          if (onlineSearchRes.status === 'fulfilled') {
            collected.push(...onlineSearchRes.value.songs);
          }

          const allRejected =
            libRes.status === 'rejected' &&
            saavnDetailsRes.status === 'rejected' &&
            onlineSearchRes.status === 'rejected';
          if (allRejected) {
            setLoadError('Unable to load songs');
            setSongs([]);
            return;
          }

          // Strictly keep songs that actually credit this artist (never hardcoded tracks)
          const credited = deduplicateSongs(
            collected.filter((song) => doesSongCreditArtist(song, artistName))
          );
          setSongs(credited);
        } else if (detailView.type === 'all_artists') {
          setTitle('Featured Artists');
          setSubtitle(`${FEATURED_ARTIST_NAMES.length} curated singers & composers`);
          const list = await fetchFeaturedArtists(FEATURED_ARTIST_NAMES.length);
          if (!isStale()) setAllArtists(list);
        } else if (detailView.type === 'blomp_library') {
          setTitle('Beatzz Library');
          setSubtitle('Read-only music library');
          const res = await fetchBlompLibrary(false);
          if (!isStale()) {
            if (res.error && res.songs.length === 0) {
              setLoadError('Unable to load songs');
            }
            setSongs(res.songs);
            setSubtitle(
              res.error
                ? res.error
                : `${res.songs.length} track${res.songs.length === 1 ? '' : 's'} available`
            );
            setArtworkUrl(res.songs.find((s) => s.artworkUrl)?.artworkUrl);
          }
        } else if (detailView.type === 'collection') {
          setTitle(detailView.title);
          setSubtitle(detailView.subtitle || '');
          setArtworkUrl(detailView.imageUrl);
          const searchRes = await compositeProvider.search(detailView.query, 'ALL', 0, 18);
          if (!isStale()) {
            setSongs(searchRes.songs);
            setArtworkUrl(detailView.imageUrl || searchRes.songs[0]?.artworkUrl);
          }
        }
      } catch {
        if (!isStale()) {
          setLoadError('Unable to load songs');
        }
      } finally {
        if (!isStale()) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [detailView, userPlaylist, reloadNonce]);

  const filteredSongs = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    let list = q
      ? songs.filter(
          (s) =>
            s.title.toLowerCase().includes(q) ||
            s.artist.toLowerCase().includes(q) ||
            (s.album?.toLowerCase().includes(q) ?? false)
        )
      : [...songs];

    if (sortMode === 'title') {
      list.sort((a, b) => a.title.localeCompare(b.title));
    } else if (sortMode === 'artist') {
      list.sort((a, b) => a.artist.localeCompare(b.artist));
    } else if (sortMode === 'duration') {
      list.sort((a, b) => a.durationMs - b.durationMs);
    }
    return list;
  }, [songs, filterText, sortMode]);

  if (!detailView) return null;

  const handlePlayAll = (shuffled = false) => {
    if (filteredSongs.length === 0) return;
    const queue = shuffled
      ? [...filteredSongs].sort(() => Math.random() - 0.5)
      : filteredSongs;
    void playSong(queue[0], queue, 0);
  };

  return (
    <div className="space-y-6 pb-8">
      <button
        type="button"
        onClick={closeDetail}
        className="min-h-[44px] px-3 -ml-2 rounded-xl text-sm font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] inline-flex items-center gap-2"
      >
        <ArrowLeft className="w-4 h-4" /> Back
      </button>

      {detailView.type === 'all_artists' ? (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-[var(--text-primary)]">
                {title}
              </h1>
              {subtitle && (
                <p className="text-sm text-[var(--text-secondary)] mt-0.5">{subtitle}</p>
              )}
            </div>
            <div className="relative sm:w-72">
              <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                placeholder="Filter singers..."
                aria-label="Filter featured artists"
                className="w-full min-h-[44px] pl-10 pr-4 rounded-xl bg-[var(--surface)] border border-[var(--stroke)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
              />
            </div>
          </div>

            <div className="flex flex-wrap items-center gap-2">
              {(['ALL', 'India & South Asia', 'International'] as const).map((reg) => {
                const active = artistRegionFilter === reg;
                return (
                  <button
                    key={reg}
                    type="button"
                    onClick={() => setArtistRegionFilter(reg)}
                    className={`min-h-[40px] px-4 rounded-full text-xs sm:text-sm font-semibold transition-colors ${
                      active
                        ? 'bg-[var(--accent)] text-[var(--on-accent)]'
                        : 'bg-[var(--surface)] border border-[var(--stroke)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {reg === 'ALL' ? `All (${allArtists.length})` : reg}
                  </button>
                );
              })}
            </div>

          {loading ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
              {Array.from({ length: 15 }).map((_, i) => (
                <div
                  key={i}
                  className="flex flex-col items-center p-4 rounded-2xl bg-[var(--surface)] border border-[var(--stroke)] animate-pulse"
                >
                  <div className="w-28 h-28 rounded-full bg-[var(--surface-elevated)]" />
                  <div className="mt-3 h-4 w-24 rounded bg-[var(--surface-elevated)]" />
                </div>
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
              {allArtists
                .filter((a) =>
                  artistRegionFilter === 'ALL' ? true : a.region === artistRegionFilter
                )
                .filter((a) =>
                  filterText.trim()
                    ? a.name.toLowerCase().includes(filterText.trim().toLowerCase())
                    : true
                )
                .map((artist) => (
                  <button
                    key={artist.id}
                    type="button"
                    onClick={() => openDetail({ type: 'artist', id: artist.id, summary: artist })}
                    className="group flex flex-col items-center text-center p-2 rounded-2xl transition-transform hover:scale-[1.03] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                  >
                    <Artwork src={artist.imageUrl} alt={artist.name} className="w-28 h-28 shadow-md" rounded="full" isArtist />
                    <p className="mt-3 font-semibold text-sm text-[var(--text-primary)] line-clamp-1">
                      {artist.name}
                    </p>
                  </button>
                ))}
            </div>
          )}
        </div>
      ) : (
        <>
          {/* Hero Header */}
          <div className="flex flex-col sm:flex-row sm:items-end gap-5 p-5 rounded-3xl bg-[var(--surface)] border border-[var(--stroke)]">
            <Artwork
              src={artworkUrl}
              alt={title}
              className="w-36 h-36 sm:w-44 sm:h-44 mx-auto sm:mx-0 shadow-xl"
              rounded={detailView.type === 'artist' ? 'full' : '2xl'}
              isArtist={detailView.type === 'artist'}
            />
            <div className="flex-1 min-w-0 text-center sm:text-left space-y-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--accent)]">
                {detailView.type === 'blomp_library' ? 'library' : detailView.type}
              </span>

              {editing && userPlaylist ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (editName.trim()) {
                      void renamePlaylist(userPlaylist.id, editName.trim());
                      showToast('Playlist renamed', 'success');
                    }
                    setEditing(false);
                  }}
                  className="flex gap-2"
                >
                  <input
                    type="text"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="flex-1 min-h-[44px] px-3 rounded-xl bg-[var(--surface-elevated)] border border-[var(--stroke)] text-[var(--text-primary)] font-bold"
                  />
                  <button
                    type="submit"
                    className="min-h-[44px] px-4 rounded-xl bg-[var(--accent)] text-[var(--on-accent)] text-sm font-semibold"
                  >
                    Save
                  </button>
                </form>
              ) : (
                <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-[var(--text-primary)] truncate">
                  {title}
                </h1>
              )}

              {subtitle && (
                <p className="text-sm text-[var(--text-secondary)] line-clamp-2">{subtitle}</p>
              )}

              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => handlePlayAll(false)}
                  disabled={filteredSongs.length === 0}
                  className="min-h-[44px] px-5 rounded-full bg-[var(--accent)] text-[var(--on-accent)] text-sm font-semibold flex items-center gap-2 disabled:opacity-50"
                >
                  <Play className="w-4 h-4 fill-current" /> Play All
                </button>
                <button
                  type="button"
                  onClick={() => handlePlayAll(true)}
                  disabled={filteredSongs.length === 0}
                  className="min-h-[44px] px-4 rounded-full bg-[var(--surface-elevated)] border border-[var(--stroke)] text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2 disabled:opacity-50"
                >
                  <Shuffle className="w-4 h-4" /> Shuffle
                </button>
                {(detailView.type === 'playlist' || userPlaylist) && (
                  <button
                    type="button"
                    onClick={() => setShareOpen(true)}
                    className="min-h-[44px] px-4 rounded-full bg-[var(--surface-elevated)] border border-[var(--stroke)] text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2"
                  >
                    <Share2 className="w-4 h-4" /> Share
                  </button>
                )}
                {userPlaylist && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setEditName(userPlaylist.name);
                        setEditing((v) => !v);
                      }}
                      aria-label="Rename playlist"
                      className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full bg-[var(--surface-elevated)] border border-[var(--stroke)] text-[var(--text-primary)]"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void deletePlaylist(userPlaylist.id);
                        closeDetail();
                      }}
                      aria-label="Delete playlist"
                      className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full bg-[var(--rose)]/15 text-[var(--rose)]"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Search & Sort inside Playlist/Album */}
          {songs.length > 0 && (
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={filterText}
                  onChange={(e) => setFilterText(e.target.value)}
                  placeholder="Filter tracks in this list..."
                  className="w-full min-h-[44px] pl-10 pr-4 rounded-xl bg-[var(--surface)] border border-[var(--stroke)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
                />
              </div>
              <select
                value={sortMode}
                onChange={(e) => setSortMode(e.target.value as SortMode)}
                aria-label="Sort tracks"
                className="min-h-[44px] px-3 rounded-xl bg-[var(--surface)] border border-[var(--stroke)] text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
              >
                <option value="default">Sort: Default</option>
                <option value="title">Sort: Title A-Z</option>
                <option value="artist">Sort: Artist</option>
                <option value="duration">Sort: Duration</option>
              </select>
            </div>
          )}

          {/* Tracklist */}
          {loading ? (
            <div className="space-y-2">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="h-16 rounded-xl bg-[var(--surface)] animate-pulse" />
              ))}
            </div>
          ) : loadError ? (
            <div className="rounded-2xl bg-[var(--surface)] border border-[var(--stroke)] p-6 flex flex-col sm:flex-row items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <AlertCircle className="w-5 h-5 text-[var(--amber)] shrink-0" />
                <p className="text-sm font-medium text-[var(--text-primary)]">{loadError}</p>
              </div>
              <button
                type="button"
                onClick={() => setReloadNonce((n) => n + 1)}
                className="min-h-[44px] px-4 rounded-xl bg-[var(--accent)] text-[var(--on-accent)] text-sm font-semibold shrink-0"
              >
                Retry
              </button>
            </div>
          ) : filteredSongs.length === 0 ? (
            <div className="rounded-2xl bg-[var(--surface)] border border-[var(--stroke)] p-8 text-center">
              <p className="text-sm text-[var(--text-secondary)]">
                {detailView.type === 'artist'
                  ? 'No songs available right now'
                  : 'No tracks to display yet.'}
              </p>
            </div>
          ) : (
            <div className="bg-[var(--surface)] border border-[var(--stroke)]/70 rounded-2xl p-2 space-y-1">
              {filteredSongs.map((song, idx) => (
                <SongRow
                  key={`${song.id}_${idx}`}
                  song={song}
                  index={idx}
                  queueContext={filteredSongs}
                  onOpenMenu={onOpenMenu}
                  rightSlot={
                    userPlaylist && sortMode === 'default' && !filterText ? (
                      <div className="flex items-center">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => void reorderPlaylistSong(userPlaylist.id, idx, idx - 1)}
                          aria-label={`Move ${song.title} up`}
                          className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-full text-[var(--text-muted)] hover:text-[var(--text-primary)] disabled:opacity-30"
                        >
                          <ArrowUp className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === filteredSongs.length - 1}
                          onClick={() => void reorderPlaylistSong(userPlaylist.id, idx, idx + 1)}
                          aria-label={`Move ${song.title} down`}
                          className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-full text-[var(--text-muted)] hover:text-[var(--text-primary)] disabled:opacity-30"
                        >
                          <ArrowDown className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void removeSongFromPlaylist(userPlaylist.id, idx)}
                          aria-label={`Remove ${song.title} from playlist`}
                          className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-full text-[var(--text-muted)] hover:text-[var(--rose)]"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ) : undefined
                  }
                />
              ))}
            </div>
          )}

          {/* Artist Albums */}
          {artistAlbums.length > 0 && (
            <section className="space-y-3">
              <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
                Top Albums
              </h2>
              <div className="flex gap-3 overflow-x-auto pb-2">
                {artistAlbums.map((alb) => (
                  <button
                    key={alb.id}
                    type="button"
                    onClick={() => openDetail({ type: 'album', id: alb.id, summary: alb })}
                    className="w-40 shrink-0 text-left bg-[var(--surface)] border border-[var(--stroke)] rounded-2xl p-3 hover:bg-[var(--surface-elevated)]"
                  >
                    <Artwork src={alb.artworkUrl} alt={alb.title} className="w-full aspect-square" rounded="xl" />
                    <p className="mt-2 font-semibold text-sm text-[var(--text-primary)] truncate">
                      {alb.title}
                    </p>
                    {alb.year && <p className="text-xs text-[var(--text-muted)]">{alb.year}</p>}
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* AI-free "More for this playlist" smart suggestions */}
          {userPlaylist && suggestions.length > 0 && (
            <section className="space-y-3">
              <h2 className="font-display text-lg font-bold text-[var(--text-primary)] flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[var(--accent)]" />
                More for this playlist
              </h2>
              <div className="bg-[var(--surface)] border border-[var(--stroke)]/70 rounded-2xl p-2 space-y-1">
                {suggestions.map((song, idx) => (
                  <SongRow
                    key={song.id}
                    song={song}
                    index={idx}
                    queueContext={suggestions}
                    rightSlot={
                      <button
                        type="button"
                        onClick={() => {
                          void addSongToPlaylist(userPlaylist.id, song);
                          setSuggestions((prev) => prev.filter((s) => s.id !== song.id));
                        }}
                        className="min-h-[38px] px-3 rounded-full bg-[var(--accent-container)] text-[var(--accent)] text-xs font-semibold flex items-center gap-1 hover:opacity-90"
                      >
                        <Plus className="w-3.5 h-3.5" /> Add
                      </button>
                    }
                  />
                ))}
              </div>
            </section>
          )}
        </>
      )}

      {shareOpen && (
        <SharePlaylistModal
          title={title}
          description={subtitle}
          artworkUrl={artworkUrl}
          songs={songs}
          onClose={() => setShareOpen(false)}
        />
      )}
    </div>
  );
}
