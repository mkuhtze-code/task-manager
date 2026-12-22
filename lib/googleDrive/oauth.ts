import { randomBytes, timingSafeEqual } from 'crypto';
import { encryptToken, decryptToken } from '@/lib/calendar/tokens';
export const GOOGLE_DRIVE_STATE_COOKIE = 'dokkit_google_drive_state';
export const GOOGLE_DRIVE_USER_COOKIE = 'dokkit_google_drive_user';
export const GOOGLE_DRIVE_COOKIE_PATH = '/app/api/auth/google-drive';
// Google Drive needs the full Drive scope to read an existing folder tree
// selected through Picker and create Job folders under it. drive.file only
// grants access to files the app created or that the user opened directly, so
// listing existing children returns an empty list.
export const GOOGLE_DRIVE_SCOPES = ['openid', 'email', 'https://www.googleapis.com/auth/drive'];
export function createGoogleDriveState() { return randomBytes(32).toString('base64url'); }
export function encodeGoogleDriveState(state: string) { return String(Date.now()) + '.' + state; }
export function verifyGoogleDriveState(cookie: string | undefined, state: string | null) {
 if (!cookie || !state) return false;
 const dot = cookie.indexOf('.');
 if (dot < 1) return false;
 const issuedAt = Number(cookie.slice(0, dot)), expected = cookie.slice(dot + 1), age = Date.now() - issuedAt;
 if (!Number.isFinite(issuedAt) || age < 0 || age > 600000) return false;
 const a = Buffer.from(expected), b = Buffer.from(state);
 return a.length === b.length && timingSafeEqual(a, b);
}
export function googleDriveCookieOptions() { return { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax' as const, path: GOOGLE_DRIVE_COOKIE_PATH, maxAge: 600 }; }
export function encryptGoogleDriveToken(value: string) { return encryptToken(value); }
export function decryptGoogleDriveToken(value: string) { return decryptToken(value); }
// The exact value sent to Google. Pin it with GOOGLE_DRIVE_REDIRECT_URI when the
// origin seen by the server differs from the host in the browser (proxy, apex vs www).
export function googleDriveRedirectUri(origin: string) {
  const pinned = (process.env.GOOGLE_DRIVE_REDIRECT_URI || '').trim();
  return pinned || origin + '/app/api/auth/google-drive/callback';
}
export function googleDriveRedirectUriIsPinned() { return Boolean((process.env.GOOGLE_DRIVE_REDIRECT_URI || '').trim()); }
