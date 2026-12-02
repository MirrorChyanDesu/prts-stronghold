-- PRTS Stronghold 玩家反馈与 Bug 工单表（支持截图与视频 R2 附件及超级管理员收件箱）
CREATE TABLE IF NOT EXISTS tickets (
  id TEXT PRIMARY KEY NOT NULL,
  author_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  author_nickname TEXT NOT NULL,
  author_email TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('bug', 'suggestion', 'data', 'other')),
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  client_meta_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(client_meta_json)),
  attachments_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(attachments_json)),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'resolved', 'closed')),
  admin_reply TEXT NOT NULL DEFAULT '',
  replied_by TEXT,
  replied_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS tickets_author_created ON tickets (author_id, created_at DESC);
CREATE INDEX IF NOT EXISTS tickets_status_updated ON tickets (status, updated_at DESC);
