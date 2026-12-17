import type { CalendarProvider } from '@/lib/calendar/types';
import type { CalendarProviderAdapter } from '@/lib/calendar/provider';
import { googleCalendarProvider } from '@/lib/calendar/google/provider';
import { icsFeedProvider } from '@/lib/calendar/ics/ics';
import { microsoftCalendarProvider } from '@/lib/calendar/microsoft/provider';

const PROVIDERS: Record<CalendarProvider, CalendarProviderAdapter> = {
  google: googleCalendarProvider,
  microsoft: microsoftCalendarProvider,
  ics: icsFeedProvider,
};

export function calendarAdapterFor(provider: string): CalendarProviderAdapter | null {
  return PROVIDERS[provider as CalendarProvider] ?? null;
}

export function isCalendarProvider(provider: string): provider is CalendarProvider {
  return provider === 'google' || provider === 'microsoft' || provider === 'ics';
}

export function oauthCalendarProviders(): CalendarProvider[] {
  return ['google', 'microsoft'];
}
