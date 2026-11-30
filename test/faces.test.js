'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createSeen } = require('../src/seen');
const { summarize } = require('../src/faces');
const { childEnv } = require('../src/providers/claude-cli');
const { png, tmpCfg, result, scripted, quiet } = require('./helpers');

function fakeFaceCmd(output) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'seen-face-'));
  const f = path.join(dir, 'face.sh');
  fs.writeFileSync(f, `#!/bin/sh\ncat > ${dir}/got.bin\necho '${JSON.stringify(output)}'\n`, { mode: 0o755 });
  return { cmd: f, got: path.join(dir, 'got.bin') };
}

test('认脸结果汇总：是她、不是、拿不准、脸太小', () => {
  const w = 1000;
  assert.deepEqual(summarize({ width: w, faces: [{ box: [700, 0, 900, 200], is_owner: 'yes', owner_sim: 0.6 }, { box: [0, 0, 200, 200], is_owner: 'no' }] }), { present: 'yes', where: '右边', count: 2 });
  assert.equal(summarize({ width: w, faces: [{ box: [0, 0, 200, 200], is_owner: 'no' }] }).present, 'no');
  assert.equal(summarize({ width: w, faces: [{ box: [0, 0, 20, 20], is_owner: 'too_small' }] }).present, 'unsure');
  assert.equal(summarize({ width: w, faces: [] }), null);
});

test('command 模式：先认脸，把她在哪告诉看图模型，结果记进目录', async () => {
  const { cmd, got } = fakeFaceCmd({ ok: true, width: 1000, faces: [{ box: [50, 0, 250, 200], is_owner: 'yes', owner_sim: 0.55 }, { box: [600, 0, 800, 200], is_owner: 'no', owner_sim: 0.05 }] });
  const p = scripted('m', [{ ok: true, json: result({ type: 'people', people_count: 2 }), text: '' }]);
  const s = createSeen({ cfg: tmpCfg({ SEEN_FACES: 'command', SEEN_FACE_CMD: cmd }), providers: [p], log: quiet });
  const r = await s.ingest({ buffer: png(77), remember: true, wait: true });
  assert.equal(r.photo.ownerPresent, 'yes');
  assert.match(p.calls[0].text, /图里有她，在左边/);
  assert.ok(fs.statSync(got).size > 0, '图片走了标准输入');
});

test('command 模式：认脸命令坏了也照常看图', async () => {
  const p = scripted('m', [{ ok: true, json: result(), text: '' }]);
  const s = createSeen({ cfg: tmpCfg({ SEEN_FACES: 'command', SEEN_FACE_CMD: 'exit 3' }), providers: [p], log: quiet });
  const r = await s.ingest({ buffer: png(78), remember: true, wait: true });
  assert.equal(r.photo.status, 'seen');
  assert.equal(r.photo.ownerPresent, 'unsure');
  assert.doesNotMatch(p.calls[0].text, /人脸识别/);
});

test('按来源删：聊天里删了消息，图一起删', async () => {
  const p = scripted('m', [{ ok: true, json: result({ memory: { save: true, kind: 'event', key: '', text: '她去看了演唱会' } }), text: '' }]);
  const s = createSeen({ cfg: tmpCfg(), providers: [p], log: quiet });
  await s.ingest({ buffer: png(79), source: 'chat:42', remember: true, wait: true });
  await s.ingest({ buffer: png(80), source: 'chat:43', wait: true });
  assert.equal(await s.forgetBySource('chat:42'), 1);
  assert.equal(s.list().length, 1);
  assert.equal(s.memories().length, 0);
});

test('订阅令牌只从私密文件交给子进程，并去掉按量计费的钥匙', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'seen-tok-'));
  const f = path.join(dir, 't.json');
  fs.writeFileSync(f, JSON.stringify({ token: 'tok-123' }));
  process.env.ANTHROPIC_API_KEY = 'should-go';
  const env = childEnv(f);
  delete process.env.ANTHROPIC_API_KEY;
  assert.equal(env.CLAUDE_CODE_OAUTH_TOKEN, 'tok-123');
  assert.equal(env.ANTHROPIC_API_KEY, undefined);
  assert.equal(childEnv('').CLAUDE_CODE_OAUTH_TOKEN, process.env.CLAUDE_CODE_OAUTH_TOKEN);
});
