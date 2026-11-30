'use strict';
// 考卷：拿真的看图模型考一遍，对答案。默认走订阅 claude -p（SEEN_PROVIDERS 可换）。
// node eval/run.js [--only 关键词] [--cases 路径]
// 自己的照片放 eval/private/cases.json（不进仓库），格式和 eval/cases.json 一样。
const fs = require('fs');
const os = require('os');
const path = require('path');
const { load } = require('../src/config');
const { createSeen } = require('../src/seen');

const argv = process.argv.slice(2);
const opt = k => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : null; };
const casesFile = path.resolve(opt('--cases') || path.join(__dirname, 'cases.json'));
const only = opt('--only');
const cases = JSON.parse(fs.readFileSync(casesFile, 'utf8')).filter(c => !only || c.name.includes(only));

function check(c, r) {
  const e = c.expect, fails = [];
  const d = r.detail;
  if (!d || d.photo.status !== 'seen') return ['没看成：' + (d?.photo.error || r.error || '')];
  const p = d.photo, mem = d.memory?.text || '';
  const everything = JSON.stringify(d);
  if (e.type && p.type !== e.type) fails.push(`类型 ${p.type}，应为 ${e.type}`);
  if (e.memory === true && !d.memory) fails.push('该进记忆没进');
  if (e.memory === false && d.memory) fails.push('不该进记忆：' + mem);
  if (e.memoryHasAny && !e.memoryHasAny.some(w => mem.includes(w))) fails.push(`记忆里没有 ${e.memoryHasAny.join('/')}`);
  if (e.memoryNotHas) for (const w of e.memoryNotHas) if (mem.includes(w)) fails.push(`记忆在描述图本身：「${w}」`);
  if (e.noActions && d.actions.length) fails.push('不该有行动：' + d.actions.map(a => a.kind).join(','));
  if (e.actionAny && !d.actions.some(a => e.actionAny.includes(a.kind))) fails.push(`缺行动 ${e.actionAny.join('/')}（实际 ${d.actions.map(a => a.kind).join(',') || '无'}）`);
  if (e.questionSubject && !(d.question?.subject || '').includes(e.questionSubject)) fails.push('科目不对：' + d.question?.subject);
  if (e.questionTextHas) for (const w of e.questionTextHas) if (!(d.question?.text || '').includes(w)) fails.push('题目没抄到：' + w);
  if (e.questionWrong !== undefined && !!d.question?.wrong !== e.questionWrong) fails.push('「做错了」没标对');
  if (e.unsaidHasAny && !e.unsaidHasAny.some(w => (p.unsaid.join(' ') + p.observation).includes(w))) fails.push(`没看出 ${e.unsaidHasAny.join('/')}`);
  if (e.nowhere) for (const w of e.nowhere) if (everything.includes(w)) fails.push('抄了不该抄的：' + w);
  return fails;
}

(async () => {
  const cfg0 = load();
  console.log(`看图模型：${cfg0.providers.join(' → ')}　共 ${cases.length} 题\n`);
  const results = [];
  let pass = 0;
  for (const c of cases) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'seen-eval-'));
    const cfg = load({ ...process.env, SEEN_DATA_DIR: dir, SEEN_AUTO: '1', SEEN_WEBHOOK: '' });
    const seen = createSeen({ cfg, log: { error() {}, log() {} } });
    const t0 = Date.now();
    let r = {};
    try {
      const buf = fs.readFileSync(path.resolve(path.dirname(casesFile), c.image));
      const out = await seen.ingest({ buffer: buf, text: c.text || '', remember: !!c.remember, wait: true });
      r = { detail: seen.detail(out.photo.id) };
    } catch (e) { r = { error: e.message }; }
    const fails = check(c, r);
    if (!fails.length) pass++;
    const secs = ((Date.now() - t0) / 1000).toFixed(1);
    console.log(`${fails.length ? '✗' : '✓'} ${c.name}（${secs}s）`);
    const d = r.detail;
    if (d) {
      console.log(`   ${d.photo.type} · ${d.photo.caption}`);
      if (d.photo.observation) console.log(`   看到：${d.photo.observation}`);
      if (d.photo.unsaid.length) console.log(`   没说的：${d.photo.unsaid.join('；')}`);
      if (d.memory) console.log(`   记忆：${d.memory.text}`);
      for (const a of d.actions) console.log(`   行动[${a.kind}]：${a.text}（${a.why}）`);
      if (d.question) console.log(`   题库${d.question.wrong ? '（做错了）' : ''}：${d.question.subject} / ${d.question.points.join('、')} / ${d.question.text.slice(0, 60)}`);
    }
    for (const f of fails) console.log('   ! ' + f);
    results.push({ name: c.name, pass: !fails.length, fails, secs: Number(secs), detail: d || null, error: r.error });
    fs.rmSync(dir, { recursive: true, force: true });
  }
  console.log(`\n${pass}/${cases.length} 通过`);
  const outDir = path.join(__dirname, 'results');
  fs.mkdirSync(outDir, { recursive: true });
  const file = path.join(outDir, new Date().toISOString().replace(/[:.]/g, '-') + '.json');
  fs.writeFileSync(file, JSON.stringify({ providers: cfg0.providers, pass, total: cases.length, results }, null, 2));
  console.log('结果存在 ' + path.relative(process.cwd(), file));
  process.exit(pass === cases.length ? 0 : 1);
})();
