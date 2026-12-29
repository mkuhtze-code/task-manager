'use client';

import Link from 'next/link';
import {
  usePathname,
  useRouter,
} from 'next/navigation';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import { PlusIcon } from '@/components/icons';

import {
  getDesktopPrimaryAction,
  subscribeDesktopPrimaryAction,
} from '@/lib/captureOpen';

import type { SurfaceKey } from '@/lib/surfaceCopy';
import { useEntitlements } from '@/hooks/useEntitlements';
import { hasProAccess } from '@/lib/billing/planGates';
import { NAVIGATION_SPINE, lensForPath } from '@/lib/navigation/spine';
import { useTeamsNav } from '@/components/teams/TeamNavProvider';
import { SectionGlyph } from '@/components/SurfaceNav';
import { useSelectionHop } from '@/lib/ui/motion';
import { formatNavCount } from '@/lib/desktopSidebar';
import { beginScreenSwitch } from '@/lib/speed/screenTiming';

// The four lenses come from the shared spine. Incoming is a queue, not a
// fifth lens, so it keeps its own product entry beside Today.
const lensProducts = NAVIGATION_SPINE.map((item) => ({
  key: item.key,
  label: item.label,
  path: item.path,
  pro: item.pro,
  match: (pathname: string) => lensForPath(pathname) === item.key,
}));

const INCOMING_PRODUCT = {
  key: 'incoming' as const,
  label: 'Incoming',
  path: '/incoming',
  pro: false,
  match: (pathname: string) => pathname === '/incoming' || pathname.startsWith('/incoming/'),
};

const PRODUCTS = [lensProducts[0], INCOMING_PRODUCT, ...lensProducts.slice(1)];

const NAV_ORDER_KEY = 'dokkit-nav-order';

let navOrderCacheRaw:
  | string
  | null
  | undefined = undefined;

let navOrderCache:
  | SurfaceKey[]
  | null = null;

function readNavOrder(): SurfaceKey[] | null {
  if (typeof window === 'undefined') {
    return null;
  }

  try {
    const raw = window.localStorage.getItem(
      NAV_ORDER_KEY
    );

    if (raw === navOrderCacheRaw) {
      return navOrderCache;
    }

    navOrderCacheRaw = raw;

    if (!raw) {
      navOrderCache = null;
      return null;
    }

    const parsed = JSON.parse(raw);

    if (!Array.isArray(parsed)) {
      navOrderCache = null;
      return null;
    }

    navOrderCache = parsed as SurfaceKey[];

    return navOrderCache;
  } catch {
    navOrderCacheRaw = undefined;
    navOrderCache = null;
    return null;
  }
}

export function persistNavOrder(
  order: SurfaceKey[]
): void {
  if (typeof window === 'undefined') return;

  try {
    const next = JSON.stringify(order);
    const previous =
      window.localStorage.getItem(
        NAV_ORDER_KEY
      );

    if (previous === next) return;

    window.localStorage.setItem(
      NAV_ORDER_KEY,
      next
    );

    navOrderCacheRaw = next;
    navOrderCache = order.slice() as SurfaceKey[];

    window.dispatchEvent(
      new Event('dokkit-nav-order')
    );
  } catch {
    // Ignore storage failures.
  }
}

function subscribeNavOrder(
  callback: () => void
) {
  if (typeof window === 'undefined') {
    return () => {};
  }

  window.addEventListener(
    'dokkit-nav-order',
    callback
  );

  window.addEventListener(
    'storage',
    callback
  );

  return () => {
    window.removeEventListener(
      'dokkit-nav-order',
      callback
    );

    window.removeEventListener(
      'storage',
      callback
    );
  };
}

/**
 * Persistent product navigation.
 *
 * This is navigation, not an in-page tab system.
 */
