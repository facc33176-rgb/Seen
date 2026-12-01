'use strict';
// Seen 的核心：收图 → 看图（可插拔模型、结构定死）→ 按规则分两层存 → 交出行动。
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { open } = require('./db');
const { sniff, EXT, forModel } = require('./images');
const { RESULT_SCHEMA, validate, extractJson } = require('./schema');
const prompt = require('./prompt');
const rules = require('./rules');
const questions = require('./questions');
const { createFaces } = require('./faces');
const { createTidemark } = require('./tidemark');

function dayIn(tz, d) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

function createSeen({ cfg, db, providers, fetchImpl = fetch, now = () => new Date(), log = console } = {}) {
  db = db || open(cfg.dbFile);
  providers = providers || require('./providers').build(cfg);
  fs.mkdirSync(cfg.photoDir, { recursive: true });
  const today = () => dayIn(cfg.timezone, now());
  const iso = () => now().toISOString();

  // ---------- 设置 ----------
  function getSetting(key, d) {
    const r = db.prepare('SELECT value FROM settings WHERE key=?').get(key);
    return r ? JSON.parse(r.value) : d;
  }
  function setSetting(key, value) {
    db.prepare('INSERT INTO settings(key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, JSON.stringify(value));
  }
  const settings = () => ({ auto: !!getSetting('auto', cfg.autoDefault), faces: cfg.faces.mode, providers: providers.map(p => p.name) });
  function updateSettings(body) {
    if ('auto' in body) setSetting('auto', !!body.auto);
    return settings();
  }

  // ---------- 调模型：按顺序试、每天上限、结构不合格重试一次 ----------
  function used(p) {
    return db.prepare('SELECT count FROM usage WHERE day=? AND provider=?').get(today(), p.name)?.count || 0;
  }
  function count(p) {
    db.prepare('INSERT INTO usage(day, provider, count) VALUES (?,?,1) ON CONFLICT(day, provider) DO UPDATE SET count=count+1').run(today(), p.name);
  }
  async function callModel({ system, text, images, schema }) {
    const errors = [];
    for (const p of providers) {
      if (p.dailyLimit > 0 && used(p) >= p.dailyLimit) { errors.push(`${p.name}：今天的 ${p.dailyLimit} 张用完了`); continue; }
      let ask = text;
      for (let attempt = 0; attempt < 2; attempt++) {
        count(p);
        const res = await p.run({ system, text: ask, images, schema });
        if (!res.ok) {
          errors.push(`${p.name}：${res.error}`);
          if (res.retryable && attempt === 0) continue;
          break;
        }
        const json = res.json ?? extractJson(res.text);
        const bad = json ? validate(schema, json) : ['没有给出 JSON'];
        if (!bad.length) return { ok: true, json, provider: p.name };
        errors.push(`${p.name}：结构不合格（${bad.slice(0, 3).join('；')}）`);
        ask = text + '\n\n' + prompt.retry(bad);
      }
    }
    return { ok: false, errors };
  }

  const faces = createFaces({ cfg, db, callModel, now });
  const tidemark = createTidemark({ cfg, fetchImpl, log });

  // ---------- 交给陪伴那边（记忆库、提醒、买东西） ----------
  function notify(event, payload) {
    if (!cfg.webhook) return Promise.resolve();
    return fetchImpl(cfg.webhook, {
      method: 'POST',
      signal: AbortSignal.timeout(15000),
      headers: { 'Content-Type': 'application/json', ...(cfg.webhookToken ? { Authorization: 'Bearer ' + cfg.webhookToken } : {}) },
      body: JSON.stringify({ event, ...payload }),
    }).then(r => { if (!r.ok) log.error('[seen] webhook', event, r.status); })
      .catch(e => log.error('[seen] webhook', event, e.message));
  }

  // ---------- 收图 ----------
  const photoPath = row => (row.external ? row.file : path.join(cfg.photoDir, row.file));

  // 只认允许目录里的真实文件，防止拿路径读到别处
  function externalFile(p) {
    if (!cfg.externalRoots.length) throw Object.assign(Error('没有允许只记位置的目录'), { status: 400 });
    let real;
    try { real = fs.realpathSync(String(p)); } catch { throw Object.assign(Error('找不到这张图'), { status: 404 }); }
    const ok = cfg.externalRoots.some(root => { let r = root; try { r = fs.realpathSync(root); } catch {} return real.startsWith(r + path.sep); });
    if (!ok) throw Object.assign(Error('这个位置不允许'), { status: 403 });
    return real;
  }
  const photoRow = id => db.prepare('SELECT * FROM photos WHERE id=?').get(id);

  async function ingest({ buffer, path: extPath, text = '', source = '', remember = false, wait = false }) {
    let external = null;
    if (extPath) {
      external = externalFile(extPath);
      if (fs.statSync(external).size > cfg.maxImageBytes) throw Object.assign(Error('图太大了'), { status: 413 });
      buffer = fs.readFileSync(external);
    }
    if (!Buffer.isBuffer(buffer) || !buffer.length) throw Object.assign(Error('没有收到图片'), { status: 400 });
    if (buffer.length > cfg.maxImageBytes) throw Object.assign(Error('图太大了'), { status: 413 });
    const mime = sniff(buffer);
    if (!mime) throw Object.assign(Error('认不出这是图片'), { status: 415 });
    const sha = crypto.createHash('sha256').update(buffer).digest('hex');
    text = String(text || '').slice(0, 2000);

    let row = db.prepare('SELECT * FROM photos WHERE sha256=?').get(sha);
    if (row) {
      // 同一张图再发：她这次长按了，就补记进记忆
      if (remember && !row.remember) return markRemember(row.id, { wait });
      return { photo: view(row), duplicate: true };
    }
    let file = external;
    if (!external) {
      const day = today();
      file = path.join(day, sha.slice(0, 16) + EXT[mime]);
      fs.mkdirSync(path.join(cfg.photoDir, day), { recursive: true });
      fs.writeFileSync(path.join(cfg.photoDir, file), buffer, { mode: 0o600 });
    }
    const r = db.prepare('INSERT INTO photos(sha256, file, mime, bytes, text, source, remember, status, created_at, external) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .run(sha, file, mime, buffer.length, text, String(source).slice(0, 200), remember ? 1 : 0, 'stored', iso(), external ? 1 : 0);
    const id = Number(r.lastInsertRowid);
    if (remember || settings().auto) {
      const job = enqueue(id);
      if (wait) return (await job) || { photo: view(photoRow(id)) };
    }
    return { photo: view(photoRow(id)) };
  }

  let chain = Promise.resolve();
  function enqueue(id) {
    db.prepare("UPDATE photos SET status='queued' WHERE id=?").run(id);
    const job = chain.then(() => look(id)).catch(e => {
      log.error('[seen] look', id, e.message);
      db.prepare("UPDATE photos SET status='failed', error=? WHERE id=?").run(String(e.message).slice(0, 500), id);
    });
    chain = job;
    return job;
  }

  function recentContext(excludeId) {
    const since = new Date(now().getTime() - 3 * 86400e3).toISOString();
    const mem = db.prepare('SELECT text FROM memories WHERE created_at>=? AND photo_id<>? ORDER BY id DESC LIMIT 6').all(since, excludeId).map(r => r.text);
    const act = db.prepare("SELECT kind, text FROM actions WHERE created_at>=? AND photo_id<>? AND status<>'dropped' ORDER BY id DESC LIMIT 4").all(since, excludeId).map(r => `（已提过 ${r.kind}）${r.text}`);
    return [...mem, ...act];
  }

  // ---------- 看图 ----------
  async function look(id) {
    const row = photoRow(id);
    if (!row) return null; // 排队时被删了
    let raw;
    try { raw = fs.readFileSync(photoPath(row)); } catch { return saveUnseen(row, row.created_at ? dayIn(cfg.timezone, new Date(row.created_at)) : today(), '原图不见了'); }
    const img = await forModel(raw, row.mime);
    const day = row.created_at ? dayIn(cfg.timezone, new Date(row.created_at)) : today();
    if (!img.ok) return saveUnseen(row, day, img.error);

    // 本地认脸又快又不花钱：先认，把「她在不在、在哪」告诉看图模型
    const target = { data: img.data, mime: img.mime, name: 'target' };
    const pre = faces.mode === 'command' ? await faces.check(target) : null;

    const res = await callModel({
      system: prompt.system(cfg),
      text: prompt.user({ date: day, text: row.text, remember: !!row.remember, recent: recentContext(id), hemisphere: cfg.hemisphere, face: pre, ownerName: cfg.ownerName }),
      images: [{ data: img.data, mime: img.mime, name: path.basename(row.file) }],
      schema: RESULT_SCHEMA,
    });
    if (!photoRow(id)) return null; // 看的时候被删了
    if (!res.ok) return saveUnseen(row, day, res.errors.join(' | '));

    const out = rules.route(res.json, { text: row.text, remember: !!row.remember });
    const recentActions = db.prepare("SELECT kind, created_at FROM actions WHERE photo_id<>? AND status<>'dropped' ORDER BY id DESC LIMIT 50").all(id);
    out.actions = rules.throttle(out.actions, recentActions, now().getTime());

    let owner = pre ? pre.present : 'unsure';
    if (faces.mode === 'reference' && out.peopleCount > 0 && ['selfie', 'people'].includes(out.type)) {
      const f = await faces.check(target);
      if (f) owner = f.present;
    }

    let saved;
    db.exec('BEGIN');
    try {
      db.prepare(`INSERT INTO catalog(photo_id, day, type, caption, observation, unsaid, owner_present, looks_old, raw) VALUES (?,?,?,?,?,?,?,?,?)
        ON CONFLICT(photo_id) DO UPDATE SET day=excluded.day, type=excluded.type, caption=excluded.caption, observation=excluded.observation,
        unsaid=excluded.unsaid, owner_present=excluded.owner_present, looks_old=excluded.looks_old, raw=excluded.raw`)
        .run(id, day, out.type, out.caption, out.observation, JSON.stringify(out.unsaid), owner, out.looksOld ? 1 : 0, JSON.stringify(res.json));
      db.prepare('DELETE FROM memories WHERE photo_id=?').run(id);
      db.prepare('DELETE FROM actions WHERE photo_id=?').run(id);
      db.prepare('DELETE FROM questions WHERE photo_id=?').run(id);
      let memory = null;
      if (out.memory) {
        const m = out.memory;
        const r = db.prepare('INSERT INTO memories(photo_id, kind, key, text, forced, created_at) VALUES (?,?,?,?,?,?)').run(id, m.kind, m.key, m.text, m.forced ? 1 : 0, iso());
        memory = { id: Number(r.lastInsertRowid), ...m };
      }
      const actions = out.actions.map(a => {
        const r = db.prepare('INSERT INTO actions(photo_id, kind, text, why, created_at) VALUES (?,?,?,?,?)').run(id, a.kind, a.text, a.why, iso());
        return { id: Number(r.lastInsertRowid), ...a };
      });
      if (out.question) {
        db.prepare('INSERT INTO questions(photo_id, subject, points, text, wrong, created_at) VALUES (?,?,?,?,?,?)')
          .run(id, out.question.subject, JSON.stringify(out.question.points), out.question.text, out.question.wrong ? 1 : 0, iso());
      }
      db.prepare("UPDATE photos SET status='seen', provider=?, error='', seen_at=? WHERE id=?").run(res.provider, iso(), id);
      db.exec('COMMIT');
      saved = { memory, actions };
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }

    const similar = out.question ? questions.similar(db, out.question, { exclude: id }) : [];
    const result = { photo: view(photoRow(id)), memory: saved.memory, actions: saved.actions, question: out.question, similar };
    await Promise.all([notify('seen', result), tidemark.seen(result)]);
    return result;
  }

  function saveUnseen(row, day, error) {
    db.prepare(`INSERT INTO catalog(photo_id, day, type, caption) VALUES (?,?,?,?)
      ON CONFLICT(photo_id) DO UPDATE SET caption=excluded.caption`).run(row.id, day, 'other', '有张图（没看成）');
    db.prepare("UPDATE photos SET status='unseen', error=? WHERE id=?").run(String(error).slice(0, 500), row.id);
    log.error('[seen] 没看成', row.id, error);
    return { photo: view(photoRow(row.id)), error };
  }

  // ---------- 她的两个按钮 ----------
  async function markRemember(id, { wait = false } = {}) {
    const row = photoRow(id);
    if (!row) throw Object.assign(Error('没有这张图'), { status: 404 });
    db.prepare('UPDATE photos SET remember=1 WHERE id=?').run(id);
    const job = enqueue(id); // 重新看一遍，这次一定进记忆
    if (wait) return (await job) || { photo: view(photoRow(id)) };
    return { photo: view(photoRow(id)) };
  }

  // 「这条别记」：她定的删除规矩是哪儿都不留——文件、目录、记忆、题库、行动一起删
  async function forget(id) {
    const row = photoRow(id);
    if (!row) return false;
    const memoryIds = db.prepare('SELECT id FROM memories WHERE photo_id=?').all(id).map(r => r.id);
    if (!row.external) { try { fs.unlinkSync(photoPath(row)); } catch {} } // 只记位置的图是别人的，不动
    db.prepare('DELETE FROM photos WHERE id=?').run(id);
    await Promise.all([notify('forget', { photoId: id, source: row.source, memoryIds }), tidemark.forget({ photoId: id })]);
    return true;
  }

  // 聊天里删了那条消息：按来源把对应的图一起删（她的删除规矩：哪儿都不留）
  async function forgetBySource(source) {
    const ids = db.prepare('SELECT id FROM photos WHERE source=?').all(String(source)).map(r => r.id);
    for (const id of ids) await forget(id);
    return ids.length;
  }

  async function retry(id, { wait = false } = {}) {
    if (!photoRow(id)) throw Object.assign(Error('没有这张图'), { status: 404 });
    const job = enqueue(id);
    if (wait) return job;
    return { photo: view(photoRow(id)) };
  }

  // ---------- 读 ----------
  function view(row) {
    if (!row) return null;
    const c = db.prepare('SELECT * FROM catalog WHERE photo_id=?').get(row.id);
    return {
      id: row.id, mime: row.mime, bytes: row.bytes, text: row.text, source: row.source,
      remember: !!row.remember, status: row.status, provider: row.provider, error: row.error || undefined,
      createdAt: row.created_at, seenAt: row.seen_at,
      day: c?.day || null, type: c?.type || null, caption: c?.caption || null, observation: c?.observation || '',
      unsaid: c ? JSON.parse(c.unsaid) : [], ownerPresent: c?.owner_present || 'unsure', looksOld: !!c?.looks_old,
    };
  }

  function detail(id) {
    const row = photoRow(id);
    if (!row) return null;
    const q = db.prepare('SELECT * FROM questions WHERE photo_id=?').get(id);
    const question = q ? { subject: q.subject, points: JSON.parse(q.points), text: q.text, wrong: !!q.wrong } : null;
    return {
      photo: view(row),
      memory: db.prepare('SELECT id, kind, key, text, forced, created_at FROM memories WHERE photo_id=?').get(id) || null,
      actions: db.prepare('SELECT id, kind, text, why, status, created_at FROM actions WHERE photo_id=?').all(id),
      question,
      similar: question ? questions.similar(db, question, { exclude: id }) : [],
    };
  }

  function list({ type, q, before, limit = 60 } = {}) {
    const where = [], args = [];
    if (type) { where.push('c.type=?'); args.push(type); }
    if (before) { where.push('p.id<?'); args.push(Number(before)); }
    if (q) {
      where.push('(c.caption LIKE ? OR c.observation LIKE ? OR p.text LIKE ? OR EXISTS (SELECT 1 FROM memories m WHERE m.photo_id=p.id AND m.text LIKE ?))');
      const like = '%' + String(q).replace(/[%_]/g, '') + '%';
      args.push(like, like, like, like);
    }
    const sql = `SELECT p.* FROM photos p LEFT JOIN catalog c ON c.photo_id=p.id ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY p.id DESC LIMIT ?`;
    return db.prepare(sql).all(...args, Math.min(Number(limit) || 60, 200)).map(view);
  }

  const memories = ({ limit = 100 } = {}) => db.prepare('SELECT m.*, c.day FROM memories m LEFT JOIN catalog c ON c.photo_id=m.photo_id ORDER BY m.id DESC LIMIT ?').all(limit);
  const openActions = () => db.prepare("SELECT * FROM actions WHERE status='open' ORDER BY id DESC LIMIT 50").all();
  function setAction(id, status) {
    if (!['open', 'done', 'dropped'].includes(status)) throw Object.assign(Error('状态不对'), { status: 400 });
    return db.prepare('UPDATE actions SET status=? WHERE id=?').run(status, id).changes > 0;
  }
  function markWrong(id, wrong) {
    return db.prepare('UPDATE questions SET wrong=? WHERE photo_id=?').run(wrong ? 1 : 0, id).changes > 0;
  }
  function imageFile(id) {
    const row = photoRow(id);
    return row ? { path: photoPath(row), mime: row.mime } : null;
  }
  const idle = () => chain;

  return {
    db, cfg, settings, updateSettings, ingest, look, enqueue, markRemember, forget, forgetBySource, retry,
    list, detail, view, memories, openActions, setAction, markWrong, imageFile, faces, callModel, today, idle,
  };
}

module.exports = { createSeen, dayIn };
