'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { MouseEventHandler, ReactNode } from 'react';
import { withDesktopWorkspaceReturn } from '@/lib/desktop/workspaceNavigation';

export default function DesktopContextLink({
  href,
  className,
  children,
  onClick,
  title,
}: {
  href: string;
  className?: string;
  children: ReactNode;
  onClick?: MouseEventHandler<HTMLAnchorElement>;
  title?: string;
}) {
  const pathname = usePathname() || '/';
  const destination = withDesktopWorkspaceReturn(href, pathname);
  return <Link href={destination} className={className} onClick={onClick} title={title}>{children}</Link>;
}
