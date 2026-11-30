'use strict';
// HTTP 接口 + 照片墙。不依赖任何框架。
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { load } = require('./config');
const { createSeen } = require('./seen');
const { digest } = require('./digest');

const PUBLIC = path.join(__dirname, '..', 'public');
const STATIC = { '/': ['index.html', 'text/html; charset=utf-8'], '/wall.js': ['wall.js', 'text/javascript; charset=utf-8'], '/wall.css': ['wall.css', 'text/css; charset=utf-8'] };

function send(res, status, body, headers = {}) {
  const json = typeof body !== 'string' && !Buffer.isBuffer(body);
  res.writeHead(status, { 'Content-Type': json ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(json ? JSON.stringify(body) : body);
}

function readBody(req, max) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', c => {
      size += c.length;
      if (size > max) { reject(Object.assign(Error('太大了'), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

const flag = v => /^(1|true|yes|on)$/i.test(String(v ?? ''));

function createServer(seen) {
  const { cfg } = seen;

  function authed(req, url) {
    if (!cfg.token) return true;
    const h = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    return safeEqual(h, cfg.token) || safeEqual(url.searchParams.get('t') || '', cfg.token);
  }

  async function photoInput(req, url) {
    const body = await readBody(req, Math.ceil(cfg.maxImageBytes * 1.4) + 4096);
    const ctype = String(req.headers['content-type'] || '');
    if (ctype.includes('application/json')) {
      let j; try { j = JSON.parse(body.toString('utf8')); } catch { throw Object.assign(Error('JSON 不对'), { status: 400 }); }
      if (j.path) return { path: String(j.path), text: j.text, source: j.source, remember: !!j.remember, wait: !!j.wait };
      return { buffer: Buffer.from(String(j.image || '').replace(/^data:[^,]*,/, ''), 'base64'), text: j.text, source: j.source, remember: !!j.remember, wait: !!j.wait };
    }
    return { buffer: body, text: url.searchParams.get('text') || '', source: url.searchParams.get('source') || '', remember: flag(url.searchParams.get('remember')), wait: flag(url.searchParams.get('wait')) };
  }

  async function route(req, res) {
    const url = new URL(req.url, 'http://x');
    const p = url.pathname, m = req.method;

    if (m === 'GET' && STATIC[p]) {
      const [file, type] = STATIC[p];
      return send(res, 200, fs.readFileSync(path.join(PUBLIC, file)), { 'Content-Type': type, 'Cache-Control': 'no-cache' });
    }
    if (p === '/api/health') return send(res, 200, { ok: true });
    if (!p.startsWith('/api/')) return send(res, 404, { error: '没有这个地方' });
    if (!authed(req, url)) return send(res, 401, { error: '口令不对' });

    let mm;
    if (p === '/api/settings') {
      if (m === 'GET') return send(res, 200, seen.settings());
      if (m === 'PUT' || m === 'POST') return send(res, 200, seen.updateSettings(JSON.parse((await readBody(req, 4096)).toString() || '{}')));
    }
    if (p === '/api/photos') {
      if (m === 'DELETE') {
        const source = url.searchParams.get('source');
        if (!source) return send(res, 400, { error: '要给 source' });
        return send(res, 200, { deleted: await seen.forgetBySource(source) });
      }
      if (m === 'GET') return send(res, 200, { photos: seen.list(Object.fromEntries(url.searchParams)) });
      if (m === 'POST') { const r = await seen.ingest(await photoInput(req, url)); return send(res, r.duplicate ? 200 : 201, r); }
    }
    if ((mm = p.match(/^\/api\/photos\/(\d+)$/))) {
      const id = Number(mm[1]);
      if (m === 'GET') { const d = seen.detail(id); return d ? send(res, 200, d) : send(res, 404, { error: '没有这张图' }); }
      if (m === 'DELETE') return send(res, (await seen.forget(id)) ? 200 : 404, { ok: true });
    }
    if ((mm = p.match(/^\/api\/photos\/(\d+)\/(image|remember|forget|retry)$/))) {
      const id = Number(mm[1]), what = mm[2], wait = flag(url.searchParams.get('wait'));
      if (what === 'image' && m === 'GET') {
        const f = seen.imageFile(id);
        if (!f || !fs.existsSync(f.path)) return send(res, 404, { error: '没有这张图' });
        return send(res, 200, fs.readFileSync(f.path), { 'Content-Type': f.mime, 'Cache-Control': 'private, max-age=86400' });
      }
      if (m === 'POST' && what === 'remember') return send(res, 200, await seen.markRemember(id, { wait }));
      if (m === 'POST' && what === 'forget') return send(res, (await seen.forget(id)) ? 200 : 404, { ok: true });
      if (m === 'POST' && what === 'retry') return send(res, 200, await seen.retry(id, { wait }));
    }
    if ((mm = p.match(/^\/api\/questions\/(\d+)\/wrong$/)) && m === 'POST') {
      const j = JSON.parse((await readBody(req, 1024)).toString() || '{}');
      return send(res, seen.markWrong(Number(mm[1]), j.wrong !== false) ? 200 : 404, { ok: true });
    }
    if (p === '/api/memories' && m === 'GET') return send(res, 200, { memories: seen.memories() });
    if (p === '/api/actions' && m === 'GET') return send(res, 200, { actions: seen.openActions() });
    if ((mm = p.match(/^\/api\/actions\/(\d+)$/)) && m === 'POST') {
      const j = JSON.parse((await readBody(req, 1024)).toString() || '{}');
      return send(res, seen.setAction(Number(mm[1]), j.status) ? 200 : 404, { ok: true });
    }
    if (p === '/api/digest' && m === 'POST') return send(res, 200, await digest(seen));
    if (p === '/api/faces') {
      if (m === 'GET') return send(res, 200, { mode: seen.faces.mode, refs: seen.faces.list() });
      if (m === 'POST') return send(res, 201, seen.faces.enroll(await readBody(req, cfg.maxImageBytes)));
    }
    if ((mm = p.match(/^\/api\/faces\/(\d+)$/)) && m === 'DELETE') return send(res, seen.faces.remove(Number(mm[1])) ? 200 : 404, { ok: true });
    return send(res, 404, { error: '没有这个接口' });
  }

  return http.createServer((req, res) => {
    route(req, res).catch(e => {
      if (!e.status) console.error('[seen]', req.method, req.url.split('?')[0], e);
      if (!res.headersSent) send(res, e.status || 500, { error: e.status ? e.message : '出错了' });
    });
  });
}

module.exports = { createServer };

if (require.main === module) {
  const cfg = load();
  const loopback = ['127.0.0.1', 'localhost', '::1'].includes(cfg.host);
  if (!cfg.token && !loopback) {
    console.error('[seen] 不在本机监听时必须设置 SEEN_TOKEN');
    process.exit(1);
  }
  const seen = createSeen({ cfg });
  createServer(seen).listen(cfg.port, cfg.host, () => {
    console.log(`[seen] http://${cfg.host}:${cfg.port}  看图：${seen.settings().providers.join(' → ')}  自动记：${seen.settings().auto ? '开' : '关'}`);
  });
}
