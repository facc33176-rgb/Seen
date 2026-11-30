'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createSeen } = require('../src/seen');
const { createServer } = require('../src/server');
const { png, tmpCfg, result, scripted, quiet } = require('./helpers');

test('HTTP：口令、上传、长按、照片墙、删除', async t => {
  const cfg = tmpCfg({ SEEN_TOKEN: 'secret-token' });
  const p = scripted('m', [{ ok: true, json: result({ caption: '她在图书馆' }), text: '' }]);
  const seen = createSeen({ cfg, providers: [p], log: quiet });
  const server = createServer(seen).listen(0);
  t.after(() => server.close());
  await new Promise(r => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const H = { Authorization: 'Bearer secret-token' };

  assert.equal((await fetch(base + '/api/photos')).status, 401);
  assert.equal((await fetch(base + '/')).status, 200);

  let r = await fetch(base + '/api/photos?remember=1&wait=1&text=' + encodeURIComponent('看我'), { method: 'POST', headers: { ...H, 'Content-Type': 'image/png' }, body: png(50) });
  assert.equal(r.status, 201);
  const { photo } = await r.json();

  r = await fetch(base + '/api/photos/' + photo.id, { headers: H });
  const d = await r.json();
  assert.equal(d.photo.caption, '她在图书馆');
  assert.equal(d.photo.text, '看我');
  assert.ok(d.memory);

  r = await fetch(`${base}/api/photos/${photo.id}/image?t=secret-token`);
  assert.equal(r.headers.get('content-type'), 'image/png');

  r = await fetch(base + '/api/photos', { method: 'POST', headers: { ...H, 'Content-Type': 'application/json' }, body: JSON.stringify({ image: png(51).toString('base64'), text: 'json 也行' }) });
  assert.equal(r.status, 201);

  r = await fetch(base + '/api/settings', { method: 'PUT', headers: H, body: JSON.stringify({ auto: true }) });
  assert.equal((await r.json()).auto, true);

  assert.equal((await (await fetch(base + '/api/photos', { headers: H })).json()).photos.length, 2);
  assert.equal((await fetch(base + '/api/photos/' + photo.id, { method: 'DELETE', headers: H })).status, 200);
  assert.equal((await fetch(base + '/api/photos/' + photo.id, { headers: H })).status, 404);
  assert.equal((await fetch(base + '/api/photos', { method: 'POST', headers: H, body: 'nope' })).status, 415);
});
