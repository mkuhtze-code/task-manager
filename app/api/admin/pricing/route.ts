import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { requireAdmin } from '@/lib/admin/requireAdmin';
import { writeAdminAudit } from '@/lib/admin/audit';
import { readJsonBody } from '@/lib/admin/guards';
import { maskEmail } from '@/lib/admin/privacy';
import { DEFAULT_SITE_PRICING, validatePricingUpdate, type PricingSettings } from '@/lib/admin/consoleData';
import { logError } from '@/lib/logError';

const PRICING_ROW_ID = 1;
const STRIPE_WARNING =
  'Changing a displayed price here does not change Stripe. Stripe prices live in the Stripe dashboard (STRIPE_PRICE_MONTHLY / STRIPE_PRICE_YEARLY) and must match the prices shown on the website.';

type PricingResponse = PricingSettings & {
  updatedAt: string | null;
  updatedByEmail: string | null;
};

function defaultPricing(): PricingResponse {
  return { ...DEFAULT_SITE_PRICING, updatedAt: null, updatedByEmail: null };
}

function rowToPricing(row: any): PricingResponse {
  if (!row) return defaultPricing();
  return {
    pricingLive: row.pricing_live === true,
    monthlyPrice: Number(row.monthly_price ?? DEFAULT_SITE_PRICING.monthlyPrice),
    yearlyPrice: Number(row.yearly_price ?? DEFAULT_SITE_PRICING.yearlyPrice),
    trialDays: Number(row.trial_days ?? DEFAULT_SITE_PRICING.trialDays),
    currency: typeof row.currency === 'string' && row.currency ? row.currency : DEFAULT_SITE_PRICING.currency,
    updatedAt: row.updated_at ?? null,
    updatedByEmail: null,
  };
}

async function emailForUser(userId: string | null | undefined): Promise<string | null> {
  if (!userId) return null;
  try {
    const { data } = await supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: 1000 });
    const user = (data?.users || []).find((u: any) => u.id === userId);
    return user?.email ? maskEmail(user.email) : null;
  } catch {
    return null;
  }
}

async function loadPricingRow() {
  return supabaseAdmin
    .from('site_pricing')
    .select('id, pricing_live, monthly_price, yearly_price, trial_days, currency, updated_at, updated_by')
    .eq('id', PRICING_ROW_ID)
    .maybeSingle();
}

export async function GET(req: NextRequest) {
  const access = await requireAdmin(req, 'settings.write');
  if (!access.ok) return access.response;

  try {
    const { data, error } = await loadPricingRow();
    const pricing = error ? defaultPricing() : rowToPricing(data);
    pricing.updatedByEmail = error ? null : await emailForUser((data as any)?.updated_by);
    await writeAdminAudit({ actorId: access.userId, action: 'pricing.view' });
    return NextResponse.json({
      pricing,
      persisted: !error,
      defaults: DEFAULT_SITE_PRICING,
      note: 'The website reads this setting at runtime. Changes take effect without redeploying the website. If no row exists, pricing is treated as hidden.',
      stripeWarning: STRIPE_WARNING,
      generatedAt: new Date().toISOString(),
    });
  } catch (error) {
    await logError('server', 'admin:pricing:view', error, {}, access.userId);
    return NextResponse.json({ error: 'Could not load pricing settings.' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  const access = await requireAdmin(req, 'settings.write');
  if (!access.ok) return access.response;

  const body = await readJsonBody(req);
  if (!body) return NextResponse.json({ error: 'A JSON body is required.' }, { status: 400 });

  const hasEditableField =
    body.pricingLive !== undefined ||
    body.monthlyPrice !== undefined ||
    body.yearlyPrice !== undefined ||
    body.trialDays !== undefined;
  if (!hasEditableField) {
    return NextResponse.json({ error: 'Send pricingLive, monthlyPrice, yearlyPrice or trialDays.' }, { status: 400 });
  }

  try {
    const { data: existingRow, error: readError } = await loadPricingRow();
    if (readError) {
      return NextResponse.json(
        { error: 'Could not read pricing settings. Apply the site_pricing migration first.' },
        { status: 500 }
      );
    }
    const existing = rowToPricing(existingRow);
    const current: PricingSettings = {
      pricingLive: existing.pricingLive,
      monthlyPrice: existing.monthlyPrice,
      yearlyPrice: existing.yearlyPrice,
      trialDays: existing.trialDays,
      currency: existing.currency,
    };

    const validated = validatePricingUpdate(body, current);
    if (!validated.ok) return NextResponse.json({ error: validated.error }, { status: 400 });
    const next = validated.value;

    const now = new Date().toISOString();
    const { error } = await supabaseAdmin.from('site_pricing').upsert(
      {
        id: PRICING_ROW_ID,
        pricing_live: next.pricingLive,
        monthly_price: next.monthlyPrice,
        yearly_price: next.yearlyPrice,
        trial_days: next.trialDays,
        currency: next.currency,
        updated_at: now,
        updated_by: access.userId,
      },
      { onConflict: 'id' }
    );
    if (error) {
      return NextResponse.json(
        { error: 'Could not save pricing settings. Apply the site_pricing migration first.' },
        { status: 500 }
      );
    }

    await writeAdminAudit({
      actorId: access.userId,
      action: 'pricing.update',
      targetType: 'pricing',
      targetId: 'site_pricing',
      targetLabel: 'Website pricing',
      before: existingRow
        ? {
            pricingLive: existing.pricingLive,
            monthlyPrice: existing.monthlyPrice,
            yearlyPrice: existing.yearlyPrice,
            trialDays: existing.trialDays,
            currency: existing.currency,
          }
        : null,
      after: next,
    });

    const { data: updatedRow } = await loadPricingRow();
    const pricing = rowToPricing(updatedRow ?? null);
    pricing.updatedByEmail = maskEmail(access.email || null);
    return NextResponse.json({ ok: true, pricing, stripeWarning: STRIPE_WARNING });
  } catch (error) {
    await logError('server', 'admin:pricing:update', error, {}, access.userId);
    return NextResponse.json({ error: 'Could not save pricing settings.' }, { status: 500 });
  }
}
