import { Home, Library, ListMusic, Play, Plus, Search, User } from 'lucide-react';
import type { NavTab } from '../types/music.ts';
import { useBeatzz } from '../store/BeatzzContext.tsx';
import { Artwork } from './Artwork.tsx';

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: typeof Home }> = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'search', label: 'Search', icon: Search },
  { id: 'library', label: 'Library', icon: Library },
  { id: 'profile', label: 'Profile', icon: User },
];

export function SidebarRail() {
  const {
    activeTab,
    setActiveTab,
    detailView,
    closeDetail,
    playlists,
    openDetail,
    playSong,
    authUser,
  } = useBeatzz();

  const handleSelect = (tab: NavTab) => {
    closeDetail();
    setActiveTab(tab);
  };

  return (
    <aside
      className="hidden md:flex flex-col w-60 lg:w-64 shrink-0 bg-[var(--surface)] border-r border-[var(--stroke)] h-screen sticky top-0 select-none"
      aria-label="Primary Navigation"
    >
      {/* Brand Header */}
      <div className="flex items-center gap-3 px-5 py-5 border-b border-[var(--stroke)]/60">
        <img
          src="/beatzz-logo.webp"
          alt="Beatzz logo"
          className="w-10 h-10 rounded-xl object-cover shadow-sm shrink-0"
        />
        <div>
          <span className="font-display text-lg font-extrabold tracking-tight text-[var(--text-primary)]">
            Beatzz
          </span>
          <span className="block text-[11px] font-medium text-[var(--text-muted)]">
            Music Discovery
          </span>
        </div>
      </div>

      {/* Main Nav Links */}
      <nav className="p-3 space-y-1">
        {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
          const active = activeTab === id && (!detailView || id !== 'library');
          return (
            <button
              key={id}
              type="button"
              onClick={() => handleSelect(id)}
              aria-current={active ? 'page' : undefined}
              className={`w-full min-h-[44px] flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                active
                  ? 'bg-[var(--accent-container)] text-[var(--accent)]'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]'
              }`}
            >
              {id === 'profile' && authUser?.avatarUrl ? (
                <img
                  src={authUser.avatarUrl}
                  alt={authUser.fullName || 'Profile'}
                  referrerPolicy="no-referrer"
                  className="w-5 h-5 rounded-full object-cover shrink-0"
                />
              ) : (
                <Icon className="w-5 h-5 shrink-0" />
              )}
              <span className="truncate">{id === 'profile' && authUser?.fullName ? authUser.fullName : label}</span>
            </button>
          );
        })}
      </nav>

      {/* Quick Playlists */}
      <div className="flex-1 flex flex-col min-h-0 px-3 pt-2 pb-24 border-t border-[var(--stroke)]/60">
        <div className="px-2 py-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <ListMusic className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
            <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] truncate">
              Your Playlists
            </span>
            {playlists.length > 0 && (
              <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-[var(--surface-elevated)] text-[var(--text-secondary)]">
                {playlists.length}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              closeDetail();
              setActiveTab('library');
            }}
            aria-label="Open Library playlists"
            title="Manage playlists in Library"
            className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto pr-0.5 space-y-1">
          {playlists.length === 0 ? (
            <div className="mx-1 mt-1 p-3 rounded-xl bg-[var(--surface-elevated)]/60 border border-[var(--stroke)]/50 text-center space-y-1.5">
              <p className="text-xs font-medium text-[var(--text-secondary)]">
                No playlists yet
              </p>
              <p className="text-[11px] text-[var(--text-muted)]">
                Create or import a playlist in Library.
              </p>
            </div>
          ) : (
            playlists.map((pl) => {
              const isSelected =
                detailView?.type === 'playlist' &&
                Boolean(detailView.isUserPlaylist) &&
                detailView.id === pl.id;
              const cover = pl.artworkUrl || pl.songs[0]?.artworkUrl;
              const countLabel = `${pl.songs.length} ${pl.songs.length === 1 ? 'song' : 'songs'}`;
              const subtitle = pl.importedFrom ? `${countLabel} • ${pl.importedFrom}` : countLabel;

              return (
                <div
                  key={pl.id}
                  className={`group flex items-center gap-2.5 p-1.5 rounded-xl transition-colors ${
                    isSelected
                      ? 'bg-[var(--accent-container)]/75 ring-1 ring-[var(--accent)]/35'
                      : 'hover:bg-[var(--surface-elevated)]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('library');
                      openDetail({ type: 'playlist', id: pl.id, isUserPlaylist: true });
                    }}
                    className="flex-1 min-w-0 flex items-center gap-2.5 text-left rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                  >
                    <div className="relative shrink-0">
                      <Artwork
                        src={cover}
                        alt={pl.name}
                        className="w-10 h-10 shadow-sm"
                        rounded="lg"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p
                        className={`text-[13px] font-semibold truncate ${
                          isSelected ? 'text-[var(--accent)]' : 'text-[var(--text-primary)]'
                        }`}
                      >
                        {pl.name}
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)] truncate">
                        {subtitle}
                      </p>
                    </div>
                  </button>

                  {pl.songs.length > 0 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void playSong(pl.songs[0], pl.songs, 0);
                      }}
                      aria-label={`Play ${pl.name}`}
                      title={`Play ${pl.name}`}
                      className="w-8 h-8 rounded-full flex items-center justify-center bg-[var(--accent)] text-[var(--on-accent)] opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity shadow-sm shrink-0"
                    >
                      <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </aside>
  );
}

export function MobileBottomNav() {
  const { activeTab, setActiveTab, closeDetail } = useBeatzz();

  const handleSelect = (tab: NavTab) => {
    closeDetail();
    setActiveTab(tab);
  };

  return (
    <nav
      className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-[var(--surface)]/95 backdrop-blur-lg border-t border-[var(--stroke)] px-2 pb-[env(safe-area-inset-bottom)]"
      aria-label="Mobile Navigation"
    >
      <div className="grid grid-cols-4 gap-1">
        {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => handleSelect(id)}
              aria-current={active ? 'page' : undefined}
              className={`min-h-[52px] flex flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                active ? 'text-[var(--accent)]' : 'text-[var(--text-secondary)]'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span>{label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
