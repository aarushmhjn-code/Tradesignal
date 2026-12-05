import { NextResponse } from 'next/server';
import {
  getAuthenticatedUser,
  getSiteUrl,
  getStripe,
  getStripePriceId,
  getSupabaseAdmin,
} from '@/lib/stripe-server';

export async function POST(request: Request) {
  const user = await getAuthenticatedUser(request);
  if (!user) return NextResponse.json({ error: 'Please sign in to choose a plan.' }, { status: 401 });

  let tier: unknown;
  try {
    ({ tier } = await request.json());
  } catch {
    return NextResponse.json({ error: 'A valid plan is required.' }, { status: 400 });
  }
  if (tier !== 'pro' && tier !== 'expert') {
    return NextResponse.json({ error: 'Choose a valid paid plan.' }, { status: 400 });
  }

  try {
    const stripe = getStripe();
    const priceId = getStripePriceId(tier);
    const admin = getSupabaseAdmin();
    const { data: settings, error: settingsError } = await admin
      .from('user_settings')
      .select('stripe_customer_id,stripe_subscription_id')
      .eq('user_id', user.id)
      .maybeSingle();
    if (settingsError) throw settingsError;

    if (settings?.stripe_subscription_id) {
      const subscription = await stripe.subscriptions.retrieve(settings.stripe_subscription_id);
      if (['active', 'trialing', 'past_due', 'incomplete'].includes(subscription.status)) {
        return NextResponse.json(
          { error: 'You already have a subscription. Use Manage Subscription to change or cancel it.' },
          { status: 409 }
        );
      }
    }

    const siteUrl = getSiteUrl();
    const session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      line_items: [{ price: priceId, quantity: 1 }],
      success_url: `${siteUrl}/plans?checkout=success`,
      cancel_url: `${siteUrl}/plans?checkout=cancelled`,
      client_reference_id: user.id,
      customer: settings?.stripe_customer_id || undefined,
      customer_email: settings?.stripe_customer_id ? undefined : user.email || undefined,
      metadata: { supabase_user_id: user.id, tier },
      subscription_data: { metadata: { supabase_user_id: user.id, tier } },
    });

    if (!session.url) throw new Error('Stripe did not return a checkout URL.');
    return NextResponse.json({ url: session.url });
  } catch (error) {
    console.error('Could not create a Stripe checkout session:', error);
    const message = error instanceof Error ? error.message : 'Could not start checkout.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
