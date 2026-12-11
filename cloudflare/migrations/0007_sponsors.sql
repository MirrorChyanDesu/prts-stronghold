CREATE TABLE IF NOT EXISTS sponsors (
  id TEXT PRIMARY KEY NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('afdian', 'early', 'manual')),
  external_key TEXT NOT NULL,
  display_name TEXT NOT NULL,
  amount REAL NOT NULL CHECK (amount > 0),
  badge TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  hidden INTEGER NOT NULL DEFAULT 0 CHECK (hidden IN (0, 1)),
  first_sponsored_at TEXT,
  last_sponsored_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (source, external_key)
);

CREATE INDEX IF NOT EXISTS idx_sponsors_public
  ON sponsors (hidden, amount DESC, sort_order ASC, created_at ASC);
