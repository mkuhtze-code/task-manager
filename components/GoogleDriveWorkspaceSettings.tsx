'use client';

import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { validateDriveFolderLayout, type DriveFolderNode } from '@/lib/jobs/googleDriveConfig';

type Connection = { id: string; connected_email: string | null; connection_status: string };
type Root = { id: string; name: string; folder_id: string; drive_id: string | null; location_kind: string; route_key: string | null; is_default: boolean; is_active: boolean };
type Template = { id: string; name: string; template_key: string; version: number; folder_layout: unknown; is_default: boolean };
type Rule = { id: string; name: string; priority: number; match_criteria: Record<string, unknown>; root_id: string; template_id: string | null; is_enabled: boolean };

declare global { interface Window { gapi?: any; google?: any; } }

const STARTER_LAYOUT = [
  { key: 'documents', name: 'Documents', children: [
    { key: 'plans', name: 'Plans & drawings' },
    { key: 'quotes', name: 'Quotes & orders' },
    { key: 'correspondence', name: 'Correspondence' },
  ] },
  { key: 'site-records', name: 'Site records', children: [
    { key: 'photos', name: 'Photos' },
    { key: 'visits', name: 'Site visits' },
  ] },
];

export default function GoogleDriveWorkspaceSettings() {
  const [connections, setConnections] = useState<Connection[]>([]);
  const [roots, setRoots] = useState<Root[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [rules, setRules] = useState<Rule[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [selectedConnection, setSelectedConnection] = useState('');
  const [templateName, setTemplateName] = useState('Standard job');
  const [templateJson, setTemplateJson] = useState(JSON.stringify(STARTER_LAYOUT, null, 2));
  const [ruleName, setRuleName] = useState('General jobs');
  const [ruleRoot, setRuleRoot] = useState('');
  const [ruleTemplate, setRuleTemplate] = useState('');
  const [rulePriority, setRulePriority] = useState('100');
  const [ruleCriteria, setRuleCriteria] = useState('{}');

  const authHeaders = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token ? { Authorization: 'Bearer ' + data.session.access_token, 'Content-Type': 'application/json' } : null;
  }, []);

  const load = useCallback(async () => {
    const headers = await authHeaders();
    if (!headers) return;
    const status = await fetch('/app/api/auth/google-drive/status', { headers });
    const statusData = await status.json().catch(() => ({}));
    if (status.ok) {
      const next = (statusData.connections || []) as Connection[];
      setConnections(next);
      if (!selectedConnection && next[0]) setSelectedConnection(next[0].id);
    }
    const [rootResult, templateResult, ruleResult] = await Promise.all([
      supabase.from('drive_roots').select('id,name,folder_id,drive_id,location_kind,route_key,is_default,is_active').order('created_at'),
      supabase.from('drive_folder_templates').select('id,name,template_key,version,folder_layout,is_default').eq('is_active', true).order('created_at'),
      supabase.from('drive_routing_rules').select('id,name,priority,match_criteria,root_id,template_id,is_enabled').order('priority'),
    ]);
    if (rootResult.error || templateResult.error || ruleResult.error) {
      setMessage('Could not load all Drive configuration. Refresh and try again.');
      return;
    }
    setRoots((rootResult.data || []) as Root[]);
    setTemplates((templateResult.data || []) as Template[]);
    setRules((ruleResult.data || []) as Rule[]);
  }, [authHeaders, selectedConnection]);

  useEffect(() => { void load(); }, [load]);

  async function connect() {
    const headers = await authHeaders();
    if (!headers) { setMessage('Sign in again before connecting Google Drive.'); return; }
    setBusy(true); setMessage('');
    try {
      const response = await fetch('/app/api/auth/google-drive/connect', { method: 'POST', headers });
      const data = await response.json();
      if (!response.ok || !data.url) throw new Error(data.error || 'Could not start Google Drive connection.');
      window.location.assign(data.url);
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Could not connect Google Drive.'); setBusy(false); }
  }

  async function openPicker() {
    if (!selectedConnection) { setMessage('Connect Google Drive first.'); return; }
    const headers = await authHeaders();
    if (!headers) { setMessage('Sign in again before selecting a folder.'); return; }
    setBusy(true); setMessage('');
    try {
      const response = await fetch('/app/api/auth/google-drive/picker-token', { method: 'POST', headers, body: JSON.stringify({ connectionId: selectedConnection }) });
      const config = await response.json();
      if (!response.ok) throw new Error(config.error || 'Google Picker is unavailable.');
      const loadScript = (src: string) => new Promise<void>((resolve, reject) => {
        const existing = document.querySelector('script[data-google-picker="true"]') as HTMLScriptElement | null;
        if (existing) { resolve(); return; }
        const script = document.createElement('script'); script.src = src; script.async = true; script.dataset.googlePicker = 'true';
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
        .setCallback(async (data: any) => {
          if (data.action !== window.google.picker.Action.PICKED) return;
          const selected = data.docs?.[0];
          if (!selected?.id) { setMessage('No folder was selected.'); setBusy(false); return; }
          const saveHeaders = await authHeaders();
          const saved = await fetch('/app/api/auth/google-drive/roots', {
            method: 'POST', headers: saveHeaders || headers,
            body: JSON.stringify({ connectionId: selectedConnection, folderId: selected.id }),
          });
          const payload = await saved.json().catch(() => ({}));
          if (!saved.ok) setMessage(payload.error || 'Could not save this Drive root.');
          else { setMessage('Drive root added.'); await load(); }
          setBusy(false);
        }).build();
      picker.setVisible(true);
      setBusy(false);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not open Google Picker.');
      setBusy(false);
    }
  }

  async function saveTemplate() {
    let layout: unknown;
    try { layout = JSON.parse(templateJson); } catch { setMessage('Folder layout must be valid JSON.'); return; }
    if (!Array.isArray(layout)) { setMessage('Folder layout must be a JSON array.'); return; }
    const validation = validateDriveFolderLayout(layout as DriveFolderNode[]);
    if (!validation.valid) { setMessage(validation.errors.slice(0, 3).join(' · ')); return; }
    const { data: user } = await supabase.auth.getUser();
    if (!user.user) return;
    setBusy(true);
    const key = templateName.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
    const templateKey = key || 'job-layout';
    const existing = templates.find((template) => template.template_key === templateKey);
    const write = existing
      ? await supabase.from('drive_folder_templates').update({ name: templateName.trim(), folder_layout: layout, version: existing.version + 1, updated_at: new Date().toISOString() }).eq('id', existing.id)
      : await supabase.from('drive_folder_templates').insert({ user_id: user.user.id, name: templateName.trim(), template_key: templateKey, folder_layout: layout, version: 1, is_active: true });
    const error = write.error;
    setMessage(error ? 'Could not save folder layout: ' + error.message : 'Folder layout saved.');
    setBusy(false); await load();
  }

  async function saveRule() {
    let criteria: Record<string, unknown>;
    try { criteria = JSON.parse(ruleCriteria); } catch { setMessage('Routing criteria must be valid JSON.'); return; }
    if (!ruleRoot) { setMessage('Select a root for this routing rule.'); return; }
    const { data: user } = await supabase.auth.getUser();
    if (!user.user) return;
    setBusy(true);
    const { error } = await supabase.from('drive_routing_rules').insert({
      user_id: user.user.id, name: ruleName.trim(), priority: Number(rulePriority),
      match_criteria: criteria, root_id: ruleRoot, template_id: ruleTemplate || null, is_enabled: true,
    });
    setMessage(error ? 'Could not save routing rule: ' + error.message : 'Routing rule saved.');
    setBusy(false); await load();
  }

  async function disconnect(connectionId: string) {
    const headers = await authHeaders();
    if (!headers) return;
    if (!window.confirm('Disconnect this Google account? Existing Drive roots and Job links will be retained.')) return;
    setBusy(true);
    const response = await fetch('/app/api/auth/google-drive/disconnect', { method: 'POST', headers, body: JSON.stringify({ connectionId }) });
    const data = await response.json().catch(() => ({}));
    setMessage(response.ok ? 'Google Drive disconnected. Existing folder links were retained.' : data.error || 'Could not disconnect Google Drive.');
    setBusy(false); await load();
  }

  return (
    <div className="prefs-section" id="prefs-drive">
      <div className="prefs-section-label">Jobs &amp; Drive</div>
      <div className="settings-panel">
        <div className="settings-panel-title">Google Drive</div>
        <p className="settings-help">Connect your existing Drive. Dokkit links selected folders and uses your own layout and routing rules; it does not reorganise existing files.</p>
        {connections.length ? connections.map((connection) => (
          <div className="settings-row" key={connection.id}>
            <span className="settings-help">{connection.connected_email || 'Google account'} · {connection.connection_status}</span>
            <button className="btn btn-ghost" type="button" disabled={busy} onClick={() => void disconnect(connection.id)}>Disconnect</button>
          </div>
        )) : <p className="settings-help">No Google Drive account connected.</p>}
        <button className="btn btn-steel ux-button ux-button--primary" type="button" disabled={busy} onClick={() => void connect()}>{connections.length ? 'Connect another account' : 'Connect Google Drive'}</button>
        {connections.length > 0 && (
          <>
            <label className="settings-label" htmlFor="drive-connection">Account for folder selection</label>
            <select id="drive-connection" value={selectedConnection} onChange={(event) => setSelectedConnection(event.target.value)}>
              {connections.map((connection) => <option key={connection.id} value={connection.id}>{connection.connected_email || connection.id}</option>)}
            </select>
            <button className="btn btn-ghost" type="button" disabled={busy} onClick={() => void openPicker()}>{busy ? 'Working…' : 'Add existing Drive folder'}</button>
          </>
        )}
        {roots.map((root) => (
          <div className="settings-row" key={root.id}>
            <span className="settings-help">{root.name} · {root.location_kind === 'shared_drive' ? 'Shared Drive' : 'My Drive'}</span>
            <span className="settings-hint">{root.route_key || root.folder_id}</span>
          </div>
        ))}
      </div>
      <div className="settings-panel">
        <div className="settings-panel-title">Folder layouts</div>
        <p className="settings-help">Define any nested folder structure. Stable keys preserve meaning when you rename display labels. Saving a layout does not create or move folders.</p>
        <label className="settings-label" htmlFor="drive-template-name">Layout name</label>
        <input id="drive-template-name" value={templateName} onChange={(event) => setTemplateName(event.target.value)} />
        <label className="settings-label" htmlFor="drive-template-json">Folder structure (JSON)</label>
        <textarea id="drive-template-json" rows={9} value={templateJson} onChange={(event) => setTemplateJson(event.target.value)} spellCheck={false} />
        <button className="btn btn-ghost" type="button" disabled={busy || !templateName.trim()} onClick={() => void saveTemplate()}>Save folder layout</button>
        {templates.map((template) => <div className="settings-help" key={template.id}>{template.name} · v{template.version} · {Array.isArray(template.folder_layout) ? template.folder_layout.length : 0} top-level folders</div>)}
      </div>
      <div className="settings-panel">
        <div className="settings-panel-title">Job folder routing</div>
        <p className="settings-help">Rules run by ascending priority. Supported criteria: jobNameIncludes, clientIncludes, locationIncludes and jobTypeIn. An explicit empty criteria object is a catch-all.</p>
        <label className="settings-label" htmlFor="drive-rule-name">Rule name</label>
        <input id="drive-rule-name" value={ruleName} onChange={(event) => setRuleName(event.target.value)} />
        <label className="settings-label" htmlFor="drive-rule-priority">Priority (lower runs first)</label>
        <input id="drive-rule-priority" type="number" value={rulePriority} onChange={(event) => setRulePriority(event.target.value)} />
        <label className="settings-label" htmlFor="drive-rule-root">Root folder</label>
        <select id="drive-rule-root" value={ruleRoot} onChange={(event) => setRuleRoot(event.target.value)}>
          <option value="">Choose a root</option>{roots.map((root) => <option key={root.id} value={root.id}>{root.name}</option>)}
        </select>
        <label className="settings-label" htmlFor="drive-rule-template">Folder layout</label>
        <select id="drive-rule-template" value={ruleTemplate} onChange={(event) => setRuleTemplate(event.target.value)}>
          <option value="">No template</option>{templates.map((template) => <option key={template.id} value={template.id}>{template.name}</option>)}
        </select>
        <label className="settings-label" htmlFor="drive-rule-criteria">Match criteria (JSON)</label>
        <textarea id="drive-rule-criteria" rows={5} value={ruleCriteria} onChange={(event) => setRuleCriteria(event.target.value)} spellCheck={false} />
        <button className="btn btn-ghost" type="button" disabled={busy || !ruleName.trim() || !ruleRoot} onClick={() => void saveRule()}>Add routing rule</button>
        {rules.map((rule) => <div className="settings-help" key={rule.id}>{rule.priority} · {rule.name} · {rule.is_enabled ? 'Enabled' : 'Disabled'}</div>)}
      </div>
      {message && <div className="settings-status" role="status">{message}</div>}
    </div>
  );
}
