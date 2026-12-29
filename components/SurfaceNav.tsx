'use client';

/**
 * Mobile surface nav — always-visible equal tabs for Today / Jobs / Meetings / Travel.
 * No overflow menu, no three-dots, no partial rail.
 * Free: when the plan gate switch is closed, Pro destinations route to billing
 * with feature=… (still one-tap visible). Default open: they open normally.
 */

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { PlusIcon } from '@/components/icons';
import { useEntitlements } from '@/hooks/useEntitlements';
import { hasProAccess } from '@/lib/billing/planGates';
import type { Surface } from '@/lib/thinking/types';
import { confirmLeaveWithSave, hasUnsavedChanges } from '@/lib/ui/leaveGuard';
import { beginScreenSwitch } from '@/lib/speed/screenTiming';
import type { PrimaryScreen } from '@/lib/speed/screenCache';
/** Quiet local visit count — optional; never blocks nav. */
function recordSurfaceVisitQuiet(surface: string) {
  if (typeof window === 'undefined') return;
  try {
    const KEY = 'dokkit.ux.surface_visits_v1';
    const raw = window.localStorage.getItem(KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, number>) : {};
    map[surface] = (map[surface] ?? 0) + 1;
    window.localStorage.setItem(KEY, JSON.stringify(map));
  } catch {
    /* ignore */
  }
}

export type NavSurface = Surface | 'meetings' | 'teams';

export const SURFACE_NAV_ITEMS: {
  key: NavSurface;
  label: string;
  path: string;
  pro?: boolean;
}[] = [
  { key: 'today', label: 'Today', path: '/' },
  { key: 'jobs', label: 'Jobs', path: '/jobs', pro: true },
  { key: 'meetings', label: 'Meetings', path: '/meetings', pro: true },
  { key: 'travel', label: 'Travel', path: '/travel', pro: true },
];

/** Today header control. Shown only when the caller owns or belongs to a team. */
export const TEAMS_NAV_ITEM: { key: NavSurface; label: string; path: string; pro?: boolean } = {
  key: 'teams',
  label: 'Teams',
  path: '/teams',
};

export function SectionGlyph({ surface }: { surface: NavSurface }) {
  switch (surface) {
    case 'today':
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden>
          <rect x="4" y="5" width="16" height="15" rx="2" stroke="currentColor" strokeWidth="1.75" />
          <path
            d="M8 3v4M16 3v4M4 10h16"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'jobs':
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden>
          <path
            d="M8 7V6a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v1M4 7h16v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7z"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'meetings':
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden>
          <path
            d="M4 5.5h16v10H9l-5 3v-13z"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M8 9.5h8M8 13h5"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'teams':
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden>
          <circle cx="9" cy="8" r="3" stroke="currentColor" strokeWidth="1.75" />
          <path
            d="M3.5 19a5.5 5.5 0 0 1 11 0"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
          />
          <path
            d="M16 5.8a2.7 2.7 0 0 1 0 5.2M17.5 14.2c1.7.7 3 2.4 3 4.3"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'travel':
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden>
          <path
            d="M4 18.5 20 5.5"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
          />
          <path
            d="M16 5.5h4v4M8 18.5H4v-4"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="7" cy="17.5" r="1.25" fill="currentColor" />
          <circle cx="17" cy="6.5" r="1.25" fill="currentColor" />
        </svg>
      );
    default:
      return null;
  }
}

export function useSurfaceNavController(
  active: NavSurface,
  onNavigate?: (surface: Surface) => void,
) {
  const router = useRouter();
  const { entitlements } = useEntitlements();
  const isPro = hasProAccess(entitlements);
  // The phone dock always has the same four tabs, one row. Teams lives in the
  // Today header when the caller owns or belongs to a team.
  const ordered = SURFACE_NAV_ITEMS;

  useEffect(() => {
    recordSurfaceVisitQuiet(active);
  }, [active]);

  function go(path: string, surface?: Surface) {
    if (surface && surface !== active && onNavigate) {
      onNavigate(surface);
    }
    router.push(path);
  }

  function goPrimary(key: NavSurface, path: string) {
    if (key === 'today' || key === 'jobs' || key === 'meetings' || key === 'travel') {
      beginScreenSwitch(key as PrimaryScreen);
    }
    router.push(path);
  }

  function navigate(key: NavSurface, path: string, pro?: boolean) {
    if (key === 'teams') {
      go(path);
      return;
    }

    if (pro && !isPro) {
      const feature =
        key === 'jobs' ? 'jobs' : key === 'meetings' ? 'meetings' : 'travel';
      go(`/account/billing?feature=${feature}`);
      return;
    }

    if (key === 'today' || key === 'jobs' || key === 'meetings' || key === 'travel') {
      goPrimary(key, path);
      return;
    }
    go(path, key === 'meetings' ? undefined : (key as Surface));
  }

  function onTab(key: NavSurface, path: string, pro?: boolean) {
    if (key === active) return;

    // Keep the normal tap synchronous. Only ask about saving when a screen on
    // the way out actually has an unsaved change.
    if (!hasUnsavedChanges()) {
      navigate(key, path, pro);
      return;
    }

    void confirmLeaveWithSave().then((leave) => {
      if (leave) navigate(key, path, pro);
    });
  }

  return { ordered, isPro, onTab };
}

export default function SurfaceNav({
  active,
  onNavigate,
  onAdd,
  addLabel,
  sectionOrder,
}: {
  active: NavSurface;
  onNavigate?: (s: Surface) => void;
  onAdd?: () => void;
  addLabel?: string;
  sectionOrder?: NavSurface[];
}) {
  const { ordered, isPro, onTab } = useSurfaceNavController(active, onNavigate);

  return (
    <nav className="experience-primary-nav" aria-label="Surface navigation">
      <div className="experience-primary-nav__tabs" role="tablist" aria-orientation="horizontal">
        {ordered.map(({ key, label, path, pro }) => {
          const isCurrent = key === active;
          const locked = Boolean(pro && !isPro);
          return (
            <button
              key={key}
              type="button"
              role="tab"
              className={
                isCurrent
                  ? 'experience-primary-nav__tab current'
                  : locked
                    ? 'experience-primary-nav__tab locked'
                    : 'experience-primary-nav__tab'
              }
              aria-selected={isCurrent}
              aria-current={isCurrent ? 'page' : undefined}
              aria-label={locked ? `${label} (plan)` : label}
              onClick={() => void onTab(key, path, pro)}
            >
              <span className="experience-primary-nav__icon" aria-hidden="true">
                <SectionGlyph surface={key} />
              </span>
              <span className="experience-primary-nav__label">{label}</span>
            </button>
          );
        })}
      </div>

      {onAdd && (
        <button
          type="button"
          className="experience-primary-nav__add"
          onClick={onAdd}
          aria-label={addLabel ?? 'Add'}
        >
          <PlusIcon size={20} />
        </button>
      )}
    </nav>
  );
}
