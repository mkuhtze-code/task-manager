'use client';

import { Fragment, useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { apiUrl } from '@/lib/authedFetch';
import { driveActionErrorMessage, driveRootDisplayName, validateDriveFolderLayout, type DriveFolderNode } from '@/lib/jobs/googleDriveConfig';
import { useLeaveGuard } from '@/lib/ui/leaveGuard';
import { HoldToConfirm } from '@/lib/ui/motion';
import { requestConfirm } from '@/lib/ui/confirm';

type Connection = { id: string; connected_email: string | null; connection_status: string; has_drive_scope?: boolean; token_stale?: boolean; needs_reconnect?: boolean; healthy?: boolean; reconnect_reason?: string | null };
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

function updateFolderNode(nodes: DriveFolderNode[], key: string, patch: Partial<DriveFolderNode>): DriveFolderNode[] {
  return nodes.map((node) => node.key === key
    ? { ...node, ...patch }
    : { ...node, ...(node.children ? { children: updateFolderNode(node.children, key, patch) } : {}) });
}
function appendFolderNode(nodes: DriveFolderNode[], parentKey: string | null, node: DriveFolderNode): DriveFolderNode[] {
  if (!parentKey) return [...nodes, node];
  return nodes.map((current) => current.key === parentKey
    ? { ...current, children: [...(current.children || []), node] }
    : { ...current, ...(current.children ? { children: appendFolderNode(current.children, parentKey, node) } : {}) });
}
function removeFolderNode(nodes: DriveFolderNode[], key: string): DriveFolderNode[] {
  return nodes.filter((node) => node.key !== key).map((node) => ({
    ...node,
    ...(node.children ? { children: removeFolderNode(node.children, key) } : {}),
  }));
}
function folderKeys(nodes: DriveFolderNode[]): Set<string> {
  const keys = new Set<string>();
  const visit = (items: DriveFolderNode[]) => items.forEach((node) => {
    keys.add(node.key);
    if (node.children) visit(node.children);
  });
  visit(nodes);
  return keys;
}
function makeFolderKey(name: string, used: Set<string>): string {
  const base = name.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 54) || 'folder';
  let key = base;
  let suffix = 2;
  while (used.has(key)) key = base.slice(0, 58 - String(suffix).length) + '-' + suffix++;
  return key;
}
function needsReconnect(connection: Connection): boolean {
  return connection.needs_reconnect === true || connection.has_drive_scope === false || connection.healthy === false;
}
function reconnectMessage(connection: Connection): string {
  if (connection.reconnect_reason === 'missing_drive_scope' || connection.has_drive_scope === false) return 'Google Drive needs reconnecting to grant folder access.';
  if (connection.reconnect_reason === 'token_expired') return 'Google Drive sign-in has expired. Reconnect Google Drive.';
  return 'Google Drive needs reconnecting.';
}

