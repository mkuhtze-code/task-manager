'use client';

import InstrumentLoadingState from '@/components/instrument/InstrumentLoadingState';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { apiUrl } from '@/lib/authedFetch';
import { useErrorShake } from '@/lib/ui/motion';

type DriveConnection = {
  id: string;
  connectedEmail: string | null;
  healthy: boolean;
  needsReconnect: boolean;
  reconnectReason: string | null;
  status: string;
  message: string | null;
};

type DriveConfig = {
  enabled: boolean;
  connectionId: string | null;
  folderId: string | null;
  folderName: string | null;
  lastBackupAt: string | null;
  lastObjectName: string | null;
  lastSizeBytes: number | null;
  lastError: string | null;
};

type DriveState = {
  config: DriveConfig;
  connections: DriveConnection[];
  selectedConnectionId: string | null;
  canUse: boolean;
  message: string | null;
  folderUrl: string | null;
};

declare global {
  interface Window {
    gapi?: any;
    google?: any;
  }
}

function formatBytes(bytes: number | null) {
  if (!bytes || bytes <= 0) return 'unknown size';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatTime(value: string | null) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

export default function GoogleDriveBackupSettings({ accessToken }: { accessToken?: string }) {
  const [data, setData] = useState<DriveState | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const errorShake = useErrorShake(error);
  const [notice, setNotice] = useState('');
  const [selectedConnection, setSelectedConnection] = useState('');

  const headers = useCallback(() => ({
    'Content-Type': 'application/json',
    Authorization: 'Bearer ' + (accessToken ?? ''),
  }), [accessToken]);

  const load = useCallback(async (silent = false) => {
    if (!accessToken) return;
    if (!silent) setLoading(true);
    try {
      const res = await fetch(apiUrl('/api/admin/backups/drive'), { headers: headers(), cache: 'no-store' });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || 'Could not load the Google Drive backup settings.');
      setData(payload as DriveState);
      const next = (payload as DriveState).connections || [];
      const preferred = (payload as DriveState).selectedConnectionId || '';
      setSelectedConnection((current) => {
        if (current && next.some((item) => item.id === current)) return current;
        return preferred || next[0]?.id || '';
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load the Google Drive backup settings.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [accessToken, headers]);

  useEffect(() => { void load(); }, [load]);

  const selected = data?.connections.find((item) => item.id === selectedConnection) ?? data?.connections[0] ?? null;
  const selectedHealthy = selected?.healthy === true;

  async function patch(body: Record<string, unknown>, success: string) {
    setBusy(true); setError(''); setNotice('');
    try {
      const res = await fetch(apiUrl('/api/admin/backups/drive'), {
        method: 'PATCH',
        headers: headers(),
        body: JSON.stringify(body),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(payload.error || 'Could not save the Google Drive backup setting.');
        await load(true);
        return false;
      }
      setNotice(success);
      await load(true);
      return true;
    } catch {
      setError('Could not save the Google Drive backup setting. Try again.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function runNow() {
    setBusy(true); setError(''); setNotice('');
    try {
      const res = await fetch(apiUrl('/api/admin/backups/drive'), {
        method: 'POST',
        headers: headers(),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(payload.error || 'Google Drive backup failed. Try again.');
        await load(true);
        return;
      }
      setNotice(`Backup copied to Google Drive: ${payload.backup?.objectName || 'latest dump'}.`);
      await load(true);
    } catch {
      setError('Google Drive backup failed. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  async function openPicker() {
    if (!selected || !selectedHealthy) {
      setError('Google Drive needs reconnecting');
      return;
    }
    setBusy(true); setError(''); setNotice('');
    try {
      const res = await fetch(apiUrl('/api/auth/google-drive/picker-token'), {
        method: 'POST',
        headers: headers(),
        body: JSON.stringify({ connectionId: selected.id }),
      });
      const config = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(config.error || 'Google Picker is unavailable.');

      const loadScript = (src: string) => new Promise<void>((resolve, reject) => {
        const existing = document.querySelector('script[data-google-picker="true"]') as HTMLScriptElement | null;
        if (existing) { resolve(); return; }
        const script = document.createElement('script');
        script.src = src;
        script.async = true;
        script.dataset.googlePicker = 'true';
        script.onload = () => resolve();
        script.onerror = () => reject(new Error('Google Picker could not load.'));
        document.head.appendChild(script);
      });
      await loadScript('https://apis.google.com/js/api.js');
      await new Promise<void>((resolve, reject) => window.gapi.load('picker', { callback: resolve, onerror: reject }));
      const picker = new window.google.picker.PickerBuilder()
        .addView(new window.google.picker.DocsView(window.google.picker.ViewId.FOLDERS)
          .setSelectFolderEnabled(true).setIncludeFolders(true).setMimeTypes('application/vnd.google-apps.folder'))
        .enableFeature(window.google.picker.Feature.SUPPORT_DRIVES)
        .setOAuthToken(config.accessToken).setDeveloperKey(config.apiKey).setAppId(config.appId)
        .setCallback(async (picked: any) => {
          if (picked.action !== window.google.picker.Action.PICKED) { setBusy(false); return; }
          const folder = picked.docs?.[0];
          if (!folder?.id) { setError('No folder was selected.'); setBusy(false); return; }
          await patch(
            { connectionId: selected.id, folderId: folder.id, folderName: folder.name || 'Google Drive folder' },
            'Backup folder saved.',
          );
          setBusy(false);
        }).build();
      picker.setVisible(true);
      setBusy(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not open Google Picker. Try again.');
      setBusy(false);
    }
  }

  const hasConnections = (data?.connections.length ?? 0) > 0;
  const enabled = data?.config.enabled === true;

  return (
    <section className="adm-panel" aria-label="Google Drive backup" style={{ marginTop: 16 }}>
      <h2 className="adm-panel-title">Google Drive backup</h2>
      <p className="adm-panel-subtitle">Keep a second copy of the nightly database backup in your own Google Drive.</p>
      <p className="adm-empty-note">
        A backup file contains all of the account&apos;s data. It lives in your own Google Drive and is visible to whoever can see that Drive.
        Dokkit does not create sharing links. Keep the folder private.
      </p>

      {error && <div className={`adm-notice adm-notice-error ${errorShake}`} role="alert">{error}</div>}
      {notice && <div className="adm-notice adm-notice-success" role="status">{notice}</div>}
      {loading && !data && <InstrumentLoadingState label="Loading Google Drive backup settings" variant="panel" rows={3} />}

      {data && (
        <>
          {!hasConnections && (
            <div className="adm-notice adm-notice-info" role="status">
              <p style={{ margin: '0 0 8px' }}>Connect Google Drive to use this.</p>
              <Link className="adm-btn adm-btn-primary" href="/connections#prefs-drive">Connect Google Drive</Link>
            </div>
          )}

          {hasConnections && (
            <>
              <div className="adm-field" style={{ marginBottom: 12 }}>
                <label className="adm-field-label" htmlFor="drive-backup-connection">Google Drive account</label>
                <select
                  id="drive-backup-connection"
                  className="adm-select"
                  value={selectedConnection}
                  onChange={(event) => setSelectedConnection(event.target.value)}
                  disabled={busy}
                >
                  {data.connections.map((connection) => (
                    <option key={connection.id} value={connection.id}>
                      {connection.connectedEmail || connection.id}{connection.healthy ? '' : ' (needs reconnecting)'}
                    </option>
                  ))}
                </select>
              </div>

              {!selectedHealthy && (
                <div className="adm-notice adm-notice-error" role="alert">
                  <p style={{ margin: '0 0 8px' }}>Google Drive needs reconnecting. The Supabase backup keeps running.</p>
                  <Link className="adm-btn" href="/connections#prefs-drive">Reconnect Google Drive</Link>
                </div>
              )}

              <div className="adm-row" style={{ alignItems: 'center', gap: 10 }}>
                <input
                  id="drive-backup-enabled"
                  type="checkbox"
                  checked={enabled}
                  disabled={busy || (!enabled && !selectedHealthy)}
                  onChange={(event) => void patch(
                    { enabled: event.target.checked, connectionId: selected?.id ?? null },
                    event.target.checked ? 'Google Drive backup turned on.' : 'Google Drive backup turned off.',
                  )}
                />
                <label className="adm-row-primary" htmlFor="drive-backup-enabled">Also back up to Google Drive</label>
              </div>

              <p className="adm-empty-note" style={{ marginTop: 8 }}>
                Folder: {data.config.folderName || 'Dokkit Backups (created when you turn this on)'}
                {data.folderUrl ? <> · <a href={data.folderUrl} target="_blank" rel="noreferrer">Open folder</a></> : null}
              </p>
              {!enabled && <p className="adm-empty-note">Turn this on to choose a folder. The default is a Dokkit Backups folder made by Dokkit.</p>}

              <div className="adm-btn-row" style={{ marginTop: 10 }}>
                <button
                  type="button"
                  className="adm-btn"
                  disabled={busy || !enabled || !selectedHealthy}
                  onClick={() => void patch({ connectionId: selected?.id ?? null, folderId: null, folderName: null }, 'Backups will use the Dokkit Backups folder.')}
                >
                  Use Dokkit Backups folder
                </button>
                <button
                  type="button"
                  className="adm-btn"
                  disabled={busy || !enabled || !selectedHealthy}
                  onClick={() => void openPicker()}
                >
                  Choose folder
                </button>
                <button
                  type="button"
                  className="adm-btn adm-btn-primary"
                  disabled={busy || !enabled || !selectedHealthy}
                  onClick={() => void runNow()}
                >
                  {busy ? 'Working…' : 'Back up to Drive now'}
                </button>
              </div>

              <p className="adm-empty-note" style={{ marginTop: 12 }}>
                {data.config.lastBackupAt
                  ? `Last Google Drive backup: ${formatTime(data.config.lastBackupAt)} · ${formatBytes(data.config.lastSizeBytes)} · ${data.config.lastObjectName || ''}`
                  : 'No Google Drive backup has run yet. Use Back up to Drive now to test it.'}
              </p>
              {data.config.lastError && (
                <p className="adm-empty-note" role="status">
                  Last Google Drive backup error: {/reconnect/i.test(data.config.lastError) ? 'Google Drive needs reconnecting' : data.config.lastError}
                </p>
              )}
              <p className="adm-empty-note">
                The nightly job copies the newest dump after the Supabase bucket backup at 03:00 UTC. Dokkit keeps 30 daily copies in this folder.
              </p>
            </>
          )}
        </>
      )}
    </section>
  );
}
