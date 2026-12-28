'use client';

import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabaseClient';
import GearMenu from '@/components/GearMenu';
import DesktopProductNav from '@/components/DesktopProductNav';
import DesktopQuickSwitcher from '@/components/DesktopQuickSwitcher';
import { authedGet } from '@/lib/authedFetch';
import { startVisibleInterval } from '@/lib/browser/visibleInterval';
import {
  formatNavCount,
  readDesktopSidebarCollapsed,
  writeDesktopSidebarCollapsed,
} from '@/lib/desktopSidebar';

type NavItem = {
  key: string;
  label: string;
  path: string;
  match: (pathname: string) => boolean;
};

/** Secondary destinations that sit under the main plan areas. */
const MORE_ITEMS: NavItem[] = [
  {
    key: 'help',
    label: 'Help',
    path: '/help',
    match: (p) => p === '/help' || p.startsWith('/help/'),
  },
  {
    key: 'analytics',
    label: 'Analytics',
    path: '/analytics',
    match: (p) => p === '/analytics' || p.startsWith('/analytics/'),
  },
  {
    key: 'connections',
    label: 'Connections',
    path: '/connections',
    match: (p) => p === '/connections' || p.startsWith('/connections/'),
  },
  {
    key: 'contact',
    label: 'Contact',
    path: '/contact',
    match: (p) => p === '/contact' || p.startsWith('/contact/') || p === '/feedback',
  },
];

/** Account and settings live at the foot of the rail. */
const ACCOUNT_ITEMS: NavItem[] = [
  {
    key: 'preferences',
    label: 'Preferences',
    path: '/preferences',
    match: (p) => p === '/preferences' || p.startsWith('/preferences/'),
  },
  {
    key: 'account',
    label: 'Account',
    path: '/account',
    match: (p) => p === '/account' || p.startsWith('/account/'),
  },
];

const useIsomorphicLayoutEffect =
  typeof window === 'undefined' ? useEffect : useLayoutEffect;

function Icon({ name }: { name: string }) {
  const common = {
    width: 18,
    height: 18,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.75,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  };
  switch (name) {
    case 'incoming':
      return (
        <svg {...common}>
          <path d="M4 6h16v12H4z" />
          <path d="m4.5 7 7.5 6 7.5-6" />
        </svg>
      );
    case 'patterns':
      return (
        <svg {...common}>
          <path d="M4 19V5M10 19V9M16 19v-6M22 19V3" />
        </svg>
      );
    case 'connections':
      return (
        <svg {...common}>
          <path d="M10 13a5 5 0 0 0 7.1 0l2-2a5 5 0 0 0-7.1-7.1l-1.1 1.1" />
          <path d="M14 11a5 5 0 0 0-7.1 0l-2 2A5 5 0 0 0 12 20.1l1.1-1.1" />
        </svg>
      );
    case 'preferences':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="3" />
          <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
        </svg>
      );
    case 'account':
      return (
        <svg {...common}>
          <circle cx="12" cy="8" r="4" />
          <path d="M4 20c0-4 4-6 8-6s8 2 8 6" />
        </svg>
      );
    case 'contact':
      return (
        <svg {...common}>
          <path d="M21 15a4 4 0 0 1-4 4H8l-5 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4z" />
        </svg>
      );
    case 'help':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="9" />
          <path d="M9.6 9.2a2.5 2.5 0 0 1 4.8.9c0 1.7-2.4 2-2.4 3.6" />
          <path d="M12 17.2h.01" />
        </svg>
      );
    case 'admin':
      return (
        <svg {...common}>
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
        </svg>
      );
    case 'logout':
      return (
        <svg {...common}>
          <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
          <path d="M16 17l5-5-5-5" />
          <path d="M21 12H9" />
        </svg>
      );
    case 'collapse':
      return (
        <svg {...common}>
          <path d="M13 6l-6 6 6 6M19 6l-6 6 6 6" />
        </svg>
      );
    case 'mark':
      return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="12" cy="12" r="4.2" fill="currentColor" />
          <path
            d="M12 3.2v2.3M12 18.5v2.3M3.2 12h2.3M18.5 12h2.3M5.8 5.8l1.6 1.6M16.6 16.6l1.6 1.6M5.8 18.2l1.6-1.6M16.6 7.4l1.6-1.6"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
          />
        </svg>
      );
    default:
      return null;
  }
}

