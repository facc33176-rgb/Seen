'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createSeen } = require('../src/seen');
const { png, tmpCfg, result, scripted, quiet } = require('./helpers');

const ok = json => ({ ok: true, json, text: '' });

function fakeTidemark() {
  const calls = [];
  const fetchImpl = async (url, opt) => {
    calls.push({ url, body: JSON.parse(opt.body), auth: opt.headers.Authorization });
    return { ok: true, status: 200, json: async () => ({ ok: true }) };
  };
  return { calls, fetchImpl };
}

test('Tidemark：长按记下的图存进去，编号固定、带 tag；这条别记时一起删', async () => {
  const t = fakeTidemark();
  const p = scripted('m', [ok(result({ observation: '她剪了齐刘海' }))]);
  const s = createSeen({ cfg: tmpCfg({ SEEN_TIDEMARK_URL: 'http://tm.local:8765/', SEEN_TIDEMARK_TOKEN: 'k' }), providers: [p], log: quiet, fetchImpl: t.fetchImpl });
  const r = await s.ingest({ buffer: png(9), remember: true, wait: true });
  const id = r.photo.id;
  assert.equal(t.calls.length, 1);
  assert.equal(t.calls[0].url, 'http://tm.local:8765/api/store');
  assert.equal(t.calls[0].body.memory_id, `seen-p${id}`);
  assert.equal(t.calls[0].body.tier, 'long');
  assert.match(t.calls[0].body.tag, /seen,photo,kind:/);
  assert.equal(t.calls[0].auth, 'Bearer k');
  assert.ok(t.calls[0].body.text.length > 0);

  await s.forget(id);
  assert.equal(t.calls.length, 2);
  assert.equal(t.calls[1].url, 'http://tm.local:8765/api/remove');
  assert.equal(t.calls[1].body.memory_id, `seen-p${id}`);
});

test('Tidemark：重看后不该记了，就把以前那条删掉', async () => {
  const t = fakeTidemark();
  const p = scripted('m', [ok(result({ type: 'food', caption: '一碗面' }))]);
  const s = createSeen({ cfg: tmpCfg({ SEEN_TIDEMARK_URL: 'http://tm.local:8765', SEEN_AUTO: '1' }), providers: [p], log: quiet, fetchImpl: t.fetchImpl });
  const r = await s.ingest({ buffer: png(10), wait: true });
  assert.equal(s.detail(r.photo.id).memory, null);
  assert.equal(t.calls.length, 1);
  assert.equal(t.calls[0].url, 'http://tm.local:8765/api/remove');
  assert.equal(t.calls[0].auth, undefined);
});

test('没设 Tidemark 就一次都不调', async () => {
  const t = fakeTidemark();
  const p = scripted('m', [ok(result())]);
  const s = createSeen({ cfg: tmpCfg(), providers: [p], log: quiet, fetchImpl: t.fetchImpl });
  const r = await s.ingest({ buffer: png(11), remember: true, wait: true });
  await s.forget(r.photo.id);
  assert.equal(t.calls.length, 0);
});

test('Tidemark 连不上不影响看图', async () => {
  const p = scripted('m', [ok(result())]);
  const s = createSeen({ cfg: tmpCfg({ SEEN_TIDEMARK_URL: 'http://tm.local:8765' }), providers: [p], log: quiet, fetchImpl: async () => { throw Error('ECONNREFUSED'); } });
  const r = await s.ingest({ buffer: png(12), remember: true, wait: true });
  assert.equal(s.detail(r.photo.id).photo.status, 'seen');
});
