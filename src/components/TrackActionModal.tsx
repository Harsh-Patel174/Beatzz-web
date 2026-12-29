import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Disc,
  Download,
  ExternalLink,
  Heart,
  ListMusic,
  ListPlus,
  Play,
  Plus,
  Radio,
  Share2,
  User,
} from 'lucide-react';
import type { Song } from '../types/music.ts';
import { compositeProvider } from '../providers/CompositeMusicProvider.ts';
import { useBeatzz } from '../store/BeatzzContext.tsx';
import { Artwork } from './Artwork.tsx';

interface TrackActionModalProps {
  song: Song | null;
  anchorRect?: DOMRect | null;
  onClose: () => void;
}

export function TrackActionModal({ song, anchorRect, onClose }: TrackActionModalProps) {
  const {
    playlists,
    addSongToPlaylist,
    createPlaylist,
    addToQueue,
    isFavorite,
    toggleFavorite,
    isOfflineSaved,
    toggleOfflineSave,
    openDetail,
    setNowPlayingOpen,
    playSong,
    showToast,
  } = useBeatzz();

  const [showPlaylistPicker, setShowPlaylistPicker] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 80, left: 80 });
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setShowPlaylistPicker(false);
    setNewPlaylistName('');
  }, [song?.id]);

  useEffect(() => {
    if (!song) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [song, onClose]);

  useLayoutEffect(() => {
    if (!song || !menuRef.current) return;
    const menuWidth = menuRef.current.offsetWidth || 268;
    const menuHeight = menuRef.current.offsetHeight || 360;
    const pad = 12;

    if (!anchorRect) {
      setCoords({
        top: Math.max(pad, Math.round((window.innerHeight - menuHeight) / 2)),
        left: Math.max(pad, Math.round((window.innerWidth - menuWidth) / 2)),
      });
      return;
    }

    // Align right edge of menu with button's right edge, clamped within viewport
    let left = anchorRect.right - menuWidth;
    if (left < pad) left = Math.min(anchorRect.left, window.innerWidth - menuWidth - pad);
    left = Math.max(pad, Math.min(left, window.innerWidth - menuWidth - pad));

    let top = anchorRect.bottom + 6;
    if (top + menuHeight > window.innerHeight - pad) {
      const aboveTop = anchorRect.top - menuHeight - 6;
      top = aboveTop >= pad ? aboveTop : Math.max(pad, window.innerHeight - menuHeight - pad);
    }

    setCoords({ top: Math.round(top), left: Math.round(left) });
  }, [song, anchorRect, showPlaylistPicker]);

  if (!song) return null;

  const fav = isFavorite(song.id);
  const offline = isOfflineSaved(song.id) || song.isOfflineSaved;

  const handleCreateAndAdd = async () => {
    if (!newPlaylistName.trim()) return;
    const pl = await createPlaylist(newPlaylistName.trim(), undefined, [song]);
    showToast(`Created "${pl.name}" with "${song.title}"`, 'success');
    setNewPlaylistName('');
    setShowPlaylistPicker(false);
    onClose();
  };

  const handleGoToSongRadio = async () => {
    onClose();
    showToast(`Starting radio for "${song.title}"...`, 'info');
    const primaryArtist = song.artist.split(',')[0].trim();
    const res = await compositeProvider.search(primaryArtist || song.title, 'ALL', 0, 14);
    const radioQueue = [song, ...res.songs.filter((s) => s.id !== song.id)];
    await playSong(radioQueue[0], radioQueue, 0);
  };

  const handleGoToArtist = () => {
    const primaryArtist = song.artist.split(',')[0].trim();
    setNowPlayingOpen(false);
    openDetail({
      type: 'artist',
      id: song.artistId || `search_artist_${primaryArtist.toLowerCase().replace(/\s+/g, '_')}`,
      summary: {
        id: song.artistId || `search_artist_${primaryArtist.toLowerCase().replace(/\s+/g, '_')}`,
        name: primaryArtist || 'Artist',
        imageUrl: song.artworkUrl,
        source: song.source,
      },
    });
    onClose();
  };

  const handleShareTrack = async () => {
    const text = `🎵 ${song.title} — ${song.artist}\nListen on Beatzz`;
    if (navigator.share) {
      try {
        await navigator.share({ title: `${song.title} · Beatzz`, text });
        onClose();
        return;
      } catch {
        // Fallback to copy
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      showToast('Track info copied to clipboard', 'success');
    } catch {
      showToast('Clipboard copy unavailable', 'error');
    }
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Track options for ${song.title}`}
    >
      <div
        ref={menuRef}
        onClick={(e) => e.stopPropagation()}
        style={{
          top: `${coords.top}px`,
          left: `${coords.left}px`,
          backgroundColor: 'color-mix(in srgb, var(--surface-elevated) 92%, transparent)',
          backdropFilter: 'blur(24px) saturate(150%)',
          WebkitBackdropFilter: 'blur(24px) saturate(150%)',
        }}
        className="fixed w-[268px] rounded-xl border border-white/12 shadow-[0_18px_48px_rgba(0,0,0,0.65)] p-1.5 text-[var(--text-primary)] max-h-[80vh] overflow-y-auto"
      >
        {!showPlaylistPicker ? (
          <div className="space-y-0.5 text-[13px] font-medium">
            <button
              type="button"
              onClick={() => setShowPlaylistPicker(true)}
              className="w-full min-h-[40px] px-3 py-2 rounded-lg hover:bg-white/10 flex items-center justify-between text-left transition-colors"
            >
              <span className="flex items-center gap-3">
                <Plus className="w-4 h-4 text-[var(--text-secondary)]" />
                Add to playlist
              </span>
              <ChevronRight className="w-4 h-4 text-[var(--text-muted)]" />
            </button>

            <button
              type="button"
              onClick={() => {
                void toggleFavorite(song);
                onClose();
              }}
              className="w-full min-h-[40px] px-3 py-2 rounded-lg hover:bg-white/10 flex items-center gap-3 text-left transition-colors"
            >
              <Heart
                className={`w-4 h-4 ${
                  fav ? 'fill-[var(--rose)] text-[var(--rose)]' : 'text-[var(--text-secondary)]'
                }`}
              />
              {fav ? 'Remove from Liked Songs' : 'Add to Liked Songs'}
            </button>

            <button
              type="button"
              onClick={() => {
                addToQueue(song, false);
                onClose();
              }}
              className="w-full min-h-[40px] px-3 py-2 rounded-lg hover:bg-white/10 flex items-center gap-3 text-left transition-colors"
            >
              <ListPlus className="w-4 h-4 text-[var(--text-secondary)]" />
              Add to queue
            </button>

            <button
              type="button"
              onClick={() => {
                addToQueue(song, true);
                onClose();
              }}
              className="w-full min-h-[40px] px-3 py-2 rounded-lg hover:bg-white/10 flex items-center gap-3 text-left transition-colors"
            >
              <Play className="w-4 h-4 text-[var(--text-secondary)]" />
              Play next
            </button>

            {!song.isLocal &&
              song.source !== 'ONLINE_YTMUSIC' &&
              song.source !== 'ONLINE_MUSICBRAINZ' && (
                <button
                  type="button"
                  onClick={() => {
                    void toggleOfflineSave(song);
                    onClose();
                  }}
                  className="w-full min-h-[40px] px-3 py-2 rounded-lg hover:bg-white/10 flex items-center gap-3 text-left transition-colors"
                >
                  {offline ? (
                    <Check className="w-4 h-4 text-[var(--emerald)]" />
                  ) : (
                    <Download className="w-4 h-4 text-[var(--text-secondary)]" />
                  )}
                  {offline ? 'Remove offline download' : 'Save for offline'}
                </button>
              )}

            <div className="my-1 border-t border-white/10" />

            <button
              type="button"
              onClick={() => void handleGoToSongRadio()}
              className="w-full min-h-[40px] px-3 py-2 rounded-lg hover:bg-white/10 flex items-center gap-3 text-left transition-colors"
            >
              <Radio className="w-4 h-4 text-[var(--text-secondary)]" />
              Go to song radio
            </button>

            <button
              type="button"
              onClick={handleGoToArtist}
              className="w-full min-h-[40px] px-3 py-2 rounded-lg hover:bg-white/10 flex items-center justify-between text-left transition-colors"
            >
              <span className="flex items-center gap-3">
                <User className="w-4 h-4 text-[var(--text-secondary)]" />
                Go to artist
              </span>
              <ChevronRight className="w-4 h-4 text-[var(--text-muted)]" />
            </button>

            {song.albumId && song.album && (
              <button
                type="button"
                onClick={() => {
                  setNowPlayingOpen(false);
                  openDetail({
                    type: 'album',
                    id: song.albumId!,
                    summary: {
                      id: song.albumId!,
                      title: song.album!,
                      artist: song.artist,
                      artworkUrl: song.artworkUrl,
                      source: song.source,
                    },
                  });
                  onClose();
                }}
                className="w-full min-h-[40px] px-3 py-2 rounded-lg hover:bg-white/10 flex items-center gap-3 text-left transition-colors"
              >
                <Disc className="w-4 h-4 text-[var(--text-secondary)]" />
                Go to album
              </button>
            )}

            <div className="my-1 border-t border-white/10" />

            <button
              type="button"
              onClick={() => void handleShareTrack()}
              className="w-full min-h-[40px] px-3 py-2 rounded-lg hover:bg-white/10 flex items-center justify-between text-left transition-colors"
            >
              <span className="flex items-center gap-3">
                <Share2 className="w-4 h-4 text-[var(--text-secondary)]" />
                Share
              </span>
              <ChevronRight className="w-4 h-4 text-[var(--text-muted)]" />
            </button>

            {song.source === 'ONLINE_YTMUSIC' && song.externalId && (
              <a
                href={`https://music.youtube.com/watch?v=${encodeURIComponent(song.externalId)}`}
                target="_blank"
                rel="noopener noreferrer"
                onClick={onClose}
                className="w-full min-h-[40px] px-3 py-2 rounded-lg hover:bg-white/10 flex items-center gap-3 text-left transition-colors"
              >
                <ExternalLink className="w-4 h-4 text-[var(--text-secondary)]" />
                Open on YouTube Music
              </a>
            )}
          </div>
        ) : (
          <div className="p-2 space-y-2.5">
            <div className="flex items-center gap-2 pb-1.5 border-b border-white/10">
              <button
                type="button"
                onClick={() => setShowPlaylistPicker(false)}
                aria-label="Back to options"
                className="w-7 h-7 rounded-full flex items-center justify-center hover:bg-white/10"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="text-xs font-bold flex items-center gap-1.5">
                <ListMusic className="w-3.5 h-3.5 text-[var(--accent)]" />
                Add to playlist
              </span>
            </div>

            <div className="flex gap-1.5">
              <input
                type="text"
                value={newPlaylistName}
                onChange={(e) => setNewPlaylistName(e.target.value)}
                placeholder="New playlist..."
                className="flex-1 min-w-0 h-9 px-2.5 rounded-lg bg-[var(--surface)] border border-[var(--stroke)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
              />
              <button
                type="button"
                onClick={() => void handleCreateAndAdd()}
                className="h-9 px-2.5 rounded-lg bg-[var(--accent)] text-[var(--on-accent)] text-xs font-bold shrink-0"
              >
                Add
              </button>
            </div>

            <div className="space-y-0.5 max-h-52 overflow-y-auto">
              {playlists.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)] py-3 text-center">
                  No playlists yet.
                </p>
              ) : (
                playlists.map((pl) => (
                  <button
                    key={pl.id}
                    type="button"
                    onClick={() => {
                      void addSongToPlaylist(pl.id, song);
                      onClose();
                    }}
                    className="w-full min-h-[40px] flex items-center gap-2.5 px-2 py-1.5 rounded-lg hover:bg-white/10 text-left"
                  >
                    <Artwork
                      src={pl.artworkUrl || pl.songs[0]?.artworkUrl}
                      alt={pl.name}
                      className="w-8 h-8"
                      rounded="md"
                    />
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-medium text-[var(--text-primary)] truncate">
                        {pl.name}
                      </p>
                      <p className="text-[10px] text-[var(--text-muted)]">
                        {pl.songs.length} songs
                      </p>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
