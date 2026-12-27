import {
  Check,
  Download,
  Heart,
  ListPlus,
  MoreHorizontal,
  Pause,
  Play,
} from 'lucide-react';
import type { Song } from '../types/music.ts';
import { formatDuration, getSongBadge } from '../utils/normalize.ts';
import { useBeatzz } from '../store/BeatzzContext.tsx';
import { Artwork } from './Artwork.tsx';

interface SongRowProps {
  song: Song;
  index?: number;
  queueContext?: Song[];
  onOpenMenu?: (song: Song, anchorRect?: DOMRect) => void;
  showAlbum?: boolean;
  rightSlot?: React.ReactNode;
}

const BADGE_STYLES = {
  emerald: 'bg-[var(--emerald)]/15 text-[var(--emerald)] border-[var(--emerald)]/30',
  accent: 'bg-[var(--accent-container)] text-[var(--accent)] border-[var(--accent)]/30',
  amber: 'bg-[var(--amber)]/15 text-[var(--amber)] border-[var(--amber)]/30',
  neutral: 'bg-[var(--surface-high)] text-[var(--text-secondary)] border-[var(--stroke)]',
};

export function SongRow({
  song,
  index,
  queueContext,
  onOpenMenu,
  showAlbum = false,
  rightSlot,
}: SongRowProps) {
  const {
    currentSong,
    isPlaying,
    playSong,
    togglePlayPause,
    isFavorite,
    toggleFavorite,
    isOfflineSaved,
    toggleOfflineSave,
    addToQueue,
  } = useBeatzz();

  const isActive = currentSong?.id === song.id;
  const fav = isFavorite(song.id);
  const offline = isOfflineSaved(song.id) || song.isOfflineSaved;
  const badge = getSongBadge(song);

  const handlePlayClick = () => {
    if (isActive) {
      void togglePlayPause();
    } else {
      void playSong(song, queueContext, index);
    }
  };

  return (
    <div
      className={`group flex items-center gap-3 px-3 py-2 rounded-xl transition-colors border ${
        isActive
          ? 'bg-[var(--accent-container)]/45 border-[var(--accent)]/35'
          : 'border-transparent hover:bg-[var(--surface-elevated)]'
      }`}
    >
      {/* Index / Play button */}
      <button
        type="button"
        onClick={handlePlayClick}
        aria-label={isActive && isPlaying ? `Pause ${song.title}` : `Play ${song.title}`}
        className="relative w-12 h-12 min-w-[48px] flex items-center justify-center rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
      >
        <Artwork src={song.artworkUrl} alt={song.title} className="w-12 h-12" rounded="lg" />
        <span
          className={`absolute inset-0 flex items-center justify-center rounded-lg bg-black/55 text-white transition-opacity ${
            isActive ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'
          }`}
        >
          {isActive && isPlaying ? (
            <Pause className="w-5 h-5 fill-current" />
          ) : (
            <Play className="w-5 h-5 fill-current ml-0.5" />
          )}
        </span>
      </button>

      {/* Title & Artist */}
      <button
        type="button"
        onClick={handlePlayClick}
        className="flex-1 min-w-0 text-left py-1 focus:outline-none"
      >
        <div className="flex items-center gap-2 min-w-0">
          {typeof index === 'number' && (
            <span className="hidden sm:inline-block w-5 text-xs tabular-nums text-[var(--text-muted)] shrink-0">
              {index + 1}
            </span>
          )}
          <span
            className={`font-medium text-sm sm:text-[15px] truncate ${
              isActive ? 'text-[var(--accent)]' : 'text-[var(--text-primary)]'
            }`}
          >
            {song.title}
          </span>
          {badge && (
            <span
              className={`hidden sm:inline-flex items-center px-1.5 py-0.5 text-[10px] font-semibold tracking-wide rounded border shrink-0 ${BADGE_STYLES[badge.tone]}`}
            >
              {badge.label}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)] truncate mt-0.5">
          <span className="truncate">{song.artist}</span>
          {showAlbum && song.album && (
            <>
              <span aria-hidden="true">•</span>
              <span className="truncate text-[var(--text-muted)]">{song.album}</span>
            </>
          )}
          {song.year && (
            <>
              <span aria-hidden="true">•</span>
              <span className="text-[var(--text-muted)]">{song.year}</span>
            </>
          )}
        </div>
      </button>

      {/* Actions */}
      <div className="flex items-center gap-1 shrink-0">
        {rightSlot}
        <button
          type="button"
          onClick={() => void toggleFavorite(song)}
          aria-label={fav ? `Remove ${song.title} from favorites` : `Like ${song.title}`}
          className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
            fav
              ? 'text-[var(--rose)]'
              : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] sm:opacity-0 sm:group-hover:opacity-100'
          }`}
        >
          <Heart className={`w-4 h-4 ${fav ? 'fill-current' : ''}`} />
        </button>

        {!song.isLocal && song.source !== 'ONLINE_YTMUSIC' && song.source !== 'ONLINE_MUSICBRAINZ' && (
          <button
            type="button"
            onClick={() => void toggleOfflineSave(song)}
            aria-label={offline ? `Remove offline copy of ${song.title}` : `Save ${song.title} offline`}
            title={offline ? 'Saved offline' : 'Save offline'}
            className={`hidden md:flex min-w-[44px] min-h-[44px] items-center justify-center rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
              offline
                ? 'text-[var(--emerald)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] opacity-0 group-hover:opacity-100'
            }`}
          >
            {offline ? <Check className="w-4 h-4" /> : <Download className="w-4 h-4" />}
          </button>
        )}

        <button
          type="button"
          onClick={() => addToQueue(song)}
          aria-label={`Add ${song.title} to queue`}
          title="Add to queue"
          className="hidden md:flex min-w-[44px] min-h-[44px] items-center justify-center rounded-full text-[var(--text-muted)] hover:text-[var(--text-primary)] opacity-0 group-hover:opacity-100 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        >
          <ListPlus className="w-4 h-4" />
        </button>

        <span className="hidden sm:inline-block w-11 text-right text-xs tabular-nums text-[var(--text-muted)]">
          {song.durationMs > 0 ? formatDuration(song.durationMs) : '—'}
        </span>

        {onOpenMenu && (
          <button
            type="button"
            onClick={(e) => onOpenMenu(song, e.currentTarget.getBoundingClientRect())}
            aria-label={`More options for ${song.title}`}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-high)] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            <MoreHorizontal className="w-5 h-5" />
          </button>
        )}
      </div>
    </div>
  );
}
