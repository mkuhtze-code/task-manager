'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { supabase } from '@/lib/supabaseClient';
import { apiUrl } from '@/lib/authedFetch';

type Connection = { id: string; connected_email: string | null; connection_status: string; has_drive_scope?: boolean; token_stale?: boolean; needs_reconnect?: boolean; healthy?: boolean; reconnect_reason?: string | null };
type Root = { id: string; name: string; connection_id: string; folder_id: string; location_kind: string };
type DriveLink = { id: string; job_id: string; drive_folder_id: string; folder_name: string };
type DriveItem = { id: string; name: string; mimeType: string; modifiedTime: string | null };
type Crumb = { id: string; name: string };
type FolderState = { loading: boolean; error: string; items: DriveItem[] };

const FOLDER_MIME = 'application/vnd.google-apps.folder';

function rootCrumb(root: Root): Crumb {
  return { id: root.folder_id || root.id, name: root.name };
}

/**
 * Live Google Drive on the Jobs portfolio.
 * Jobs are the Dokkit record; Drive folders are the working files. This
 * register shows saved roots, lets the user walk folders at any depth, and
 * lets the user create a Job from a Drive folder that Dokkit does not know
 * about yet.
 */
export default function JobsDriveRegister() {
  const router = useRouter();
  const [connections, setConnections] = useState<Connection[]>([]);
  const [roots, setRoots] = useState<Root[]>([]);
  const [links, setLinks] = useState<DriveLink[]>([]);
  const [jobNames, setJobNames] = useState<Record<string, string>>({});
  const [openRoot, setOpenRoot] = useState('');
  const [trails, setTrails] = useState<Record<string, Crumb[]>>({});
  const [folders, setFolders] = useState<Record<string, FolderState>>({});
  const foldersRef = useRef<Record<string, FolderState>>({});
  const [loading, setLoading] = useState(true);
  const [busyFolder, setBusyFolder] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reconnecting, setReconnecting] = useState(false);

  const authHeaders = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token
      ? { Authorization: 'Bearer ' + data.session.access_token, 'Content-Type': 'application/json' }
      : null;
  }, []);

  const load = useCallback(async () => {
    setError('');
    setLoading(true);
    const headers = await authHeaders();
    if (!headers) { setLoading(false); setError('Sign in again to see Drive folders.'); return; }
    const [status, rootsResult, linksResult, jobsResult] = await Promise.all([
      fetch(apiUrl('/api/auth/google-drive/status'), { headers }).catch(() => null),
      supabase.from('drive_roots').select('id,name,connection_id,folder_id,location_kind').eq('is_active', true).order('created_at'),
      supabase.from('job_drive_links').select('id,job_id,drive_folder_id,folder_name'),
      supabase.from('jobs').select('id,name'),
    ]);
    if (status && status.ok) {
      const data = await status.json().catch(() => ({}));
      setConnections((data.connections || []) as Connection[]);
    }
    if (rootsResult.error || linksResult.error || jobsResult.error) {
      setError('Drive folders could not be loaded. Refresh and try again.');
    }
    setRoots((rootsResult.data || []) as Root[]);
    setLinks((linksResult.data || []) as DriveLink[]);
    setJobNames(Object.fromEntries((jobsResult.data || []).map((job: { id: string; name: string }) => [job.id, job.name])));
    setLoading(false);
  }, [authHeaders]);

  useEffect(() => { void load(); }, [load]);

  const updateFolder = useCallback((folderId: string, next: FolderState) => {
    foldersRef.current = { ...foldersRef.current, [folderId]: next };
    setFolders(foldersRef.current);
  }, []);

  // The root is read by rootId. Every deeper folder is read by its Drive
  // folder ID, so browsing has no depth limit.
  const loadFolder = useCallback(async (root: Root, crumb: Crumb, isRoot = false, force = false) => {
    const cached = foldersRef.current[crumb.id];
    if (!force && cached && !cached.error) return;
    updateFolder(crumb.id, { loading: true, error: '', items: cached?.items ?? [] });
    const headers = await authHeaders();
    if (!headers) {
      updateFolder(crumb.id, { loading: false, error: 'Sign in again to read this folder.', items: [] });
      return;
    }
    try {
      const body = isRoot
        ? { rootId: root.id, connectionId: root.connection_id }
        : { folderId: crumb.id, connectionId: root.connection_id };
      const response = await fetch(apiUrl('/api/drive/browse'), {
        method: 'POST', headers, body: JSON.stringify(body),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'This folder could not be read.');
      updateFolder(crumb.id, {
        loading: false,
        error: '',
        items: ((data.items || []) as DriveItem[]).filter((item) => item.mimeType === FOLDER_MIME),
      });
    } catch (cause) {
      updateFolder(crumb.id, {
        loading: false,
        error: cause instanceof Error ? cause.message : 'This folder could not be read.',
        items: [],
      });
    }
  }, [authHeaders, updateFolder]);

  function toggleRoot(root: Root) {
    if (openRoot === root.id) { setOpenRoot(''); return; }
    setOpenRoot(root.id);
    const crumb = rootCrumb(root);
    setTrails((current) => current[root.id] ? current : { ...current, [root.id]: [crumb] });
    void loadFolder(root, crumb, true);
  }

  function openFolder(root: Root, trail: Crumb[], folder: DriveItem) {
    const next = [...trail, { id: folder.id, name: folder.name }];
    setTrails((current) => ({ ...current, [root.id]: next }));
    void loadFolder(root, next[next.length - 1]);
  }

  function jumpTo(root: Root, trail: Crumb[], index: number) {
    const next = trail.slice(0, index + 1);
    setTrails((current) => ({ ...current, [root.id]: next }));
    const crumb = next[next.length - 1];
    void loadFolder(root, crumb, index === 0);
  }

  function goUp(root: Root, trail: Crumb[]) {
    if (trail.length < 2) return;
    jumpTo(root, trail, trail.length - 2);
  }

  function refresh() {
    foldersRef.current = {};
    setFolders({});
    setTrails({});
    setOpenRoot('');
    void load();
  }

  async function createJobFromFolder(folder: DriveItem, root: Root) {
    const { data: userData } = await supabase.auth.getUser();
    const userId = userData.user?.id;
    if (!userId) { setError('Sign in again before creating a Job.'); return; }
    setBusyFolder(folder.id); setError(''); setNotice('');
    const { data: created, error: createError } = await supabase.from('jobs')
      .insert({ user_id: userId, name: folder.name })
      .select('id').single();
    if (createError || !created) {
      setBusyFolder('');
      setError(createError?.message || 'The Job could not be created.');
      return;
    }
    const headers = await authHeaders();
    const linked = headers
      ? await fetch(apiUrl('/api/jobs/' + encodeURIComponent(created.id) + '/drive-link'), {
          method: 'POST', headers, body: JSON.stringify({ folderId: folder.id, connectionId: root.connection_id }),
        }).catch(() => null)
      : null;
    setBusyFolder('');
    if (!linked || !linked.ok) {
      setNotice('Job created. The Drive folder link did not save — link it from the Job Drive tab.');
      await load();
      router.push('/jobs/' + created.id);
      return;
    }
    setNotice('Job created from Drive folder ' + folder.name + '.');
    await load();
    router.push('/jobs/' + created.id + '?tab=drive');
  }

  async function reconnectDrive() {
    setError('');
    const headers = await authHeaders();
    if (!headers) { setError('Sign in again before reconnecting Google Drive.'); return; }
    setReconnecting(true);
    try {
      const response = await fetch(apiUrl('/api/auth/google-drive/connect'), { method: 'POST', headers });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.url) throw new Error(data.error || 'Could not start Google Drive connection.');
      window.location.assign(data.url);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not start Google Drive connection.');
      setReconnecting(false);
    }
  }

  const needsReconnect = (connection: Connection) => connection.needs_reconnect === true || connection.has_drive_scope === false || connection.healthy === false;
  const reconnectConnections = connections.filter(needsReconnect);
  const connected = connections.filter((connection) => connection.connection_status === 'connected' && !needsReconnect(connection));
  const linkedByFolder = new Map(links.map((link) => [link.drive_folder_id, link]));
  const reconnectMissingScope = reconnectConnections.some((connection) => connection.reconnect_reason === 'missing_drive_scope' || connection.has_drive_scope === false);

  return (
    <section className="jobs-drive" aria-label="Google Drive">
      <div className="jobs-drive__head">
        <strong>Google Drive</strong>
        <span>
          {connected.length
            ? connected.length + (connected.length === 1 ? ' account connected' : ' accounts connected') + ' · ' + (roots.length ? roots.length + (roots.length === 1 ? ' root' : ' roots') : 'no Drive root saved')
            : reconnectConnections.length
              ? 'Google Drive needs reconnecting'
              : 'No Google account connected'}
        </span>
      </div>
      {connected.length ? (
        <button
          type="button"
          className="jobs-drive__action jobs-drive__refresh"
          disabled={loading}
          onClick={refresh}
        >
          {loading ? 'Refreshing…' : 'Refresh folders'}
        </button>
      ) : null}

      {loading ? <p className="jobs-drive__muted">Reading Drive configuration…</p> : null}
      {error ? <p className="jobs-drive__error" role="alert">{error}</p> : null}

      {!loading && reconnectConnections.length ? (
        <div className="jobs-drive__reconnect">
          <p className="jobs-drive__error" role="alert">
            {reconnectMissingScope ? 'Google Drive needs reconnecting to grant folder access.' : 'Google Drive needs reconnecting.'}
          </p>
          <button type="button" className="jobs-drive__action" disabled={reconnecting} onClick={() => void reconnectDrive()}>
            {reconnecting ? 'Opening Google…' : 'Reconnect Google Drive'}
          </button>
        </div>
      ) : null}

      {!loading && !connected.length && !reconnectConnections.length ? (
        <p className="jobs-drive__muted">
          Connect Google Drive to see live folders here. <Link href="/connections#prefs-drive">Open Connections</Link>
        </p>
      ) : null}

      {!loading && (connected.length || reconnectConnections.length) && !roots.length ? (
        <p className="jobs-drive__muted">
          No Drive root is saved yet. <Link href="/connections#prefs-drive">Choose a root folder</Link>
        </p>
      ) : null}

      {roots.map((root) => {
        const isOpen = openRoot === root.id;
        const trail = trails[root.id] || [rootCrumb(root)];
        const current = trail[trail.length - 1];
        const state = folders[current.id];
        const atRoot = trail.length === 1;
        return (
          <div className="jobs-drive__root" key={root.id}>
            <button type="button" className="jobs-drive__root-button" aria-expanded={isOpen} onClick={() => toggleRoot(root)}>
              <span className="jobs-drive__root-mark" aria-hidden="true">{isOpen ? '▾' : '▸'}</span>
              <span className="jobs-drive__root-copy">
                <strong>{root.name}</strong>
                <small>{root.location_kind === 'shared_drive' ? 'Shared Drive' : 'My Drive'}</small>
              </span>
            </button>
            {isOpen ? (
              <div className="jobs-drive__folders">
                <div className="jobs-drive__path">
                  {!atRoot ? (
                    <button type="button" className="jobs-drive__action jobs-drive__up" onClick={() => goUp(root, trail)}>
                      <span aria-hidden="true">←</span> Up
                    </button>
                  ) : null}
                  <nav className="jobs-drive__crumbs" aria-label={'Folder path in ' + root.name}>
                    {trail.map((crumb, index) => {
                      const last = index === trail.length - 1;
                      return last ? (
                        <span key={crumb.id} className="jobs-drive__crumb is-current" aria-current="true">{crumb.name}</span>
                      ) : (
                        <span key={crumb.id} className="jobs-drive__crumb-wrap">
                          <button type="button" className="jobs-drive__action jobs-drive__crumb" onClick={() => jumpTo(root, trail, index)}>{crumb.name}</button>
                          <span aria-hidden="true">/</span>
                        </span>
                      );
                    })}
                  </nav>
                </div>
                {state?.loading ? <p className="jobs-drive__muted">Reading folders…</p> : null}
                {state?.error ? <p className="jobs-drive__error" role="alert">{state.error}</p> : null}
                {state && !state.loading && !state.error && !state.items.length ? (
                  <p className="jobs-drive__muted">{atRoot ? 'No subfolders in this root.' : 'No subfolders in this folder.'}</p>
                ) : null}
                {state?.items.map((folder) => {
                  const link = linkedByFolder.get(folder.id);
                  return (
                    <div className="jobs-drive__folder" key={folder.id}>
                      <button
                        type="button"
                        className="jobs-drive__action jobs-drive__folder-open"
                        aria-label={'Open folder ' + folder.name}
                        onClick={() => openFolder(root, trail, folder)}
                      >
                        <span className="jobs-drive__folder-copy">
                          <strong>{folder.name}</strong>
                          <small>{link ? 'Linked to ' + (jobNames[link.job_id] || 'a Job') : 'Not linked to a Job'}</small>
                        </span>
                      </button>
                      <span className="jobs-drive__folder-actions">
                        <a
                          className="jobs-drive__icon"
                          href={'https://drive.google.com/drive/folders/' + encodeURIComponent(folder.id)}
                          target="_blank"
                          rel="noreferrer"
                          title={'Open ' + folder.name + ' in Google Drive'}
                          aria-label={'Open ' + folder.name + ' in Google Drive'}
                        >↗</a>
                        {link ? (
                          <Link className="jobs-drive__action" href={'/jobs/' + link.job_id + '?tab=drive'}>Open Job</Link>
                        ) : (
                          <button type="button" className="jobs-drive__action" disabled={busyFolder === folder.id} onClick={() => void createJobFromFolder(folder, root)}>
                            {busyFolder === folder.id ? 'Creating…' : 'Create Job'}
                          </button>
                        )}
                      </span>
                    </div>
                  );
                })}
              </div>
            ) : null}
          </div>
        );
      })}

      {notice ? <p className="jobs-drive__notice" role="status">{notice}</p> : null}
    </section>
  );
}
