// @vitest-environment happy-dom
import { cleanup, render, fireEvent } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import UpLink from '@/components/instrument/nav/UpLink';
import UtilityDone from '@/components/instrument/nav/UtilityDone';
import SheetDismiss from '@/components/instrument/nav/SheetDismiss';

afterEach(() => cleanup());

describe('Instrument navigation primitives', () => {
  it('uses an explicit parent href and parent-name label', () => {
    const { getByRole } = render(<UpLink href="/jobs" label="Jobs" />);
    const link = getByRole('link', { name: 'Jobs' });
    expect(link.getAttribute('href')).toBe('/jobs');
    expect(link.textContent).toContain('Jobs');
  });
  it('migrates job detail away from the generic Back label', () => {
    const page = readFileSync('app/jobs/[jobId]/page.tsx', 'utf8');
    expect(page).toContain('<UpLink href="/jobs" label="Jobs" />');
    expect(page).not.toContain('aria-label="Back to jobs"');
  });
  it('migrates Meetings detail to its parent lens without generic Back labels', () => {
    const page = readFileSync('app/meetings/[meetingId]/page.tsx', 'utf8');
    expect(page).toContain('<UpLink href="/meetings" label="Meetings" />');
    expect(page).not.toContain('aria-label="Back"');
    expect(page).not.toContain('aria-label="Back to meetings"');
  });
  it('migrates Travel detail to its parent lens without generic Back labels', () => {
    const page = readFileSync('app/travel/[tripId]/page.tsx', 'utf8');
    expect(page).toContain('<UpLink href="/travel" label="Travel" />');
    expect(page).not.toContain('aria-label="Back to travel"');
    expect(page).not.toContain("router.push('/travel')");
  });
  it('migrates Account and Analytics utility exits to explicit close or Done labels', () => {
    const account = readFileSync('app/account/page.tsx', 'utf8');
    const analytics = readFileSync('app/analytics/page.tsx', 'utf8');
    expect(account).toContain('utilityDoneHref="/"');
    expect(account).toContain('utilityDoneLabel="Close"');
    expect(account).not.toContain('backHref="/"');
    expect(analytics).toContain('<UtilityDone href="/" />');
    expect(analytics).not.toContain('aria-label="Back"');
  });
  it('uses Up: Account on the change-password section', () => {
    const page = readFileSync('app/account/change-password/page.tsx', 'utf8');
    expect(page).toContain('upHref="/account" upLabel="Account"');
    expect(page).not.toContain('backHref="/account"');
  });
  it('completes a utility surface to its explicit destination', () => {
    const { getByRole } = render(<UtilityDone href="/" />);
    expect(getByRole('link', { name: 'Done' }).getAttribute('href')).toBe('/');
  });
  it('provides an accessible transient dismiss control', () => {
    const onDismiss = vi.fn();
    const { getByRole } = render(<SheetDismiss onDismiss={onDismiss} label="Close" />);
    fireEvent.click(getByRole('button', { name: 'Close' }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('migrates Billing leave chrome without changing feature-query behavior', () => {
    const page = readFileSync('app/account/billing/page.tsx', 'utf8');
    expect(page).toContain('upHref="/account" upLabel="Account"');
    expect(page).not.toContain('backHref="/account"');
    expect(page).toContain("searchParams.get('feature')");
    expect(page).toContain('PRO_FEATURE_COPY[highlightFeature]');
  });
  it('uses the standalone admin shell with breadcrumbs while preserving the app exit and auth gate', () => {
    const layout = readFileSync('app/admin/layout.tsx', 'utf8');
    const hub = readFileSync('app/admin/page.tsx', 'utf8');
    expect(layout).toContain('adminBreadcrumbs(pathname)');
    expect(layout).toContain('aria-label="Breadcrumb"');
    expect(layout).toContain('if (!session || loading || isAdmin === null || !isAdmin)');
    expect(layout).toContain('href="/" className="adm-action-link adm-open-app"');
    expect(hub).not.toContain('aria-label="Back"');
  });
  it('uses Done for app Contact while preserving Feedback redirect', () => {
    const contact = readFileSync('app/contact/page.tsx', 'utf8');
    const feedback = readFileSync('app/feedback/page.tsx', 'utf8');
    expect(contact).toContain('<AppHeader title="Contact us" utilityDoneHref="/" />');
    expect(contact).not.toContain('backHref="/"');
    expect(feedback).toContain("redirect('/contact')");
  });
  it('uses the shared dismiss primitive for Capture, Depth, Task detail, and Find place headers', () => {
    const capture = readFileSync('components/CaptureSheet.tsx', 'utf8');
    const depth = readFileSync('components/instrument/DepthSheet.tsx', 'utf8');
    const task = readFileSync('components/TaskDetailSheet.tsx', 'utf8');
    const findPlace = readFileSync('components/FindPlaceSheet.tsx', 'utf8');
    expect(capture).toContain('<SheetDismiss onDismiss={requestClose} label="Close" />');
    expect(depth).toContain('<SheetDismiss onDismiss={onDismiss} label="Close" autoFocus />');
    expect(task).toContain('<SheetDismiss onDismiss={handleClose} label="Close" />');
    expect(findPlace).toContain('<SheetDismiss onDismiss={onClose} label="Close" />');
    expect(capture).not.toContain('aria-label="Back"');
    expect(depth).not.toContain('aria-label="Back"');
    expect(findPlace).not.toContain('aria-label="Back"');
  });
  it('keeps SheetDismiss independently tested and preserves dialog-owner arbitration', () => {
    const test = readFileSync('components/instrument/nav/__tests__/navigationPrimitives.test.tsx', 'utf8');
    const dialogA11y = readFileSync('hooks/useDialogA11y.ts', 'utf8');
    expect(test).toContain("it('provides an accessible transient dismiss control'");
    expect(dialogA11y).toContain('activeDialogStack');
    expect(dialogA11y).toContain('onCloseRef.current()');
  });

  it('gives SystemDock ownership of the four Instrument root destinations and active state', () => {
    const dock = readFileSync('components/instrument/SystemDock.tsx', 'utf8');
    const nav = readFileSync('components/SurfaceNav.tsx', 'utf8');
    const css = readFileSync('app/shell.css', 'utf8');
    expect(dock).toContain('data-instrument-dock');
    expect(dock).toContain('data-active-lens={lens}');
    expect(dock).toContain("data-active={isCurrent ? 'true' : undefined}");
    expect(dock).toContain("isCurrent ? 'is-active' : ''");
    expect(dock).toContain('<div className="ins-system-dock__tabs" role="tablist"');
    expect(dock).not.toContain('<SurfaceNav');
    expect(nav).toContain("{ key: 'today', label: 'Today', path: '/' }");
    expect(nav).toContain("{ key: 'jobs', label: 'Jobs', path: '/jobs', pro: true }");
    expect(nav).toContain("{ key: 'meetings', label: 'Meetings', path: '/meetings', pro: true }");
    expect(nav).toContain("{ key: 'travel', label: 'Travel', path: '/travel', pro: true }");
    expect(nav).toContain("aria-current={isCurrent ? 'page' : undefined}");
    expect(nav).toContain('router.push(path)');
    expect(nav).not.toContain('router.back(');
    expect(css).toContain('background: var(--paper);');
    expect(css).toContain('color: var(--ink);');
    expect(css).toContain('background: var(--steel);');
    expect(css).toContain('calc(2px + env(safe-area-inset-bottom, 0px))');
    expect(css).toContain(':root[data-dokkit-native-shell="1"] .ins-system-dock');
    expect(css).toContain('min-height: 44px;');
    expect(css).toContain('env(safe-area-inset-bottom');
    expect(readFileSync('app/reset/base.css', 'utf8')).toContain('prefers-reduced-motion: reduce');
    expect(css).not.toContain('translateX(');
    expect(css).not.toMatch(/(?:^|[;{])\s*transform\s*:/m);
  });
  it('preserves Pro redirects, visit tracking, and contextual primary outside the four tabs', () => {
    const nav = readFileSync('components/SurfaceNav.tsx', 'utf8');
    const dock = readFileSync('components/instrument/SystemDock.tsx', 'utf8');
    const css = readFileSync('app/shell.css', 'utf8');
    expect(nav).toContain("key === 'jobs' ? 'jobs' : key === 'meetings' ? 'meetings' : 'travel'");
    expect(nav).toContain('go(`/account/billing?feature=${feature}`)');
    expect(nav).toContain('recordSurfaceVisitQuiet(active)');
    expect(dock).toContain('onAdd ? <button');
    expect(dock).toContain('onClick={onAdd}');
    expect(dock).toContain('className="ins-system-dock__primary"');
    expect(css).toContain('.experience-primary-nav {');
    expect(css).toContain('display: none;');
  });
  it('keeps dock clearance authoritative and utility visibility unchanged', () => {
    const shell = readFileSync('app/shell.css', 'utf8');
    const chrome = readFileSync('components/AppChrome.tsx', 'utf8');
    expect(shell).toContain('calc(72px + env(safe-area-inset-bottom, 0px))');
    expect(chrome).toContain('data-surface-capture={showSurfaceCapture');
    expect(chrome).toContain('lensForPath');
    expect(chrome).not.toContain('router.back(');
  });
});
