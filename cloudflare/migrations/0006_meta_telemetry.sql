CREATE TABLE IF NOT EXISTS meta_match_dedupe (
  dedupe_key TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  day_utc TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_meta_dedupe_day ON meta_match_dedupe(day_utc);

CREATE TABLE IF NOT EXISTS meta_daily_rollup (
  day_utc TEXT NOT NULL,
  catalog_version TEXT NOT NULL,
  play_type TEXT NOT NULL,
  difficulty_bucket TEXT NOT NULL,
  dim_type TEXT NOT NULL,
  dim_key TEXT NOT NULL,
  sample_count INTEGER NOT NULL DEFAULT 0,
  clear_count INTEGER NOT NULL DEFAULT 0,
  r14_clear_count INTEGER NOT NULL DEFAULT 0,
  r15_clear_count INTEGER NOT NULL DEFAULT 0,
  boss_damage_sum REAL NOT NULL DEFAULT 0,
  max_round_sum INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (day_utc, catalog_version, play_type, difficulty_bucket, dim_type, dim_key)
);
CREATE INDEX IF NOT EXISTS idx_meta_rollup_query ON meta_daily_rollup(catalog_version, play_type, difficulty_bucket, day_utc, dim_type);
