import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

describe('Shell + detail construction C1', () => {
  const chrome = read('components/AppChrome.tsx');
  const sidebar = read('components/DesktopSidebar.tsx');
  const productNav = read('components/DesktopProductNav.tsx');
  const dock = read('components/instrument/SystemDock.tsx');
  const shell = read('app/shell.css');
  const components = read('app/components.css');
  const surfaces = read('app/surfaces.css');
  const job = read('app/jobs/[jobId]/page.tsx');
  const meeting = read('app/meetings/[meetingId]/page.tsx');
  const travel = read('app/travel/[tripId]/page.tsx');
  const taskSheet = read('components/TaskDetailSheet.tsx');
  const incoming = read('components/IncomingWorkspace.tsx');
  const incomingAttention = read('components/IncomingAttention.tsx');
  const claudeSettings = read('components/ClaudeIntegrationSettings.tsx');

  it('keeps mobile root and peer routes inside the authenticated AppChrome shell', () => {
    expect(chrome).toContain('<AppShell');
    expect(chrome).toContain('<SystemDock');
    expect(chrome).toContain('<IncomingAttention />');
    expect(chrome).toContain('{session?.user?.id && <IncomingAttention />}');
    expect(chrome).toContain("import IncomingAttention from '@/components/IncomingAttention';");
    expect(components).toContain('.incoming-attention {');
    expect(components).toContain('.incoming-attention__count {');
    expect(chrome).toContain('const hasMobileDock = Boolean(session?.user?.id);');
    expect(chrome).toContain('lensForPath');
    expect(dock).toContain('aria-current={isCurrent ? \'page\' : undefined}');
    expect(dock).toContain('aria-selected={isCurrent}');
    expect(productNav).toContain("label: 'Incoming'");
    expect(productNav).toContain("product.key === 'incoming'");
    expect(dock).toContain("pathname.startsWith('/incoming/')");
    expect(shell).toContain('repeat(4, minmax(0, 1fr))');
    expect(chrome).toContain('<DesktopSidebar />');
    expect(dock).not.toContain("key: 'incoming'");
  });

  it('keeps Incoming focused on review and moves connection management to Connections', () => {
    const connections = read('components/ConnectionsWorkspace.tsx');
    expect(incoming).not.toContain('YOUR DOKKIT EMAIL ADDRESS');
    expect(incoming).not.toContain('Accepted senders');
    expect(connections).toContain('@inbox.dokkit.space');
    expect(connections).toContain('Accepted senders');
    expect(incoming).toContain('incoming-page__proposal-select');
    expect(incoming).toContain('selectedProposalIds');
    expect(incoming).toContain("'/api/incoming/proposals/' + batch.id + '/approve'");
    expect(claudeSettings).not.toContain('Email into Dokkit');
    expect(claudeSettings).toContain('href="/incoming"');
    expect(sidebar).toContain("path: '/connections'");
    expect(incoming).toContain('aria-label="Return to Today"');
    expect(incomingAttention).toContain("'/api/incoming/proposals?summary=1'");
    expect(incomingAttention).toContain("pathname.startsWith('/incoming')");

  });

  it('composes desktop product destinations and system utilities in one rail', () => {
    expect(sidebar).toContain('<DesktopProductNav variant="rail"');
    expect(chrome).toContain('<DesktopSidebar />');
    expect(chrome).not.toContain('<DesktopProductNav />');
    expect(productNav).toContain("variant?: 'top' | 'rail'");
    expect(surfaces).toContain('.desk-product-nav--rail');
  });

  it.each([
    ['Job', job, '<UpLink href="/jobs" label="Jobs" />'],
    ['Meeting', meeting, '<UpLink href="/meetings" label="Meetings" />'],
    ['Travel', travel, '<UpLink href="/travel" label="Travel" />'],
  ])('%s detail uses the shared identity frame and explicit parent navigation', (_name, page, upLink) => {
    expect(page).toContain('ins-detail-instrument');
    expect(page).toContain(upLink);
    expect(page).not.toContain('import SurfaceNav');
    expect(page).not.toContain('<SurfaceNav');
    expect(page).not.toContain('import GearMenu');
    expect(page).not.toContain('<GearMenu');
  });

  it('provides designed loading and recoverable error states on all detail routes', () => {
    expect(job).toContain('InstrumentLoadingState');
    expect(job).toContain('ins-detail-state--error');
    expect(meeting).toContain('InstrumentLoadingState');
    expect(meeting).toContain('ins-detail-state--error');
    expect(meeting).toContain('onClick={() => void load()}');
    expect(travel).toContain('InstrumentLoadingState');
    expect(travel).toContain('onClick={() => void loadTrip()}');
    expect(surfaces).toContain('.ins-detail-state--error');
  });

  it('keeps task detail as a transient sheet rather than inventing a second route', () => {
    expect(taskSheet).toContain('task-detail-header ins-detail-sheet-header');
    expect(taskSheet).toContain('useDialogA11y');
    expect(taskSheet).toContain('aria-modal="true"');
  });

  it('keeps dock safe-area clearance, keyboard focus and reduced-motion behavior', () => {
    expect(shell).toContain('env(safe-area-inset-bottom, 0px)');
    expect(surfaces).toContain('.ins-system-dock__tab:focus-visible');
    expect(surfaces).toContain('@media (prefers-reduced-motion: reduce)');
  });

  it('keeps the existing five-file root CSS contract untouched', () => {
    const layout = read('app/layout.tsx');
    const imports = [...layout.matchAll(/import\s+['"]([^'"]+\.css)['"]/g)].map((match) => match[1]);
    expect(imports).toEqual([
      './tokens.css',
      './reset/base.css',
      './shell.css',
      './components.css',
      './surfaces.css',
    ]);
  });
});
