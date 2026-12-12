#!/usr/bin/env node
// Proves the accept seat check on a real PostgreSQL server.
//
// Usage:
//   DATABASE_URL=postgres://user:pass@host:5432/dokkit_test node scripts/test-team-accept-atomic.mjs
//
// The database is reset, so its name must contain "test". The script:
//   1. builds the Supabase-shaped surface,
//   2. applies the team migration and the atomic accept migration twice,
//   3. checks that only the service role may call the function,
//   4. starts two accepts at once when one seat is free and checks that one
//      joins and the other gets `full`.
import { readFileSync } from 'node:fs';
import { Client } from 'pg';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error('DATABASE_URL is required and must point at a disposable database.');
  process.exit(1);
}

function read(path) {
  return readFileSync(path, 'utf8');
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const bootstrap = read('supabase/tests/teams_rls_bootstrap.sql');
const teamMigration = read(
  'supabase/migrations/20261212120000_teams_read_model.sql'
);
const acceptMigration = read(
  'supabase/migrations/20261213120000_team_accept_invite_atomic.sql'
);

const TEAM = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const OWNER = '11111111-1111-4111-8111-111111111111';
const ADMIN = '22222222-2222-4222-8222-222222222222';
const MEMBER = '33333333-3333-4333-8333-333333333333';
const SEAT4 = '88888888-8888-4888-8888-888888888888';
const INVITEE_A = '99999999-9999-4999-8999-999999999999';
const INVITEE_B = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const INVITEE_C = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

const admin = new Client({ connectionString: databaseUrl });
const first = new Client({ connectionString: databaseUrl });
const second = new Client({ connectionString: databaseUrl });

async function waitForLock(pid) {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const { rows } = await admin.query(
      'select wait_event_type from pg_stat_activity where pid = $1',
      [pid]
    );
    if (rows[0]?.wait_event_type === 'Lock') return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error('the second accept did not wait for the team row lock');
}

try {
  await admin.connect();
  await first.connect();
  await second.connect();

  const { rows } = await admin.query('select current_database() as name');
  const databaseName = rows[0].name;
  if (
    !/test/i.test(databaseName) &&
    process.env.ALLOW_TEAMS_RLS_RESET !== '1'
  ) {
    throw new Error(
      `Refusing to reset "${databaseName}": the database name must contain "test".`
    );
  }

  const version = (await admin.query('show server_version')).rows[0]
    .server_version;

  await admin.query(`
    drop schema if exists public cascade;
    drop schema if exists auth cascade;
    create schema public;
  `);

  console.log('1. Bootstrap: Supabase-shaped auth and settings');
  await admin.query(bootstrap);

  console.log('2. Apply the team migration and the atomic accept migration twice');
  await admin.query(teamMigration);
  await admin.query(acceptMigration);
  await admin.query(acceptMigration);

  console.log('3. Check the execute grants');
  const grants = (
    await admin.query(`
      select
        has_function_privilege(
          'authenticated',
          'public.accept_team_invite(uuid, uuid, integer)',
          'execute'
        ) as authenticated,
        has_function_privilege(
          'anon',
          'public.accept_team_invite(uuid, uuid, integer)',
          'execute'
        ) as anon,
        has_function_privilege(
          'service_role',
          'public.accept_team_invite(uuid, uuid, integer)',
          'execute'
        ) as service
    `)
  ).rows[0];
  assert(grants.authenticated === false, 'authenticated may call the function');
  assert(grants.anon === false, 'anon may call the function');
  assert(grants.service === true, 'service_role may not call the function');

  let deniedCode = null;
  await admin.query('set role authenticated');
  try {
    await admin.query(
      'select public.accept_team_invite($1::uuid, $2::uuid, 5)',
      [TEAM, INVITEE_A]
    );
  } catch (error) {
    deniedCode = error.code;
  } finally {
    await admin.query('reset role');
  }
  assert(
    deniedCode === '42501',
    `authenticated call should fail with 42501, got ${deniedCode}`
  );

  console.log('4. Seed four active seats and two invites');
  await admin.query(
    `
      insert into auth.users (id, email) values
        ($1, 'seat4@test.local'),
        ($2, 'atomic-a@test.local'),
        ($3, 'atomic-b@test.local')
    `,
    [SEAT4, INVITEE_A, INVITEE_B]
  );
  await admin.query(
    'insert into public.teams (id, name, owner_id) values ($1, $2, $3)',
    [TEAM, 'Atomic crew', OWNER]
  );
  await admin.query(
    `
      insert into public.team_members (team_id, user_id, role, status) values
        ($1, $2, 'admin', 'active'),
        ($1, $3, 'admin', 'active'),
        ($1, '33333333-3333-4333-8333-333333333333', 'member', 'active'),
        ($1, $4, 'member', 'active'),
        ($1, $5, 'member', 'invited'),
        ($1, $6, 'member', 'invited')
    `,
    [TEAM, OWNER, ADMIN, SEAT4, INVITEE_A, INVITEE_B]
  );

  console.log('5. Start two accepts at once with one free seat');
  await first.query('begin');
  const firstResult = (
    await first.query(
      'select public.accept_team_invite($1::uuid, $2::uuid, 5) as result',
      [TEAM, INVITEE_A]
    )
  ).rows[0].result;
  assert(
    firstResult.outcome === 'joined',
    `first accept should join, got ${firstResult.outcome}`
  );

  await second.query('begin');
  const secondPid = (await second.query('select pg_backend_pid() as pid')).rows[0]
    .pid;
  const secondCall = second.query(
    'select public.accept_team_invite($1::uuid, $2::uuid, 5) as result',
    [TEAM, INVITEE_B]
  );

  // The first transaction still holds the team lock. The second call must wait
  // on it; otherwise the two checks can overlap and both pass.
  await waitForLock(secondPid);
  await first.query('commit');

  const secondResult = (await secondCall).rows[0].result;
  await second.query('commit');

  assert(
    secondResult.outcome === 'full',
    `second accept should get full, got ${secondResult.outcome}`
  );

  const final = (
    await admin.query(
      `
        select
          count(*) filter (where status = 'active')::integer as active,
          count(*) filter (
            where user_id = $2 and status = 'invited'
          )::integer as leaving
        from public.team_members
        where team_id = $1
      `,
      [TEAM, INVITEE_B]
    )
  ).rows[0];

  assert(final.active === 5, `expected 5 active seats, got ${final.active}`);
  assert(final.leaving === 1, 'the blocked invite should stay invited');

  console.log('6. A null seat limit fails closed');
  await admin.query(
    'insert into auth.users (id, email) values ($1, $2)',
    [INVITEE_C, 'atomic-c@test.local']
  );
  await admin.query(
    `
      insert into public.team_members (team_id, user_id, role, status)
      values ($1, $2, 'member', 'invited')
    `,
    [TEAM, INVITEE_C]
  );
  const nullResult = (
    await admin.query(
      'select public.accept_team_invite($1::uuid, $2::uuid, null) as result',
      [TEAM, INVITEE_C]
    )
  ).rows[0].result;
  assert(
    nullResult.outcome === 'full',
    `a null limit should get full, got ${nullResult.outcome}`
  );

  const afterNull = (
    await admin.query(
      `
        select
          count(*) filter (where status = 'active')::integer as active,
          count(*) filter (
            where user_id = $2 and status = 'invited'
          )::integer as invited
        from public.team_members
        where team_id = $1
      `,
      [TEAM, INVITEE_C]
    )
  ).rows[0];
  assert(afterNull.active === 5, 'the null limit let a sixth seat in');
  assert(afterNull.invited === 1, 'the null limit changed the invite');

  console.log(`Atomic accept passed on PostgreSQL ${version}.`);
  console.log('One accept joined, the other got full, and five seats held.');
} catch (error) {
  console.error('Atomic accept test failed.');
  console.error(error instanceof Error ? error.message : String(error));
  if (error && typeof error === 'object') {
    for (const key of ['detail', 'hint', 'where', 'context', 'position']) {
      if (error[key]) console.error(`${key}: ${error[key]}`);
    }
  }
  process.exitCode = 1;
} finally {
  await Promise.allSettled([first.end(), second.end(), admin.end()]);
}
