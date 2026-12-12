/** A Postgres uuid, as returned by gen_random_uuid(). */
const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isTeamId(value: string): boolean {
  return UUID.test(value);
}

export function isUserId(value: string): boolean {
  return UUID.test(value);
}
