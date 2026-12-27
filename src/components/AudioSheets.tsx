import { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Clock,
  Sliders,
  Trash2,
  X,
} from 'lucide-react';
import { AUDIO_QUALITY_OPTIONS } from '../types/music.ts';
import { EQ_PRESETS } from '../audio/AudioEngine.ts';
import { formatDuration } from '../utils/normalize.ts';
import { useBeatzz } from '../store/BeatzzContext.tsx';
import { Artwork } from './Artwork.tsx';

export function EqualizerSheet() {
  const { eqOpen, setEqOpen, eqSettings, updateEqSettings } = useBeatzz();
  if (!eqOpen) return null;

  const applyPreset = (name: string) => {
    const preset = EQ_PRESETS[name];
    if (!preset) return;
    updateEqSettings({
      ...eqSettings,
      enabled: true,
      preset: name,
      bassBoost: preset.bassBoost,
      loudnessCompressor: preset.compressor,
      bands: eqSettings.bands.map((b, i) => ({ ...b, gainDb: preset.bands[i] ?? 0 })),
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-sm p-0 sm:p-4"
      onClick={() => setEqOpen(false)}
      role="dialog"
      aria-modal="true"
      aria-label="Equalizer and Audio FX"
    >
      <div
        className="w-full sm:max-w-lg bg-[var(--surface)] border border-[var(--stroke)] rounded-t-3xl sm:rounded-2xl p-5 shadow-2xl space-y-5 max-h-[85vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-3 border-b border-[var(--stroke)]">
          <div className="flex items-center gap-2.5">
            <Sliders className="w-5 h-5 text-[var(--accent)]" />
            <h3 className="font-display font-bold text-base text-[var(--text-primary)]">
              Equalizer &amp; Audio FX
            </h3>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              role="switch"
              aria-checked={eqSettings.enabled}
              onClick={() => updateEqSettings({ ...eqSettings, enabled: !eqSettings.enabled })}
              className={`min-h-[38px] px-3.5 rounded-full text-xs font-bold transition-colors ${
                eqSettings.enabled
                  ? 'bg-[var(--accent)] text-[var(--on-accent)]'
                  : 'bg-[var(--surface-elevated)] text-[var(--text-secondary)]'
              }`}
            >
              {eqSettings.enabled ? 'ON' : 'OFF'}
            </button>
            <button
              type="button"
              onClick={() => setEqOpen(false)}
              aria-label="Close Equalizer"
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)]"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Presets */}
        <div className="flex flex-wrap gap-2">
          {Object.keys(EQ_PRESETS).map((name) => {
            const active = eqSettings.preset === name && eqSettings.enabled;
            return (
              <button
                key={name}
                type="button"
                onClick={() => applyPreset(name)}
                className={`min-h-[38px] px-3.5 rounded-full text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-[var(--accent)] text-[var(--on-accent)]'
                    : 'bg-[var(--surface-elevated)] border border-[var(--stroke)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {name}
              </button>
            );
          })}
        </div>

        {/* Multi-band Sliders */}
        <div className="space-y-3">
          {eqSettings.bands.map((band, idx) => (
            <div key={band.frequency} className="flex items-center gap-3">
              <span className="w-16 text-xs font-medium text-[var(--text-secondary)] tabular-nums">
                {band.label}
              </span>
              <input
                type="range"
                min={-12}
                max={12}
                step={0.5}
                value={band.gainDb}
                disabled={!eqSettings.enabled}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  const nextBands = eqSettings.bands.map((b, i) =>
                    i === idx ? { ...b, gainDb: val } : b
                  );
                  updateEqSettings({ ...eqSettings, preset: 'Custom', bands: nextBands });
                }}
                aria-label={`${band.label} gain`}
                className="beatzz-slider flex-1"
              />
              <span className="w-12 text-right text-xs tabular-nums text-[var(--text-primary)]">
                {band.gainDb > 0 ? `+${band.gainDb}` : band.gainDb} dB
              </span>
            </div>
          ))}
        </div>

        {/* Bass Boost & Compressor */}
        <div className="pt-3 border-t border-[var(--stroke)] space-y-3">
          <div className="flex items-center gap-3">
            <span className="w-24 text-xs font-semibold text-[var(--text-primary)]">Bass Boost</span>
            <input
              type="range"
              min={0}
              max={12}
              step={0.5}
              value={eqSettings.bassBoost}
              disabled={!eqSettings.enabled}
              onChange={(e) =>
                updateEqSettings({ ...eqSettings, bassBoost: Number(e.target.value) })
              }
              aria-label="Bass Boost"
              className="beatzz-slider flex-1"
            />
            <span className="w-12 text-right text-xs tabular-nums text-[var(--accent)]">
              +{eqSettings.bassBoost} dB
            </span>
          </div>

          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-medium text-[var(--text-primary)]">Loudness Compressor</p>
              <p className="text-xs text-[var(--text-muted)]">Balances quiet &amp; loud dynamics</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={eqSettings.loudnessCompressor}
              onClick={() =>
                updateEqSettings({
                  ...eqSettings,
                  enabled: true,
                  loudnessCompressor: !eqSettings.loudnessCompressor,
                })
              }
              className={`min-h-[38px] px-3.5 rounded-full text-xs font-semibold ${
                eqSettings.loudnessCompressor && eqSettings.enabled
                  ? 'bg-[var(--emerald)] text-[#181818]'
                  : 'bg-[var(--surface-elevated)] text-[var(--text-secondary)]'
              }`}
            >
              {eqSettings.loudnessCompressor ? 'Active' : 'Off'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function SleepTimerSheet() {
  const {
    sleepTimerOpen,
    setSleepTimerOpen,
    sleepTimer,
    setSleepTimerMinutes,
    setSleepTimerEndOfTrack,
    cancelSleepTimer,
  } = useBeatzz();
  const [customMin, setCustomMin] = useState('25');

  if (!sleepTimerOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-sm p-0 sm:p-4"
      onClick={() => setSleepTimerOpen(false)}
      role="dialog"
      aria-modal="true"
      aria-label="Sleep Timer"
    >
      <div
        className="w-full sm:max-w-sm bg-[var(--surface)] border border-[var(--stroke)] rounded-t-3xl sm:rounded-2xl p-5 shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-3 border-b border-[var(--stroke)]">
          <div className="flex items-center gap-2">
            <Clock className="w-5 h-5 text-[var(--accent)]" />
            <h3 className="font-display font-bold text-base text-[var(--text-primary)]">
              Sleep Timer
            </h3>
          </div>
          <button
            type="button"
            onClick={() => setSleepTimerOpen(false)}
            aria-label="Close Sleep Timer"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {sleepTimer.active && (
          <div className="p-3 rounded-xl bg-[var(--emerald)]/15 border border-[var(--emerald)]/30 flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--emerald)]">
              {sleepTimer.mode === 'end_of_track'
                ? 'Pausing after current track'
                : `Remaining: ${formatDuration(sleepTimer.remainingMs)}`}
            </span>
            <button
              type="button"
              onClick={cancelSleepTimer}
              className="text-xs font-bold text-[var(--rose)] hover:underline"
            >
              Cancel
            </button>
          </div>
        )}

        <div className="grid grid-cols-3 gap-2">
          {[5, 15, 30, 45, 60].map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => {
                setSleepTimerMinutes(m);
                setSleepTimerOpen(false);
              }}
              className="min-h-[44px] rounded-xl bg-[var(--surface-elevated)] border border-[var(--stroke)] text-sm font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-high)]"
            >
              {m} min
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              setSleepTimerEndOfTrack();
              setSleepTimerOpen(false);
            }}
            className="min-h-[44px] px-2 rounded-xl bg-[var(--accent-container)] text-[var(--accent)] text-xs font-semibold"
          >
            Track End
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            const n = Number(customMin);
            if (Number.isFinite(n) && n >= 1) {
              setSleepTimerMinutes(Math.round(n));
              setSleepTimerOpen(false);
            }
          }}
          className="flex gap-2 pt-1"
        >
          <input
            type="number"
            min={1}
            max={480}
            value={customMin}
            onChange={(e) => setCustomMin(e.target.value)}
            aria-label="Custom minutes"
            className="flex-1 min-h-[44px] px-3 rounded-xl bg-[var(--surface-elevated)] border border-[var(--stroke)] text-sm text-[var(--text-primary)]"
          />
          <button
            type="submit"
            className="min-h-[44px] px-4 rounded-xl bg-[var(--accent)] text-[var(--on-accent)] text-sm font-semibold"
          >
            Set Min
          </button>
        </form>
      </div>
    </div>
  );
}

export function QualityPickerSheet() {
  const { qualityPickerOpen, setQualityPickerOpen, preferredQuality, setPreferredQuality } =
    useBeatzz();
  if (!qualityPickerOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-sm p-0 sm:p-4"
      onClick={() => setQualityPickerOpen(false)}
      role="dialog"
      aria-modal="true"
      aria-label="Audio Quality Picker"
    >
      <div
        className="w-full sm:max-w-sm bg-[var(--surface)] border border-[var(--stroke)] rounded-t-3xl sm:rounded-2xl p-5 shadow-2xl space-y-3"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-3 border-b border-[var(--stroke)]">
          <h3 className="font-display font-bold text-base text-[var(--text-primary)]">
            Audio Quality
          </h3>
          <button
            type="button"
            onClick={() => setQualityPickerOpen(false)}
            aria-label="Close quality picker"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-[var(--text-secondary)]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-2">
          {AUDIO_QUALITY_OPTIONS.map((opt) => {
            const active = preferredQuality === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  void setPreferredQuality(opt.id);
                  setQualityPickerOpen(false);
                }}
                className={`w-full min-h-[56px] p-3 rounded-xl border flex items-center justify-between text-left ${
                  active
                    ? 'bg-[var(--accent-container)]/60 border-[var(--accent)]'
                    : 'bg-[var(--surface-elevated)] border-[var(--stroke)]'
                }`}
              >
                <div>
                  <p className="text-sm font-semibold text-[var(--text-primary)]">{opt.label}</p>
                  <p className="text-xs text-[var(--text-secondary)]">{opt.description}</p>
                </div>
                {active && <Check className="w-5 h-5 text-[var(--accent)] shrink-0" />}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function QueueDrawer() {
  const {
    queueOpen,
    setQueueOpen,
    queue,
    queueIndex,
    jumpToQueueIndex,
    removeFromQueue,
    moveQueueItem,
    clearQueue,
  } = useBeatzz();

  const [dragIdx, setDragIdx] = useState<number | null>(null);

  return (
    <div
      className={`fixed inset-0 z-50 flex justify-end bg-transparent transition-opacity duration-300 ${
        queueOpen ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0'
      }`}
      onClick={() => setQueueOpen(false)}
      role="dialog"
      aria-modal={queueOpen}
      aria-hidden={!queueOpen}
      aria-label="Playback Queue"
    >
      <div
        className={`w-full max-w-md bg-[var(--surface)] border-l border-[var(--stroke)] h-full flex flex-col shadow-2xl transform transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          queueOpen ? 'translate-x-0' : 'translate-x-full'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--stroke)]">
          <div>
            <h3 className="font-display font-bold text-lg text-[var(--text-primary)]">
              Up Next ({queue.length})
            </h3>
            <p className="text-xs text-[var(--text-muted)]">Drag or use arrows to reorder</p>
          </div>
          <div className="flex items-center gap-2">
            {queue.length > 0 && (
              <button
                type="button"
                onClick={clearQueue}
                className="min-h-[38px] px-3 rounded-lg text-xs font-semibold text-[var(--rose)] hover:bg-[var(--rose)]/10"
              >
                Clear
              </button>
            )}
            <button
              type="button"
              onClick={() => setQueueOpen(false)}
              aria-label="Close queue drawer"
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)]"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-1">
          {queue.length === 0 ? (
            <p className="text-sm text-[var(--text-muted)] text-center py-12">
              Your queue is empty.
            </p>
          ) : (
            queue.map((song, idx) => {
              const active = idx === queueIndex;
              return (
                <div
                  key={`${song.id}_${idx}`}
                  draggable
                  onDragStart={() => setDragIdx(idx)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    if (dragIdx !== null && dragIdx !== idx) {
                      moveQueueItem(dragIdx, idx);
                    }
                    setDragIdx(null);
                  }}
                  className={`flex items-center gap-2.5 p-2 rounded-xl border transition-colors ${
                    active
                      ? 'bg-[var(--accent-container)]/55 border-[var(--accent)]/40'
                      : 'border-transparent hover:bg-[var(--surface-elevated)]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => void jumpToQueueIndex(idx)}
                    className="flex-1 min-w-0 flex items-center gap-2.5 text-left min-h-[44px]"
                  >
                    <Artwork src={song.artworkUrl} alt={song.title} className="w-10 h-10" rounded="lg" />
                    <div className="min-w-0 flex-1">
                      <p
                        className={`text-sm font-medium truncate ${
                          active ? 'text-[var(--accent)]' : 'text-[var(--text-primary)]'
                        }`}
                      >
                        {song.title}
                      </p>
                      <p className="text-xs text-[var(--text-secondary)] truncate">{song.artist}</p>
                    </div>
                  </button>

                  <div className="flex items-center shrink-0">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveQueueItem(idx, idx - 1)}
                      aria-label={`Move ${song.title} up`}
                      className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-full text-[var(--text-muted)] hover:text-[var(--text-primary)] disabled:opacity-30"
                    >
                      <ArrowUp className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === queue.length - 1}
                      onClick={() => moveQueueItem(idx, idx + 1)}
                      aria-label={`Move ${song.title} down`}
                      className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-full text-[var(--text-muted)] hover:text-[var(--text-primary)] disabled:opacity-30"
                    >
                      <ArrowDown className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeFromQueue(idx)}
                      aria-label={`Remove ${song.title} from queue`}
                      className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-full text-[var(--text-muted)] hover:text-[var(--rose)]"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
