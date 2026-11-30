'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const claudeCli = require('../src/providers/claude-cli');
const openai = require('../src/providers/openai');
const { result, png } = require('./helpers');

// 假的 claude：读一行 stream-json，检查带了图，吐出 result
function fakeClaude(body) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fake-claude-'));
  const bin = path.join(dir, 'claude');
  fs.writeFileSync(bin, `#!/usr/bin/env node
const args = process.argv.slice(2);
fs = require('fs'); fs.writeFileSync(${JSON.stringify(path.join(dir, 'args.json'))}, JSON.stringify(args));
let buf = '';
process.stdin.on('data', c => {
  buf += c;
  const i = buf.indexOf('\\n'); if (i < 0) return;
  const msg = JSON.parse(buf.slice(0, i));
  const hasImage = msg.message.content.some(b => b.type === 'image' && b.source.data.length > 10);
  ${body}
});
process.stdin.on('end', () => process.exit(0));
`, { mode: 0o755 });
  return { bin, dir };
}

test('claude -p：带图、带结构、不带工具，拿回 structured_output', async () => {
  const want = result();
  const { bin, dir } = fakeClaude(`console.log(JSON.stringify({ type: 'system' })); console.log(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: '', structured_output: hasImage ? ${JSON.stringify(want)} : null }));`);
  const p = claudeCli.create({ bin, model: 'claude-sonnet-5-5', timeoutMs: 10000 });
  const r = await p.run({ system: 'sys', text: 'hi', images: [{ data: png(1), mime: 'image/png' }], schema: { type: 'object' } });
  assert.equal(r.ok, true);
  assert.deepEqual(r.json, want);
  const args = JSON.parse(fs.readFileSync(path.join(dir, 'args.json'), 'utf8'));
  assert.equal(args[args.indexOf('--model') + 1], 'claude-sonnet-5-5');
  assert.equal(args[args.indexOf('--tools') + 1], '');
  assert.ok(args.includes('--json-schema'));
  assert.ok(args.includes('--no-session-persistence'));
});

test('claude -p：登录失效报 auth，不重试', async () => {
  const { bin } = fakeClaude(`console.log(JSON.stringify({ type: 'result', subtype: 'success', is_error: true, result: 'Invalid API key · Please run /login (401)' }));`);
  const r = await claudeCli.create({ bin, timeoutMs: 10000 }).run({ system: 's', text: 't', images: [] });
  assert.equal(r.ok, false);
  assert.equal(r.auth, true);
  assert.equal(r.retryable, false);
});

test('claude -p：找不到程序时不挂住', async () => {
  const r = await claudeCli.create({ bin: '/nonexistent/claude', timeoutMs: 5000 }).run({ system: 's', text: 't', images: [] });
  assert.equal(r.ok, false);
});

test('claude -p：超时会杀掉进程', async () => {
  const { bin } = fakeClaude('/* 什么都不回 */');
  const r = await claudeCli.create({ bin, timeoutMs: 300 }).run({ system: 's', text: 't', images: [] });
  assert.equal(r.ok, false);
  assert.match(r.error, /超时/);
});

test('OpenAI 兼容备用线路：图走 data URL，钥匙只在请求头', async () => {
  let seen;
  const fetchImpl = async (url, opt) => { seen = { url, opt }; return { ok: true, json: async () => ({ choices: [{ message: { content: '{"a":1}' } }] }) }; };
  const p = openai.create({ baseUrl: 'https://relay.test/v1', apiKey: 'k', model: 'm' });
  const r = await p.run({ system: 's', text: 't', images: [{ data: png(1), mime: 'image/png' }], fetchImpl });
  assert.equal(r.text, '{"a":1}');
  assert.equal(seen.url, 'https://relay.test/v1/chat/completions');
  assert.equal(seen.opt.headers.Authorization, 'Bearer k');
  assert.match(JSON.parse(seen.opt.body).messages[1].content[0].image_url.url, /^data:image\/png;base64,/);
});
