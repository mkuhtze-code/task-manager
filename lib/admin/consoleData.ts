// Pure helpers for the admin console. Shared by API routes and unit tests.

export type AdminUserRow = {
  id: string;
  email: string | null;
  createdAt: string;
  status: 'active' | 'terminated';
  role: 'user' | 'support' | 'admin' | 'owner';
  plan: 'free' | 'premium' | 'trusted_tester';
  onboarded: boolean;
  teams: { id: string; name: string; role: 'owner' | 'admin' | 'member' }[];
  lastSignInAt: string | null;
};

export type UserListFilters = {
  search?: string;
  role?: string;
  plan?: string;
  team?: string;
  status?: string;
  sort?: string;
  dir?: string;
  page?: number;
  pageSize?: number;
};

export function normaliseEmail(email: string | null | undefined): string {
  return (email || '').trim().toLowerCase();
}

/** The typed confirmation must match the user's full email (or id when no email). */
export function confirmationMatches(input: { typed: string; email: string | null; userId: string }): boolean {
  const typed = input.typed.trim().toLowerCase();
  if (!typed) return false;
  return typed === normaliseEmail(input.email) || typed === input.userId.toLowerCase();
}

const SORT_KEYS = ['email', 'createdAt', 'plan', 'status', 'role'] as const;
export type UserSortKey = (typeof SORT_KEYS)[number];

export function isSortKey(value: unknown): value is UserSortKey {
  return typeof value === 'string' && (SORT_KEYS as readonly string[]).includes(value);
}

export function filterAndSortUsers(users: AdminUserRow[], filters: UserListFilters) {
  const search = (filters.search || '').trim().toLowerCase();
  const role = filters.role && filters.role !== 'all' ? filters.role : '';
  const plan = filters.plan && filters.plan !== 'all' ? filters.plan : '';
  const team = filters.team && filters.team !== 'all' ? filters.team : '';
  const status = filters.status && filters.status !== 'all' ? filters.status : '';

  const filtered = users.filter((u) => {
    if (search && !(u.email || '').toLowerCase().includes(search) && !u.id.toLowerCase().includes(search)) return false;
    if (role && u.role !== role) return false;
    if (plan && u.plan !== plan) return false;
    if (status && u.status !== status) return false;
    if (team && !u.teams.some((t) => t.id === team)) return false;
    return true;
  });

  const sort: UserSortKey = isSortKey(filters.sort) ? filters.sort : 'createdAt';
  const dir = filters.dir === 'asc' ? 'asc' : 'desc';
  const factor = dir === 'asc' ? 1 : -1;
  filtered.sort((a, b) => {
    let av: string;
    let bv: string;
    if (sort === 'email') {
      av = normaliseEmail(a.email);
      bv = normaliseEmail(b.email);
    } else if (sort === 'createdAt') {
      av = a.createdAt;
      bv = b.createdAt;
    } else {
      av = a[sort];
      bv = b[sort];
    }
    return av < bv ? -factor : av > bv ? factor : 0;
  });

  const pageSize = Math.min(100, Math.max(1, Math.round(filters.pageSize ?? 25)));
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const page = Math.min(pageCount, Math.max(1, Math.round(filters.page ?? 1)));
  const start = (page - 1) * pageSize;

  return {
    users: filtered.slice(start, start + pageSize),
    total: filtered.length,
    page,
    pageSize,
    pageCount,
  };
}

const EXPORT_SECRET_KEY = /token|secret|password|authorization|cookie|api[_-]?key|private[_-]?key|encryption/i;

/** Removes secret fields from an exported user record before it leaves the server. */
export function redactExport(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => redactExport(item));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
      if (EXPORT_SECRET_KEY.test(key)) continue;
      out[key] = redactExport(inner);
    }
    return out;
  }
  return value;
}

export const ANNOUNCEMENT_TONES = ['info', 'warning'] as const;
export type AnnouncementTone = (typeof ANNOUNCEMENT_TONES)[number];

export function isAnnouncementTone(value: unknown): value is AnnouncementTone {
  return typeof value === 'string' && (ANNOUNCEMENT_TONES as readonly string[]).includes(value);
}

export function validateAnnouncement(input: Record<string, unknown>): { ok: true; value: { title: string; body: string; tone: AnnouncementTone; active: boolean; startsAt: string | null; endsAt: string | null } } | { ok: false; error: string } {
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  const body = typeof input.body === 'string' ? input.body.trim() : '';
  if (!title) return { ok: false, error: 'A title is required.' };
  if (title.length > 120) return { ok: false, error: 'The title must be 120 characters or fewer.' };
  if (!body) return { ok: false, error: 'Message text is required.' };
  if (body.length > 1000) return { ok: false, error: 'The message must be 1000 characters or fewer.' };
  const tone = isAnnouncementTone(input.tone) ? input.tone : 'info';
  const active = input.active !== false;
  const iso = (raw: unknown): string | null | 'bad' => {
    if (raw === null || raw === undefined || raw === '') return null;
    if (typeof raw !== 'string') return 'bad';
    const time = Date.parse(raw);
    if (!Number.isFinite(time)) return 'bad';
    return new Date(time).toISOString();
  };
  const startsAt = iso(input.startsAt);
  const endsAt = iso(input.endsAt);
  if (startsAt === 'bad' || endsAt === 'bad') return { ok: false, error: 'Dates must be valid.' };
  if (startsAt && endsAt && startsAt > endsAt) return { ok: false, error: 'The end must be after the start.' };
  return { ok: true, value: { title, body, tone, active, startsAt, endsAt } };
}

export function validateCreditAdjustment(input: Record<string, unknown>, currentBalance: number): { ok: true; delta: number; reason: string; next: number } | { ok: false; error: string } {
  const delta = typeof input.delta === 'number' ? input.delta : Number.NaN;
  if (!Number.isInteger(delta) || delta === 0) return { ok: false, error: 'Enter a whole number change that is not zero.' };
  if (Math.abs(delta) > 1_000_000) return { ok: false, error: 'The change is too large.' };
  const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
  if (reason.length < 3) return { ok: false, error: 'A short reason is required.' };
  if (reason.length > 300) return { ok: false, error: 'The reason must be 300 characters or fewer.' };
  const next = currentBalance + delta;
  if (next < 0) return { ok: false, error: 'A balance cannot go below zero.' };
  return { ok: true, delta, reason, next };
}

/** True when an announcement is active at the given time. */
export function announcementIsLive(
  row: { active: boolean; starts_at: string | null; ends_at: string | null },
  now = Date.now()
): boolean {
  if (!row.active) return false;
  if (row.starts_at && Date.parse(row.starts_at) > now) return false;
  if (row.ends_at && Date.parse(row.ends_at) < now) return false;
  return true;
}
