'use client';

import { useParams } from 'next/navigation';
import { ClaudeProposalReview } from '@/components/ClaudeProposalReview';

export default function ClaudeProposalReviewPage() {
  const params = useParams<{ proposalId: string }>();
  return <ClaudeProposalReview proposalId={params.proposalId} />;
}
