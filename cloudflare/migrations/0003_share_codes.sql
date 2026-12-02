CREATE TABLE IF NOT EXISTS share_codes (
  code TEXT PRIMARY KEY NOT NULL,
  sha256 TEXT NOT NULL UNIQUE,
  season_id TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  payload_json TEXT NOT NULL CHECK (json_valid(payload_json)),
  created_at TEXT NOT NULL,
  last_accessed_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS share_codes_created ON share_codes (created_at DESC);
