import { TodayWorldClassProof } from '@/components/today/TodayWorldClassProof';
import '../../today.css';

export default function TodayWorldClassProofPage({ searchParams }: { searchParams?: { state?: string } }) {
  const allowed = ['planned', 'over', 'empty', 'outside', 'loading', 'error'];
  const state = allowed.includes(searchParams?.state ?? '') ? searchParams?.state as 'planned' | 'over' | 'empty' | 'outside' | 'loading' | 'error' : 'over';
  return <TodayWorldClassProof state={state} />;
}
