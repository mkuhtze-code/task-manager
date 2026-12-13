import { supabaseAdmin } from '@/lib/supabaseAdmin';

/**
 * Admin addresses come from the admins table, so no extra setting is needed.
 * The digest and the alert email both use this list.
 */
export async function adminEmails(): Promise<string[]> {
  const { data } = await supabaseAdmin.from('admins').select('user_id');
  const ids = (data ?? [])
    .map((row) => row.user_id)
    .filter((id): id is string => typeof id === 'string' && id.length > 0);

  const emails: string[] = [];
  for (const id of ids) {
    const { data: user } = await supabaseAdmin.auth.admin.getUserById(id);
    const email = user?.user?.email;
    if (email) emails.push(email);
  }
  return [...new Set(emails)];
}
