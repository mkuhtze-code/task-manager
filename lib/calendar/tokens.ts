import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'crypto';

const ALGORITHM = 'aes-256-gcm';
const ENC_PREFIX = 'enc:';
const IV_BYTES = 12;
const TAG_BYTES = 16;
const OAUTH_USER_CONTEXT = 'dokkit.oauth-user.v1';
export const OAUTH_USER_MAX_AGE_SECONDS = 600;

function getKey(): Buffer {
  const raw = process.env.CALENDAR_TOKEN_ENCRYPTION_KEY;
  if (!raw) {
    throw new Error(
      'Missing CALENDAR_TOKEN_ENCRYPTION_KEY (generate with: openssl rand -hex 32)'
    );
  }
  const key = Buffer.from(raw, 'hex');
  if (key.length !== 32) {
    throw new Error(
      `CALENDAR_TOKEN_ENCRYPTION_KEY must be 32 bytes (64 hex chars), got ${key.length} bytes`
    );
  }
  return key;
}

function oauthUserSigningKey(): Buffer {
  return createHmac('sha256', getKey()).update(OAUTH_USER_CONTEXT).digest();
}

function oauthUserSignature(userId: string, issuedAt: string): Buffer {
  return createHmac('sha256', oauthUserSigningKey())
    .update(userId + '.' + issuedAt)
    .digest();
}

// Binds the OAuth user ID cookie to this server so a client cannot swap in
// another user's ID before the callback stores the provider tokens.
export function signOAuthUserId(userId: string, issuedAt = Date.now()): string {
  const iat = String(issuedAt);
  return (
    userId + '.' + iat + '.' + oauthUserSignature(userId, iat).toString('base64url')
  );
}

export function verifyOAuthUserId(
  value: string | null | undefined,
  now = Date.now(),
  maxAgeSeconds = OAUTH_USER_MAX_AGE_SECONDS
): string | null {
  if (!value) {
    return null;
  }
  const parts = value.split('.');
  if (parts.length < 3) {
    return null;
  }
  const signature = parts.pop();
  const issuedAt = parts.pop();
  const userId = parts.join('.');
  if (!signature || !issuedAt || !userId) {
    return null;
  }
  const iat = Number(issuedAt);
  if (!Number.isFinite(iat)) {
    return null;
  }
  const age = now - iat;
  if (age < 0 || age > maxAgeSeconds * 1000) {
    return null;
  }
  const expected = oauthUserSignature(userId, issuedAt);
  const supplied = Buffer.from(signature, 'base64url');
  return supplied.length === expected.length && timingSafeEqual(supplied, expected)
    ? userId
    : null;
}

export function isTokenEncrypted(value: string | null | undefined): boolean {
  return typeof value === 'string' && value.startsWith(ENC_PREFIX);
}

export function encryptToken(plaintext: string): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, getKey(), iv);
  const ciphertext = Buffer.concat([
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return ENC_PREFIX + Buffer.concat([iv, tag, ciphertext]).toString('base64');
}

export function decryptToken(value: string): string {
  if (!isTokenEncrypted(value)) {
    return value;
  }
  const payload = Buffer.from(value.slice(ENC_PREFIX.length), 'base64');
  if (payload.length < IV_BYTES + TAG_BYTES) {
    throw new Error('Encrypted token payload is too short');
  }
  const iv = payload.subarray(0, IV_BYTES);
  const tag = payload.subarray(IV_BYTES, IV_BYTES + TAG_BYTES);
  const ciphertext = payload.subarray(IV_BYTES + TAG_BYTES);
  const decipher = createDecipheriv(ALGORITHM, getKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString(
    'utf8'
  );
}