export default function DesktopProductNav({
  variant = 'top',
  collapsed = false,
  todayCount = 0,
}: {
  variant?: 'top' | 'rail';
  collapsed?: boolean;
  todayCount?: number;
}) {
  const pathname = usePathname() || '/';
  const selectionHop = useSelectionHop(pathname);
  const router = useRouter();

  const primary =
    useSyncExternalStore(
      subscribeDesktopPrimaryAction,
      getDesktopPrimaryAction,
      () => null
    );

  // Jobs / Meetings / Travel list headers own the create CTA — do not
  // also show the rail primary (double "add" buttons).
  // Surfaces that place create/dock in their own workspace header.
  const surfaceOwnsPrimary =
    pathname === '/' ||
    pathname === '' ||
    pathname === '/jobs' ||
    pathname === '/meetings' ||
    pathname === '/travel' ||
    pathname === '/incoming' ||
    pathname === '/teams';
  const showPrimary = Boolean(primary) && !surfaceOwnsPrimary;

  const order =
    useSyncExternalStore(
      subscribeNavOrder,
      readNavOrder,
      () => null
    );

  const { entitlements } =
    useEntitlements();
  const { hasTeam, managedTeams } = useTeamsNav();

  const isPro = hasProAccess(entitlements);

  const [proOpen, setProOpen] =
    useState(false);

  const proRef =
    useRef<HTMLDivElement>(null);

  const products = useMemo(() => {
    if (!order?.length) {
      return PRODUCTS;
    }

    const byKey = new Map(
      PRODUCTS.map((product) => [
        product.key,
        product,
      ])
    );

    const sorted: typeof PRODUCTS = [];

    for (const key of order) {
      const item = byKey.get(
        key as (typeof PRODUCTS)[number]['key']
      );

      if (item) {
        sorted.push(item);
      }
    }

    for (const product of PRODUCTS) {
      if (!sorted.includes(product)) {
        if (product.key === 'incoming') {
          const todayIndex = sorted.findIndex((item) => item.key === 'today');
          sorted.splice(todayIndex >= 0 ? todayIndex + 1 : 0, 0, product);
        } else {
          sorted.push(product);
        }
      }
    }

    return sorted;
  }, [order]);

  const withTeams = hasTeam
    ? [
        ...products,
        {
          key: 'teams' as const,
          label: 'Teams',
          path: '/teams',
          pro: false,
          match: (pathname: string) => pathname === '/teams' || pathname.startsWith('/teams/'),
        },
      ]
    : products;

  const visible = isPro
    ? withTeams
    : withTeams.filter(
        (product) => !product.pro
      );

  const proProducts = withTeams.filter(
    (product) => product.pro
  );

  useEffect(() => {
    if (!proOpen) return;

    function handleOutside(
      event: MouseEvent
    ) {
      if (
        proRef.current &&
        !proRef.current.contains(
          event.target as Node
        )
      ) {
        setProOpen(false);
      }
    }

    function handleKey(
      event: KeyboardEvent
    ) {
      if (event.key === 'Escape') {
        setProOpen(false);
      }
    }

    document.addEventListener(
      'mousedown',
      handleOutside
    );

    document.addEventListener(
      'keydown',
      handleKey
    );

    return () => {
      document.removeEventListener(
        'mousedown',
        handleOutside
      );

      document.removeEventListener(
        'keydown',
        handleKey
      );
    };
  }, [proOpen]);

  const planPopover = !isPro && proOpen ? (
    <div
      className="desk-plan-popover"
      role="dialog"
      aria-label="Dokkit plan"
    >
      <p className="desk-plan-popover-title">
        Included with Dokkit
      </p>

      <ul className="desk-plan-popover-list">
        {proProducts.map(
          (product) => (
            <li
              key={product.key}
            >
              <button
                type="button"
                className="desk-plan-popover-item"
                onClick={() => {
                  setProOpen(false);

                  router.push(
                    `/account/billing?feature=${product.key}`
                  );
                }}
              >
                {product.label}
              </button>
            </li>
          )
        )}
      </ul>

      <button
        type="button"
        className="btn btn-steel desk-plan-popover-cta"
        onClick={() => {
          setProOpen(false);

          router.push(
            '/account/billing'
          );
        }}
      >
        View plan
      </button>
    </div>
  ) : null;

  if (variant === 'rail') {
    // Main areas first: Today, Jobs, Meetings, Travel, then Teams for owners
    // and admins. Incoming is a review queue and lives under "More" in the
    // sidebar. The order respects the user's saved surface order.
    const showRailTeams = (managedTeams?.length ?? 0) > 0;
    const railMain = visible.filter(
      (item) => item.key !== 'incoming' && item.key !== 'teams'
    );
    const teamsItem = {
      key: 'teams' as const,
      label: 'Teams',
      path: '/teams',
      pro: false,
      match: (pathname: string) =>
        pathname === '/teams' || pathname.startsWith('/teams/'),
    };
    const railItems = showRailTeams ? [...railMain, teamsItem] : railMain;

    return (
      <div className="desk-product-nav desk-product-nav--rail" data-hop={selectionHop ? 'true' : undefined} aria-label="Dokkit">
        <nav className="desk-rail-nav" aria-label="Products">
          <div className="desk-rail-group">
            {railItems.map((item) => {
              const active = item.match(pathname);
              const showTodayCount = item.key === 'today' && todayCount > 0;
              const labelAndCount = showTodayCount
                ? `${item.label} — ${todayCount} open tasks`
                : item.label;
              return (
                <Link
                  key={item.key}
                  href={item.path}
                  onClick={() => {
                    if (!active && (item.key === 'today' || item.key === 'jobs' || item.key === 'meetings' || item.key === 'travel')) {
                      beginScreenSwitch(item.key);
                    }
                  }}
                  aria-current={active ? 'page' : undefined}
                  title={collapsed ? labelAndCount : undefined}
                  className={[
                    'desk-nav-item',
                    'desk-product-tab',
                    active ? 'desk-nav-item-active desk-product-tab-active' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                >
                  <span className="desk-nav-icon" aria-hidden="true">
                    <SectionGlyph
                      surface={
                        item.key as 'today' | 'jobs' | 'meetings' | 'travel' | 'teams'
                      }
                    />
                  </span>
                  <span className="desk-nav-label desk-product-tab-label">
                    {item.label}
                  </span>
                  {showTodayCount ? (
                    <span
                      className="desk-nav-badge"
                      aria-label={`${todayCount} open tasks`}
                    >
                      {formatNavCount(todayCount)}
                    </span>
                  ) : null}
                </Link>
              );
            })}

            {!isPro && (
              <div className="desk-product-pro-wrap" ref={proRef}>
                <button
                  type="button"
                  className="desk-nav-item desk-nav-item--quiet desk-product-tab desk-product-tab-plan"
                  aria-expanded={proOpen}
                  aria-haspopup="dialog"
                  title={collapsed ? 'Dokkit plan' : undefined}
                  onClick={() => setProOpen((value) => !value)}
                >
                  <span className="desk-nav-icon" aria-hidden="true">
                    <svg
                      width="18"
                      height="18"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.75"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M12 3.5 14 9.5l6 2-6 2-2 6-2-6-6-2 6-2z" />
                    </svg>
                  </span>
                  <span className="desk-nav-label desk-product-tab-label">
                    Dokkit plan
                  </span>
                </button>
                {planPopover}
              </div>
            )}
          </div>
        </nav>

        {showPrimary && primary && (
          <button
            type="button"
            className="btn btn-steel desk-product-primary"
            onClick={() => primary.run()}
            title={collapsed ? primary.label : undefined}
            aria-label={collapsed ? primary.label : undefined}
          >
            <PlusIcon size={15} />
            <span>{primary.label}</span>
          </button>
        )}
      </div>
    );
  }

  return (
    <header
      className="desk-product-nav"
      data-hop={selectionHop ? 'true' : undefined}
      aria-label="Dokkit"
    >
      <div className="desk-product-nav-inner">
        <span className="desk-product-brand">
          Dokkit
        </span>

        <nav
          className="desk-product-tabs"
          aria-label="Products"
        >
          {visible.map((item) => {
            const active =
              item.match(pathname);

            return (
              <Link
                key={item.key}
                href={item.path}
                onClick={() => {
                  if (!active && (item.key === 'today' || item.key === 'jobs' || item.key === 'meetings' || item.key === 'travel')) {
                    beginScreenSwitch(item.key);
                  }
                }}
                aria-current={
                  active
                    ? 'page'
                    : undefined
                }
                className={[
                  'desk-product-tab',
                  active
                    ? 'desk-product-tab-active'
                    : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
              >
                <span className="desk-product-tab-label">
                  {item.label}
                </span>
              </Link>
            );
          })}

          {!isPro && (
            <div
              className="desk-product-pro-wrap"
              ref={proRef}
            >
              <button
                type="button"
                className="desk-product-tab desk-product-tab-plan"
                aria-expanded={proOpen}
                aria-haspopup="dialog"
                onClick={() =>
                  setProOpen(
                    (value) => !value
                  )
                }
              >
                <span className="desk-product-tab-label">
                  Dokkit
                </span>
              </button>

              {planPopover}
            </div>
          )}
        </nav>

        {showPrimary && primary && (
          <button
            type="button"
            className="btn btn-steel desk-product-primary"
            onClick={() =>
              primary.run()
            }
          >
            <PlusIcon size={15} />

            <span>
              {primary.label}
            </span>
          </button>
        )}
      </div>
    </header>
  );
}
