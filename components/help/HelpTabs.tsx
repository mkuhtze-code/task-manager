'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const TABS = [
  { key: 'tutorials', label: 'Tutorials', href: '/help' },
  { key: 'faq', label: 'FAQ', href: '/help/faq' },
  { key: 'contact', label: 'Contact', href: '/help/contact' },
] as const;

/**
 * Help section tabs. Each tab changes the screen by route; there is no swipe
 * between Help sections, so it never competes with calendar or task gestures.
 */
export default function HelpTabs() {
  const pathname = usePathname() || '/help';
  const active = pathname.startsWith('/help/faq')
    ? 'faq'
    : pathname.startsWith('/help/contact')
      ? 'contact'
      : 'tutorials';

  return (
    <nav className="help-tabs" aria-label="Help sections">
      <div className="help-tabs__list" role="tablist" aria-label="Help sections">
        {TABS.map((tab) => {
          const isActive = tab.key === active;
          return (
            <Link
              key={tab.key}
              href={tab.href}
              role="tab"
              aria-selected={isActive}
              aria-current={isActive ? 'page' : undefined}
              className={`help-tabs__tab${isActive ? ' is-active' : ''}`}
            >
              {tab.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
