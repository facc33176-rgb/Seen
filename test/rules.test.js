'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { route, throttle, redact } = require('../src/rules');
const { RESULT_SCHEMA, validate, extractJson } = require('../src/schema');
const { result } = require('./helpers');

test('题目永远不进记忆，进题库', () => {
  const r = route(result({ type: 'question', memory: { save: true, kind: 'event', key: '', text: '她在做题' }, question: { subject: '经济', points: ['供需'], text: '求短缺量', her_wrong: true } }));
  assert.equal(r.memory, null);
  assert.deepEqual(r.question, { subject: '经济', points: ['供需'], text: '求短缺量', wrong: true });
  assert.deepEqual(r.unsaid, []);
});

test('就算她长按，题目也会进记忆（她说了算）', () => {
  const r = route(result({ type: 'question', caption: '经济题' }), { remember: true });
  assert.ok(r.memory);
  assert.equal(r.memory.forced, true);
});

test('梗图没配话不记；配了话、模型说记才记', () => {
  const m = result({ type: 'meme', memory: { save: true, kind: 'state', key: '近况', text: '她说作业写瘫了' } });
  assert.equal(route(m, { text: '' }).memory, null);
  assert.equal(route(m, { text: '这就是我' }).memory.text, '她说作业写瘫了');
});

test('吃的只进目录', () => {
  const r = route(result({ type: 'food', memory: { save: true, kind: 'event', key: '', text: '她晚上十一点吃泡面' } }));
  assert.equal(r.memory, null);
});

test('单据里的长串数字抹掉', () => {
  const r = route(result({ type: 'document', caption: '体检单 编号 12345678', memory: { save: true, kind: 'event', key: '', text: '她发了一张体检单，卡号 6222 0201 1234' } }));
  assert.ok(!/\d{4}/.test(r.caption + r.memory.text), r.caption + r.memory.text);
  assert.equal(redact('电话 13800138000'), '电话 ●●●');
});

test('像旧照片时记忆里注明，且 ask 只在这时保留', () => {
  const ask = [{ kind: 'ask', text: '问是不是旧照片', why: '穿着短袖' }];
  assert.equal(route(result({ actions: ask })).actions.length, 0);
  const r = route(result({ actions: ask, time: { looks_old: true, why: '冬天穿短袖' }, memory: { save: true, kind: 'state', key: '外貌', text: '她剪了短发' } }));
  assert.equal(r.actions.length, 1);
  assert.match(r.memory.text, /不一定是最近拍的/);
});

test('梗图和题目不替她做事；同类行动只留一条', () => {
  assert.equal(route(result({ type: 'meme', actions: [{ kind: 'care', text: '关心', why: 'x' }] })).actions.length, 0);
  const r = route(result({ actions: [{ kind: 'buy', text: '买眼药水', why: '快空了' }, { kind: 'buy', text: '买纸巾', why: '没了' }] }));
  assert.equal(r.actions.length, 1);
});

test('节制：同类行动冷却期内不再提', () => {
  const now = Date.parse('2026-12-01T12:00:00Z');
  const recent = [{ kind: 'buy', created_at: '2026-11-30T12:00:00Z' }, { kind: 'weather', created_at: '2026-11-30T12:00:00Z' }];
  const out = throttle([{ kind: 'buy' }, { kind: 'weather' }, { kind: 'remind' }], recent, now);
  assert.deepEqual(out.map(a => a.kind), ['weather', 'remind']);
});

test('结构校验：合格的过，缺字段、多字段、类型错都拦下', () => {
  assert.deepEqual(validate(RESULT_SCHEMA, result()), []);
  const bad = result({ type: 'cat', extra: 1 });
  delete bad.caption;
  const errs = validate(RESULT_SCHEMA, bad);
  assert.ok(errs.some(e => e.includes('caption')));
  assert.ok(errs.some(e => e.includes('extra')));
  assert.ok(errs.some(e => e.includes('type')));
});

test('从夹着说明文字的输出里取出 JSON', () => {
  assert.deepEqual(extractJson('好的：\n```json\n{"a":{"b":"}"}}\n```'), { a: { b: '}' } });
  assert.equal(extractJson('没有'), null);
});
