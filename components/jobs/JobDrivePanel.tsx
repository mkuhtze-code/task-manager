'use client';

import InstrumentLoadingState from '@/components/instrument/InstrumentLoadingState';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { supabase } from '@/lib/supabaseClient';
import { apiUrl } from '@/lib/authedFetch';
import { driveActionErrorMessage, driveFolderDisplayName, driveRootDisplayName } from '@/lib/jobs/googleDriveConfig';
import { requestConfirm } from '@/lib/ui/confirm';

type DriveLink = {
  id: string;
  connection_id: string;
  root_id: string | null;
  template_id: string | null;
  drive_folder_id: string;
  drive_id: string | null;
  folder_name: string;
  link_mode: string;
  applied_template_version: number | null;
  last_verified_at: string | null;
};
type DriveConnection = { id: string; connected_email: string | null; connection_status: string };
type DriveItem = {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime: string | null;
  size: string | null;
  webViewLink: string | null;
};
type ProvisionFolder = { key: string; name: string; path: string[] };
type ProvisionPreview = {
  route: { ruleId: string; rootId: string; templateId: string | null } | null;
  root: { id: string; name: string; location_kind: string } | null;
  template: { id: string; name: string; version: number } | null;
  jobFolderName: string;
  folders: ProvisionFolder[];
  validation: { valid: boolean; errors: string[] };
  roots: { id: string; name: string; location_kind: string }[];
  templates: { id: string; name: string; version: number; folder_count: number }[];
};
type FolderContents = { loading: boolean; error: string; items: DriveItem[] };
type Crumb = { id: string; name: string };

declare global { interface Window { gapi?: any; google?: any; } }

const FOLDER_MIME = 'application/vnd.google-apps.folder';
const MAX_VISIBLE_ITEMS = 24;

function formatBytes(size: string | null): string {
  if (!size) return '';
  const bytes = Number(size);
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return Math.round(bytes / 1024) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}
function verifiedLabel(value: string | null): string {
  if (!value) return 'Not verified yet';
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return 'Not verified yet';
  return 'Verified ' + new Date(parsed).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}
function modifiedLabel(value: string | null): string {
  if (!value) return '';
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return '';
  return 'Updated ' + new Date(parsed).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}
function driveFolderUrl(id: string): string {
  return 'https://drive.google.com/drive/folders/' + encodeURIComponent(id);
}

/**
 * Google Drive inside one Job.
 * Links a live folder, shows its visible contents, and provisions the
 * configured Job folder from the user's layout after an explicit preview.
 */
