'use strict';
// 人脸：只认她一个人，不存任何别人的脸。
// off：不认。reference：拿她注册的几张参考照，交给看图模型对照（每张带人的图多花一点）。
// command：交给一条外部命令（例如另一台机器上的 InsightFace 小模型，脸不出自己的服务器），见 docs/人脸.md。
// local：旧名字，等同 command。
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { sniff, EXT, forModel } = require('./images');
const { FACE_SCHEMA } = require('./schema');
const prompt = require('./prompt');
const { spawn } = require('child_process');

function where(box, width) {
  if (!Array.isArray(box) || !width) return '';
  const c = (box[0] + box[2]) / 2 / width;
  return c < 0.34 ? '左边' : c > 0.66 ? '右边' : '中间';
}

// 命令的标准输入是图片，标准输出是 JSON：{ok, width, faces:[{box:[x1,y1,x2,y2], owner_sim, is_owner: yes|unsure|no|too_small}]}
function runCommand(cmd, buf, timeoutMs) {
  return new Promise(resolve => {
    let out = '', err = '', done = false;
    const child = spawn('sh', ['-c', cmd], { stdio: ['pipe', 'pipe', 'pipe'] });
    const finish = r => { if (done) return; done = true; clearTimeout(t); try { child.kill('SIGTERM'); } catch {} resolve(r); };
    const t = setTimeout(() => finish({ ok: false, error: '认脸超时' }), timeoutMs);
    child.on('error', e => finish({ ok: false, error: e.message }));
    child.stdout.on('data', c => { out += c; });
    child.stderr.on('data', c => { err = (err + c).slice(-1000); });
    child.on('close', code => {
      try { const j = JSON.parse(out.trim().split('\n').pop()); finish(j && j.ok !== false ? { ok: true, json: j } : { ok: false, error: j?.error || '认脸失败' }); }
      catch { finish({ ok: false, error: `认脸命令退出（${code}）${err.slice(-200)}` }); }
    });
    child.stdin.on('error', () => {});
    child.stdin.end(buf);
  });
}

function summarize(j) {
  const faces = Array.isArray(j.faces) ? j.faces : [];
  if (!faces.length) return null; // 没检测到脸：不给提示
  const yes = faces.filter(f => f.is_owner === 'yes').sort((a, b) => (b.owner_sim || 0) - (a.owner_sim || 0));
  const usable = faces.filter(f => f.is_owner !== 'too_small');
  if (yes.length) return { present: 'yes', where: where(yes[0].box, j.width), count: faces.length };
  if (!usable.length || usable.some(f => f.is_owner === 'unsure')) return { present: 'unsure', where: '', count: faces.length };
  return { present: 'no', where: '', count: faces.length };
}

function createFaces({ cfg, db, callModel, now }) {
  const mode = cfg.faces.mode === 'local' ? 'command' : cfg.faces.mode;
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
    if (mode === 'command') {
      if (!cfg.faces.command) return null;
      const r = await runCommand(cfg.faces.command, target.data, cfg.faces.timeoutMs);
      if (!r.ok) { console.error('[seen] 认脸', r.error); return null; }
      return summarize(r.json);
    }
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

module.exports = { createFaces, summarize, where };
