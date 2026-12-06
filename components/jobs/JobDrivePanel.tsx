'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { supabase } from '@/lib/supabaseClient';

type DriveLink = {
  id: string;
  connection_id: string;
  drive_folder_id: string;
  drive_id: string | null;
  folder_name: string;
  link_mode: string;
  last_verified_at: string | null;
};
type DriveConnection = { id: string; connected_email: string | null; connection_status: string };
declare global { interface Window { gapi?: any; google?: any; } }

export default function JobDrivePanel({ jobId }: { jobId: string }) {
  const [links, setLinks] = useState<DriveLink[]>([]);
  const [connections, setConnections] = useState<DriveConnection[]>([]);
  const [selectedConnection, setSelectedConnection] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const authHeaders = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token
      ? { Authorization: 'Bearer ' + data.session.access_token, 'Content-Type': 'application/json' }
      : null;
  }, []);

  const load = useCallback(async () => {
    const headers = await authHeaders();
    if (!headers) { setLoading(false); return; }
    const response = await fetch('/app/api/jobs/' + encodeURIComponent(jobId) + '/drive-link', { headers });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) setMessage(data.error || 'Drive links could not be loaded.');
    else {
      setLinks((data.links || []) as DriveLink[]);
      const next = (data.connections || []) as DriveConnection[];
      setConnections(next);
      setSelectedConnection((current) => current && next.some((item) => item.id === current)
        ? current : next.find((item) => item.connection_status === 'connected')?.id || '');
    }
    setLoading(false);
  }, [authHeaders, jobId]);

  useEffect(() => { void load(); }, [load]);

  async function linkFolder(folderId: string, connectionId: string) {
    const headers = await authHeaders();
    if (!headers) { setMessage('Sign in again before linking a Drive folder.'); setBusy(false); return; }
    const response = await fetch('/app/api/jobs/' + encodeURIComponent(jobId) + '/drive-link', {
      method: 'POST', headers, body: JSON.stringify({ folderId, connectionId }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) setMessage(data.error || 'The folder could not be linked.');
    else { setMessage('Drive folder linked to this Job.'); await load(); }
    setBusy(false);
  }

  async function openPicker() {
    if (!selectedConnection) { setMessage('Connect Google Drive in Preferences first.'); return; }
    const headers = await authHeaders();
    if (!headers) { setMessage('Sign in again before selecting a folder.'); return; }
    setBusy(true); setMessage('');
    try {
      const response = await fetch('/app/api/auth/google-drive/picker-token', {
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
          .setSelectFolderEnabled(true).setIncludeFolders(true).setMimeTypes('application/vnd.google-apps.folder'))
        .enableFeature(window.google.picker.Feature.SUPPORT_DRIVES)
        .setOAuthToken(config.accessToken).setDeveloperKey(config.apiKey).setAppId(config.appId)
        .setCallback((data: any) => {
          if (data.action === window.google.picker.Action.CANCEL) { setBusy(false); return; }
          if (data.action !== window.google.picker.Action.PICKED) return;
          const selected = data.docs?.[0];
          if (!selected?.id) { setMessage('No folder was selected.'); setBusy(false); return; }
          void linkFolder(selected.id, selectedConnection);
        }).build();
      picker.setVisible(true);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not open Google Picker.');
      setBusy(false);
    }
  }

  async function unlink(linkId: string) {
    if (!window.confirm('Remove this link from the Job? The Google Drive folder and its files will remain untouched.')) return;
    const headers = await authHeaders();
    if (!headers) return;
    setBusy(true);
    const response = await fetch('/app/api/jobs/' + encodeURIComponent(jobId) + '/drive-link', {
      method: 'DELETE', headers, body: JSON.stringify({ linkId }),
    });
    const data = await response.json().catch(() => ({}));
    setMessage(response.ok ? 'Job link removed. The Drive folder was not changed.' : data.error || 'Could not remove the link.');
    setBusy(false);
    await load();
  }

  return (
    <section className="job-drive-panel" aria-label="Google Drive folders">
      <div className="job-drive-panel__intro">
        <strong>Google Drive</strong>
        <span>Existing folders can be linked without moving or changing their contents.</span>
      </div>
      {loading ? <p className="job-drive-panel__muted">Loading Drive links…</p> : null}
      {!loading && links.length ? (
        <div className="job-drive-panel__links">
          {links.map((link) => (
            <div className="job-drive-panel__link" key={link.id}>
              <div className="job-drive-panel__folder-mark" aria-hidden="true">↗</div>
              <div className="job-drive-panel__link-copy">
                <strong>{link.folder_name}</strong>
                <span>{connections.find((connection) => connection.id === link.connection_id)?.connected_email || 'Google Drive'} · {link.drive_id ? 'Shared Drive' : 'My Drive'}</span>
                <a href={'https://drive.google.com/drive/folders/' + encodeURIComponent(link.drive_folder_id)} target="_blank" rel="noreferrer">Open folder in Drive</a>
              </div>
              <button type="button" className="meeting-pill meeting-pill--quiet" disabled={busy} onClick={() => void unlink(link.id)}>Unlink</button>
            </div>
          ))}
        </div>
      ) : null}
      {!loading && !links.length ? <p className="job-drive-panel__muted">No Drive folder is linked to this Job.</p> : null}
      {connections.length ? (
        <div className="job-drive-panel__connect">
          <label htmlFor={'job-drive-account-' + jobId}>Google account</label>
          <select id={'job-drive-account-' + jobId} value={selectedConnection} onChange={(event) => setSelectedConnection(event.target.value)}>
            {connections.map((connection) => <option key={connection.id} value={connection.id} disabled={connection.connection_status !== 'connected'}>
              {connection.connected_email || 'Google account'} · {connection.connection_status}
            </option>)}
          </select>
          <button type="button" className="meeting-pill meeting-pill--primary" disabled={busy || !selectedConnection} onClick={() => void openPicker()}>
            {busy ? 'Working…' : 'Link existing Drive folder'}
          </button>
        </div>
      ) : !loading ? (
        <Link className="job-drive-panel__settings-link" href="/preferences#prefs-drive">Connect Google Drive in Preferences</Link>
      ) : null}
      {message ? <p className="job-drive-panel__message" role="status">{message}</p> : null}
    </section>
  );
}
