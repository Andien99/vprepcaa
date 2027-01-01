-- Migration 0016: the vprepcaa Plus subscription (worker/src/lib/billing.js)
--   billing_customers      the Stripe customer for a student
--   billing_subscriptions  a copy of each Stripe subscription, kept up to date by webhooks
--   billing_events         webhook events already handled, so a repeat does nothing
--   billing_paid_classes   classes whose students have to subscribe themselves. A class that
--                          isn't listed covers its students, so Plus is free for them.
-- No card details are ever stored here: Stripe holds them.

CREATE TABLE `billing_customers` (
    `user_id`             TEXT PRIMARY KEY NOT NULL REFERENCES `users` (`id`) ON DELETE CASCADE,
    `stripe_customer_id`  TEXT NOT NULL,
    `created_at`          INTEGER DEFAULT (unixepoch() * 1000) NOT NULL
);
CREATE UNIQUE INDEX `ux_billing_customers_stripe` ON `billing_customers` (`stripe_customer_id`);

CREATE TABLE `billing_subscriptions` (
    `id`                  TEXT PRIMARY KEY NOT NULL,      -- Stripe's sub_...
    `user_id`             TEXT NOT NULL REFERENCES `users` (`id`) ON DELETE CASCADE,
    `status`              TEXT NOT NULL,                  -- Stripe's status, as sent
    `interval`            TEXT CHECK (`interval` IS NULL OR `interval` IN ('day', 'week', 'month', 'year')),
    `amount`              INTEGER,                        -- cents
    `currency`            TEXT,
    `current_period_end`  INTEGER,
    `cancel_at`           INTEGER,                        -- set once the student has cancelled
    `created_at`          INTEGER DEFAULT (unixepoch() * 1000) NOT NULL,
    `updated_at`          INTEGER DEFAULT (unixepoch() * 1000) NOT NULL
);
CREATE INDEX `ix_billing_subscriptions_user` ON `billing_subscriptions` (`user_id`, `status`);

CREATE TABLE `billing_events` (
    `id`           TEXT PRIMARY KEY NOT NULL,             -- Stripe's evt_...
    `type`         TEXT NOT NULL,
    `received_at`  INTEGER DEFAULT (unixepoch() * 1000) NOT NULL
);

CREATE TABLE `billing_paid_classes` (
    `class_id`    TEXT PRIMARY KEY NOT NULL REFERENCES `classes` (`id`) ON DELETE CASCADE,
    `created_at`  INTEGER DEFAULT (unixepoch() * 1000) NOT NULL
);