function NavRow({
  item,
  pathname,
  collapsed,
  quiet = false,
  count = 0,
  countLabel = 'open',
}: {
  item: NavItem;
  pathname: string;
  collapsed: boolean;
  quiet?: boolean;
  count?: number;
  countLabel?: string;
}) {
  const active = item.match(pathname);
  const title = collapsed
    ? count > 0
      ? `${item.label} — ${count} ${countLabel}`
      : item.label
    : undefined;
  return (
    <Link
      href={item.path}
      className={[
        'desk-nav-item',
        quiet ? 'desk-nav-item--quiet' : '',
        active ? 'desk-nav-item-active' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      aria-current={active ? 'page' : undefined}
      title={title}
    >
      <span className="desk-nav-icon" aria-hidden="true">
        <Icon name={item.key} />
      </span>
      <span className="desk-nav-label">{item.label}</span>
      {count > 0 && (
        <span className="desk-nav-badge" aria-label={`${count} ${countLabel}`}>
          {formatNavCount(count)}
        </span>
      )}
    </Link>
  );
}

/**
 * Desktop navigation rail.
 *
 * Main plan areas come first (product nav), then the rest of Dokkit, then
 * account and settings pinned at the bottom. The rail can collapse to an icon
 * rail and remembers that choice between visits.
 */
export default function DesktopSidebar() {
  const pathname = usePathname() || '/';
  const router = useRouter();
  const [isAdmin, setIsAdmin] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [todayCount, setTodayCount] = useState(0);
  const [incomingCount, setIncomingCount] = useState(0);

  useIsomorphicLayoutEffect(() => {
    setCollapsed(readDesktopSidebarCollapsed());
  }, []);

  const toggleCollapsed = useCallback(() => {
    setCollapsed((current) => {
      const next = !current;
      writeDesktopSidebarCollapsed(next);
      return next;
    });
  }, []);

  useEffect(() => {
    window.addEventListener('dokkit:toggle-sidebar', toggleCollapsed);
    return () => window.removeEventListener('dokkit:toggle-sidebar', toggleCollapsed);
  }, [toggleCollapsed]);

  useEffect(() => {
    let cancelled = false;
    supabase.auth.getSession().then(({ data }) => {
      const uid = data.session?.user?.id;
      if (!uid || cancelled) return;
      supabase
        .from('admins')
        .select('user_id')
        .eq('user_id', uid)
        .maybeSingle()
        .then(({ data: row }) => {
          if (!cancelled) setIsAdmin(!!row);
        });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Quiet live counts: open tasks on Today, proposals waiting in Incoming.
  // A failed read keeps the last known number and never blocks navigation.
  useEffect(() => {
    let cancelled = false;

    async function refreshCounts() {
      try {
        const { data: sessionData } = await supabase.auth.getSession();
        const uid = sessionData.session?.user?.id ?? null;
        if (uid && !cancelled) {
          const { data } = await supabase
            .from('tasks')
            .select('id')
            .eq('user_id', uid)
            .neq('status', 'done');
          if (!cancelled) setTodayCount(Array.isArray(data) ? data.length : 0);
        }
        const result = await authedGet<{ count?: number }>('/api/incoming/proposals?summary=1');
        if (!cancelled && result.ok && Number.isFinite(result.data.count)) {
          setIncomingCount(Math.max(0, Math.floor(result.data.count ?? 0)));
        }
      } catch {
        // Keep the last known counts.
      }
    }

    void refreshCounts();
    const stopTimer = startVisibleInterval(() => {
      if (!cancelled) void refreshCounts();
    }, 60_000);
    window.addEventListener('focus', refreshCounts);
    return () => {
      cancelled = true;
      stopTimer();
      window.removeEventListener('focus', refreshCounts);
    };
  }, [pathname]);

  async function handleLogOut() {
    await supabase.auth.signOut();
    router.push('/');
  }

  const incomingItem: NavItem = {
    key: 'incoming',
    label: 'Incoming',
    path: '/incoming',
    match: (p) => p === '/incoming' || p.startsWith('/incoming/'),
  };

  return (
    <aside
      className="desk-sidebar"
      data-collapsed={collapsed ? 'true' : 'false'}
      aria-label="Application navigation"
    >
      <div className="desk-sidebar__head">
        <Link
          href="/"
          className="desk-sidebar__brand"
          aria-label="Dokkit — Today"
          title={collapsed ? 'Dokkit' : undefined}
        >
          <span className="desk-sidebar__mark" aria-hidden="true">
            <Icon name="mark" />
          </span>
          <span className="desk-sidebar__name">Dokkit</span>
        </Link>
        <button
          type="button"
          className="desk-sidebar__collapse motion-icon-swap"
          onClick={toggleCollapsed}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-expanded={!collapsed}
          aria-controls="desk-sidebar-scroll"
          aria-keyshortcuts="["
          title={`${collapsed ? 'Expand' : 'Collapse'} sidebar ([)`}
        >
          <Icon name="collapse" />
        </button>
      </div>

      <div className="desk-sidebar__quick">
        <DesktopQuickSwitcher />
      </div>

      <div className="desk-sidebar__scroll" id="desk-sidebar-scroll">
        <DesktopProductNav variant="rail" collapsed={collapsed} todayCount={todayCount} />

        <div className="desk-sidebar__section">
          <div className="desk-sidebar__heading">More</div>
          <nav className="desk-sidebar-nav" aria-label="More">
            <NavRow
              item={incomingItem}
              pathname={pathname}
              collapsed={collapsed}
              quiet
              count={incomingCount}
              countLabel="waiting for review"
            />
            {MORE_ITEMS.map((item) => (
              <NavRow
                key={item.key}
                item={item}
                pathname={pathname}
                collapsed={collapsed}
                quiet
              />
            ))}
          </nav>
        </div>
      </div>

      <div className="desk-sidebar__foot">
        <nav className="desk-sidebar-nav" aria-label="Account and settings">
          {ACCOUNT_ITEMS.map((item) => (
            <NavRow key={item.key} item={item} pathname={pathname} collapsed={collapsed} />
          ))}
          {isAdmin && (
            <NavRow
              item={{
                key: 'admin',
                label: 'Admin',
                path: '/admin',
                match: (p) => p === '/admin' || p.startsWith('/admin/'),
              }}
              pathname={pathname}
              collapsed={collapsed}
            />
          )}
          <button
            type="button"
            className="desk-nav-item desk-nav-item-button desk-nav-item-danger"
            onClick={handleLogOut}
            title={collapsed ? 'Log out' : undefined}
          >
            <span className="desk-nav-icon" aria-hidden="true">
              <Icon name="logout" />
            </span>
            <span className="desk-nav-label">Log out</span>
          </button>
        </nav>
        <div className="desk-sidebar-tools" aria-label="Settings and tools">
          <span className="desk-sidebar-tools__label">Tools</span>
          <GearMenu />
        </div>
      </div>
    </aside>
  );
}
