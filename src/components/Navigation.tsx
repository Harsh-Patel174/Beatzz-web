import { Home, Library, Search, User } from 'lucide-react';
import type { NavTab } from '../types/music.ts';
import { useBeatzz } from '../store/BeatzzContext.tsx';

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: typeof Home }> = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'search', label: 'Search', icon: Search },
  { id: 'library', label: 'Library', icon: Library },
  { id: 'profile', label: 'Profile', icon: User },
];

export function SidebarRail() {
  const { activeTab, setActiveTab, closeDetail, playlists, openDetail } = useBeatzz();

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
          const active = activeTab === id;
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
              <Icon className="w-5 h-5 shrink-0" />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>

      {/* Quick Playlists */}
      <div className="flex-1 overflow-y-auto px-3 py-2 border-t border-[var(--stroke)]/60">
        <div className="px-2 py-2 flex items-center justify-between">
          <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
            Your Playlists
          </span>
        </div>
        {playlists.length === 0 ? (
          <p className="px-2 py-2 text-xs text-[var(--text-muted)]">
            Create playlists in Library to pin them here.
          </p>
        ) : (
          <div className="space-y-0.5">
            {playlists.slice(0, 10).map((pl) => (
              <button
                key={pl.id}
                type="button"
                onClick={() => {
                  setActiveTab('library');
                  openDetail({ type: 'playlist', id: pl.id, isUserPlaylist: true });
                }}
                className="w-full min-h-[40px] px-3 py-1.5 rounded-lg text-left text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)] truncate transition-colors"
              >
                {pl.name}
              </button>
            ))}
          </div>
        )}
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
