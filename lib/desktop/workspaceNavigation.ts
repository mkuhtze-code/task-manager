export type DesktopWorkspaceSurface = 'jobs' | 'meetings' | 'travel';

export function desktopWorkspaceSurface(pathname: string): DesktopWorkspaceSurface | null {
  if (/^\/jobs(?:\/|$)/.test(pathname)) return 'jobs';
  if (/^\/meetings(?:\/|$)/.test(pathname)) return 'meetings';
  if (/^\/travel(?:\/|$)/.test(pathname)) return 'travel';
  return null;
}

export function withDesktopWorkspaceReturn(href: string, fromPath: string): string {
  if (!href.startsWith('/') || href.startsWith('//')) return href;
  const fromSurface = desktopWorkspaceSurface(fromPath);
  const target = new URL(href, 'https://dokkit.invalid');
  const targetSurface = desktopWorkspaceSurface(target.pathname);
  if (!fromSurface || !targetSurface || fromSurface === targetSurface) return href;
  if (!desktopWorkspaceSurface(target.pathname)) return href;
  target.searchParams.set('workspaceFrom', fromPath);
  return `${target.pathname}${target.search}${target.hash}`;
}

export function desktopWorkspaceReturnPath(value: string | null): string | null {
  if (!value || !value.startsWith('/') || value.startsWith('//')) return null;
  const parsed = new URL(value, 'https://dokkit.invalid');
  if (parsed.origin !== 'https://dokkit.invalid') return null;
  if (!desktopWorkspaceSurface(parsed.pathname)) return null;
  return parsed.pathname;
}

export function desktopWorkspaceReturnLabel(pathname: string): string {
  const surface = desktopWorkspaceSurface(pathname);
  if (surface === 'jobs') return 'Jobs';
  if (surface === 'meetings') return 'Meetings';
  if (surface === 'travel') return 'Travel';
  return 'workspace';
}
