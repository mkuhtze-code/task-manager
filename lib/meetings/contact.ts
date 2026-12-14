/**
 * One client contact row, shared by meetings and later by jobs.
 *
 * The name is the identity: the same name in another capitalisation is the same
 * client. Phone and email are optional, and a stored value is never overwritten
 * by a blank one. Nothing is invented: an empty field stays empty.
 */

export type ContactFields = {
  name: string;
  phone: string | null;
  email: string | null;
};

const NAME_MAX = 120;
const PHONE_MAX = 40;
const EMAIL_MAX = 254;

/** Trimmed, single-spaced name. Null when there is no name to keep. */
export function cleanContactName(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const name = value.trim().replace(/\s+/g, ' ');
  if (!name) return null;
  return name.slice(0, NAME_MAX);
}

/** A phone number is kept as typed; it needs at least five digits. */
export function cleanContactPhone(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const phone = value.trim().replace(/\s+/g, ' ');
  if (!phone) return null;
  if (phone.length > PHONE_MAX) return null;
  if (!/^[0-9+()\-.\s]+$/.test(phone)) return null;
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 5) return null;
  return phone;
}

/** A light check only: one @, text on both sides and a dot in the domain. */
export function cleanContactEmail(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const email = value.trim();
  if (!email) return null;
  if (email.length > EMAIL_MAX) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return email;
}

/** The identity of a client inside one workspace. */
export function contactKey(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

/** A phone number that opens the dialler. */
export function telHref(phone: string): string {
  const at = phone.trim().startsWith('+');
  return `tel:${at ? '+' : ''}${phone.replace(/\D/g, '')}`;
}

/** An address that opens the mail app. */
export function mailtoHref(email: string): string {
  return `mailto:${email.trim()}`;
}
