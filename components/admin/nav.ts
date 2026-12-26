// Admin navigation — grouped for a working console.
// `implemented` means a real page exists (never dead-end navigation).

export type AdminNavItem = {
  slug: string;
  title: string;
  href: string;
  implemented: boolean;
  description: string;
};

export type AdminNavGroup = {
  group: string;
  items: AdminNavItem[];
};

export const ADMIN_NAV: AdminNavGroup[] = [
  {
    group: 'Overview',
    items: [
      {
        slug: 'overview',
        title: 'Overview',
        href: '/admin',
        implemented: true,
        description: 'Key numbers, trends, recent activity and alerts that need attention.',
      },
    ],
  },
  {
    group: 'Users',
    items: [
      {
        slug: 'users',
        title: 'Users',
        href: '/admin/users',
        implemented: true,
        description: 'Search, filter and manage user accounts.',
      },
      {
        slug: 'teams',
        title: 'Teams',
        href: '/admin/teams',
        implemented: true,
        description: 'Teams, members, owners, seats and activity.',
      },
      {
        slug: 'support',
        title: 'Support tools',
        href: '/admin/support',
        implemented: true,
        description: 'User export and a safe read-only data view.',
      },
      {
        slug: 'activity',
        title: 'Activity',
        href: '/admin/activity',
        implemented: true,
        description: 'Chronological system activity stream.',
      },
      {
        slug: 'feedback',
        title: 'Feedback',
        href: '/admin/feedback',
        implemented: true,
        description: 'User feedback inbox and threads.',
      },
      {
        slug: 'sessions',
        title: 'Sessions',
        href: '/admin/sessions',
        implemented: true,
        description: 'Session policy — live device lists withheld for privacy.',
      },
    ],
  },
  {
    group: 'Product',
    items: [
      {
        slug: 'usage',
        title: 'Usage analytics',
        href: '/admin/usage',
        implemented: true,
        description: 'Signups, active users, captures, tasks, meetings and retention.',
      },
      {
        slug: 'plans',
        title: 'Plans and credits',
        href: '/admin/plans',
        implemented: true,
        description: 'Plan definitions, entitlements and credit balances.',
      },
      {
        slug: 'today',
        title: 'Today',
        href: '/admin/today',
        implemented: true,
        description: 'Today surface activity counts.',
      },
      {
        slug: 'jobs',
        title: 'Jobs',
        href: '/admin/jobs',
        implemented: true,
        description: 'Jobs surface metrics (no names or clients).',
      },
      {
        slug: 'meetings',
        title: 'Meetings',
        href: '/admin/meetings',
        implemented: true,
        description: 'Meetings counts only.',
      },
      {
        slug: 'travel',
        title: 'Travel',
        href: '/admin/travel',
        implemented: true,
        description: 'Trip counts only.',
      },
      {
        slug: 'thinking',
        title: 'Thinking',
        href: '/admin/thinking',
        implemented: true,
        description: 'Estimate accuracy aggregates.',
      },
      {
        slug: 'patterns',
        title: 'Patterns',
        href: '/admin/patterns',
        implemented: true,
        description: 'Pattern-related aggregates.',
      },
    ],
  },
  {
    group: 'Configuration',
    items: [
      {
        slug: 'pricing',
        title: 'Pricing',
        href: '/admin/pricing',
        implemented: true,
        description: 'Website pricing visibility, displayed prices and trial length. Owner only.',
      },
      {
        slug: 'system-settings',
        title: 'System settings',
        href: '/admin/system-settings',
        implemented: true,
        description: 'Limits and service status. Secrets stay in the environment.',
      },
      {
        slug: 'feature-flags',
        title: 'Feature flags',
        href: '/admin/feature-flags',
        implemented: true,
        description: 'Flags with a real effect in the app.',
      },
      {
        slug: 'announcements',
        title: 'Announcements',
        href: '/admin/announcements',
        implemented: true,
        description: 'Messages shown to signed-in users in the app.',
      },
      {
        slug: 'audit-log',
        title: 'Audit log',
        href: '/admin/audit-log',
        implemented: true,
        description: 'Administrative action audit trail with before and after values.',
      },
      {
        slug: 'admin-access',
        title: 'Admin access',
        href: '/admin/admin-access',
        implemented: true,
        description: 'Who holds administrator membership.',
      },
    ],
  },
  {
    group: 'Operations',
    items: [
      {
        slug: 'alerts',
        title: 'Alerts',
        href: '/admin/alerts',
        implemented: true,
        description: 'System attention signals.',
      },
      {
        slug: 'errors',
        title: 'Errors',
        href: '/admin/errors',
        implemented: true,
        description: 'Error log and unresolved issues.',
      },
      {
        slug: 'infrastructure',
        title: 'Infrastructure',
        href: '/admin/infrastructure',
        implemented: true,
        description: 'Deployment and dependency posture.',
      },
      {
        slug: 'database',
        title: 'Database',
        href: '/admin/database',
        implemented: true,
        description: 'Database connectivity posture.',
      },
      {
        slug: 'integrations',
        title: 'Integrations',
        href: '/admin/integrations',
        implemented: true,
        description: 'External integration status.',
      },
      {
        slug: 'oauth',
        title: 'OAuth',
        href: '/admin/oauth',
        implemented: true,
        description: 'OAuth policy — tokens never displayed.',
      },
      {
        slug: 'notifications',
        title: 'Notifications',
        href: '/admin/notifications',
        implemented: true,
        description: 'Push / FCM posture.',
      },
    ],
  },
  {
    group: 'Business',
    items: [
      {
        slug: 'revenue',
        title: 'Revenue',
        href: '/admin/revenue',
        implemented: true,
        description: 'Subscription revenue signals from Dokkit billing records and Stripe.',
      },
      {
        slug: 'subscriptions',
        title: 'Subscriptions',
        href: '/admin/subscriptions',
        implemented: true,
        description: 'Live subscription status counts (no card data).',
      },
      {
        slug: 'stripe',
        title: 'Stripe',
        href: '/admin/stripe',
        implemented: true,
        description: 'Payment infrastructure status and configuration posture.',
      },
      {
        slug: 'trials',
        title: 'Trials',
        href: '/admin/trials',
        implemented: true,
        description: 'Trialing subscriptions and conversion posture.',
      },
    ],
  },
];

export function findAdminSection(
  slug: string
): { group: string; item: AdminNavItem } | null {
  for (const group of ADMIN_NAV) {
    const item = group.items.find((i) => i.slug === slug);
    if (item) return { group: group.group, item };
  }
  return null;
}

/** Breadcrumb trail for an admin pathname. */
export function adminBreadcrumbs(pathname: string): { label: string; href?: string }[] {
  const parts = pathname.split('/').filter(Boolean); // ['admin', ...]
  const crumbs: { label: string; href?: string }[] = [{ label: 'Admin', href: '/admin' }];
  if (parts.length <= 1) return crumbs;
  const slug = parts[1];
  const section = findAdminSection(slug);
  if (section) {
    crumbs.push({ label: section.item.title, href: section.item.href });
  } else {
    crumbs.push({ label: slug });
  }
  if (parts.length > 2) {
    crumbs.push({ label: slug === 'users' ? 'User detail' : slug === 'teams' ? 'Team detail' : 'Detail' });
  }
  return crumbs;
}
