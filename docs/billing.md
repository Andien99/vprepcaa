# vprepcaa Plus (the subscription paywall)

**It ships switched off.** While `BILLING` is `"off"` in `wrangler.jsonc`, everything is free, no paywall shows anywhere, and nobody can be charged.

> **Before switching it on:** the site serves VCAA questions, and VCAA's [copyright policy](https://www.vcaa.vic.edu.au/footer/copyright) says commercial use needs its permission. Get that in writing first.

## Who has Plus

1. Teachers and admins, always.
2. Students in a class that covers them. Every class does until an admin switches it off under Settings > vprepcaa Plus.
3. Students with a live subscription (`active`, `trialing`, or `past_due` while Stripe retries the card).

Students who aren't in any class can subscribe, but they still can't open exam content: that comes from being in a class, as before.

## What it unlocks

| Feature | Name in `PLUS_FEATURES` | Where the server checks |
| --- | --- | --- |
| Non-stop practice | `nonstop` | `GET /api/v1/practice/session?mode=nonstop` |
| Build your own exam | `custom_exam` | `POST /api/v1/exams` without a `paperId` |

Everything else is free. To make one of these free, take it out of `PLUS_FEATURES` in `worker/src/lib/billing.js` **and** unlock its card on the page (`needsPlus()` in `web/js/student.js` or `web/js/exams.js`). To make something else paid, add a name, call `requirePlus()` where the server hands it out, and describe it in `web/js/plus.js`.

## How it works

- `/plus/` shows the plans. Prices are read from Stripe, so they can't disagree with what's charged.
- Paying, changing the card and cancelling happen on Stripe's pages (Checkout and the customer portal). No card details touch the site.
- Stripe calls `POST /api/v1/billing/webhook`. The signature is checked, then the subscription is read again from Stripe and copied to `billing_subscriptions`, so late, repeated or out-of-order events can't leave the wrong answer.
- Refunds are made in the Stripe dashboard. A refund doesn't end Plus by itself: cancel the subscription too.
- Tables: migration `0016_billing.sql`.

## Switching it on

Try all of this in a Stripe sandbox first, then repeat it with live keys.

1. Apply migration 0016 to the production database.
2. In Stripe, make a product with a monthly and/or a yearly price in AUD. Put the `price_...` ids in `STRIPE_PRICE_MONTH` and `STRIPE_PRICE_YEAR`. Leave one empty to offer only the other.
3. In Stripe's customer portal settings, allow changing the payment method, seeing invoices, and cancelling **at the end of the billing period**. Leave switching plans off.
4. In Stripe's billing settings, choose what happens when every retry of a failed payment fails: cancel the subscription.
5. Add a webhook endpoint at `https://vprepcaa.com/api/v1/billing/webhook` for `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `customer.subscription.paused` and `customer.subscription.resumed`.
6. Set the Worker secrets `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` in the Cloudflare dashboard.
7. Set `BILLING` to `"on"` and deploy.
8. Under Settings > vprepcaa Plus, switch off the classes whose students should pay.

To stop charging new people, set `BILLING` back to `"off"`. Existing subscriptions keep charging until they're cancelled in Stripe.

## Previewing

On a branch preview or localhost: `/plus/?demo=student&plan=free`, `/student/?demo=student&plan=free`, `/exams/?demo=student&plan=free`. `plan=plus` shows it with Plus, `plan=off` with the paywall off. Prices there are made up.
