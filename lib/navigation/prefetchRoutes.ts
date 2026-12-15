export type PrefetchItem = {
  key: string;
  path: string;
  pro?: boolean;
};

/**
 * Warm the other nav routes after the current screen is idle.
 * Skips the active route and paid routes when the account cannot open them.
 */
export function prefetchNavRoutes(
  router: { prefetch: (href: string) => void },
  items: readonly PrefetchItem[],
  activeKey: string,
  isPro: boolean
): void {
  for (const item of items) {
    if (item.key === activeKey) continue;
    if (item.pro && !isPro) continue;
    router.prefetch(item.path);
  }
}
