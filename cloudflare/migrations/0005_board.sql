-- PRTS Stronghold 05 公开共创留言板（畅所欲言 / 优化建议附议 / Bug 进度看板）
CREATE TABLE IF NOT EXISTS board_posts (
  id TEXT PRIMARY KEY NOT NULL,
  author_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  author_nickname TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('chat', 'suggest', 'bug')),
  title TEXT NOT NULL,
  content TEXT NOT NULL DEFAULT '',
  attachments_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(attachments_json)),
  client_meta_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(client_meta_json)),
  pinned INTEGER NOT NULL DEFAULT 0 CHECK (pinned IN (0, 1)),
  status TEXT NOT NULL DEFAULT '' CHECK (status IN ('', 'open', 'wip', 'done', 'closed')),
  admin_reply TEXT NOT NULL DEFAULT '',
  replied_by TEXT,
  replied_at TEXT,
  vote_count INTEGER NOT NULL DEFAULT 0,
  comment_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS board_posts_pin_votes ON board_posts (pinned DESC, vote_count DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS board_posts_pin_created ON board_posts (pinned DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS board_posts_cat_created ON board_posts (category, pinned DESC, created_at DESC);

CREATE TABLE IF NOT EXISTS board_votes (
  post_id TEXT NOT NULL REFERENCES board_posts (id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (post_id, user_id)
);

CREATE TABLE IF NOT EXISTS board_comments (
  id TEXT PRIMARY KEY NOT NULL,
  post_id TEXT NOT NULL REFERENCES board_posts (id) ON DELETE CASCADE,
  author_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  author_nickname TEXT NOT NULL,
  is_admin INTEGER NOT NULL DEFAULT 0 CHECK (is_admin IN (0, 1)),
  content TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS board_comments_post_created ON board_comments (post_id, created_at ASC);
