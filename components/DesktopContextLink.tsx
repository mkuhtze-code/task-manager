'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ComponentProps } from 'react';
import { withDesktopWorkspaceReturn } from '@/lib/desktop/workspaceNavigation';

type Props = Omit<ComponentProps<typeof Link>, 'href'> & { href: string };

export default function DesktopContextLink({ href, ...props }: Props) {
  const pathname = usePathname() || '/';
  const destination = withDesktopWorkspaceReturn(href, pathname);
  return <Link href={destination} {...props} />;
}
