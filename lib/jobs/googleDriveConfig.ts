export interface DriveFolderNode {
  key: string;
  name: string;
  children?: DriveFolderNode[];
}
export interface DriveRoutingCriteria {
  jobNameIncludes?: string;
  clientIncludes?: string;
  locationIncludes?: string;
  jobTypeIn?: string[];
}
export interface DriveJobRoutingContext {
  name: string;
  client?: string | null;
  locationText?: string | null;
  jobType?: string | null;
}
export interface DriveRoutingRule {
  id: string;
  priority: number;
  criteria: DriveRoutingCriteria;
  rootId: string;
  templateId: string | null;
  enabled: boolean;
}
export interface ResolvedDriveRoute {
  ruleId: string;
  rootId: string;
  templateId: string | null;
}
function includesFolded(value: string | null | undefined, expected: string): boolean {
  return (value ?? '').toLocaleLowerCase().includes(expected.trim().toLocaleLowerCase());
}
export function matchesDriveRoutingCriteria(criteria: DriveRoutingCriteria, job: DriveJobRoutingContext): boolean {
  if (criteria.jobNameIncludes && !includesFolded(job.name, criteria.jobNameIncludes)) return false;
  if (criteria.clientIncludes && !includesFolded(job.client, criteria.clientIncludes)) return false;
  if (criteria.locationIncludes && !includesFolded(job.locationText, criteria.locationIncludes)) return false;
  if (criteria.jobTypeIn?.length) {
    const type = (job.jobType ?? '').trim().toLocaleLowerCase();
    if (!type || !criteria.jobTypeIn.some((candidate) => candidate.trim().toLocaleLowerCase() === type)) return false;
  }
  return true;
}
/** Lower priority numbers run first; stable IDs break ties independent of row order. */
export function resolveDriveRoute(rules: DriveRoutingRule[], job: DriveJobRoutingContext): ResolvedDriveRoute | null {
  const ordered = rules.filter((rule) => rule.enabled && Number.isFinite(rule.priority))
    .slice().sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id));
  const match = ordered.find((rule) => matchesDriveRoutingCriteria(rule.criteria, job));
  return match ? { ruleId: match.id, rootId: match.rootId, templateId: match.templateId } : null;
}
export interface DriveProvisionFolder {
  key: string;
  name: string;
  /** Parent folder names relative to the Job folder, outermost first. */
  path: string[];
}
export interface DriveProvisionPlan {
  rootId: string;
  templateId: string | null;
  jobFolderName: string;
  folders: DriveProvisionFolder[];
}
/** Google's default "Untitled folder" names are placeholders, not useful labels. */
export function isPlaceholderDriveFolderName(raw: string | null | undefined): boolean {
  const cleaned = (raw ?? '').trim().toLocaleLowerCase();
  if (!cleaned) return true;
  return /^untitled(?:\b.*)?$/.test(cleaned);
}

/** Display-only name for a Google folder. Stored Google names stay unchanged. */
export function driveFolderDisplayName(
  raw: string | null | undefined,
  fallback: string = 'Google Drive folder',
): string {
  const cleaned = (raw ?? '').replace(/\s+/g, ' ').trim();
  return isPlaceholderDriveFolderName(cleaned) ? fallback : cleaned;
}

/** Display-only name for a Drive root, with drive context when the name is a placeholder. */
export function driveRootDisplayName(
  raw: string | null | undefined,
  locationKind?: string | null,
): string {
  const name = driveFolderDisplayName(raw);
  if (name !== 'Google Drive folder') return name;
  if (locationKind === 'shared_drive') return 'Google Drive folder · Shared Drive';
  if (locationKind === 'my_drive') return 'Google Drive folder · My Drive';
  return name;
}

/** Turns network errors into a plain sentence while keeping plain server guidance. */
export function driveActionErrorMessage(cause: unknown, fallback: string): string {
  const message = cause instanceof Error ? cause.message.trim() : '';
  if (!message || /^(failed to fetch|networkerror|load failed|network request failed)/i.test(message)) return fallback;
  return message;
}

/** Drive rejects these characters in folder names; blank or dotted names are unsafe. */
export function sanitizeDriveFolderName(raw: string | null | undefined): string {
  const cleaned = (raw ?? '').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120).trim();
  if (!cleaned || cleaned === '.' || cleaned === '..') return 'Unnamed job';
  return cleaned;
}
/** Parents precede their children so a provider can create the tree in order. */
export function listDriveProvisionFolders(layout: DriveFolderNode[]): DriveProvisionFolder[] {
  const folders: DriveProvisionFolder[] = [];
  const visit = (nodes: DriveFolderNode[], path: string[]) => {
    for (const node of nodes) {
      const name = (node?.name ?? '').trim();
      folders.push({ key: node?.key ?? '', name, path });
      if (node?.children?.length) visit(node.children, [...path, name]);
    }
  };
  visit(Array.isArray(layout) ? layout : [], []);
  return folders;
}
export interface FolderLayoutValidation { valid: boolean; errors: string[]; }
export function buildDriveProvisionPlan(input: {
  jobName: string;
  rootId: string;
  templateId: string | null;
  layout: DriveFolderNode[];
}): { validation: FolderLayoutValidation; plan: DriveProvisionPlan | null } {
  const validation = validateDriveFolderLayout(input.layout);
  if (!validation.valid) return { validation, plan: null };
  return {
    validation,
    plan: {
      rootId: input.rootId,
      templateId: input.templateId,
      jobFolderName: sanitizeDriveFolderName(input.jobName),
      folders: listDriveProvisionFolders(input.layout),
    },
  };
}
export function validateDriveFolderLayout(layout: DriveFolderNode[]): FolderLayoutValidation {
  const errors: string[] = [];
  const keys = new Set<string>();
  let count = 0;
  function visit(nodes: DriveFolderNode[], depth: number, path: string) {
    if (!Array.isArray(nodes)) { errors.push(`${path}: folders must be an array`); return; }
    for (const node of nodes) {
      count += 1;
      const nodePath = `${path}/${node?.key ?? 'unknown'}`;
      if (depth > 6) errors.push(`${nodePath}: maximum nesting depth is 6`);
      if (count > 100) { errors.push('Folder layout cannot contain more than 100 folders'); return; }
      if (!node || typeof node !== 'object') { errors.push(`${nodePath}: folder must be an object`); continue; }
      if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(node.key)) errors.push(`${nodePath}: key must be a stable lowercase identifier`);
      else if (keys.has(node.key)) errors.push(`${nodePath}: folder keys must be unique`);
      else keys.add(node.key);
      if (typeof node.name !== 'string' || !node.name.trim() || node.name.trim().length > 100) errors.push(`${nodePath}: name must contain 1–100 characters`);
      if (node.children !== undefined) visit(node.children, depth + 1, nodePath);
    }
  }
  visit(layout, 1, 'root');
  return { valid: errors.length === 0, errors };
}
