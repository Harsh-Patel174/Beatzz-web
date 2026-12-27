import { useState } from 'react';
import type { Song } from './types/music.ts';
import { BeatzzProvider, useBeatzz } from './store/BeatzzContext.tsx';
import { MobileBottomNav, SidebarRail } from './components/Navigation.tsx';
import { MiniPlayer } from './components/MiniPlayer.tsx';
import { NowPlayingOverlay } from './components/NowPlayingOverlay.tsx';
import {
  EqualizerSheet,
  QualityPickerSheet,
  QueueDrawer,
  SleepTimerSheet,
} from './components/AudioSheets.tsx';
import { TrackActionModal } from './components/TrackActionModal.tsx';
import { PictureInPicturePortal } from './components/PictureInPicturePlayer.tsx';
import { SharedPlaylistPreviewModal } from './components/SharedPlaylistPreviewModal.tsx';
import { HomePage } from './pages/HomePage.tsx';
import { SearchPage } from './pages/SearchPage.tsx';
import { LibraryPage } from './pages/LibraryPage.tsx';
import { DetailPage } from './pages/DetailPage.tsx';
import { ProfilePage } from './pages/ProfilePage.tsx';

function BeatzzShell() {
  const { activeTab, setActiveTab, closeDetail, detailView, currentSong, toasts } = useBeatzz();
  const [menuState, setMenuState] = useState<{ song: Song; anchorRect?: DOMRect } | null>(null);
  const handleOpenMenu = (song: Song, anchorRect?: DOMRect) => {
    setMenuState({ song, anchorRect });
  };

  return (
    <div className="min-h-screen flex bg-[var(--bg)] text-[var(--text-primary)]">
      {/* Left Navigation Rail (desktop/tablet) */}
      <SidebarRail />

      {/* Main Content Area */}
      <main
        className={`flex-1 min-w-0 px-4 sm:px-6 lg:px-8 pt-4 md:pt-6 ${
          currentSong ? 'pb-36 md:pb-28' : 'pb-24 md:pb-10'
        }`}
      >
        {/* Mobile Brand Header */}
        <div className="md:hidden flex items-center justify-between mb-4">
          <button
            type="button"
            onClick={() => {
              closeDetail();
              setActiveTab('home');
            }}
            className="flex items-center gap-2.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] rounded-xl"
          >
            <img
              src="/beatzz-logo.webp"
              alt="Beatzz logo"
              className="w-8 h-8 rounded-lg object-cover shadow-sm"
            />
            <span className="font-display text-lg font-extrabold tracking-tight text-[var(--text-primary)]">
              Beatzz
            </span>
          </button>
        </div>

        <div className="max-w-7xl mx-auto">
          {detailView ? (
            <DetailPage onOpenMenu={handleOpenMenu} />
          ) : activeTab === 'home' ? (
            <HomePage onOpenMenu={handleOpenMenu} />
          ) : activeTab === 'search' ? (
            <SearchPage onOpenMenu={handleOpenMenu} />
          ) : activeTab === 'library' ? (
            <LibraryPage onOpenMenu={handleOpenMenu} />
          ) : (
            <ProfilePage />
          )}
        </div>
      </main>

      {/* Mobile Bottom Navigation */}
      <MobileBottomNav />

      {/* Floating Mini Player */}
      <MiniPlayer />

      {/* Full-Screen Now Playing Overlay */}
      <NowPlayingOverlay onOpenMenu={handleOpenMenu} />

      {/* Document Picture-in-Picture Floating Popup */}
      <PictureInPicturePortal />

      {/* Direct Shared Beatzz Playlist Link Preview */}
      <SharedPlaylistPreviewModal />

      {/* Audio & Track Modals */}
      <EqualizerSheet />
      <SleepTimerSheet />
      <QualityPickerSheet />
      <QueueDrawer />
      <TrackActionModal
        song={menuState?.song ?? null}
        anchorRect={menuState?.anchorRect}
        onClose={() => setMenuState(null)}
      />

      {/* Toast Notifications */}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="fixed top-4 right-4 z-[60] flex flex-col gap-2 max-w-xs w-full pointer-events-none"
        >
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`px-4 py-3 rounded-xl border shadow-xl text-xs font-semibold backdrop-blur-md ${
                t.tone === 'error'
                  ? 'bg-[var(--rose)]/90 text-white border-[var(--rose)]'
                  : t.tone === 'success'
                    ? 'bg-[var(--emerald)]/95 text-[#181818] border-[var(--emerald)]'
                    : 'bg-[var(--surface-elevated)]/95 text-[var(--text-primary)] border-[var(--stroke)]'
              }`}
            >
              {t.text}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <BeatzzProvider>
      <BeatzzShell />
    </BeatzzProvider>
  );
}
