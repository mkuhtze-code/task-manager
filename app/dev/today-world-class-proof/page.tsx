import { notFound } from 'next/navigation';
import { TodayWorldClassProof } from '@/components/today/TodayWorldClassProof';
import '../../today.css';

export default async function TodayWorldClassProofPage({ searchParams }: { searchParams: Promise<{ state?: string }> }) {
  if (process.env.NODE_ENV === 'production') notFound();
  const params = await searchParams;
  const allowed = ['planned', 'over', 'empty', 'outside', 'loading', 'error'];
  const state = allowed.includes(params.state ?? '') ? params.state as 'planned' | 'over' | 'empty' | 'outside' | 'loading' | 'error' : 'over';
  return <TodayWorldClassProof state={state} />;
}
