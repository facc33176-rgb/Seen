'use strict';
// 状态推断：看最近三天的目录和观察，写一句近况。适合并进每晚的日记定时任务。
const { DIGEST_SCHEMA } = require('./schema');
const prompt = require('./prompt');

async function digest(seen, { days = 3 } = {}) {
  const { db, cfg } = seen;
  const since = new Date(Date.now() - days * 86400e3).toISOString();
  const rows = db.prepare(`SELECT c.day, c.type, c.caption, c.observation, p.created_at FROM catalog c JOIN photos p ON p.id=c.photo_id
    WHERE p.created_at>=? AND p.status='seen' ORDER BY p.id`).all(since);
  if (!rows.length) return { line: '', empty: true };
  const text = rows.map(r => `${r.created_at.slice(0, 16).replace('T', ' ')}（UTC）[${r.type}] ${r.caption}${r.observation ? '；' + r.observation : ''}`).join('\n');
  const res = await seen.callModel({ system: prompt.digestSystem(cfg), text, images: [], schema: DIGEST_SCHEMA });
  if (!res.ok) return { line: '', error: res.errors.join(' | ') };
  const day = seen.today();
  db.prepare('INSERT INTO digests(day, line, created_at) VALUES (?,?,?) ON CONFLICT(day) DO UPDATE SET line=excluded.line, created_at=excluded.created_at')
    .run(day, res.json.line, new Date().toISOString());
  return { day, line: res.json.line, from: rows.length };
}

module.exports = { digest };

if (require.main === module) {
  const cfg = require('./config').load();
  const seen = require('./seen').createSeen({ cfg });
  digest(seen).then(r => { console.log(JSON.stringify(r, null, 2)); process.exit(r.error ? 1 : 0); });
}
