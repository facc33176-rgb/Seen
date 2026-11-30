'use strict';
// 两层存法：photos + catalog 是「图片目录」，每张都记一句，只供搜索和照片墙；
// memories 是「记忆」，卡严，只放值得记住的。questions 是题库，不进记忆。
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS photos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sha256 TEXT NOT NULL UNIQUE,
  file TEXT NOT NULL,
  mime TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  text TEXT NOT NULL DEFAULT '',          -- 她发图时配的话
  source TEXT NOT NULL DEFAULT '',        -- 从哪来的（聊天 id 等）
  remember INTEGER NOT NULL DEFAULT 0,    -- 她长按「记下这张图」
  status TEXT NOT NULL DEFAULT 'stored',  -- stored | queued | seen | unseen | failed
  provider TEXT NOT NULL DEFAULT '',
  error TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  seen_at TEXT
);
CREATE TABLE IF NOT EXISTS catalog (
  photo_id INTEGER PRIMARY KEY REFERENCES photos(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  type TEXT NOT NULL,
  caption TEXT NOT NULL,
  observation TEXT NOT NULL DEFAULT '',
  unsaid TEXT NOT NULL DEFAULT '[]',
  owner_present TEXT NOT NULL DEFAULT 'unsure',
  looks_old INTEGER NOT NULL DEFAULT 0,
  raw TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS catalog_day ON catalog(day);
CREATE TABLE IF NOT EXISTS memories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  photo_id INTEGER NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  key TEXT NOT NULL DEFAULT '',
  text TEXT NOT NULL,
  forced INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS actions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  photo_id INTEGER NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  text TEXT NOT NULL,
  why TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open',    -- open | done | dropped
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS questions (
  photo_id INTEGER PRIMARY KEY REFERENCES photos(id) ON DELETE CASCADE,
  subject TEXT NOT NULL DEFAULT '',
  points TEXT NOT NULL DEFAULT '[]',
  text TEXT NOT NULL DEFAULT '',
  wrong INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS usage (
  day TEXT NOT NULL,
  provider TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(day, provider)
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS face_refs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  file TEXT NOT NULL,
  mime TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS digests (
  day TEXT PRIMARY KEY,
  line TEXT NOT NULL,
  created_at TEXT NOT NULL
);
`;

function open(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;');
  db.exec(SCHEMA);
  // 0.2：图可以只记位置不复制（external=1 时 file 是绝对路径，删记录不删原图）
  try { db.exec('ALTER TABLE photos ADD COLUMN external INTEGER NOT NULL DEFAULT 0'); } catch {}
  return db;
}

module.exports = { open, SCHEMA };
