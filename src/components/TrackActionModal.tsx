import { useState } from 'react';
import {
  Check,
  Download,
  Heart,
  ListEnd,
  ListMusic,
  ListPlus,
  Plus,
  Radio,
  X,
} from 'lucide-react';
import type { Song } from '../types/music.ts';
import { useBeatzz } from '../store/BeatzzContext.tsx';
import { Artwork } from './Artwork.tsx';
import { getSongBadge } from '../utils/normalize.ts';

interface TrackActionModalProps {
  song: Song | null;
  onClose: () => void;
}

export function TrackActionModal({ song, onClose }: TrackActionModalProps) {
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
    showToast,
  } = useBeatzz();

  const [showPlaylistPicker, setShowPlaylistPicker] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState('');

  if (!song) return null;

  const fav = isFavorite(song.id);
  const offline = isOfflineSaved(song.id) || song.isOfflineSaved;
  const badge = getSongBadge(song);

  const handleCreateAndAdd = async () => {
    if (!newPlaylistName.trim()) return;
    const pl = await createPlaylist(newPlaylistName.trim(), undefined, [song]);
    showToast(`Created "${pl.name}" with "${song.title}"`, 'success');
    setNewPlaylistName('');
    setShowPlaylistPicker(false);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-sm p-0 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Track options for ${song.title}`}
    >
      <div
        className="w-full sm:max-w-md bg-[var(--surface)] border border-[var(--stroke)] rounded-t-3xl sm:rounded-2xl p-5 shadow-2xl max-h-[85vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 pb-4 border-b border-[var(--stroke)]">
          <Artwork src={song.artworkUrl} alt={song.title} className="w-14 h-14" rounded="xl" />
          <div className="flex-1 min-w-0">
            <h3 className="font-semibold text-[var(--text-primary)] truncate">{song.title}</h3>
            <p className="text-sm text-[var(--text-secondary)] truncate">{song.artist}</p>
            {badge && (
              <span className="inline-block mt-1 text-[10px] font-semibold px-2 py-0.5 rounded bg-[var(--surface-elevated)] text-[var(--text-secondary)] border border-[var(--stroke)]">
                {badge.label}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close track menu"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {!showPlaylistPicker ? (
          <div className="mt-3 space-y-1">
            <button
              type="button"
              onClick={() => {
                addToQueue(song, true);
                onClose();
              }}
              className="w-full min-h-[48px] flex items-center gap-3 px-3 rounded-xl hover:bg-[var(--surface-elevated)] text-left text-sm font-medium text-[var(--text-primary)]"
            >
              <ListPlus className="w-5 h-5 text-[var(--accent)]" />
              Play Next
            </button>

            <button
              type="button"
              onClick={() => {
                addToQueue(song, false);
                onClose();
              }}
              className="w-full min-h-[48px] flex items-center gap-3 px-3 rounded-xl hover:bg-[var(--surface-elevated)] text-left text-sm font-medium text-[var(--text-primary)]"
            >
              <ListEnd className="w-5 h-5 text-[var(--accent)]" />
              Add to Queue
            </button>

            <button
              type="button"
              onClick={() => setShowPlaylistPicker(true)}
              className="w-full min-h-[48px] flex items-center gap-3 px-3 rounded-xl hover:bg-[var(--surface-elevated)] text-left text-sm font-medium text-[var(--text-primary)]"
            >
              <ListMusic className="w-5 h-5 text-[var(--accent)]" />
              Add to Playlist
            </button>

            <button
              type="button"
              onClick={() => {
                void toggleFavorite(song);
                onClose();
              }}
              className="w-full min-h-[48px] flex items-center gap-3 px-3 rounded-xl hover:bg-[var(--surface-elevated)] text-left text-sm font-medium text-[var(--text-primary)]"
            >
              <Heart className={`w-5 h-5 ${fav ? 'fill-[var(--rose)] text-[var(--rose)]' : 'text-[var(--accent)]'}`} />
              {fav ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
            </button>

            {!song.isLocal && song.source !== 'ONLINE_YTMUSIC' && song.source !== 'ONLINE_MUSICBRAINZ' && (
              <button
                type="button"
                onClick={() => {
                  void toggleOfflineSave(song);
                  onClose();
                }}
                className="w-full min-h-[48px] flex items-center gap-3 px-3 rounded-xl hover:bg-[var(--surface-elevated)] text-left text-sm font-medium text-[var(--text-primary)]"
              >
                {offline ? (
                  <Check className="w-5 h-5 text-[var(--emerald)]" />
                ) : (
                  <Download className="w-5 h-5 text-[var(--accent)]" />
                )}
                {offline ? 'Remove Offline Download' : 'Save for Offline Playback'}
              </button>
            )}

            {song.albumId && song.album && (
              <button
                type="button"
                onClick={() => {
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
                className="w-full min-h-[48px] flex items-center gap-3 px-3 rounded-xl hover:bg-[var(--surface-elevated)] text-left text-sm font-medium text-[var(--text-primary)]"
              >
                <Radio className="w-5 h-5 text-[var(--accent)]" />
                View Album: {song.album}
              </button>
            )}
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-semibold text-[var(--text-primary)]">Choose a Playlist</h4>
              <button
                type="button"
                onClick={() => setShowPlaylistPicker(false)}
                className="text-xs font-medium text-[var(--accent)] hover:underline"
              >
                Back
              </button>
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={newPlaylistName}
                onChange={(e) => setNewPlaylistName(e.target.value)}
                placeholder="New playlist name..."
                className="flex-1 min-h-[44px] px-3 rounded-xl bg-[var(--surface-elevated)] border border-[var(--stroke)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
              />
              <button
                type="button"
                onClick={() => void handleCreateAndAdd()}
                className="min-h-[44px] px-4 rounded-xl bg-[var(--accent)] text-[var(--on-accent)] text-sm font-semibold flex items-center gap-1"
              >
                <Plus className="w-4 h-4" /> Create
              </button>
            </div>

            <div className="space-y-1 max-h-56 overflow-y-auto">
              {playlists.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)] py-3 text-center">
                  No playlists yet. Create one above!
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
                    className="w-full min-h-[48px] flex items-center gap-3 px-3 py-2 rounded-xl hover:bg-[var(--surface-elevated)] text-left"
                  >
                    <Artwork src={pl.artworkUrl || pl.songs[0]?.artworkUrl} alt={pl.name} className="w-10 h-10" rounded="lg" />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-[var(--text-primary)] truncate">{pl.name}</p>
                      <p className="text-xs text-[var(--text-muted)]">{pl.songs.length} songs</p>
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
