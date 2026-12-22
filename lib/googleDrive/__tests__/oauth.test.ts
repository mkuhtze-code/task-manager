import { afterEach, describe, expect, it } from 'vitest';
import { createGoogleDriveState, encodeGoogleDriveState, verifyGoogleDriveState, GOOGLE_DRIVE_SCOPES, googleDriveRedirectUri } from '@/lib/googleDrive/oauth';

describe('Google Drive OAuth', () => {
 const originalNow = Date.now;
 afterEach(() => { Date.now = originalNow; });
 it('creates random high-entropy state values', () => {
  expect(createGoogleDriveState()).not.toBe(createGoogleDriveState());
 });
 it('accepts only the matching state within its ten-minute window', () => {
  Date.now = () => 1_000_000;
  const state = createGoogleDriveState();
  const cookie = encodeGoogleDriveState(state);
  expect(verifyGoogleDriveState(cookie, state)).toBe(true);
  expect(verifyGoogleDriveState(cookie, 'wrong')).toBe(false);
  expect(verifyGoogleDriveState(cookie, null)).toBe(false);
  Date.now = () => 1_601_000;
  expect(verifyGoogleDriveState(cookie, state)).toBe(false);
 });
 it('requests only the narrow drive.file scope so folders are picked, not browsed', () => {
  expect(GOOGLE_DRIVE_SCOPES).toEqual(['openid', 'email', 'https://www.googleapis.com/auth/drive.file']);
  expect(GOOGLE_DRIVE_SCOPES).not.toContain('https://www.googleapis.com/auth/drive');
  expect(GOOGLE_DRIVE_SCOPES).not.toContain('https://www.googleapis.com/auth/drive.readonly');
 });
 it('uses the app-prefixed callback route', () => {
  expect(googleDriveRedirectUri('https://dokkit.space')).toBe('https://dokkit.space/app/api/auth/google-drive/callback');
 });
 it('uses GOOGLE_DRIVE_REDIRECT_URI verbatim when it is pinned', () => {
  process.env.GOOGLE_DRIVE_REDIRECT_URI = 'https://www.dokkit.space/app/api/auth/google-drive/callback';
  try {
   expect(googleDriveRedirectUri('https://preview.example')).toBe('https://www.dokkit.space/app/api/auth/google-drive/callback');
  } finally {
   delete process.env.GOOGLE_DRIVE_REDIRECT_URI;
  }
  expect(googleDriveRedirectUri('https://www.dokkit.space')).toBe('https://www.dokkit.space/app/api/auth/google-drive/callback');
 });
});