export default function GoogleDriveWorkspaceSettings() {
  const [connections, setConnections] = useState<Connection[]>([]);
  const [roots, setRoots] = useState<Root[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [rules, setRules] = useState<Rule[]>([]);
  const [busy, setBusy] = useState(false);
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [savingRule, setSavingRule] = useState(false);
  const [disconnectingId, setDisconnectingId] = useState('');
  const [message, setMessage] = useState('');
  const [selectedConnection, setSelectedConnection] = useState('');
  const [redirectUri, setRedirectUri] = useState('');
  const [redirectUriPinned, setRedirectUriPinned] = useState(false);
  const [templateName, setTemplateName] = useState('Standard job');
  const [folderLayout, setFolderLayout] = useState<DriveFolderNode[]>(STARTER_LAYOUT);
  const [templateDirty, setTemplateDirty] = useState(false);
  const [templateSaved, setTemplateSaved] = useState(false);
  const [templateError, setTemplateError] = useState('');
  const [ruleName, setRuleName] = useState('General jobs');
  const [ruleRoot, setRuleRoot] = useState('');
  const [ruleTemplate, setRuleTemplate] = useState('');
  const [rulePriority, setRulePriority] = useState('100');
  const [matchJobName, setMatchJobName] = useState('');
  const [matchClient, setMatchClient] = useState('');
  const [matchLocation, setMatchLocation] = useState('');
  const [matchJobTypes, setMatchJobTypes] = useState('');
  const [ruleDirty, setRuleDirty] = useState(false);
  const [ruleSaved, setRuleSaved] = useState(false);
  const [ruleError, setRuleError] = useState('');

  const authHeaders = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token ? { Authorization: 'Bearer ' + data.session.access_token, 'Content-Type': 'application/json' } : null;
  }, []);

  const load = useCallback(async () => {
    const headers = await authHeaders();
    if (!headers) return;
    const status = await fetch(apiUrl('/api/auth/google-drive/status'), { headers });
    const statusData = await status.json().catch(() => ({}));
    if (typeof statusData.redirectUri === 'string') setRedirectUri(statusData.redirectUri);
    setRedirectUriPinned(statusData.redirectUriPinned === true);
    if (status.ok) {
      const next = (statusData.connections || []) as Connection[];
      setConnections(next);
      setSelectedConnection((current) => current && next.some((item) => item.id === current) ? current : next[0]?.id || '');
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
  }, [authHeaders]);

  useEffect(() => { void load(); }, [load]);

  // The OAuth callback returns here with a result. Say what happened instead of
  // leaving a silent redirect.
  useEffect(() => {
    const result = new URLSearchParams(window.location.search).get('drive');
    if (!result) return;
    const messages: Record<string, string> = {
      connected: 'Google Drive connected. Choose a root folder next.',
      denied: 'Google authorisation was cancelled. Nothing was connected.',
      invalid_state: 'The Google connection request expired. Try connecting again.',
      error: 'Google Drive could not be connected. Check the deployment keys and try again.',
    };
    setMessage(messages[result] || 'Google Drive returned an unknown result.');
    window.history.replaceState({}, '', window.location.pathname + '#prefs-drive');
  }, []);

  async function connect() {
    const headers = await authHeaders();
    if (!headers) { setMessage('Sign in again before connecting Google Drive.'); return; }
    setBusy(true); setMessage('');
    try {
      const response = await fetch(apiUrl('/api/auth/google-drive/connect'), { method: 'POST', headers });
      const data = await response.json().catch(() => ({}));
      if (typeof data.redirectUri === 'string') setRedirectUri(data.redirectUri);
      if (!response.ok || !data.url) throw new Error(data.error || 'Could not start Google Drive connection.');
      window.location.assign(data.url);
    } catch (error) { setMessage(driveActionErrorMessage(error, 'Could not connect Google Drive. Check your connection and try again.')); setBusy(false); }
  }

  async function openPicker() {
    if (!selectedConnection) { setMessage('Connect Google Drive first.'); return; }
    const headers = await authHeaders();
    if (!headers) { setMessage('Sign in again before selecting a folder.'); return; }
    setBusy(true); setMessage('');
    try {
      const response = await fetch(apiUrl('/api/auth/google-drive/picker-token'), { method: 'POST', headers, body: JSON.stringify({ connectionId: selectedConnection }) });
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
          const saved = await fetch(apiUrl('/api/auth/google-drive/roots'), {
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
      setMessage(driveActionErrorMessage(error, 'Could not open Google Picker. Check your connection and try again.'));
      setBusy(false);
    }
  }

  function markTemplateDirty() {
    setTemplateDirty(true);
    setTemplateSaved(false);
    setTemplateError('');
  }

  function markRuleDirty() {
    setRuleDirty(true);
    setRuleSaved(false);
    setRuleError('');
  }

  async function saveTemplate(): Promise<boolean> {
    const validation = validateDriveFolderLayout(folderLayout);
    if (!validation.valid) { setTemplateError('Could not save the folder layout. Check each folder has a name and a unique lowercase key.'); setTemplateSaved(false); return false; }
    const layout = folderLayout;
    const { data: user } = await supabase.auth.getUser();
    if (!user.user) { setTemplateError('Sign in again before saving this layout.'); return false; }
    setSavingTemplate(true);
    const key = templateName.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
    const templateKey = key || 'job-layout';
    const existing = templates.find((template) => template.template_key === templateKey);
    const write = existing
      ? await supabase.from('drive_folder_templates').update({ name: templateName.trim(), folder_layout: layout, version: existing.version + 1, updated_at: new Date().toISOString() }).eq('id', existing.id)
      : await supabase.from('drive_folder_templates').insert({ user_id: user.user.id, name: templateName.trim(), template_key: templateKey, folder_layout: layout, version: 1, is_active: true });
    const error = write.error;
    setSavingTemplate(false);
    if (error) {
      console.error('Save Drive folder layout failed:', error);
      // Keep the edited tree and name so the user can retry.
      setTemplateError('Could not save the folder layout. Your changes are still here. Try again.');
      setTemplateSaved(false);
      return false;
    }
    setTemplateDirty(false);
    setTemplateSaved(true);
    setTemplateError('');
    await load();
    return true;
  }

  async function saveRule(): Promise<boolean> {
    const criteria: Record<string, unknown> = {};
    if (matchJobName.trim()) criteria.jobNameIncludes = matchJobName.trim();
    if (matchClient.trim()) criteria.clientIncludes = matchClient.trim();
    if (matchLocation.trim()) criteria.locationIncludes = matchLocation.trim();
    const jobTypes = matchJobTypes.split(',').map((value) => value.trim()).filter(Boolean);
    if (jobTypes.length) criteria.jobTypeIn = Array.from(new Set(jobTypes));
    const priority = Number(rulePriority);
    if (!ruleName.trim()) { setRuleError('Give this routing rule a name.'); setRuleSaved(false); return false; }
    if (!Number.isInteger(priority) || priority < 0 || priority > 100000) { setRuleError('Priority must be a whole number from 0 to 100000.'); setRuleSaved(false); return false; }
    if (!ruleRoot) { setRuleError('Select a root for this routing rule.'); setRuleSaved(false); return false; }
    const { data: user } = await supabase.auth.getUser();
    if (!user.user) { setRuleError('Sign in again before saving this rule.'); return false; }
    setSavingRule(true);
    const { error } = await supabase.from('drive_routing_rules').insert({
      user_id: user.user.id, name: ruleName.trim(), priority,
      match_criteria: criteria, root_id: ruleRoot, template_id: ruleTemplate || null, is_enabled: true,
    });
    setSavingRule(false);
    if (error) {
      console.error('Save Drive routing rule failed:', error);
      // Keep the form values so the user can retry.
      setRuleError('Could not save the routing rule. Your changes are still here. Try again.');
      setRuleSaved(false);
      return false;
    }
    setRuleDirty(false);
    setRuleSaved(true);
    setRuleError('');
    await load();
    return true;
  }

  // Layouts and rules need an explicit Save. If the user leaves with an edited
  // layout or rule, offer to save it first.
  useLeaveGuard({
    dirty: templateDirty || ruleDirty,
    save: async () => {
      let ok = true;
      if (templateDirty) ok = (await saveTemplate()) && ok;
      if (ruleDirty) ok = (await saveRule()) && ok;
      return ok;
    },
  });

  async function disconnect(connectionId: string, accountLabel?: string | null, confirmed = false) {
    const headers = await authHeaders();
    if (!headers) return;
    const name = accountLabel || 'this Google account';
    if (!confirmed && !(await requestConfirm({ message: `Disconnect ${name}? Existing Drive roots and Job links will be kept.`, title: 'Disconnect Google Drive', confirmLabel: 'Disconnect', cancelLabel: 'Keep connected' }))) return;
    setDisconnectingId(connectionId);
    const response = await fetch(apiUrl('/api/auth/google-drive/disconnect'), { method: 'POST', headers, body: JSON.stringify({ connectionId }) });
    const data = await response.json().catch(() => ({}));
    setMessage(response.ok ? 'Google Drive disconnected. Existing folder links were kept.' : data.error || 'Could not disconnect Google Drive. Try again.');
    setDisconnectingId(''); await load();
  }

  const addFolder = (parentKey: string | null) => {
    const name = 'New folder';
    const key = makeFolderKey(name, folderKeys(folderLayout));
    setFolderLayout((current) => appendFolderNode(current, parentKey, { key, name }));
    markTemplateDirty();
  };

  const renderFolderNodes = (nodes: DriveFolderNode[], depth = 0): React.ReactNode => nodes.map((node) => (
    <div className="drive-tree-node" key={node.key}>
      <div className="drive-tree-node__row" style={{ paddingLeft: depth * 18 }}>
        <span className="drive-tree-node__grip" aria-hidden="true">↳</span>
        <input
          aria-label={'Folder name for ' + (node.name || 'folder')}
          value={node.name}
          maxLength={100}
          onChange={(event) => {
            setFolderLayout((current) => updateFolderNode(current, node.key, { name: event.target.value }));
            markTemplateDirty();
          }}
        />
        <button type="button" disabled={depth >= 5} onClick={() => addFolder(node.key)}>Add subfolder</button>
        <HoldToConfirm
          className="btn btn-danger"
          hint="Hold"
          aria-label={'Remove ' + node.name}
          onClickFallback={() => {
            void requestConfirm({ message: `Remove the folder "${node.name}" from this layout?`, title: 'Remove folder', confirmLabel: 'Remove folder', cancelLabel: 'Keep folder' }).then((ok) => {
              if (!ok) return;
              setFolderLayout((current) => removeFolderNode(current, node.key));
              markTemplateDirty();
            });
          }}
          onConfirm={() => {
            setFolderLayout((current) => removeFolderNode(current, node.key));
            markTemplateDirty();
          }}
        >Remove</HoldToConfirm>
      </div>
      {node.children?.length ? <div className="drive-tree-node__children">{renderFolderNodes(node.children, depth + 1)}</div> : null}
    </div>
  ));

  return (
    <div className="prefs-section" id="prefs-drive">
      <div className="prefs-section-label">Jobs &amp; Drive</div>
      <div className="settings-panel">
        <div className="settings-panel-title">Google Drive</div>
        <p className="settings-help">Connect your existing Drive. Dokkit links selected folders and uses your own layout and routing rules; it does not reorganise existing files.</p>
        {connections.length ? connections.map((connection) => (
          <Fragment key={connection.id}>
            <div className="settings-row">
              <span className="settings-help">{connection.connected_email || 'Google account'} · {needsReconnect(connection) ? 'Reconnect needed' : connection.connection_status === 'connected' || connection.connection_status === 'active' ? 'Connected' : 'Not connected'}{connection.token_stale && !needsReconnect(connection) ? ' · sign-in expires soon' : ''}</span>
              {needsReconnect(connection) ? (
                <button className="btn btn-steel ux-button ux-button--primary" type="button" disabled={busy} onClick={() => void connect()}>Reconnect</button>
              ) : null}
              <HoldToConfirm className="btn btn-danger" hint="Hold" disabled={busy || disconnectingId === connection.id} onClickFallback={() => void disconnect(connection.id, connection.connected_email)} onConfirm={() => void disconnect(connection.id, connection.connected_email, true)}>{disconnectingId === connection.id ? 'Disconnecting…' : 'Disconnect'}</HoldToConfirm>
            </div>
            {needsReconnect(connection) ? <p className="settings-help" role="status">{reconnectMessage(connection)}</p> : null}
          </Fragment>
        )) : <p className="settings-help">No Google Drive account connected yet. Connect Google Drive to link folders and create Job folders.</p>}
        <button className="btn btn-steel ux-button ux-button--primary" type="button" disabled={busy} onClick={() => void connect()}>{busy ? 'Opening Google…' : connections.length ? 'Connect another account' : 'Connect Google Drive'}</button>
        {redirectUri ? (
          <div className="settings-help drive-redirect-uri">
            <span>Google return address: <code>{redirectUri}</code>{redirectUriPinned ? ' (pinned by GOOGLE_DRIVE_REDIRECT_URI)' : ''}</span>
            <small>This exact address must be listed under Authorised redirect URIs in the Google OAuth client. If Google says redirect_uri_mismatch, copy it from here and add it unchanged.</small>
          </div>
        ) : null}
        {connections.length > 0 && (
          <>
            <label className="settings-label" htmlFor="drive-connection">Account for folder selection</label>
            <select id="drive-connection" value={selectedConnection} onChange={(event) => setSelectedConnection(event.target.value)}>
              {connections.map((connection) => <option key={connection.id} value={connection.id}>{connection.connected_email || connection.id}</option>)}
            </select>
            {needsReconnect(connections.find((connection) => connection.id === selectedConnection) || connections[0]) ? (
              <p className="settings-help">Reconnect this account before choosing a Drive folder.</p>
            ) : null}
            <button className="btn btn-ghost" type="button" disabled={busy || needsReconnect(connections.find((connection) => connection.id === selectedConnection) || connections[0])} onClick={() => void openPicker()}>{busy ? 'Opening Google…' : 'Add existing Drive folder'}</button>
            <p className="settings-hint">Pick any folder in Google Drive, at any depth. Pick a different folder any time in Google Picker.</p>
          </>
        )}
        {roots.map((root) => (
          <div className="settings-row" key={root.id}>
            <span className="settings-help">{driveRootDisplayName(root.name, root.location_kind)}{root.is_default ? ' · default' : ''}</span>
            <span className="settings-hint">{root.is_default ? 'Used by default for new Job folders' : 'Available for Job folder routing'}</span>
          </div>
        ))}
      </div>
      <div className="settings-panel">
        <div className="settings-panel-title">Folder layouts</div>
        <p className="settings-help">Define any nested folder structure. Stable keys preserve meaning when you rename display labels. Saving a layout does not create or move folders.</p>
        <p className="settings-help">This layout does not save on its own. Choose Save layout to keep your changes.</p>
        <label className="settings-label" htmlFor="drive-template-name">Layout name</label>
        <input
          id="drive-template-name"
          value={templateName}
          onChange={(event) => { setTemplateName(event.target.value); markTemplateDirty(); }}
        />
        <div className="drive-layout-editor" aria-label="Folder layout editor">
          <div className="drive-layout-editor__toolbar">
            <span>{folderLayout.length} top-level folders · nested to 6 levels</span>
            <button type="button" className="btn btn-ghost" onClick={() => addFolder(null)}>Add folder</button>
          </div>
          {folderLayout.length ? renderFolderNodes(folderLayout) : <p className="settings-help">This layout is empty. Add a folder to start.</p>}
        </div>
        <div className="connections-page__save-row">
          <button className="btn btn-steel ux-button ux-button--primary" type="button" disabled={busy || savingTemplate || !templateName.trim()} onClick={() => void saveTemplate()}>{savingTemplate ? 'Saving…' : 'Save layout'}</button>
          {templateSaved ? <small className="autosave-status" role="status">Saved</small> : null}
        </div>
        {templateError ? <p className="settings-error" role="alert">{templateError}</p> : null}
        <div className="drive-layout-editor__saved">
          {templates.map((template) => (
            <div className="drive-layout-editor__saved-row" key={template.id}>
              <span><strong>{template.name}</strong><small>Version {template.version} · {Array.isArray(template.folder_layout) ? template.folder_layout.length : 0} root folders</small></span>
              <button type="button" className="btn btn-ghost" onClick={() => {
                if (!Array.isArray(template.folder_layout)) return;
                setTemplateName(template.name);
                setFolderLayout(template.folder_layout as DriveFolderNode[]);
                setTemplateDirty(false);
                setTemplateSaved(false);
                setTemplateError('');
              }}>Load layout</button>
            </div>
          ))}
        </div>
      </div>
      <div className="settings-panel">
        <div className="settings-panel-title">Job folder routing</div>
        <p className="settings-help">Rules run from the lowest priority number first. A rule with no conditions matches every Job. Each filled condition must match.</p>
        <p className="settings-help">This rule does not save on its own. Choose Save rule to add it.</p>
        <label className="settings-label" htmlFor="drive-rule-name">Rule name</label>
        <input id="drive-rule-name" value={ruleName} onChange={(event) => { setRuleName(event.target.value); markRuleDirty(); }} />
        <label className="settings-label" htmlFor="drive-rule-priority">Priority (lower runs first)</label>
        <input id="drive-rule-priority" type="number" value={rulePriority} onChange={(event) => { setRulePriority(event.target.value); markRuleDirty(); }} />
        <label className="settings-label" htmlFor="drive-rule-root">Root folder</label>
        <select id="drive-rule-root" value={ruleRoot} onChange={(event) => { setRuleRoot(event.target.value); markRuleDirty(); }}>
          <option value="">Choose a root</option>{roots.map((root) => <option key={root.id} value={root.id}>{driveRootDisplayName(root.name, root.location_kind)}</option>)}
        </select>
        <label className="settings-label" htmlFor="drive-rule-template">Folder layout</label>
        <select id="drive-rule-template" value={ruleTemplate} onChange={(event) => { setRuleTemplate(event.target.value); markRuleDirty(); }}>
          <option value="">No template</option>{templates.map((template) => <option key={template.id} value={template.id}>{template.name}</option>)}
        </select>
        <div className="drive-rule-builder">
          <p className="settings-help">Leave a field blank to ignore it. A rule matches only when every filled condition matches.</p>
          <label className="settings-label" htmlFor="drive-match-job">Job name contains</label>
          <input id="drive-match-job" value={matchJobName} onChange={(event) => { setMatchJobName(event.target.value); markRuleDirty(); }} placeholder="e.g. renovation" />
          <label className="settings-label" htmlFor="drive-match-client">Client contains</label>
          <input id="drive-match-client" value={matchClient} onChange={(event) => { setMatchClient(event.target.value); markRuleDirty(); }} placeholder="e.g. Acme" />
          <label className="settings-label" htmlFor="drive-match-location">Location contains</label>
          <input id="drive-match-location" value={matchLocation} onChange={(event) => { setMatchLocation(event.target.value); markRuleDirty(); }} placeholder="e.g. North Shore" />
          <label className="settings-label" htmlFor="drive-match-type">Job types (comma separated)</label>
          <input id="drive-match-type" value={matchJobTypes} onChange={(event) => { setMatchJobTypes(event.target.value); markRuleDirty(); }} placeholder="e.g. renovation, maintenance" />
        </div>
        <div className="connections-page__save-row">
          <button className="btn btn-steel ux-button ux-button--primary" type="button" disabled={busy || savingRule || !ruleName.trim() || !ruleRoot} onClick={() => void saveRule()}>{savingRule ? 'Saving…' : 'Save rule'}</button>
          {ruleSaved ? <small className="autosave-status" role="status">Saved</small> : null}
        </div>
        {ruleError ? <p className="settings-error" role="alert">{ruleError}</p> : null}
        <div className="drive-rule-list">
          {rules.map((rule) => (
            <div className="drive-rule-list__row" key={rule.id}>
              <span className="drive-rule-list__priority">{rule.priority}</span>
              <span><strong>{rule.name}</strong><small>{rule.is_enabled ? 'On for new Jobs' : 'Off for new Jobs'} · {(() => { const root = roots.find((item) => item.id === rule.root_id); return root ? driveRootDisplayName(root.name, root.location_kind) : 'Missing root'; })()} · {templates.find((template) => template.id === rule.template_id)?.name || 'Job folder only'}</small></span>
            </div>
          ))}
          {!rules.length ? <p className="settings-help">No routing rules yet. Choose a root and save a rule so new Job folders land in the right place.</p> : null}
        </div>
      </div>
      {message && <div className="settings-status" role="status">{message}</div>}
    </div>
  );
}
