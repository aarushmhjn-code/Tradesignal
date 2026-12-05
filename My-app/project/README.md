# Brobrobro

[![Open in Bolt](https://bolt.new/static/open-in-bolt.svg)](https://bolt.new/~/sb1-afcjmjjc)

## Stripe billing setup

The Pro and Expert plans use monthly Stripe subscriptions. Copy `.env.example` to
`.env.local` and set the Supabase URL, publishable key, the Supabase service-role key,
the public site URL, and the Stripe secret key. Add Stripe monthly recurring prices
for Pro ($7.99 USD) and Expert ($9.99 USD), then set their Price IDs as
`STRIPE_PRICE_PRO_MONTHLY` and `STRIPE_PRICE_EXPERT_MONTHLY`.

Register `https://<your-site>/api/stripe/webhook` as a Stripe webhook endpoint and
subscribe it to `checkout.session.completed`, `customer.subscription.created`,
`customer.subscription.updated`, and `customer.subscription.deleted`. Set the
endpoint signing secret as `STRIPE_WEBHOOK_SECRET`. For local testing, use the
Stripe CLI to forward those events to `localhost:3000/api/stripe/webhook`.
Enable the Stripe customer billing portal and allow customers to manage/cancel
their subscriptions there.

Apply the migration in `supabase/migrations` before enabling billing. The app grants
paid access only after a verified Stripe webhook updates the user's plan. Never put
the Stripe secret, webhook secret, or Supabase service-role key in a `NEXT_PUBLIC_`
variable or commit them to source control.

Set `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` for the web app and
`PUBLISHABLE_KEY` for Edge Functions to the project's Supabase publishable
key. Configure the Edge Function value as a Supabase secret when deploying functions.

## Learning and simulation features

The first signed-in visit to the dashboard offers an optional risk-and-goals quiz. Its educational profile seeds example
assets into the signed-in user's watchlist; the completion status is stored in that browser.

Paper trading is available from the navigation under **Paper Trading** or at `/sandbox`. Each signed-in user has a
browser-local virtual account that starts with $10,000 USD. Mock orders are available on USD-quoted asset details; no real
orders are placed. Paper balances and trade history are not synced between browsers.

The estimator's confidence context gauge summarizes recent 30-day price volatility. It is a historical heuristic, not a
calibrated probability that an estimate will be correct. Estimator paths and simulator results are educational only and
are not personalized financial advice.
