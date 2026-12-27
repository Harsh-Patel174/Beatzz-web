import { createPortal } from 'react-dom';
import {
  Check,
  Heart,
  Loader2,
  Maximize2,
  Pause,
  Play,
  Plus,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useRef } from 'react';
import { useBeatzz } from '../store/BeatzzContext.tsx';
import { formatDuration } from '../utils/normalize.ts';
import { Artwork } from './Artwork.tsx';

export function PictureInPicturePortal() {
  const {
    pipWindow,
    closePip,
    currentSong,
    isPlaying,
    isBuffering,
    positionMs,
    durationMs,
    volume,
    shuffle,
    repeatMode,
    togglePlayPause,
    playNext,
    playPrevious,
    seekToMs,
    setVolume,
    toggleShuffle,
    cycleRepeatMode,
    isFavorite,
    toggleFavorite,
    setNowPlayingOpen,
  } = useBeatzz();

  const lastVolRef = useRef(0.9);

  if (!pipWindow || !currentSong) return null;

  const fav = isFavorite(currentSong.id);
  const progressPct =
    durationMs > 0 ? Math.min(100, Math.max(0, (positionMs / durationMs) * 100)) : 0;

  const handleReturnToTab = () => {
    window.focus();
    setNowPlayingOpen(true);
    closePip();
  };

  return createPortal(
    <div className="h-screen w-screen flex flex-col bg-[#121214] text-white select-none overflow-hidden">
      {/* Main Artwork Card with Hover Controls Overlay */}
      <div className="relative flex-1 min-h-0 m-2.5 mb-1.5 rounded-xl overflow-hidden group bg-[#1E1E1E] shadow-xl border border-white/10">
        <Artwork
          src={currentSong.artworkUrl}
          alt={currentSong.title}
          className="w-full h-full"
          rounded="xl"
        />

        {/* Subtle resting progress bar along bottom edge when not hovered */}
        <div className="absolute inset-x-0 bottom-0 h-1 bg-white/20 group-hover:opacity-0 transition-opacity">
          <div className="h-full bg-white" style={{ width: `${progressPct}%` }} />
        </div>

        {/* Hover / Focus Controls Scrim */}
        <div className="absolute inset-0 bg-black/60 backdrop-blur-[2px] opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity duration-200 flex flex-col justify-between p-3">
          {/* Top bar inside artwork */}
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-black/45 border border-white/15 text-[10px] font-bold tracking-wide text-white/90">
              Beatzz
            </span>
            <button
              type="button"
              onClick={handleReturnToTab}
              title="Back to Beatzz tab"
              aria-label="Back to Beatzz tab"
              className="w-8 h-8 rounded-full bg-black/45 hover:bg-black/70 flex items-center justify-center text-white/90 transition-colors"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Center Transport Controls */}
          <div className="flex items-center justify-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => {
                if (volume > 0) {
                  lastVolRef.current = volume;
                  setVolume(0);
                } else {
                  setVolume(lastVolRef.current || 0.85);
                }
              }}
              aria-label={volume === 0 ? 'Unmute' : 'Mute'}
              className="w-8 h-8 flex items-center justify-center rounded-full text-white/85 hover:text-white hover:bg-white/10 transition-colors"
            >
              {volume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={toggleShuffle}
              aria-label="Toggle shuffle"
              className={`relative w-8 h-8 flex items-center justify-center rounded-full hover:bg-white/10 transition-colors ${
                shuffle ? 'text-[#3DD68C]' : 'text-white/85 hover:text-white'
              }`}
            >
              <Shuffle className="w-4 h-4" />
              {shuffle && (
                <span className="absolute bottom-0.5 w-1 h-1 rounded-full bg-[#3DD68C]" />
              )}
            </button>

            <button
              type="button"
              onClick={() => void playPrevious()}
              aria-label="Previous track"
              className="w-9 h-9 flex items-center justify-center rounded-full text-white hover:bg-white/10 transition-colors"
            >
              <SkipBack className="w-5 h-5 fill-current" />
            </button>

            <button
              type="button"
              onClick={() => void togglePlayPause()}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="w-12 h-12 rounded-full bg-white text-[#121214] flex items-center justify-center shadow-xl hover:scale-105 transition-transform"
            >
              {isBuffering ? (
                <Loader2 className="w-6 h-6 animate-spin" />
              ) : isPlaying ? (
                <Pause className="w-6 h-6 fill-current" />
              ) : (
                <Play className="w-6 h-6 fill-current ml-0.5" />
              )}
            </button>

            <button
              type="button"
              onClick={() => void playNext()}
              aria-label="Next track"
              className="w-9 h-9 flex items-center justify-center rounded-full text-white hover:bg-white/10 transition-colors"
            >
              <SkipForward className="w-5 h-5 fill-current" />
            </button>

            <button
              type="button"
              onClick={cycleRepeatMode}
              aria-label={`Repeat mode: ${repeatMode}`}
              className={`relative w-8 h-8 flex items-center justify-center rounded-full hover:bg-white/10 transition-colors ${
                repeatMode !== 'off' ? 'text-[#3DD68C]' : 'text-white/85 hover:text-white'
              }`}
            >
              {repeatMode === 'one' ? (
                <Repeat1 className="w-4 h-4" />
              ) : (
                <Repeat className="w-4 h-4" />
              )}
              {repeatMode !== 'off' && (
                <span className="absolute bottom-0.5 w-1 h-1 rounded-full bg-[#3DD68C]" />
              )}
            </button>

            <button
              type="button"
              onClick={() => void toggleFavorite(currentSong)}
              aria-label={fav ? 'Unlike track' : 'Like track'}
              className={`w-8 h-8 flex items-center justify-center rounded-full hover:bg-white/10 transition-colors ${
                fav ? 'text-[#FF6B8B]' : 'text-white/85 hover:text-white'
              }`}
            >
              <Heart className={`w-4 h-4 ${fav ? 'fill-current' : ''}`} />
            </button>
          </div>

          {/* Bottom Seekbar & Timestamps */}
          <div className="space-y-1">
            <div className="flex justify-between text-[11px] font-medium tabular-nums text-white/90">
              <span>{formatDuration(positionMs)}</span>
              <span>{durationMs > 0 ? formatDuration(durationMs) : '--:--'}</span>
            </div>
            <input
              type="range"
              min={0}
              max={Math.max(durationMs, 1000)}
              value={Math.min(positionMs, Math.max(durationMs, 1000))}
              onChange={(e) => seekToMs(Number(e.target.value))}
              aria-label="Seek position"
              style={{ '--slider-pct': `${progressPct}%` } as React.CSSProperties}
              className="beatzz-progress-slider w-full"
            />
          </div>
        </div>
      </div>

      {/* Bottom Title / Artist / Save Button */}
      <div className="px-3 pb-2.5 pt-1 flex items-center justify-between gap-2.5 shrink-0">
        <button
          type="button"
          onClick={handleReturnToTab}
          className="min-w-0 flex-1 text-left focus:outline-none"
          title="Click to return to Beatzz"
        >
          <p className="text-sm font-bold text-white truncate">{currentSong.title}</p>
          <p className="text-xs text-white/70 truncate">{currentSong.artist}</p>
        </button>

        <button
          type="button"
          onClick={() => void toggleFavorite(currentSong)}
          aria-label={fav ? 'Saved in Liked Songs' : 'Save to Liked Songs'}
          title={fav ? 'Saved in Liked Songs' : 'Save to Liked Songs'}
          className={`w-8 h-8 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
            fav
              ? 'bg-[#3DD68C] border-[#3DD68C] text-[#121214]'
              : 'border-white/70 text-white hover:border-white hover:bg-white/10'
          }`}
        >
          {fav ? <Check className="w-4 h-4 stroke-[2.5]" /> : <Plus className="w-4 h-4" />}
        </button>
      </div>
    </div>,
    pipWindow.document.body
  );
}
