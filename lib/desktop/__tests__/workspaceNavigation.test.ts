import { describe, expect, it } from 'vitest';
import {
  desktopWorkspaceReturnLabel,
  desktopWorkspaceReturnPath,
  desktopWorkspaceSurface,
  withDesktopWorkspaceReturn,
} from '../workspaceNavigation';

describe('desktop workspace navigation continuity', () => {
  it('recognizes only the three object workspace surfaces', () => {
    expect(desktopWorkspaceSurface('/jobs/job-1')).toBe('jobs');
    expect(desktopWorkspaceSurface('/meetings/meeting-1')).toBe('meetings');
    expect(desktopWorkspaceSurface('/travel/trip-1')).toBe('travel');
    expect(desktopWorkspaceSurface('/preferences')).toBeNull();
  });

  it('adds a safe return path only when crossing workspace surfaces', () => {
    expect(withDesktopWorkspaceReturn('/travel/trip-1', '/jobs/job-1'))
      .toBe('/travel/trip-1?workspaceFrom=%2Fjobs%2Fjob-1');
    expect(withDesktopWorkspaceReturn('/meetings/meeting-1?tab=actions', '/travel/trip-1'))
      .toBe('/meetings/meeting-1?tab=actions&workspaceFrom=%2Ftravel%2Ftrip-1');
    expect(withDesktopWorkspaceReturn('/jobs/job-2', '/jobs/job-1')).toBe('/jobs/job-2');
    expect(withDesktopWorkspaceReturn('/today', '/jobs/job-1')).toBe('/today');
  });

  it('rejects external, protocol-relative and non-workspace return targets', () => {
    expect(desktopWorkspaceReturnPath('https://example.com/jobs/1')).toBeNull();
    expect(desktopWorkspaceReturnPath('//example.com/jobs/1')).toBeNull();
    expect(desktopWorkspaceReturnPath('/preferences')).toBeNull();
    expect(desktopWorkspaceReturnPath('/travel/trip-1')).toBe('/travel/trip-1');
  });

  it('labels the originating workspace without exposing identifiers', () => {
    expect(desktopWorkspaceReturnLabel('/jobs/job-1')).toBe('Jobs');
    expect(desktopWorkspaceReturnLabel('/meetings/meeting-1')).toBe('Meetings');
    expect(desktopWorkspaceReturnLabel('/travel/trip-1')).toBe('Travel');
  });
});
