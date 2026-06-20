CREATE EXTENSION IF NOT EXISTS "pgcrypto";

DO $$ BEGIN
  CREATE TYPE contact_status AS ENUM (
    'pending', 'approved', 'sent', 'replied', 'rejected', 'bounced', 'completed'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE contact_priority AS ENUM ('normal', 'high-value');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE email_type AS ENUM ('initial', 'followup_1', 'followup_2');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE thread_status AS ENUM (
    'draft', 'pending_approval', 'approved', 'sent', 'rejected', 'cancelled'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE followup_status AS ENUM ('scheduled', 'sent', 'cancelled');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE reply_sentiment AS ENUM (
    'positive', 'neutral', 'negative', 'interview_request', 'unknown'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS companies (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  name            VARCHAR(255) NOT NULL,
  website         VARCHAR(500),
  description     TEXT,
  industry        VARCHAR(255),
  products        TEXT,
  recent_activity TEXT,
  hiring_signals  TEXT,
  researched_at   TIMESTAMPTZ,
  created_at      TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_companies_name ON companies(name);

CREATE TABLE IF NOT EXISTS contacts (
  id          UUID            PRIMARY KEY DEFAULT gen_random_uuid(),
  name        VARCHAR(255)    NOT NULL,
  email       VARCHAR(255)    NOT NULL UNIQUE,
  role        VARCHAR(255),
  company_id  UUID            REFERENCES companies(id) ON DELETE SET NULL,
  status      contact_status  DEFAULT 'pending',
  priority    contact_priority DEFAULT 'normal',
  created_at  TIMESTAMPTZ     DEFAULT NOW(),
  updated_at  TIMESTAMPTZ     DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_contacts_status     ON contacts(status);
CREATE INDEX IF NOT EXISTS idx_contacts_priority   ON contacts(priority);
CREATE INDEX IF NOT EXISTS idx_contacts_company_id ON contacts(company_id);
CREATE INDEX IF NOT EXISTS idx_contacts_email      ON contacts(email);

CREATE TABLE IF NOT EXISTS email_threads (
  id                  UUID            PRIMARY KEY DEFAULT gen_random_uuid(),
  contact_id          UUID            NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  subject             VARCHAR(500),
  body                TEXT,
  edited_body         TEXT,
  email_type          email_type      NOT NULL DEFAULT 'initial',
  status              thread_status   DEFAULT 'draft',
  gmail_message_id    VARCHAR(255),
  gmail_thread_id     VARCHAR(255),
  match_score         INT             DEFAULT 0,
  reason_for_outreach TEXT,
  sent_at             TIMESTAMPTZ,
  approved_at         TIMESTAMPTZ,
  created_at          TIMESTAMPTZ     DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_email_threads_contact_id     ON email_threads(contact_id);
CREATE INDEX IF NOT EXISTS idx_email_threads_status         ON email_threads(status);
CREATE INDEX IF NOT EXISTS idx_email_threads_gmail_thread   ON email_threads(gmail_thread_id);
CREATE INDEX IF NOT EXISTS idx_email_threads_type           ON email_threads(email_type);

CREATE TABLE IF NOT EXISTS follow_ups (
  id                UUID            PRIMARY KEY DEFAULT gen_random_uuid(),
  contact_id        UUID            NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  thread_id         UUID            REFERENCES email_threads(id) ON DELETE SET NULL,
  follow_up_number  INT             NOT NULL,
  scheduled_for     TIMESTAMPTZ     NOT NULL,
  sent_at           TIMESTAMPTZ,
  status            followup_status DEFAULT 'scheduled',
  created_at        TIMESTAMPTZ     DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_follow_ups_contact_id    ON follow_ups(contact_id);
CREATE INDEX IF NOT EXISTS idx_follow_ups_status        ON follow_ups(status);
CREATE INDEX IF NOT EXISTS idx_follow_ups_scheduled_for ON follow_ups(scheduled_for);

CREATE TABLE IF NOT EXISTS replies (
  id               UUID            PRIMARY KEY DEFAULT gen_random_uuid(),
  contact_id       UUID            NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  thread_id        UUID            REFERENCES email_threads(id) ON DELETE SET NULL,
  gmail_message_id VARCHAR(255)    UNIQUE,
  received_at      TIMESTAMPTZ     NOT NULL,
  snippet          TEXT,
  full_body        TEXT,
  sentiment        reply_sentiment DEFAULT 'unknown',
  created_at       TIMESTAMPTZ     DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_replies_contact_id ON replies(contact_id);
CREATE INDEX IF NOT EXISTS idx_replies_thread_id  ON replies(thread_id);

CREATE TABLE IF NOT EXISTS outreach_status (
  id                UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  contact_id        UUID        NOT NULL UNIQUE REFERENCES contacts(id) ON DELETE CASCADE,
  initial_sent_at   TIMESTAMPTZ,
  followup1_sent_at TIMESTAMPTZ,
  followup2_sent_at TIMESTAMPTZ,
  replied_at        TIMESTAMPTZ,
  is_complete       BOOLEAN     DEFAULT FALSE,
  stop_reason       VARCHAR(100),
  created_at        TIMESTAMPTZ DEFAULT NOW(),
  updated_at        TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_outreach_status_contact_id ON outreach_status(contact_id);

CREATE TABLE IF NOT EXISTS campaign_settings (
  id                       INT         PRIMARY KEY DEFAULT 1,
  auto_send_enabled       BOOLEAN     DEFAULT FALSE,
  daily_send_limit        INT         DEFAULT 30,
  emails_sent_today       INT         DEFAULT 0,
  last_reset_date         DATE        DEFAULT CURRENT_DATE,
  campaign_paused         BOOLEAN     DEFAULT FALSE,
  manual_review_high_value BOOLEAN     DEFAULT TRUE,
  created_at              TIMESTAMPTZ DEFAULT NOW(),
  updated_at              TIMESTAMPTZ DEFAULT NOW()
);

INSERT INTO campaign_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS activity_log (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  event_type  VARCHAR(100),
  contact_id  UUID        REFERENCES contacts(id) ON DELETE SET NULL,
  message     TEXT,
  metadata    JSONB,
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_activity_log_contact_id  ON activity_log(contact_id);
CREATE INDEX IF NOT EXISTS idx_activity_log_event_type  ON activity_log(event_type);
CREATE INDEX IF NOT EXISTS idx_activity_log_created_at  ON activity_log(created_at DESC);

CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ language 'plpgsql';

DROP TRIGGER IF EXISTS update_contacts_updated_at ON contacts;
CREATE TRIGGER update_contacts_updated_at
  BEFORE UPDATE ON contacts
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS update_campaign_settings_updated_at ON campaign_settings;
CREATE TRIGGER update_campaign_settings_updated_at
  BEFORE UPDATE ON campaign_settings
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS update_outreach_status_updated_at ON outreach_status;
CREATE TRIGGER update_outreach_status_updated_at
  BEFORE UPDATE ON outreach_status
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();