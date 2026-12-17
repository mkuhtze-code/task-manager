import { NextRequest } from 'next/server';
import { POST as commitApprovedProposal } from '@/app/api/claude/v1/proposals/[proposalId]/commit/route';

export const runtime = 'nodejs';

type Context = { params: Promise<{ proposalId: string }> };

/** Dokkit's owner-authenticated entry point for committing an approved incoming batch. */
export async function POST(request: NextRequest, context: Context) {
  return commitApprovedProposal(request, context);
}
