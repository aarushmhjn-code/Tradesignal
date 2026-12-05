import { NextResponse } from 'next/server';
import {
  getAuthenticatedUser,
  getSiteUrl,
  getStripe,
  getSupabaseAdmin,
} from '@/lib/stripe-server';

export async function POST(request: Request) {
  const user = await getAuthenticatedUser(request);
  if (!user) return NextResponse.json({ error: 'Please sign in to manage billing.' }, { status: 401 });

  try {
    const admin = getSupabaseAdmin();
    const { data: settings, error } = await admin
      .from('user_settings')
      .select('stripe_customer_id')
      .eq('user_id', user.id)
      .maybeSingle();
    if (error) throw error;
    if (!settings?.stripe_customer_id) {
      return NextResponse.json({ error: 'No Stripe billing profile was found for this account.' }, { status: 404 });
    }

    const session = await getStripe().billingPortal.sessions.create({
      customer: settings.stripe_customer_id,
      return_url: `${getSiteUrl()}/plans`,
    });
    return NextResponse.json({ url: session.url });
  } catch (error) {
    console.error('Could not create a Stripe billing portal session:', error);
    const message = error instanceof Error ? error.message : 'Could not open billing management.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
