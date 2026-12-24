// Small Supabase Storage REST client for the backup scripts. It uses the
// service role key and never prints the key. No extra packages are required.

export function readStorageConfig(env = process.env) {
  const rawUrl = env.BACKUP_SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_ROLE_KEY || env.BACKUP_SUPABASE_SERVICE_ROLE_KEY;
  if (!rawUrl) {
    throw new Error('Set NEXT_PUBLIC_SUPABASE_URL (or BACKUP_SUPABASE_URL) to the Supabase project URL.');
  }
  if (!key) {
    throw new Error('Set SUPABASE_SERVICE_ROLE_KEY to a service role key for the storage bucket.');
  }
  const url = rawUrl.replace(/\/+$/, '').replace(/\/rest\/v1$/, '');
  return { url, key };
}

function headers(key, extra = {}) {
  return { apikey: key, Authorization: `Bearer ${key}`, ...extra };
}

async function expectOk(response, label) {
  if (response.ok) return response;
  const text = await response.text().catch(() => '');
  throw new Error(`${label} failed (${response.status}${text ? `: ${text.slice(0, 300)}` : ''}).`);
}

export async function ensurePrivateBucket(config, bucket, fetchImpl = fetch) {
  const bucketUrl = `${config.url}/storage/v1/bucket/${encodeURIComponent(bucket)}`;
  const current = await fetchImpl(bucketUrl, { headers: headers(config.key) });
  if (current.ok) {
    const body = await current.json().catch(() => ({}));
    if (body.public !== false) {
      throw new Error(`Storage bucket "${bucket}" is public. Make it private before backups can use it.`);
    }
    return { created: false };
  }
  if (current.status !== 404) await expectOk(current, `Read bucket "${bucket}"`);

  const created = await fetchImpl(`${config.url}/storage/v1/bucket`, {
    method: 'POST',
    headers: headers(config.key, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ id: bucket, name: bucket, public: false }),
  });
  if (!created.ok) {
    const text = await created.text().catch(() => '');
    // Another run may have created it between the read and the write.
    if (!/already exists/i.test(text)) {
      throw new Error(`Create private bucket "${bucket}" failed (${created.status}${text ? `: ${text.slice(0, 300)}` : ''}).`);
    }
  }
  const verify = await fetchImpl(bucketUrl, { headers: headers(config.key) });
  await expectOk(verify, `Verify bucket "${bucket}"`);
  const body = await verify.json().catch(() => ({}));
  if (body.public !== false) throw new Error(`Storage bucket "${bucket}" is not private.`);
  return { created: true };
}

export async function uploadObject(config, bucket, objectPath, buffer, contentType, fetchImpl = fetch) {
  const response = await fetchImpl(
    `${config.url}/storage/v1/object/${encodeURIComponent(bucket)}/${objectPath.split('/').map(encodeURIComponent).join('/')}`,
    {
      method: 'POST',
      headers: headers(config.key, {
        'Content-Type': contentType,
        'x-upsert': 'true',
        'cache-control': '3600',
      }),
      body: buffer,
    },
  );
  await expectOk(response, `Upload ${objectPath}`);
}

export async function listObjects(config, bucket, fetchImpl = fetch) {
  const response = await fetchImpl(`${config.url}/storage/v1/object/list/${encodeURIComponent(bucket)}`, {
    method: 'POST',
    headers: headers(config.key, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ prefix: '', limit: 1000, offset: 0, sortBy: { column: 'name', order: 'asc' } }),
  });
  await expectOk(response, `List bucket "${bucket}"`);
  const rows = await response.json();
  if (!Array.isArray(rows)) throw new Error(`List bucket "${bucket}" returned an unexpected answer.`);
  return rows.map((row) => row.name).filter((name) => typeof name === 'string');
}

export async function moveObject(config, bucket, fromPath, toPath, fetchImpl = fetch) {
  const response = await fetchImpl(`${config.url}/storage/v1/object/move`, {
    method: 'POST',
    headers: headers(config.key, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ bucketId: bucket, sourceKey: fromPath, destinationKey: toPath }),
  });
  await expectOk(response, `Move ${fromPath} to ${toPath}`);
}

export async function removeObjects(config, bucket, paths, fetchImpl = fetch) {
  if (paths.length === 0) return;
  const response = await fetchImpl(`${config.url}/storage/v1/object/${encodeURIComponent(bucket)}`, {
    method: 'DELETE',
    headers: headers(config.key, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ prefixes: paths }),
  });
  await expectOk(response, `Prune ${paths.length} old backup(s)`);
}

export async function downloadObject(config, bucket, objectPath, fetchImpl = fetch) {
  const response = await fetchImpl(
    `${config.url}/storage/v1/object/${encodeURIComponent(bucket)}/${objectPath.split('/').map(encodeURIComponent).join('/')}`,
    { headers: headers(config.key) },
  );
  await expectOk(response, `Download ${objectPath}`);
  return Buffer.from(await response.arrayBuffer());
}
