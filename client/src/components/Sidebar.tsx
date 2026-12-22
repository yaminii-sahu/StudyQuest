import { useState } from 'react';
import { CompassLogo, Icon, SleepingCatIllustration } from './Illustrations.tsx';

export type PageId = 'dashboard' | 'plan' | 'syllabus' | 'progress' | 'settings' | 'chapter';

interface SidebarProps {
  activePage: PageId;
  onSelectPage: (page: PageId) => void;
  backlogCount: number;
  userEmail?: string;
  onSignOut: () => void;
}

const NAV_ITEMS: Array<{
  id: Exclude<PageId, 'chapter'>;
  label: string;
  icon: 'home' | 'calendar' | 'book' | 'chart' | 'settings';
}> = [
  { id: 'dashboard', label: 'Dashboard', icon: 'home' },
  { id: 'plan', label: 'My Plan', icon: 'calendar' },
  { id: 'syllabus', label: 'Syllabus', icon: 'book' },
  { id: 'progress', label: 'Progress', icon: 'chart' },
  { id: 'settings', label: 'Settings', icon: 'settings' },
];

const MOBILE_PILL_ITEMS = NAV_ITEMS.filter((item) => item.id !== 'syllabus');

export function Sidebar({
  activePage,
  onSelectPage,
  backlogCount,
  userEmail,
  onSignOut,
}: SidebarProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  function handleSelect(page: PageId) {
    onSelectPage(page);
    setMobileOpen(false);
  }

  return (
    <>
      <div className="mobile-topbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <CompassLogo size={30} />
          <strong style={{ fontSize: 16 }}>StudyQuest</strong>
        </div>
        <button
          type="button"
          className="mobile-menu-btn"
          aria-expanded={mobileOpen}
          aria-controls="primary-sidebar"
          onClick={() => setMobileOpen((o) => !o)}
        >
          {mobileOpen ? 'Close' : 'Menu'}
        </button>
      </div>

      <aside
        id="primary-sidebar"
        className={`sidebar ${mobileOpen ? 'open' : ''}`}
        aria-label="Main navigation"
      >
        <div className="brand">
          <CompassLogo size={56} />
          <div className="brand-name">StudyQuest</div>
          <div className="brand-tagline">Plan. Study. Achieve.</div>
        </div>

        <nav aria-label="StudyQuest pages">
          <ul className="nav-list">
            {NAV_ITEMS.map((item) => {
              const isActive =
                activePage === item.id ||
                (activePage === 'chapter' && item.id === 'syllabus');
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    className={`nav-button ${isActive ? 'active' : ''}`}
                    aria-current={isActive ? 'page' : undefined}
                    onClick={() => handleSelect(item.id)}
                  >
                    <span className="nav-button-left">
                      <Icon name={item.icon} size={18} />
                      <span>{item.label}</span>
                    </span>
                    {item.id === 'plan' && backlogCount > 0 && (
                      <span
                        className="nav-badge"
                        aria-label={`${backlogCount} unscheduled backlog items`}
                      >
                        {backlogCount}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="sidebar-cat-card">
          <p className="sidebar-cat-text">
            You&apos;re doing
            <br />
            great!
          </p>
          <SleepingCatIllustration />
        </div>

        <div style={{ padding: '12px 16px 0' }}>
          {userEmail && (
            <div
              style={{
                fontSize: 11,
                color: 'var(--sage)',
                marginBottom: 6,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                textAlign: 'center',
              }}
              title={userEmail}
            >
              {userEmail}
            </div>
          )}
          <button
            type="button"
            className="nav-button"
            style={{
              justifyContent: 'center',
              border: '1px solid rgba(184, 209, 188, 0.25)',
              fontSize: 13,
            }}
            onClick={onSignOut}
          >
            Sign Out
          </button>
        </div>
      </aside>

      <nav className="mobile-bottom-pill" aria-label="Mobile navigation">
        {MOBILE_PILL_ITEMS.map((item) => {
          const isActive = activePage === item.id;
          return (
            <button
              key={item.id}
              type="button"
              className={`mobile-pill-item ${isActive ? 'active' : ''}`}
              aria-label={item.label}
              aria-current={isActive ? 'page' : undefined}
              onClick={() => handleSelect(item.id)}
            >
              <Icon name={item.icon} size={18} />
              {isActive && <span className="mobile-pill-label">{item.label}</span>}
            </button>
          );
        })}
      </nav>
    </>
  );
}
