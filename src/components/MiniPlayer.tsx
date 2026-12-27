import { Heart, Loader2, Pause, PictureInPicture2, Play, SkipForward } from 'lucide-react';
import { useBeatzz } from '../store/BeatzzContext.tsx';
import { Artwork } from './Artwork.tsx';

export function MiniPlayer() {
  const {
    currentSong,
    isPlaying,
    isBuffering,
    positionMs,
    durationMs,
    togglePlayPause,
    playNext,
    isFavorite,
    toggleFavorite,
    setNowPlayingOpen,
    pipWindow,
    pipSupported,
    togglePip,
  } = useBeatzz();

  if (!currentSong) return null;

  const progressPct =
    durationMs > 0 ? Math.min(100, Math.max(0, (positionMs / durationMs) * 100)) : 0;
  const fav = isFavorite(currentSong.id);

  return (
    <div
      className="fixed z-30 left-3 right-3 bottom-[68px] md:bottom-4 md:left-[16.5rem] lg:left-[17.5rem] md:right-6"
      role="region"
      aria-label="Mini Player"
    >
      <div
        className="relative overflow-hidden rounded-2xl border border-white/15 dark:border-white/12 shadow-[0_12px_40px_rgba(0,0,0,0.35)] backdrop-blur-2xl backdrop-saturate-150"
        style={{
          backgroundColor: 'color-mix(in srgb, var(--surface-elevated) 46%, transparent)',
          WebkitBackdropFilter: 'blur(24px) saturate(150%)',
        }}
      >
        {/* Top thin progress bar */}
        <div className="h-0.5 w-full bg-[var(--surface-high)]/45">
          <div
            className="h-full bg-[var(--accent)] transition-[width] duration-200"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        <div className="flex items-center gap-3 px-3 py-2">
          <button
            type="button"
            onClick={() => setNowPlayingOpen(true)}
            className="flex-1 min-w-0 flex items-center gap-3 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] rounded-xl"
            aria-label={`Open Now Playing for ${currentSong.title}`}
          >
            <Artwork
              src={currentSong.artworkUrl}
              alt={currentSong.title}
              className="w-11 h-11"
              rounded="lg"
            />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-[var(--text-primary)] truncate">
                {currentSong.title}
              </p>
              <p className="text-xs text-[var(--text-secondary)] truncate">
                {currentSong.artist}
              </p>
            </div>
          </button>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => void toggleFavorite(currentSong)}
              aria-label={fav ? 'Remove from favorites' : 'Add to favorites'}
              className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full ${
                fav ? 'text-[var(--rose)]' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Heart className={`w-5 h-5 ${fav ? 'fill-current' : ''}`} />
            </button>

            <button
              type="button"
              onClick={() => void togglePlayPause()}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full bg-[var(--accent)] text-[var(--on-accent)] shadow"
            >
              {isBuffering ? (
                <Loader2 className="w-5 h-5 animate-spin" />
              ) : isPlaying ? (
                <Pause className="w-5 h-5 fill-current" />
              ) : (
                <Play className="w-5 h-5 fill-current ml-0.5" />
              )}
            </button>

            <button
              type="button"
              onClick={() => void playNext()}
              aria-label="Next track"
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-[var(--text-primary)] hover:bg-[var(--surface-high)]"
            >
              <SkipForward className="w-5 h-5" />
            </button>

            {pipSupported && (
              <button
                type="button"
                onClick={() => void togglePip()}
                aria-label={pipWindow ? 'Close floating mini player' : 'Open floating mini player'}
                title={pipWindow ? 'Close floating mini player' : 'Pop out floating mini player'}
                className={`hidden sm:flex min-w-[44px] min-h-[44px] items-center justify-center rounded-full transition-colors ${
                  pipWindow
                    ? 'text-[var(--accent)] bg-[var(--accent-container)]/60'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-high)]'
                }`}
              >
                <PictureInPicture2 className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
