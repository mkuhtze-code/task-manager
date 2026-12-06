import { describe, expect, it } from 'vitest';
import { resolveDriveRoute, validateDriveFolderLayout, type DriveRoutingRule } from '@/lib/jobs/googleDriveConfig';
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
  it('enforces folder-count and nesting limits', () => {
    const tooMany = Array.from({ length: 101 }, (_, i) => ({ key: `folder-${i}`, name: `Folder ${i}` }));
    expect(validateDriveFolderLayout(tooMany).valid).toBe(false);
    let deep: any = { key: 'deep', name: 'Deep' };
    for (let i = 0; i < 7; i += 1) deep = { key: `level-${i}`, name: `Level ${i}`, children: [deep] };
    expect(validateDriveFolderLayout([deep]).valid).toBe(false);
  });
});
