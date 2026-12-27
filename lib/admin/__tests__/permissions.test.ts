import { describe, expect, it } from 'vitest';
import {
  canChangeAccountStatus,
  canMintSignInLink,
  hasPermission,
  isAdminRole,
  isUserRole,
  isSelfTarget,
  wouldRemoveLastOwner,
} from '@/lib/admin/permissions';
import {
  announcementIsLive,
  confirmationMatches,
  filterAndSortUsers,
  redactExport,
  validateAnnouncement,
  validateCreditAdjustment,
  type AdminUserRow,
} from '@/lib/admin/consoleData';

describe('admin permission matrix', () => {
  it('support is view-only', () => {
    expect(hasPermission('support', 'view')).toBe(true);
    expect(hasPermission('support', 'users.export')).toBe(false);
    expect(hasPermission('support', 'users.signin_link')).toBe(false);
    expect(hasPermission('support', 'users.write')).toBe(false);
    expect(hasPermission('support', 'users.delete')).toBe(false);
    expect(hasPermission('support', 'roles.write')).toBe(false);
    expect(hasPermission('support', 'plans.write')).toBe(false);
  });

  it('admin can manage users, teams, credits and announcements but not owner-only items', () => {
    expect(hasPermission('admin', 'users.write')).toBe(true);
    expect(hasPermission('admin', 'users.delete')).toBe(true);
    expect(hasPermission('admin', 'teams.write')).toBe(true);
    expect(hasPermission('admin', 'credits.write')).toBe(true);
    expect(hasPermission('admin', 'announcements.write')).toBe(true);
    expect(hasPermission('admin', 'users.export')).toBe(false);
    expect(hasPermission('admin', 'users.signin_link')).toBe(false);
    expect(hasPermission('admin', 'roles.write')).toBe(false);
    expect(hasPermission('admin', 'plans.write')).toBe(false);
    expect(hasPermission('admin', 'settings.write')).toBe(false);
    expect(hasPermission('admin', 'flags.write')).toBe(false);
  });

  it('owner has every permission', () => {
    for (const p of ['view', 'users.write', 'users.delete', 'users.export', 'users.signin_link', 'roles.write', 'plans.write', 'settings.write', 'flags.write'] as const) {
      expect(hasPermission('owner', p)).toBe(true);
    }
  });

  it('only an owner can change an admin or owner account status and mint sign-in links', () => {
    expect(canChangeAccountStatus('admin', 'user')).toBe(true);
    expect(canChangeAccountStatus('admin', 'support')).toBe(true);
    expect(canChangeAccountStatus('admin', 'admin')).toBe(false);
    expect(canChangeAccountStatus('admin', 'owner')).toBe(false);
    expect(canChangeAccountStatus('owner', 'admin')).toBe(true);
    expect(canChangeAccountStatus('owner', 'owner')).toBe(true);
    expect(canMintSignInLink('owner')).toBe(true);
    expect(canMintSignInLink('admin')).toBe(false);
    expect(canMintSignInLink('support')).toBe(false);
  });

  it('validates roles and protects self and the last owner', () => {
    expect(isAdminRole('owner')).toBe(true);
    expect(isAdminRole('user')).toBe(false);
    expect(isUserRole('user')).toBe(true);
    expect(isUserRole('root')).toBe(false);
    expect(isSelfTarget('a', 'a')).toBe(true);
    expect(isSelfTarget('a', 'b')).toBe(false);
    expect(wouldRemoveLastOwner({ targetIsOwner: true, ownerCount: 1, nextIsOwner: false })).toBe(true);
    expect(wouldRemoveLastOwner({ targetIsOwner: true, ownerCount: 2, nextIsOwner: false })).toBe(false);
    expect(wouldRemoveLastOwner({ targetIsOwner: true, ownerCount: 1, nextIsOwner: true })).toBe(false);
    expect(wouldRemoveLastOwner({ targetIsOwner: false, ownerCount: 1, nextIsOwner: false })).toBe(false);
  });
});

const USERS: AdminUserRow[] = [
  { id: 'u1', email: 'zoe@example.com', createdAt: '2026-03-01T00:00:00.000Z', status: 'active', role: 'user', plan: 'free', onboarded: true, teams: [{ id: 't1', name: 'Alpha', role: 'member' }], lastSignInAt: null },
  { id: 'u2', email: 'amy@example.com', createdAt: '2026-03-03T00:00:00.000Z', status: 'terminated', role: 'admin', plan: 'premium', onboarded: true, teams: [], lastSignInAt: null },
  { id: 'u3', email: 'ben@example.com', createdAt: '2026-03-02T00:00:00.000Z', status: 'active', role: 'user', plan: 'premium', onboarded: false, teams: [{ id: 't1', name: 'Alpha', role: 'owner' }], lastSignInAt: null },
];

