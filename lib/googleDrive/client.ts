import { decryptGoogleDriveToken, encryptGoogleDriveToken } from '@/lib/googleDrive/oauth';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
type Connection = { id: string; user_id: string; access_token: string; refresh_token: string; expires_at: string | null };
export async function getGoogleDriveAccessToken(userId: string, connectionId: string): Promise<string> {
 const { data, error } = await supabaseAdmin.from('google_drive_connections').select('id, user_id, access_token, refresh_token, expires_at').eq('id', connectionId).eq('user_id', userId).maybeSingle();
 if (error || !data) throw new Error('Google Drive connection not found');
 const connection = data as Connection, expiry = connection.expires_at ? Date.parse(connection.expires_at) : 0;
 if (expiry > Date.now() + 60000) return decryptGoogleDriveToken(connection.access_token);
 const response = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID || '', client_secret: process.env.GOOGLE_CLIENT_SECRET || '', refresh_token: decryptGoogleDriveToken(connection.refresh_token), grant_type: 'refresh_token' }), signal: AbortSignal.timeout(12000), cache: 'no-store' });
 if (!response.ok) {
  await supabaseAdmin.from('google_drive_connections').update({ connection_status: 'needs_reauth', last_error: 'Google authorisation expired or was revoked.', updated_at: new Date().toISOString() }).eq('id', connectionId).eq('user_id', userId);
  throw new Error('Google Drive needs to be reconnected');
 }
 const tokens = await response.json() as { access_token?: string; expires_in?: number };
 if (!tokens.access_token) throw new Error('Google refresh response contained no access token');
 const { error: updateError } = await supabaseAdmin.from('google_drive_connections').update({ access_token: encryptGoogleDriveToken(tokens.access_token), expires_at: tokens.expires_in ? new Date(Date.now() + tokens.expires_in * 1000).toISOString() : null, connection_status: 'connected', last_error: null, updated_at: new Date().toISOString() }).eq('id', connectionId).eq('user_id', userId);
 if (updateError) throw new Error('Could not save refreshed Google Drive credentials');
 return tokens.access_token;
}
