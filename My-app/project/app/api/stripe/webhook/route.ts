import Stripe from 'stripe';
import { NextResponse } from 'next/server';
import { getStripe, getSupabaseAdmin } from '@/lib/stripe-server';

function tierForSubscription(subscription: Stripe.Subscription): 'free' | 'pro' | 'expert' {
  if (subscription.status !== 'active' && subscription.status !== 'trialing') return 'free';

  const priceId = subscription.items.data[0]?.price.id;
  if (priceId && priceId === process.env.STRIPE_PRICE_PRO_MONTHLY) return 'pro';
  if (priceId && priceId === process.env.STRIPE_PRICE_EXPERT_MONTHLY) return 'expert';
  throw new Error('Active Stripe subscription uses an unconfigured price.');
}

export async function POST(request: Request) {
  const signature = request.headers.get('stripe-signature');
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!signature || !webhookSecret) {
    return NextResponse.json({ error: 'Stripe webhook signature configuration is missing.' }, { status: 400 });
  }

  let event: Stripe.Event;
  try {
    event = getStripe().webhooks.constructEvent(await request.text(), signature, webhookSecret);
  } catch (error) {
    console.error('Stripe webhook signature verification failed:', error);
    return NextResponse.json({ error: 'Invalid Stripe webhook signature.' }, { status: 400 });
  }

  try {
    const admin = getSupabaseAdmin();
    if (event.type === 'checkout.session.completed') {
      const session = event.data.object as Stripe.Checkout.Session;
      if (session.mode === 'subscription' && session.client_reference_id && session.customer) {
        const { error } = await admin
          .from('user_settings')
          .upsert({
            user_id: session.client_reference_id,
            stripe_customer_id: typeof session.customer === 'string' ? session.customer : session.customer.id,
            stripe_subscription_id: typeof session.subscription === 'string'
              ? session.subscription
              : session.subscription?.id ?? null,
            updated_at: new Date().toISOString(),
          }, { onConflict: 'user_id' });
        if (error) throw error;
      }
    } else if (
      event.type === 'customer.subscription.created' ||
      event.type === 'customer.subscription.updated' ||
      event.type === 'customer.subscription.deleted'
    ) {
      const subscription = event.data.object as Stripe.Subscription;
      const customerId = typeof subscription.customer === 'string'
        ? subscription.customer
        : subscription.customer.id;
      let userId = subscription.metadata.supabase_user_id;

      const configuredPriceIds = [
        process.env.STRIPE_PRICE_PRO_MONTHLY,
        process.env.STRIPE_PRICE_EXPERT_MONTHLY,
      ].filter((priceId): priceId is string => Boolean(priceId));
      const belongsToApp = subscription.items.data.some(({ price }) =>
        configuredPriceIds.includes(price.id)
      );
      if (!belongsToApp && !userId) {
        return NextResponse.json({ received: true });
      }
      if (!userId) throw new Error(`No app account is linked to Stripe customer ${customerId}.`);
      if (!belongsToApp) throw new Error('App subscription price IDs are not configured or do not match.');

      const { error } = await admin
        .from('user_settings')
        .upsert({
          user_id: userId,
          tier: tierForSubscription(subscription),
          stripe_customer_id: customerId,
          stripe_subscription_id: subscription.status === 'canceled' ? null : subscription.id,
          updated_at: new Date().toISOString(),
        }, { onConflict: 'user_id' });
      if (error) throw error;
    }

    return NextResponse.json({ received: true });
  } catch (error) {
    console.error(`Could not process Stripe webhook ${event.id}:`, error);
    return NextResponse.json({ error: 'Could not process Stripe webhook.' }, { status: 500 });
  }
}
