'use client';

/**
 * One line icon per commitment kind. Drawn on the shared 24px grid with the
 * Dokkit 1.75 stroke so rows and the detail hero speak the same visual language.
 */

export type MeetingKindName =
  | 'meeting'
  | 'call'
  | 'appointment'
  | 'booking'
  | 'inspection'
  | 'event'
  | 'other';

export function normalizeMeetingKind(kind: string | null | undefined): MeetingKindName {
  switch (kind) {
    case 'call':
    case 'appointment':
    case 'booking':
    case 'inspection':
    case 'event':
    case 'other':
    case 'meeting':
      return kind;
    default:
      return 'meeting';
  }
}

export default function MeetingKindIcon({
  kind,
  size = 18,
}: {
  kind: string | null | undefined;
  size?: number;
}) {
  const normalized = normalizeMeetingKind(kind);
  const common = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    'aria-hidden': true as const,
    focusable: 'false' as const,
  };
  switch (normalized) {
    case 'call':
      return (
        <svg {...common}>
          <path
            d="M6.5 4.5h3l1.4 3.6-1.9 1.4a11 11 0 0 0 5.5 5.5l1.4-1.9 3.6 1.4v3c0 1-.8 1.8-1.8 1.7C10.4 18.6 5.4 13.6 4.8 6.3A1.7 1.7 0 0 1 6.5 4.5Z"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'appointment':
      return (
        <svg {...common}>
          <rect x="4" y="5.5" width="16" height="14" rx="3" stroke="currentColor" strokeWidth="1.75" />
          <path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
          <circle cx="12" cy="14.5" r="1.6" fill="currentColor" />
        </svg>
      );
    case 'booking':
      return (
        <svg {...common}>
          <path
            d="M4 8.5A2.5 2.5 0 0 1 6.5 6h11A2.5 2.5 0 0 1 20 8.5v1a2 2 0 0 0 0 4v2a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 15.5v-2a2 2 0 0 0 0-4v-1Z"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinejoin="round"
          />
          <path d="M9.5 9v1.5M9.5 13.5V15" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
        </svg>
      );
    case 'inspection':
      return (
        <svg {...common}>
          <rect x="5" y="4.5" width="14" height="16" rx="2.5" stroke="currentColor" strokeWidth="1.75" />
          <path d="M9 4.5V3.5h6v1M8.5 12l2.4 2.4 4.4-4.6" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'event':
      return (
        <svg {...common}>
          <path d="M6 20V5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
          <path d="M6 5.5h10.5l-1.8 3.5 1.8 3.5H6" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'other':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="7.5" stroke="currentColor" strokeWidth="1.75" />
          <circle cx="12" cy="12" r="1.8" fill="currentColor" />
        </svg>
      );
    case 'meeting':
    default:
      return (
        <svg {...common}>
          <circle cx="9" cy="9" r="3" stroke="currentColor" strokeWidth="1.75" />
          <path d="M3.5 19a5.5 5.5 0 0 1 11 0" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
          <path d="M16 7a2.6 2.6 0 0 1 0 5M17.5 14.5a4.5 4.5 0 0 1 3 4.5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
        </svg>
      );
  }
}
