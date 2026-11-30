'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { createSeen } = require('../src/seen');
const { png, tmpCfg, result, scripted, quiet } = require('./helpers');

const ok = json => ({ ok: true, json, text: '' });

function make(providers, extra = {}, opts = {}) {
  const cfg = tmpCfg(extra);
  return createSeen({ cfg, providers, log: quiet, ...opts });
}

test('自动记关着：图只存下，不看', async () => {
  const p = scripted('m', [ok(result())]);
  const s = make([p]);
  const r = await s.ingest({ buffer: png(1), wait: true });
  assert.equal(r.photo.status, 'stored');
  assert.equal(p.calls.length, 0);
  assert.equal(s.memories().length, 0);
});

test('自动记关着时长按：看图并且一定进记忆', async () => {
  const p = scripted('m', [ok(result({ observation: '她新染了红棕色头发' }))]);
  const s = make([p]);
  const r = await s.ingest({ buffer: png(2), text: '新头发', remember: true, wait: true });
  const d = s.detail(r.photo.id);
  assert.equal(d.photo.status, 'seen');
  assert.equal(d.memory.forced, 1);
  assert.match(d.memory.text, /红棕/);
  assert.match(p.calls[0].text, /一定要进记忆/);
  assert.equal(p.calls[0].images.length, 1);
});

test('自动记开着：每张都看，按规则分层', async () => {
  const p = scripted('m', [
    ok(result({ type: 'food', caption: '一碗面' })),
    ok(result({ type: 'selfie', memory: { save: true, kind: 'state', key: '外貌', text: '她剪了齐刘海' } })),
  ]);
  const s = make([p], { SEEN_AUTO: '1' });
  const a = await s.ingest({ buffer: png(3), wait: true });
  const b = await s.ingest({ buffer: png(4), wait: true });
  assert.equal(s.detail(a.photo.id).memory, null);
  assert.equal(s.detail(a.photo.id).photo.caption, '一碗面');
  assert.equal(s.detail(b.photo.id).memory.key, '外貌');
  assert.equal(s.list().length, 2);
  assert.equal(s.list({ type: 'food' }).length, 1);
  assert.equal(s.list({ q: '齐刘海' }).length, 1);
});

test('同一张图再发不重复存；这次长按就补记', async () => {
  const p = scripted('m', [ok(result({ memory: { save: true, kind: 'event', key: '', text: '她在图书馆自习' } }))]);
  const s = make([p]);
  const a = await s.ingest({ buffer: png(5), wait: true });
  const b = await s.ingest({ buffer: png(5), wait: true });
  assert.equal(b.duplicate, true);
  assert.equal(a.photo.id, b.photo.id);
  const c = await s.ingest({ buffer: png(5), remember: true, wait: true });
  assert.equal(c.memory.forced, true);
});

test('这条别记：文件、目录、记忆、行动一起删，并通知陪伴那边', async () => {
  const hooks = [];
  const fetchImpl = async (url, opt) => { hooks.push(JSON.parse(opt.body)); return { ok: true }; };
  const p = scripted('m', [ok(result({ memory: { save: true, kind: 'event', key: '', text: '她和朋友去爬山' }, actions: [{ kind: 'weather', text: '查明天山上天气', why: '穿得薄' }] }))]);
  const s = make([p], { SEEN_WEBHOOK: 'http://hook.test/x' }, { fetchImpl });
  const r = await s.ingest({ buffer: png(6), remember: true, wait: true });
  const file = s.imageFile(r.photo.id).path;
  assert.ok(fs.existsSync(file));
  assert.equal(hooks[0].event, 'seen');
  assert.equal(hooks[0].actions[0].kind, 'weather');
  assert.equal(await s.forget(r.photo.id), true);
  assert.ok(!fs.existsSync(file));
  assert.equal(s.detail(r.photo.id), null);
  for (const t of ['catalog', 'memories', 'actions', 'questions']) assert.equal(s.db.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n, 0, t);
  assert.equal(hooks[1].event, 'forget');
  assert.equal(hooks[1].memoryIds.length, 1);
});

test('结构不合格先让同一个模型重来一次', async () => {
  const p = scripted('m', [{ ok: true, json: null, text: '我觉得这是一张自拍' }, ok(result())]);
  const s = make([p]);
  const r = await s.ingest({ buffer: png(7), remember: true, wait: true });
  assert.equal(r.photo.status, 'seen');
  assert.equal(p.calls.length, 2);
  assert.match(p.calls[1].text, /不合格/);
});

test('订阅不通就走备用；备用有每天上限，超了只记「有张图」', async () => {
  const sub = scripted('sub', [{ ok: false, error: '401 token expired', auth: true, retryable: false }]);
  const backup = scripted('backup', [ok(result())], { dailyLimit: 1 });
  const s = make([sub, backup]);
  const a = await s.ingest({ buffer: png(8), remember: true, wait: true });
  assert.equal(a.photo.provider, 'backup');
  const b = await s.ingest({ buffer: png(9), remember: true, wait: true });
  assert.equal(b.photo.status, 'unseen');
  assert.equal(b.photo.caption, '有张图（没看成）');
  assert.match(b.photo.error, /用完了/);
  assert.equal(s.memories().length, 1);
  // 之后可以再试
  backup.dailyLimit = 0;
  const c = await s.retry(b.photo.id, { wait: true });
  assert.equal(c.photo.status, 'seen');
});

