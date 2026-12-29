'use client';

import Link from 'next/link';
import GearMenu from './GearMenu';
import UtilityDone from '@/components/instrument/nav/UtilityDone';
import UpLink from '@/components/instrument/nav/UpLink';
import { BackIcon } from './icons';
import PageHeader, { type HeaderSurface } from '@/components/PageHeader';

const SURFACE_BY_TITLE: Record<string, HeaderSurface> = {
  Preferences: 'settings',
  Help: 'help',
  Account: 'account',
  Teams: 'teams',
  Team: 'teams',
  Billing: 'billing',
  'Contact us': 'contact',
};

export default function AppHeader({
  title,
  eyebrow,
  supporting,
  eyebrowClassName,
  surface,
  dateLabel,
  backHref,
  utilityDoneHref,
  utilityDoneLabel,
  upHref,
  upLabel,
}: {
  title?: string;
  eyebrow?: string;
  supporting?: React.ReactNode;
  eyebrowClassName?: string;
  surface?: HeaderSurface;
  dateLabel?: string;
  backHref?: string;
  utilityDoneHref?: string;
  utilityDoneLabel?: string;
  upHref?: string;
  upLabel?: string;
}) {
  const resolvedSurface = surface ?? (title ? SURFACE_BY_TITLE[title] ?? 'detail' : 'other');
  return (
    <PageHeader
      surface={resolvedSurface}
      className="app-header"
      eyebrow={eyebrow ?? 'Dokkit'}
      eyebrowClassName={eyebrowClassName}
      title={title ?? 'Dokkit'}
      supporting={supporting ?? dateLabel}
      ariaLabel={title ?? 'Dokkit'}
      actions={
        <>
          {utilityDoneHref ? (
            <UtilityDone href={utilityDoneHref} label={utilityDoneLabel ?? 'Done'} />
          ) : upHref && upLabel ? (
            <UpLink href={upHref} label={upLabel} />
          ) : backHref ? (
            <Link href={backHref} className="back-link" aria-label="Back to Today">
              <BackIcon />
            </Link>
          ) : null}
          <GearMenu />
        </>
      }
    />
  );
}
