-- Browser (Web Push) notifications. Also created on first use by
-- src/lib/server/web-push.ts (ensurePushTables); kept here for reference.
CREATE TABLE IF NOT EXISTS web_push_subscriptions (
  endpoint TEXT PRIMARY KEY,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  section TEXT NOT NULL CHECK (section IN ('A','B','C','F')),
  prefs JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_sent_at TIMESTAMPTZ
);
-- One row per tg_events id already pushed, so an event is never pushed twice.
CREATE TABLE IF NOT EXISTS web_push_events (
  event_id BIGINT PRIMARY KEY,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
