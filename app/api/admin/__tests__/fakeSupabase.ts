// In-memory Supabase stand-in for admin API unit tests. Supports the small
// query surface the admin routes use: select filters, order, limit, single /
// maybeSingle, insert, upsert, update, delete, head counts and auth admin calls.

type Row = Record<string, any>;
type Filter = (row: Row) => boolean;

export function createFakeSupabase(seed: Record<string, Row[]> = {}) {
  const tables: Record<string, Row[]> = {};
  for (const [name, rows] of Object.entries(seed)) tables[name] = rows.map((r) => ({ ...r }));
  const inserted: Record<string, Row[]> = {};
  let generated = 0;

  const table = (name: string): Row[] => {
    if (!tables[name]) tables[name] = [];
    return tables[name];
  };

  function from(name: string) {
    const state: {
      kind: 'select' | 'insert' | 'upsert' | 'update' | 'delete';
      payload: any;
      onConflict: string;
      filters: Filter[];
      order: { col: string; ascending: boolean } | null;
      limit: number | null;
      head: boolean;
      count: boolean;
      mode: 'many' | 'maybe' | 'single';
    } = {
      kind: 'select',
      payload: null,
      onConflict: '',
      filters: [],
      order: null,
      limit: null,
      head: false,
      count: false,
      mode: 'many',
    };

    const run = () => {
      let rows = table(name).filter((row) => state.filters.every((f) => f(row)));
      if (state.order) {
        const { col, ascending } = state.order;
        rows = [...rows].sort((a, b) => {
          const av = String(a[col] ?? '');
          const bv = String(b[col] ?? '');
          return av < bv ? (ascending ? -1 : 1) : av > bv ? (ascending ? 1 : -1) : 0;
        });
      }

      if (state.kind === 'update') {
        for (const row of rows) Object.assign(row, state.payload);
        return { data: rows, error: null, count: null };
      }
      if (state.kind === 'delete') {
        const remove = new Set(rows);
        tables[name] = table(name).filter((r) => !remove.has(r));
        return { data: rows, error: null, count: null };
      }
      if (state.kind === 'insert' || state.kind === 'upsert') {
        const incoming = Array.isArray(state.payload) ? state.payload : [state.payload];
        const keys = state.onConflict ? state.onConflict.split(',').map((k) => k.trim()) : null;
        const written: Row[] = [];
        for (const raw of incoming) {
          const row = { ...raw };
          if (!row.id && name !== 'team_members' && name !== 'admin_plan_entitlements') row.id = `${name}-${++generated}`;
          if (state.kind === 'upsert') {
            const conflictCols = keys ?? ['id'];
            const existing = table(name).find((r) => conflictCols.every((c) => r[c] === row[c]));
            if (existing) {
              Object.assign(existing, row);
              written.push({ ...existing });
              continue;
            }
          }
          table(name).push(row);
          written.push({ ...row });
        }
        if (!inserted[name]) inserted[name] = [];
        inserted[name].push(...written.map((r) => ({ ...r })));
        if (state.mode === 'single' || state.mode === 'maybe') {
          return { data: written[0] ?? null, error: written.length ? null : { message: 'No rows' }, count: null };
        }
        return { data: written, error: null, count: null };
      }

      const total = rows.length;
      if (state.head) return { data: null, error: null, count: total };
      if (state.limit !== null) rows = rows.slice(0, state.limit);
      if (state.mode === 'maybe') return { data: rows[0] ?? null, error: null, count: null };
      if (state.mode === 'single') {
        if (rows.length !== 1) return { data: rows[0] ?? null, error: rows.length === 0 ? { message: 'No rows' } : null, count: null };
        return { data: rows[0], error: null, count: null };
      }
      return { data: rows, error: null, count: state.count ? total : null };
    };

    const builder: any = {
      select(_cols?: string, opts?: { count?: string; head?: boolean }) {
        if (opts?.count) state.count = true;
        if (opts?.head) state.head = true;
        return builder;
      },
      insert(payload: any) {
        state.kind = 'insert';
        state.payload = payload;
        return builder;
      },
      upsert(payload: any, opts?: { onConflict?: string }) {
        state.kind = 'upsert';
        state.payload = payload;
        state.onConflict = opts?.onConflict || '';
        return builder;
      },
      update(payload: any) {
        state.kind = 'update';
        state.payload = payload;
        return builder;
      },
      delete() {
        state.kind = 'delete';
        return builder;
      },
      eq(col: string, value: any) {
        state.filters.push((row) => row[col] === value);
        return builder;
      },
      in(col: string, values: any[]) {
        state.filters.push((row) => values.includes(row[col]));
        return builder;
      },
      not() {
        return builder;
      },
      gte() {
        return builder;
      },
      or() {
        return builder;
      },
      ilike(col: string, pattern: string) {
        const needle = pattern.replace(/%/g, '').toLowerCase();
        state.filters.push((row) => String(row[col] ?? '').toLowerCase().includes(needle));
        return builder;
      },
      order(col: string, opts?: { ascending?: boolean }) {
        state.order = { col, ascending: opts?.ascending !== false };
        return builder;
      },
      limit(n: number) {
        state.limit = n;
        return builder;
      },
      maybeSingle() {
        state.mode = 'maybe';
        return builder;
      },
      single() {
        state.mode = 'single';
        return builder;
      },
      then(resolve: (value: any) => any, reject?: (reason: any) => any) {
        try {
          return Promise.resolve(run()).then(resolve, reject);
        } catch (e) {
          return Promise.reject(e).then(resolve, reject);
        }
      },
    };
    return builder;
  }

  const auth = {
    admin: {
      listUsers: async () => ({ data: { users: table('__auth_users') }, error: null }),
      getUser: async () => ({ data: { user: table('__auth_users')[0] || null }, error: null }),
      generateLink: async () => ({
        data: { properties: { action_link: 'https://auth.example.com/verify?token=once' } },
        error: null,
      }),
      deleteUser: async (id: string) => {
        tables.__auth_users = table('__auth_users').filter((u) => u.id !== id);
        return { data: {}, error: null };
      },
      signOut: async () => ({ error: null }),
    },
  };

  return {
    supabase: { from, auth },
    tables,
    inserted,
    addRow(name: string, row: Row) {
      table(name).push(row);
    },
  };
}
