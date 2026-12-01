'use strict';
// 离线演示：用 eval/images 里的假图和写好的答案起一个照片墙，不调任何模型、不花钱。
//   node eval/demo.js      然后打开 http://127.0.0.1:3210
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { load } = require('../src/config');
const { createSeen } = require('../src/seen');
const { createServer } = require('../src/server');

const none = { save: false, kind: 'event', key: '', text: '' };
const noQ = { subject: '', points: [], text: '', her_wrong: false };
const fresh = { looks_old: false, why: '' };
const base = { unsaid: [], people_count: 0, memory: none, actions: [], question: noQ, time: fresh };

const ANSWERS = {
  'question-econ.png': { ...base, type: 'question', caption: '经济题：限价下的短缺量',
    observation: '第二问她写了短缺量 = 10，还打了两个问号。P=15 时 Qd=70、Qs=50，短缺量应该是 20。',
    question: { subject: '经济', points: ['限价', '短缺'], text: '需求函数 Qd = 100 − 2P，供给函数 Qs = 20 + 2P；(2) 政府规定最高限价 P = 15，求此时市场的短缺量。', her_wrong: true } },
  'chat-plan.png': { ...base, type: 'chat', caption: '和小周约明天下午三点在图书馆见',
    observation: '小周约她明天下午三点在图书馆门口见，还让她带上借的《微观经济学》，周五要还。',
    memory: { save: true, kind: 'event', key: '近况', text: '她和小周约了明天下午三点在图书馆见，要还小周的《微观经济学》（周五前）。' },
    actions: [{ kind: 'remind', text: '明天下午两点提醒她出门，带上《微观经济学》', why: '约了三点在图书馆门口见，书周五要还' }] },
  'meme-monday.png': { ...base, type: 'meme', caption: '「周一早八的我」哭脸梗图', observation: '一个流泪的黄色哭脸，配字「周一早八的我」。' },
  'food-late.png': { ...base, type: 'food', caption: '深夜一碗泡面', observation: '桌上一碗泡面，旁边的时钟显示 23:47。',
    unsaid: ['这么晚才吃饭'], actions: [{ kind: 'care', text: '问她今天是不是忙到忘了吃晚饭', why: '快十二点才吃泡面' }] },
  'screenshot-weather.png': { ...base, type: 'screenshot', caption: '天气：小雪，最低零下九度',
    observation: '天气截图：小雪，最高 -1°、最低 -9°；明早 08:00 起大风蓝色预警，阵风 7 级。',
    actions: [{ kind: 'weather', text: '明早出门前提醒她穿厚、戴围巾', why: '零下九度，明早还有大风预警' }] },
  'doc-checkup.png': { ...base, type: 'document', caption: '体检报告：轻度贫血', observation: '血红蛋白和铁蛋白偏低，建议补铁、三个月后复查；维生素 D 正常。',
    memory: { save: true, kind: 'state', key: '近况', text: '她体检查出轻度贫血，医生建议补铁，三个月后复查。' },
    actions: [{ kind: 'remind', text: '三个月后提醒她去复查', why: '报告建议三个月后复查' }] },
};

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'seen-demo-'));
  const imgDir = path.join(__dirname, 'images');
  const table = {};
  const files = Object.keys(ANSWERS).filter(f => fs.existsSync(path.join(imgDir, f)));
  for (const f of files) table[crypto.createHash('sha256').update(fs.readFileSync(path.join(imgDir, f))).digest('hex')] = ANSWERS[f];
  const fixture = path.join(dir, 'fixture.json');
  fs.writeFileSync(fixture, JSON.stringify(table));

  const cfg = load({ ...process.env, SEEN_DATA_DIR: dir, SEEN_PROVIDERS: 'fixture', SEEN_FIXTURE_FILE: fixture, SEEN_AUTO: '1', SEEN_TOKEN: '' });
  const seen = createSeen({ cfg });
  for (const f of files) await seen.ingest({ buffer: fs.readFileSync(path.join(imgDir, f)), text: f === 'question-econ.png' ? '这题第二问我算的对吗' : '', source: 'demo', wait: true });
  createServer(seen).listen(cfg.port, cfg.host, () => console.log(`[seen demo] http://${cfg.host}:${cfg.port}  数据在 ${dir}`));
})();
