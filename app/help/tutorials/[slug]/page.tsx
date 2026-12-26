'use client';

import { useParams } from 'next/navigation';
import TutorialDetail from '@/components/help/TutorialDetail';

export default function HelpTutorialPage() {
  const params = useParams<{ slug: string }>();
  const slug = Array.isArray(params.slug) ? params.slug[0] : (params.slug ?? '');
  return <TutorialDetail slug={slug} />;
}
