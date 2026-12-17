import { NextResponse } from 'next/server';

export const runtime = 'nodejs';

export async function GET() {
  return NextResponse.json({
    resource: 'https://www.dokkit.space/app/api/mcp',
    authorization_servers: ['https://mmxazcmhckngolecgyxw.supabase.co/auth/v1'],
    bearer_methods_supported: ['header'],
  }, {
    headers: {
      'Cache-Control': 'public, max-age=300, stale-while-revalidate=600',
      'Access-Control-Allow-Origin': '*',
    },
  });
}
