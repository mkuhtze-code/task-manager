'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { apiUrl } from '@/lib/authedFetch';
import { ADMIN_NAV } from './nav';

type SearchResult = {
  pages: { title: string; href: string; group: string }[];
  users: { id: string; label: string; sub: string }[];
  teams: { id: string; label: string; sub: string }[];
};

const EMPTY: SearchResult = { pages: [], users: [], teams: [] };

/** Admin quick search: pages, users and teams. Opens with Ctrl/⌘ K. */
export default function AdminQuickSearch({ accessToken }: { accessToken: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResult>(EMPTY);
  const [loading, setLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const close = useCallback(() => {
    setOpen(false);
    setQuery('');
    setResults(EMPTY);
  }, []);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen(true);
      } else if (e.key === 'Escape') {
        setOpen(false);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (open) {
      const id = setTimeout(() => inputRef.current?.focus(), 20);
      return () => clearTimeout(id);
    }
  }, [open]);

  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    const q = query.trim();
    if (!q) {
      setResults(EMPTY);
      setLoading(false);
      return;
    }
    setLoading(true);
    timer.current = setTimeout(async () => {
      try {
        const res = await fetch(apiUrl(`/api/admin/search?q=${encodeURIComponent(q)}`), {
          headers: { Authorization: `Bearer ${accessToken}` },
          cache: 'no-store',
        });
        if (!res.ok) throw new Error('search failed');
        const payload = (await res.json()) as SearchResult;
        setResults({
          pages: payload.pages || [],
          users: payload.users || [],
          teams: payload.teams || [],
        });
      } catch {
        const ql = q.toLowerCase();
        const pages = ADMIN_NAV.flatMap((g) => g.items)
          .filter((i) => i.title.toLowerCase().includes(ql))
          .slice(0, 6)
          .map((i) => {
            const group = ADMIN_NAV.find((g) => g.items.includes(i))?.group || '';
            return { title: i.title, href: i.href, group };
          });
        setResults({ pages, users: [], teams: [] });
      } finally {
        setLoading(false);
      }
    }, 160);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [query, accessToken]);

  function go(href: string) {
    close();
    router.push(href);
  }

  const hasResults = results.pages.length + results.users.length + results.teams.length > 0;

  return (
    <div className="adm-search">
      <button
        type="button"
        className="adm-search-trigger"
        onClick={() => setOpen(true)}
        aria-label="Quick search"
        aria-haspopup="dialog"
      >
        <SearchGlyph />
        <span className="adm-search-trigger-text">Quick search</span>
        <kbd className="adm-kbd">Ctrl K</kbd>
      </button>

      {open && (
        <div className="adm-search-layer" role="dialog" aria-modal="true" aria-label="Quick search">
          <button type="button" className="adm-search-scrim" onClick={close} aria-label="Close quick search" />
          <div className="adm-search-panel search-expand-panel">
            <div className="adm-search-input-row">
              <SearchGlyph />
              <input
                ref={inputRef}
                className="adm-search-input"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search pages, users and teams"
                aria-label="Search pages, users and teams"
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && hasResults) {
                    const first = results.pages[0]?.href || (results.users[0] ? `/admin/users/${results.users[0].id}` : results.teams[0] ? `/admin/teams/${results.teams[0].id}` : null);
                    if (first) go(first);
                  }
                }}
              />
              <button type="button" className="adm-btn adm-btn-quiet" onClick={close}>
                Close
              </button>
            </div>
            <div className={`adm-search-results${query.trim() ? ' search-results-fade' : ''}`} aria-live="polite">
              {!query.trim() && <p className="adm-empty-note">Type to search. Press Enter to open the first result.</p>}
              {query.trim() && loading && <p className="adm-empty-note">Searching…</p>}
              {query.trim() && !loading && !hasResults && (
                <p className="adm-empty-note">No pages, users or teams match “{query.trim()}”.</p>
              )}
              {results.pages.length > 0 && (
                <div className="adm-search-group">
                  <div className="adm-subheading">Pages</div>
                  {results.pages.map((p) => (
                    <button key={p.href} type="button" className="adm-search-item" onClick={() => go(p.href)}>
                      <span className="adm-search-item-label">{p.title}</span>
                      <span className="adm-search-item-sub">{p.group}</span>
                    </button>
                  ))}
                </div>
              )}
              {results.users.length > 0 && (
                <div className="adm-search-group">
                  <div className="adm-subheading">Users</div>
                  {results.users.map((u) => (
                    <button key={u.id} type="button" className="adm-search-item" onClick={() => go(`/admin/users/${u.id}`)}>
                      <span className="adm-search-item-label">{u.label}</span>
                      <span className="adm-search-item-sub">{u.sub}</span>
                    </button>
                  ))}
                </div>
              )}
              {results.teams.length > 0 && (
                <div className="adm-search-group">
                  <div className="adm-subheading">Teams</div>
                  {results.teams.map((t) => (
                    <button key={t.id} type="button" className="adm-search-item" onClick={() => go(`/admin/teams/${t.id}`)}>
                      <span className="adm-search-item-label">{t.label}</span>
                      <span className="adm-search-item-sub">{t.sub}</span>
                    </button>
                  ))}
                </div>
              )}
              <div className="adm-search-quick">
                <Link href="/admin/users" className="adm-search-chip" onClick={close}>Users</Link>
                <Link href="/admin/teams" className="adm-search-chip" onClick={close}>Teams</Link>
                <Link href="/admin/audit-log" className="adm-search-chip" onClick={close}>Audit log</Link>
                <Link href="/admin/plans" className="adm-search-chip" onClick={close}>Plans</Link>
                <Link href="/admin/support" className="adm-search-chip" onClick={close}>Support</Link>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function SearchGlyph() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden>
      <circle cx="11" cy="11" r="6.5" stroke="currentColor" strokeWidth="1.75" />
      <path d="M16 16l4.5 4.5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
    </svg>
  );
}