export default function JobDrivePanel({ jobId }: { jobId: string }) {
  const [links, setLinks] = useState<DriveLink[]>([]);
  const [connections, setConnections] = useState<DriveConnection[]>([]);
  const [selectedConnection, setSelectedConnection] = useState('');
  /** Folder contents keyed by Drive folder ID, so drilling in reuses one cache. */
  const [contents, setContents] = useState<Record<string, FolderContents>>({});
  const contentsRef = useRef<Record<string, FolderContents>>({});
  /** Breadcrumb trail keyed by Job link ID. The first crumb is the linked folder. */
  const [trails, setTrails] = useState<Record<string, Crumb[]>>({});
  const [preview, setPreview] = useState<ProvisionPreview | null>(null);
  const [previewError, setPreviewError] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);
  const [provisionRoot, setProvisionRoot] = useState('');
  const [provisionTemplate, setProvisionTemplate] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [creating, setCreating] = useState(false);
  const [editingPlan, setEditingPlan] = useState(false);

  const authHeaders = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token
      ? { Authorization: 'Bearer ' + data.session.access_token, 'Content-Type': 'application/json' }
      : null;
  }, []);

  const loadContents = useCallback(async (link: DriveLink, folderId?: string, force = false) => {
    const target = folderId || link.drive_folder_id;
    const cached = contentsRef.current[target];
    if (!force && cached && !cached.error) return;
    const update = (next: FolderContents) => {
      contentsRef.current = { ...contentsRef.current, [target]: next };
      setContents(contentsRef.current);
    };
    update({ loading: true, error: '', items: cached?.items ?? [] });
    const headers = await authHeaders();
    if (!headers) {
      update({ loading: false, error: 'Sign in again to read this folder.', items: [] });
      return;
    }
    try {
      const response = await fetch(apiUrl('/api/drive/browse'), {
        method: 'POST', headers,
        body: JSON.stringify({ connectionId: link.connection_id, folderId: target }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'This folder could not be read.');
      update({ loading: false, error: '', items: (data.items || []) as DriveItem[] });
    } catch (cause) {
      update({ loading: false, error: driveActionErrorMessage(cause, 'This folder could not be read. Try again.'), items: [] });
    }
  }, [authHeaders]);

  // A defined templateId is sent even when empty: that asks for "Job folder only"
  // instead of silently falling back to the routed template.
  const loadPreview = useCallback(async (rootId?: string, templateId?: string) => {
    const headers = await authHeaders();
    if (!headers) { setPreviewLoading(false); return null; }
    setPreviewLoading(true);
    setPreviewError('');
    try {
      const search = new URLSearchParams();
      if (rootId) search.set('rootId', rootId);
      if (templateId !== undefined) search.set('templateId', templateId);
      const query = search.toString();
      const response = await fetch(
        apiUrl('/api/jobs/' + encodeURIComponent(jobId) + '/drive-provision') + (query ? '?' + query : ''),
        { headers },
      );
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setPreview(null);
        setPreviewError(data.error || 'Folder settings could not be loaded.');
        return null;
      }
      const next = data as ProvisionPreview;
      setPreview(next);
      setProvisionRoot(next.root?.id ?? '');
      setProvisionTemplate(next.template?.id ?? '');
      return next;
    } catch (cause) {
      setPreview(null);
      setPreviewError(driveActionErrorMessage(cause, 'Folder settings could not be loaded. Try again.'));
      return null;
    } finally {
      setPreviewLoading(false);
    }
  }, [authHeaders, jobId]);

  const load = useCallback(async () => {
    setError('');
    setLoadFailed(false);
    const headers = await authHeaders();
    if (!headers) { setLoading(false); setLoadFailed(true); setError('Sign in again to use Google Drive with this Job.'); return; }
    try {
      const response = await fetch(apiUrl('/api/jobs/' + encodeURIComponent(jobId) + '/drive-link'), { headers });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Drive links could not be loaded.');
      const nextLinks = (data.links || []) as DriveLink[];
      const nextConnections = (data.connections || []) as DriveConnection[];
      setLinks(nextLinks);
      setConnections(nextConnections);
      contentsRef.current = {};
      setContents({});
      setTrails(
        Object.fromEntries(nextLinks.map((link) => [link.id, [{ id: link.drive_folder_id, name: driveFolderDisplayName(link.folder_name) }]]))
      );
      setSelectedConnection((current) => current && nextConnections.some((item) => item.id === current && item.connection_status === 'connected')
        ? current
        : nextConnections.find((item) => item.connection_status === 'connected')?.id || '');
      nextLinks.forEach((link) => { void loadContents(link, link.drive_folder_id, true); });
      await loadPreview();
    } catch (cause) {
      setLoadFailed(true);
      setError(driveActionErrorMessage(cause, 'Drive links could not be loaded. Try again.'));
      setPreview(null);
    } finally {
      setLoading(false);
    }
  }, [authHeaders, jobId, loadContents, loadPreview]);

  useEffect(() => { void load(); }, [load]);

  async function linkFolder(folderId: string, connectionId: string) {
    const headers = await authHeaders();
    if (!headers) { setError('Sign in again before linking a Drive folder.'); setBusy(false); return; }
    try {
      const response = await fetch(apiUrl('/api/jobs/' + encodeURIComponent(jobId) + '/drive-link'), {
        method: 'POST', headers, body: JSON.stringify({ folderId, connectionId }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'The folder could not be linked.');
      setNotice('Drive folder linked to this Job.');
      setCreating(false);
      await load();
    } catch (cause) {
      setError(driveActionErrorMessage(cause, 'The folder could not be linked. Try again.'));
    } finally {
      setBusy(false);
    }
  }

  async function openPicker() {
    if (!selectedConnection) { setError('Connect Google Drive in Connections first.'); return; }
    const headers = await authHeaders();
    if (!headers) { setError('Sign in again before selecting a folder.'); return; }
    setBusy(true); setError(''); setNotice('');
    try {
      const response = await fetch(apiUrl('/api/auth/google-drive/picker-token'), {
        method: 'POST', headers, body: JSON.stringify({ connectionId: selectedConnection }),
      });
      const config = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(config.error || 'Google Picker is unavailable.');
      const loadScript = (src: string) => new Promise<void>((resolve, reject) => {
        const existing = document.querySelector('script[data-google-picker="true"]') as HTMLScriptElement | null;
        if (existing) { resolve(); return; }
        const script = document.createElement('script');
        script.src = src; script.async = true; script.dataset.googlePicker = 'true';
        script.onload = () => resolve(); script.onerror = () => reject(new Error('Google Picker could not load.'));
        document.head.appendChild(script);
      });
      await loadScript('https://apis.google.com/js/api.js');
      await new Promise<void>((resolve, reject) => window.gapi.load('picker', { callback: resolve, onerror: reject }));
      const picker = new window.google.picker.PickerBuilder()
        .addView(new window.google.picker.DocsView(window.google.picker.ViewId.FOLDERS)
          .setSelectFolderEnabled(true).setIncludeFolders(true).setMimeTypes(FOLDER_MIME))
        .enableFeature(window.google.picker.Feature.SUPPORTS_DRIVES)
        .setOAuthToken(config.accessToken).setDeveloperKey(config.apiKey).setAppId(config.appId)
        .setCallback((data: any) => {
          if (data.action === window.google.picker.Action.CANCEL) { setBusy(false); return; }
          if (data.action !== window.google.picker.Action.PICKED) return;
          const selected = data.docs?.[0];
          if (!selected?.id) { setError('No folder was selected.'); setBusy(false); return; }
          void linkFolder(selected.id, selectedConnection);
        }).build();
      picker.setVisible(true);
    } catch (cause) {
      setError(driveActionErrorMessage(cause, 'Could not open Google Picker. Check your connection and try again.'));
      setBusy(false);
    }
  }

  async function provision() {
    if (!provisionRoot) { setError('Choose a Drive root for this Job.'); return; }
    const target = preview?.roots.find((root) => root.id === provisionRoot);
    if (!(await requestConfirm({ title: 'Create Job folder', message: 'Create this Job folder in ' + (target ? driveRootDisplayName(target.name, target.location_kind) : 'the selected root') + '? Existing folders with the same names are reused. Nothing is moved or deleted.', confirmLabel: 'Create folder', cancelLabel: 'Cancel', danger: false }))) return;
    const headers = await authHeaders();
    if (!headers) { setError('Sign in again before creating the Job folder.'); return; }
    setBusy(true); setError(''); setNotice('');
    try {
      const response = await fetch(apiUrl('/api/jobs/' + encodeURIComponent(jobId) + '/drive-provision'), {
        method: 'POST', headers,
        body: JSON.stringify({ rootId: provisionRoot, templateId: provisionTemplate || null }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'The Job folder could not be created.');
      const created = Array.isArray(data.createdFolders) ? data.createdFolders.length : 0;
      const reused = Array.isArray(data.reusedFolders) ? data.reusedFolders.length : 0;
      setNotice('Drive folder ready. ' + created + ' created, ' + reused + ' reused.');
      setCreating(false);
      setEditingPlan(false);
      await load();
    } catch (cause) {
      setError(driveActionErrorMessage(cause, 'The Job folder could not be created. Try again.'));
    } finally {
      setBusy(false);
    }
  }

  async function unlink(link: DriveLink) {
    const linkName = driveFolderDisplayName(link.folder_name);
    if (!(await requestConfirm({ message: `Remove the link to "${linkName}" from this Job? The Google Drive folder and its files will remain untouched.`, title: 'Unlink Drive folder', confirmLabel: 'Remove link', cancelLabel: 'Keep link' }))) return;
    const linkId = link.id;
    const headers = await authHeaders();
    if (!headers) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const response = await fetch(apiUrl('/api/jobs/' + encodeURIComponent(jobId) + '/drive-link'), {
        method: 'DELETE', headers, body: JSON.stringify({ linkId }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not remove the link.');
      setNotice('Job link removed. The Drive folder was not changed.');
      await load();
    } catch (cause) {
      setError(driveActionErrorMessage(cause, 'Could not remove the link. Try again.'));
    } finally {
      setBusy(false);
    }
  }

  async function chooseTemplate(templateId: string) {
    setProvisionTemplate(templateId);
    setError('');
    await loadPreview(provisionRoot || undefined, templateId);
  }

  function openFolder(link: DriveLink, trail: Crumb[], folder: DriveItem) {
    const next = [...trail, { id: folder.id, name: driveFolderDisplayName(folder.name) }];
    setTrails((current) => ({ ...current, [link.id]: next }));
    void loadContents(link, folder.id);
  }

  function jumpTo(link: DriveLink, trail: Crumb[]) {
    setTrails((current) => ({ ...current, [link.id]: trail }));
    void loadContents(link, trail[trail.length - 1].id);
  }

  const connected = connections.filter((connection) => connection.connection_status === 'connected');
  const showAccountPicker = connected.length > 1;
  const selectedRoot = preview?.roots.find((root) => root.id === provisionRoot) || null;
  const selectedTemplate = preview?.templates.find((template) => template.id === provisionTemplate) || null;
  const planCount = preview?.folders.length ?? 0;
  const planLabel = preview?.folders
    .map((folder) => (folder.path.length ? folder.path.join('/') + '/' + folder.name : folder.name))
    .join(', ');

  const accountPicker = showAccountPicker ? (
    <div className="job-drive-panel__account">
      <label htmlFor={'job-drive-account-' + jobId}>Google account</label>
      <select id={'job-drive-account-' + jobId} value={selectedConnection} onChange={(event) => setSelectedConnection(event.target.value)}>
        {connected.map((connection) => (
          <option key={connection.id} value={connection.id}>
            {connection.connected_email || 'Google account'}
          </option>
        ))}
      </select>
    </div>
  ) : null;

  return (
    <section className="job-drive-panel" aria-label="Google Drive folders">
      {!loading ? (
        <p className="job-drive-panel__state" role="status">
          {links.length ? 'Drive folder linked' : 'No Drive folder linked'}
        </p>
      ) : null}

      {loading ? <InstrumentLoadingState label="Loading Drive" variant="panel" rows={2} /> : null}

      {!loading && loadFailed && !links.length ? (
        <div className="job-drive-panel__error-row" role="alert">
          <span>{error || 'Drive links could not be loaded.'}</span>
          <button type="button" className="job-drive-panel__action" onClick={() => void load()}>Retry</button>
        </div>
      ) : null}

      {!loading && !loadFailed && creating ? (
        <div className="job-drive-panel__create">
          <div className="job-drive-panel__create-head">
            <strong>{links.length ? 'Create a new Job folder' : "Create this Job's folder"}</strong>
          </div>

          {previewLoading && !preview ? <InstrumentLoadingState label="Loading folder settings" variant="panel" rows={2} /> : null}

          {previewError && !preview ? (
            <div className="job-drive-panel__error-row" role="alert">
              <span>{previewError}</span>
              <button
                type="button"
                className="job-drive-panel__action"
                onClick={() => void loadPreview(provisionRoot || undefined, provisionTemplate)}
              >
                Retry
              </button>
            </div>
          ) : null}

          {preview ? (
            preview.roots.length ? (
              <>
                <div className="job-drive-panel__summary">
                  <p><span>Folder</span><strong>{driveFolderDisplayName(preview.jobFolderName, 'Job folder')}</strong></p>
                  <p><span>In</span><strong>{selectedRoot ? driveRootDisplayName(selectedRoot.name, selectedRoot.location_kind) : preview.root ? driveRootDisplayName(preview.root.name, preview.root.location_kind) : 'Choose a root'}</strong></p>
                  <p><span>Layout</span><strong>{selectedTemplate ? `${selectedTemplate.name} · v${selectedTemplate.version}` : 'Job folder only'}</strong></p>
                  <button
                    type="button"
                    className="job-drive-panel__action job-drive-panel__change"
                    onClick={() => setEditingPlan((value) => !value)}
                  >
                    {editingPlan ? 'Done' : 'Change'}
                  </button>
                </div>

                {editingPlan ? (
                  <div className="job-drive-panel__fields">
                    <label htmlFor={'job-drive-root-' + jobId}>Drive root</label>
                    <select id={'job-drive-root-' + jobId} value={provisionRoot} onChange={(event) => { setProvisionRoot(event.target.value); setNotice(''); }}>
                      <option value="">Choose a root</option>
                      {preview.roots.map((root) => (
                        <option key={root.id} value={root.id}>{driveRootDisplayName(root.name, root.location_kind)}</option>
                      ))}
                    </select>
                    <label htmlFor={'job-drive-template-' + jobId}>Folder layout</label>
                    <select id={'job-drive-template-' + jobId} value={provisionTemplate} onChange={(event) => void chooseTemplate(event.target.value)}>
                      <option value="">Job folder only</option>
                      {preview.templates.map((template) => (
                        <option key={template.id} value={template.id}>{template.name} · v{template.version}</option>
                      ))}
                    </select>
                  </div>
                ) : null}

                <p className="job-drive-panel__muted">
                  {planCount ? 'Folders: ' + planLabel : 'Only the Job folder will be created.'}
                </p>
                {!preview.validation.valid ? (
                  <p className="job-drive-panel__error" role="alert">{preview.validation.errors.slice(0, 2).join(' · ')}</p>
                ) : null}

                <div className="job-drive-panel__actions">
                  <button
                    type="button"
                    className="job-drive-panel__action is-primary"
                    disabled={busy || !provisionRoot || !preview.validation.valid}
                    onClick={() => void provision()}
                  >
                    {busy ? 'Working…' : links.length ? 'Create and replace link' : 'Create Job folder'}
                  </button>
                  <button
                    type="button"
                    className="job-drive-panel__action"
                    disabled={busy}
                    onClick={() => { setCreating(false); setEditingPlan(false); }}
                  >
                    Cancel
                  </button>
                </div>
              </>
            ) : (
              <>
                <p className="job-drive-panel__muted">
                  No Drive root is saved yet. Pick any folder in Google Drive, at any depth, in <Link href="/connections#prefs-drive">Connections</Link> first.
                </p>
                <div className="job-drive-panel__actions">
                  <button type="button" className="job-drive-panel__action" onClick={() => setCreating(false)}>Back</button>
                </div>
              </>
            )
          ) : null}

          {!preview && !previewError && !previewLoading ? (
            <div className="job-drive-panel__actions">
              <button type="button" className="job-drive-panel__action" onClick={() => setCreating(false)}>Back</button>
            </div>
          ) : null}
        </div>
      ) : null}

      {!loading && !loadFailed && !creating && links.length ? (
        <div className="job-drive-panel__links">
          {links.map((link) => {
            const linkName = driveFolderDisplayName(link.folder_name);
            const trail = trails[link.id] || [{ id: link.drive_folder_id, name: linkName }];
            const current = trail[trail.length - 1];
            const folder = contents[current.id];
            const items = folder?.items ?? [];
            const folders = items.filter((item) => item.mimeType === FOLDER_MIME);
            const files = items.filter((item) => item.mimeType !== FOLDER_MIME);
            const ordered = [...folders, ...files];
            return (
              <div className="job-drive-panel__linked" key={link.id}>
                <div className="job-drive-panel__linked-head">
                  <div className="job-drive-panel__linked-title">
                    <strong>{linkName}</strong>
                    <small>{link.drive_id ? 'Shared Drive' : 'My Drive'} · {verifiedLabel(link.last_verified_at)}</small>
                  </div>
                  <a
                    className="job-drive-panel__action is-primary"
                    href={driveFolderUrl(current.id)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Open in Drive
                  </a>
                </div>

                <div className="job-drive-panel__contents">
                  <div className="job-drive-panel__contents-head">
                    <span>Folder contents</span>
                    <div className="job-drive-panel__contents-actions">
                      {trail.length > 1 ? (
                        <button type="button" onClick={() => jumpTo(link, trail.slice(0, trail.length - 1))}>Back</button>
                      ) : null}
                      <button type="button" disabled={busy || folder?.loading} onClick={() => void loadContents(link, current.id, true)}>
                        {folder?.loading ? 'Reading…' : 'Refresh'}
                      </button>
                    </div>
                  </div>
                  {trail.length > 1 ? (
                    <nav className="job-drive-panel__crumbs" aria-label={'Folder path inside ' + linkName}>
                      {trail.map((crumb, index) => {
                        const last = index === trail.length - 1;
                        return last ? (
                          <span key={crumb.id} className="job-drive-panel__crumb is-current" aria-current="true">{crumb.name}</span>
                        ) : (
                          <span key={crumb.id} className="job-drive-panel__crumb-wrap">
                            <button type="button" className="job-drive-panel__crumb" onClick={() => jumpTo(link, trail.slice(0, index + 1))}>{crumb.name}</button>
                            <span aria-hidden="true">/</span>
                          </span>
                        );
                      })}
                    </nav>
                  ) : null}
                  {folder?.error ? <p className="job-drive-panel__error" role="alert">{folder.error}</p> : null}
                  {!folder ? <p className="job-drive-panel__muted">Reading this folder…</p> : null}
                  {folder && !folder.loading && !folder.error && !ordered.length ? (
                    <p className="job-drive-panel__muted">No items are visible here. Pick that folder in the picker to connect it again.</p>
                  ) : null}
                  {ordered.length ? (
                    <ul className="job-drive-panel__items">
                      {ordered.slice(0, MAX_VISIBLE_ITEMS).map((item) => {
                        const isFolder = item.mimeType === FOLDER_MIME;
                        const modified = modifiedLabel(item.modifiedTime);
                        const itemName = driveFolderDisplayName(item.name, isFolder ? 'Google Drive folder' : 'Google Drive file');
                        return (
                          <li key={item.id} className="job-drive-panel__item">
                            <span className="job-drive-panel__item-mark" aria-hidden="true">{isFolder ? '▸' : '·'}</span>
                            <span className="job-drive-panel__item-copy">
                              {isFolder ? (
                                <button type="button" className="job-drive-panel__item-open" aria-label={'Open folder ' + itemName} onClick={() => openFolder(link, trail, item)}>
                                  {itemName}
                                </button>
                              ) : item.webViewLink ? (
                                <a href={item.webViewLink} target="_blank" rel="noreferrer">{itemName}</a>
                              ) : <strong>{itemName}</strong>}
                              <small>{isFolder ? 'Folder' : formatBytes(item.size) || 'File'}{modified ? ' · ' + modified : ''}</small>
                            </span>
                            {isFolder || item.webViewLink ? (
                              <a
                                className="job-drive-panel__item-drive"
                                href={isFolder ? driveFolderUrl(item.id) : item.webViewLink!}
                                target="_blank"
                                rel="noreferrer"
                                title={'Open ' + itemName + ' in Google Drive'}
                                aria-label={'Open ' + itemName + ' in Google Drive'}
                              >↗</a>
                            ) : null}
                          </li>
                        );
                      })}
                    </ul>
                  ) : null}
                  {ordered.length > MAX_VISIBLE_ITEMS ? (
                    <p className="job-drive-panel__muted">{ordered.length - MAX_VISIBLE_ITEMS} more items. Open the folder in Drive to see all.</p>
                  ) : null}
                </div>

                <details className="job-drive-panel__options">
                  <summary>Folder options</summary>
                  <div className="job-drive-panel__options-body">
                    {accountPicker}
                    {connected.length ? (
                      <>
                        <p className="job-drive-panel__muted">Pick any folder in Google Drive, at any depth. Pick a different folder any time.</p>
                        <button type="button" className="job-drive-panel__action" disabled={busy} onClick={() => void openPicker()}>
                          {busy ? 'Opening Google…' : 'Link a different folder'}
                        </button>
                        <button
                          type="button"
                          className="job-drive-panel__action"
                          disabled={busy}
                          onClick={() => { setCreating(true); setEditingPlan(false); setError(''); setNotice(''); }}
                        >
                          Create a new Job folder
                        </button>
                      </>
                    ) : null}
                    <button
                      type="button"
                      className="job-drive-panel__action job-drive-panel__action--danger"
                      disabled={busy}
                      onClick={() => void unlink(link)}
                    >
                      Unlink
                    </button>
                  </div>
                </details>
              </div>
            );
          })}
        </div>
      ) : null}

      {!loading && !loadFailed && !creating && !links.length ? (
        <div className="job-drive-panel__empty">
          <p className="job-drive-panel__muted">This Job has no Drive folder yet. Pick any folder in Google Drive, at any depth, or create this Job&apos;s folder.</p>
          {accountPicker}
          {connected.length ? (
            <div className="job-drive-panel__actions">
              <button type="button" className="job-drive-panel__action is-primary" disabled={busy || !selectedConnection} onClick={() => void openPicker()}>
                {busy ? 'Opening Google…' : 'Link existing folder'}
              </button>
              <button
                type="button"
                className="job-drive-panel__action"
                disabled={busy || !selectedConnection}
                onClick={() => { setCreating(true); setEditingPlan(false); setError(''); setNotice(''); }}
              >
                Create this job&apos;s folder
              </button>
            </div>
          ) : (
            <Link className="job-drive-panel__settings-link" href="/connections#prefs-drive">Connect Google Drive in Connections</Link>
          )}
        </div>
      ) : null}

      {notice ? <p className="job-drive-panel__message" role="status">{notice}</p> : null}
      {error && !(loadFailed && !links.length) ? <p className="job-drive-panel__error" role="alert">{error}</p> : null}
      {!loading ? <p className="job-drive-panel__hint">Dokkit does not move or delete Drive files.</p> : null}
    </section>
  );
}
