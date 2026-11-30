'use strict';
// 人脸：只认她一个人，不存任何别人的脸。
// off：不认。reference：拿她注册的几张参考照，交给看图模型对照（每张带人的图多花一点）。
// local：本地小模型（InsightFace 之类）认，脸不出服务器——还没做，先留接口，见 docs/人脸.md。
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { sniff, EXT, forModel } = require('./images');
const { FACE_SCHEMA } = require('./schema');
const prompt = require('./prompt');

function createFaces({ cfg, db, callModel, now }) {
  const mode = cfg.faces.mode;
  fs.mkdirSync(cfg.faceDir, { recursive: true });

  function list() {
    return db.prepare('SELECT id, created_at FROM face_refs ORDER BY id').all();
  }

  function enroll(buf) {
    const mime = sniff(buf);
    if (!mime) throw Object.assign(Error('认不出这是图片'), { status: 415 });
    const file = crypto.randomUUID() + EXT[mime];
    fs.writeFileSync(path.join(cfg.faceDir, file), buf, { mode: 0o600 });
    const r = db.prepare('INSERT INTO face_refs(file, mime, created_at) VALUES (?,?,?)').run(file, mime, now().toISOString());
    return { id: Number(r.lastInsertRowid) };
  }

  function remove(id) {
    const row = db.prepare('SELECT file FROM face_refs WHERE id=?').get(id);
    if (!row) return false;
    try { fs.unlinkSync(path.join(cfg.faceDir, row.file)); } catch {}
    db.prepare('DELETE FROM face_refs WHERE id=?').run(id);
    return true;
  }

  async function check(target) {
    if (mode === 'off') return null;
    if (mode === 'local') return { present: 'unsure', where: '', note: '本地人脸识别还没接上' };
    const refs = db.prepare('SELECT file, mime FROM face_refs ORDER BY id DESC LIMIT ?').all(cfg.faces.maxRefs);
    if (!refs.length) return { present: 'unsure', where: '', note: '还没注册参考照' };
    const images = [];
    for (const r of refs) {
      const m = await forModel(fs.readFileSync(path.join(cfg.faceDir, r.file)), r.mime);
      if (m.ok) images.push({ data: m.data, mime: m.mime, name: 'ref' });
    }
    images.push(target);
    const res = await callModel({ system: prompt.faceSystem(cfg), text: `前 ${images.length - 1} 张是参考照，最后一张要判断。`, images, schema: FACE_SCHEMA });
    return res.ok ? res.json : { present: 'unsure', where: '', note: '没认成' };
  }

  return { mode, list, enroll, remove, check };
}

module.exports = { createFaces };