describe('user list filtering, sorting and paging', () => {
  it('filters by search, role, plan, team and status', () => {
    expect(filterAndSortUsers(USERS, { search: 'amy' }).users.map((u) => u.id)).toEqual(['u2']);
    expect(filterAndSortUsers(USERS, { role: 'admin' }).users.map((u) => u.id)).toEqual(['u2']);
    expect(filterAndSortUsers(USERS, { plan: 'premium' }).total).toBe(2);
    expect(filterAndSortUsers(USERS, { team: 't1' }).total).toBe(2);
    expect(filterAndSortUsers(USERS, { status: 'terminated' }).users.map((u) => u.id)).toEqual(['u2']);
  });

  it('sorts by email ascending and createdAt descending by default', () => {
    expect(filterAndSortUsers(USERS, { sort: 'email', dir: 'asc' }).users.map((u) => u.id)).toEqual(['u2', 'u3', 'u1']);
    expect(filterAndSortUsers(USERS, { sort: 'createdAt' }).users.map((u) => u.id)).toEqual(['u2', 'u3', 'u1']);
  });

  it('pages results and clamps the page number', () => {
    const page = filterAndSortUsers(USERS, { pageSize: 2, page: 2, sort: 'email', dir: 'asc' });
    expect(page.total).toBe(3);
    expect(page.pageCount).toBe(2);
    expect(page.users.map((u) => u.id)).toEqual(['u1']);
    expect(filterAndSortUsers(USERS, { pageSize: 2, page: 99 }).page).toBe(2);
  });
});

describe('destructive action validation', () => {
  it('requires the full email or user id to confirm a delete', () => {
    expect(confirmationMatches({ typed: 'Amy@Example.com ', email: 'amy@example.com', userId: 'u2' })).toBe(true);
    expect(confirmationMatches({ typed: 'u2', email: 'amy@example.com', userId: 'u2' })).toBe(true);
    expect(confirmationMatches({ typed: 'amy', email: 'amy@example.com', userId: 'u2' })).toBe(false);
    expect(confirmationMatches({ typed: '', email: 'amy@example.com', userId: 'u2' })).toBe(false);
    expect(confirmationMatches({ typed: 'other@example.com', email: 'amy@example.com', userId: 'u2' })).toBe(false);
  });

  it('validates credit adjustments and keeps the balance at zero or above', () => {
    expect(validateCreditAdjustment({ delta: 10, reason: 'Goodwill' }, 0)).toEqual({ ok: true, delta: 10, reason: 'Goodwill', next: 10 });
    expect(validateCreditAdjustment({ delta: -5, reason: 'Correction' }, 10)).toMatchObject({ ok: true, next: 5 });
    expect(validateCreditAdjustment({ delta: -11, reason: 'Correction' }, 10)).toMatchObject({ ok: false });
    expect(validateCreditAdjustment({ delta: 0, reason: 'Correction' }, 10)).toMatchObject({ ok: false });
    expect(validateCreditAdjustment({ delta: 1.5, reason: 'Correction' }, 10)).toMatchObject({ ok: false });
    expect(validateCreditAdjustment({ delta: 5, reason: '' }, 10)).toMatchObject({ ok: false });
  });
});

describe('export redaction', () => {
  it('removes token, secret and key fields at any depth', () => {
    const out = redactExport({
      email: 'amy@example.com',
      calendar_connections: [{ id: 'c1', access_token: 'secret', refresh_token: 'secret', sync_status: 'ok' }],
      nested: { api_key: 'k', private_key: 'p', safe: 1 },
    }) as any;
    expect(out.email).toBe('amy@example.com');
    expect(out.calendar_connections[0]).toEqual({ id: 'c1', sync_status: 'ok' });
    expect(out.nested).toEqual({ safe: 1 });
  });
});

describe('announcements', () => {
  it('validates title, body, tone and dates', () => {
    expect(validateAnnouncement({ title: '', body: 'x' })).toMatchObject({ ok: false });
    expect(validateAnnouncement({ title: 'Hi', body: '' })).toMatchObject({ ok: false });
    expect(validateAnnouncement({ title: 'Hi', body: 'Body', startsAt: 'not-a-date' })).toMatchObject({ ok: false });
    expect(validateAnnouncement({ title: 'Hi', body: 'Body', startsAt: '2026-03-02T00:00:00Z', endsAt: '2026-03-01T00:00:00Z' })).toMatchObject({ ok: false });
    expect(validateAnnouncement({ title: ' Hi ', body: ' Body ', tone: 'warning', active: false })).toEqual({
      ok: true,
      value: { title: 'Hi', body: 'Body', tone: 'warning', active: false, startsAt: null, endsAt: null },
    });
  });

  it('checks whether an announcement is live now', () => {
    const now = Date.parse('2026-03-02T12:00:00Z');
    expect(announcementIsLive({ active: true, starts_at: null, ends_at: null }, now)).toBe(true);
    expect(announcementIsLive({ active: false, starts_at: null, ends_at: null }, now)).toBe(false);
    expect(announcementIsLive({ active: true, starts_at: '2026-03-03T00:00:00Z', ends_at: null }, now)).toBe(false);
    expect(announcementIsLive({ active: true, starts_at: null, ends_at: '2026-03-01T00:00:00Z' }, now)).toBe(false);
    expect(announcementIsLive({ active: true, starts_at: '2026-03-01T00:00:00Z', ends_at: '2026-03-03T00:00:00Z' }, now)).toBe(true);
  });
});
