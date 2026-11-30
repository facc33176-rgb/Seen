'use strict';
// 题库：「这题和之前哪道像」用本地文字比对，不调模型，不花钱。
// 知识点重合最重要，其次是题目文字的二字片段重合。

function grams(text) {
  const s = String(text || '').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, ' ');
  const out = new Set();
  for (const word of s.split(' ')) {
    if (!word) continue;
    if (/^[a-z0-9.]+$/.test(word)) { if (word.length > 1) out.add(word); continue; }
    const chars = [...word];
    if (chars.length === 1) out.add(chars[0]);
    for (let i = 0; i < chars.length - 1; i++) out.add(chars[i] + chars[i + 1]);
  }
  return out;
}

function jaccard(a, b) {
  if (!a.size || !b.size) return 0;
  let n = 0;
  for (const x of a) if (b.has(x)) n++;
  return n / (a.size + b.size - n);
}

function score(q, other) {
  const pa = new Set(q.points.map(p => p.toLowerCase()));
  const pb = new Set(other.points.map(p => p.toLowerCase()));
  let shared = 0;
  for (const p of pa) if (pb.has(p)) shared++;
  const pointScore = pa.size && pb.size ? shared / Math.min(pa.size, pb.size) : 0;
  const textScore = jaccard(grams(q.text), grams(other.text));
  const sameSubject = q.subject && q.subject === other.subject ? 0.1 : 0;
  return pointScore * 0.6 + textScore * 0.3 + sameSubject;
}

function similar(db, q, { exclude, limit = 3, min = 0.25 } = {}) {
  const rows = db.prepare('SELECT q.photo_id, q.subject, q.points, q.text, q.wrong, q.created_at, c.caption FROM questions q JOIN catalog c ON c.photo_id=q.photo_id').all();
  return rows
    .filter(r => r.photo_id !== exclude)
    .map(r => ({ ...r, points: JSON.parse(r.points), score: score(q, { subject: r.subject, points: JSON.parse(r.points), text: r.text }) }))
    .filter(r => r.score >= min)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(r => ({ photoId: r.photo_id, subject: r.subject, points: r.points, caption: r.caption, wrong: !!r.wrong, score: Math.round(r.score * 100) / 100 }));
}

module.exports = { grams, jaccard, score, similar };