test('题库：抄成文字，下次能找到像的题', async () => {
  const q1 = result({ type: 'question', caption: '经济 供需 限价', question: { subject: '经济', points: ['供需曲线', '价格上限'], text: '政府设定价格上限后，求市场短缺量', her_wrong: false } });
  const q2 = result({ type: 'question', caption: '经济 供需 限价 2', question: { subject: '经济', points: ['价格上限', '短缺'], text: '设定最高限价，求短缺数量', her_wrong: false } });
  const q3 = result({ type: 'question', caption: '数学 导数', question: { subject: '数学', points: ['导数'], text: '求 f(x)=x^2 的导数', her_wrong: false } });
  const p = scripted('m', [ok(q1), ok(q3), ok(q2)]);
  const s = make([p], { SEEN_AUTO: '1' });
  const a = await s.ingest({ buffer: png(10), wait: true });
  await s.ingest({ buffer: png(11), wait: true });
  const c = await s.ingest({ buffer: png(12), wait: true });
  assert.equal(c.memory, null);
  assert.equal(c.similar.length, 1);
  assert.equal(c.similar[0].photoId, a.photo.id);
  assert.equal(s.markWrong(a.photo.id, true), true);
  assert.equal(s.detail(c.photo.id).similar[0].wrong, true);
});

test('最近提过的事会交给模型，避免重复', async () => {
  const p = scripted('m', [
    ok(result({ memory: { save: true, kind: 'event', key: '', text: '她去了海边' } })),
    ok(result()),
  ]);
  const s = make([p], { SEEN_AUTO: '1' });
  await s.ingest({ buffer: png(13), wait: true });
  await s.ingest({ buffer: png(14), wait: true });
  assert.match(p.calls[1].text, /她去了海边/);
});

test('不是图片就拒收', async () => {
  const s = make([scripted('m', [ok(result())])]);
  await assert.rejects(s.ingest({ buffer: Buffer.from('hello world, not an image') }), /认不出/);
});

test('设置：自动记开关能存', () => {
  const s = make([scripted('m', [ok(result())])]);
  assert.equal(s.settings().auto, false);
  assert.equal(s.updateSettings({ auto: true }).auto, true);
  assert.equal(s.settings().auto, true);
});

test('人脸 reference 模式：带人的图拿参考照对照', async () => {
  const p = scripted('m', [ok(result({ type: 'people', people_count: 3 })), ok({ present: 'yes', where: '左边第二个' })]);
  const s = make([p], { SEEN_FACES: 'reference', SEEN_AUTO: '1' });
  s.faces.enroll(png(200));
  const r = await s.ingest({ buffer: png(15), wait: true });
  assert.equal(r.photo.ownerPresent, 'yes');
  assert.equal(p.calls[1].images.length, 2);
  assert.match(p.calls[1].system, /参考照/);
});

test('只记位置不复制：读允许目录里的原图，删记录不删原图，目录外的拒收', async () => {
  const os = require('os');
  const uploads = fs.mkdtempSync(path.join(os.tmpdir(), 'seen-uploads-'));
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'seen-outside-'));
  const pic = path.join(uploads, 'a.png');
  fs.writeFileSync(pic, png(90));
  fs.writeFileSync(path.join(outside, 'b.png'), png(91));
  const p = scripted('m', [ok(result({ memory: { save: true, kind: 'event', key: '', text: '她在海边散步' } }))]);
  const s = make([p], { SEEN_EXTERNAL_ROOT: uploads });
  const r = await s.ingest({ path: pic, source: 'chat:1:a.png', remember: true, wait: true });
  assert.equal(r.photo.status, 'seen');
  assert.equal(s.imageFile(r.photo.id).path, fs.realpathSync(pic));
  assert.equal(fs.readdirSync(s.cfg.photoDir).length, 0, '没有复制');
  await assert.rejects(s.ingest({ path: path.join(outside, 'b.png') }), /不允许/);
  await assert.rejects(s.ingest({ path: path.join(uploads, '..', path.basename(outside), 'b.png') }), /不允许/);
  assert.equal(await s.forgetBySource('chat:1:a.png'), 1);
  assert.ok(fs.existsSync(pic), '原图还在');
  assert.equal(s.memories().length, 0);
});

test('只记位置的原图被删了：标成没看成，不崩', async () => {
  const os = require('os');
  const uploads = fs.mkdtempSync(path.join(os.tmpdir(), 'seen-uploads-'));
  const pic = path.join(uploads, 'c.png');
  fs.writeFileSync(pic, png(92));
  const p = scripted('m', [ok(result())]);
  const s = make([p], { SEEN_EXTERNAL_ROOT: uploads });
  const r = await s.ingest({ path: pic });
  fs.unlinkSync(pic);
  const again = await s.retry(r.photo.id, { wait: true });
  assert.equal(again.photo.status, 'unseen');
  assert.match(again.photo.error, /原图不见了/);
});
