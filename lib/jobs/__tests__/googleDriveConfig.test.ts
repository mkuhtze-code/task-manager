import { describe, expect, it } from 'vitest';
import {
  buildDriveProvisionPlan,
  driveFolderDisplayName,
  driveRootDisplayName,
  isPlaceholderDriveFolderName,
  listDriveProvisionFolders,
  resolveDriveRoute,
  sanitizeDriveFolderName,
  validateDriveFolderLayout,
  type DriveRoutingRule,
} from '@/lib/jobs/googleDriveConfig';
const rules: DriveRoutingRule[] = [
  { id: 'catch-all', priority: 100, criteria: {}, rootId: 'general-root', templateId: null, enabled: true },
  { id: 'commercial', priority: 20, criteria: { clientIncludes: 'builders' }, rootId: 'commercial-root', templateId: 'commercial-layout', enabled: true },
  { id: 'disabled', priority: 1, criteria: { jobNameIncludes: 'urgent' }, rootId: 'disabled-root', templateId: null, enabled: false },
];
describe('Google Drive job routing', () => {
  it('selects the highest-priority matching rule case-insensitively', () => {
    expect(resolveDriveRoute(rules, { name: 'Kitchen fitout', client: 'North BUILDERS Ltd' })).toEqual({ ruleId: 'commercial', rootId: 'commercial-root', templateId: 'commercial-layout' });
  });
  it('uses an explicit catch-all when no specific rule matches', () => {
    expect(resolveDriveRoute(rules, { name: 'Kitchen fitout', client: 'Private customer' })?.rootId).toBe('general-root');
  });
  it('does not route through disabled rules', () => {
    expect(resolveDriveRoute(rules, { name: 'Urgent repair', client: 'Private customer' })?.rootId).toBe('general-root');
  });
  it('uses stable IDs to break equal-priority ties', () => {
    const tied = rules.slice(0, 2).map((rule) => ({ ...rule, priority: 5 }));
    expect(resolveDriveRoute(tied, { name: 'Any', client: 'North Builders' })?.ruleId).toBe('catch-all');
  });
  it('returns null when there is no matching route', () => {
    expect(resolveDriveRoute([{ id: 'named', priority: 1, criteria: { jobNameIncludes: 'roof' }, rootId: 'roof-root', templateId: null, enabled: true }], { name: 'Kitchen' })).toBeNull();
  });
});
describe('Google Drive folder layout validation', () => {
  it('accepts nested user-defined folder layouts', () => {
    expect(validateDriveFolderLayout([{ key: 'plans', name: 'Plans', children: [{ key: 'issued', name: 'Issued for construction' }] }, { key: 'photos', name: 'Site photos' }]).valid).toBe(true);
  });
  it('rejects duplicate keys, blank names and unsafe keys', () => {
    const result = validateDriveFolderLayout([{ key: 'plans', name: 'Plans' }, { key: 'plans', name: '   ' }, { key: '../bad', name: 'Bad key' }]);
    expect(result.valid).toBe(false);
    expect(result.errors).toEqual(expect.arrayContaining([expect.stringContaining('unique'), expect.stringContaining('name'), expect.stringContaining('stable lowercase identifier')]));
  });
  it('sanitises folder names that Drive rejects', () => {
    expect(sanitizeDriveFolderName('  12 Smith St / Unit 4  ')).toBe('12 Smith St Unit 4');
    expect(sanitizeDriveFolderName('..')).toBe('Unnamed job');
    expect(sanitizeDriveFolderName('')).toBe('Unnamed job');
  });
  it('hides Google placeholder folder names without changing real names', () => {
    expect(driveFolderDisplayName('')).toBe('Google Drive folder');
    expect(driveFolderDisplayName('   ')).toBe('Google Drive folder');
    expect(driveFolderDisplayName('untitled')).toBe('Google Drive folder');
    expect(driveFolderDisplayName('Untitled Folder')).toBe('Google Drive folder');
    expect(driveFolderDisplayName('untitled folder 2')).toBe('Google Drive folder');
    expect(driveFolderDisplayName('Untitled Folder 12')).toBe('Google Drive folder');
    expect(driveFolderDisplayName('untitled folder copy')).toBe('Google Drive folder');
    expect(driveFolderDisplayName('Bramble Close jobs')).toBe('Bramble Close jobs');
    expect(isPlaceholderDriveFolderName('Roofing')).toBe(false);
    expect(driveRootDisplayName('untitled folder 2', 'my_drive')).toBe('Google Drive folder · My Drive');
    expect(driveRootDisplayName('untitled folder 2', 'shared_drive')).toBe('Google Drive folder · Shared Drive');
    expect(driveRootDisplayName('Job folders', 'my_drive')).toBe('Job folders');
  });
  it('orders provisioned folders parents first with their path', () => {
    const folders = listDriveProvisionFolders([
      { key: 'documents', name: 'Documents', children: [{ key: 'plans', name: 'Plans' }] },
      { key: 'photos', name: 'Photos' },
    ]);
    expect(folders.map((folder) => folder.name)).toEqual(['Documents', 'Plans', 'Photos']);
    expect(folders[1].path).toEqual(['Documents']);
    expect(folders[2].path).toEqual([]);
  });
  it('builds a plan for the Job folder, not for a fixed taxonomy', () => {
    const { plan, validation } = buildDriveProvisionPlan({
      jobName: 'Kitchen / fitout',
      rootId: 'root-1',
      templateId: 'tmpl-1',
      layout: [{ key: 'site', name: 'Site' }],
    });
    expect(validation.valid).toBe(true);
    expect(plan?.jobFolderName).toBe('Kitchen fitout');
    expect(plan?.rootId).toBe('root-1');
    expect(plan?.folders).toHaveLength(1);
  });
  it('refuses to plan an invalid layout', () => {
    const { plan } = buildDriveProvisionPlan({
      jobName: 'Kitchen',
      rootId: 'root-1',
      templateId: null,
      layout: [{ key: 'Bad Key', name: 'Bad' }],
    });
    expect(plan).toBeNull();
  });
  it('enforces folder-count and nesting limits', () => {
    const tooMany = Array.from({ length: 101 }, (_, i) => ({ key: `folder-${i}`, name: `Folder ${i}` }));
    expect(validateDriveFolderLayout(tooMany).valid).toBe(false);
    let deep: any = { key: 'deep', name: 'Deep' };
    for (let i = 0; i < 7; i += 1) deep = { key: `level-${i}`, name: `Level ${i}`, children: [deep] };
    expect(validateDriveFolderLayout([deep]).valid).toBe(false);
  });
});
