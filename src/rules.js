'use strict';
// 模型说了不算，最后由这里按规则卡一遍：哪些进记忆、哪些只进目录、哪些行动要拦下。
// 这样换了看图模型，「防废物」的底线也不会松。

const NEVER_MEMORY = new Set(['question', 'food']);
const COARSE = new Set(['question', 'meme', 'chat', 'screenshot', 'document']);

function clean(s, max) {
  return String(s || '').replace(/\s+/g, ' ').trim().slice(0, max);
}

// 证件、单据里的长串数字不进任何地方
function redact(s) {
  return String(s || '').replace(/\d[\d\s-]{5,}\d/g, '●●●');
}

function route(r, ctx = {}) {
  const type = r.type;
  const isDoc = type === 'document';
  const fix = s => (isDoc ? redact(s) : s);
  const out = {
    type,
    caption: fix(clean(r.caption, 80)) || '有张图',
    observation: fix(clean(r.observation, 400)),
    unsaid: COARSE.has(type) ? [] : (r.unsaid || []).map(u => clean(u, 80)).filter(Boolean).slice(0, 3),
    peopleCount: r.people_count || 0,
    looksOld: !!r.time?.looks_old,
    oldWhy: clean(r.time?.why, 120),
    memory: null,
    actions: [],
    question: null,
  };

  // 记忆：先按类型卡，再看她有没有长按
  let m = r.memory || {};
  let save = !!m.save;
  if (NEVER_MEMORY.has(type)) save = false;
  if (type === 'meme' && !clean(ctx.text, 200)) save = false; // 梗图没配话，跟她无关
  if (ctx.remember) save = true; // 她说了要记，就记
  if (save) {
    let text = clean(m.text, 300) || out.observation || out.caption;
    text = fix(text);
    if (out.looksOld && !/不一定是/.test(text)) text += '（不一定是最近拍的）';
    if (text.length >= 4) {
      const kind = m.kind === 'state' ? 'state' : 'event';
      out.memory = { kind, key: m.key || (type === 'selfie' ? '外貌' : ''), text, forced: !!ctx.remember };
    }
  }

  // 题库：只收题目，存文字不存图的描述
  if (type === 'question') {
    const q = r.question || {};
    out.question = {
      subject: clean(q.subject, 20),
      points: (q.points || []).map(p => clean(p, 30)).filter(Boolean).slice(0, 5),
      text: clean(q.text, 1500),
      wrong: !!q.her_wrong,
    };
  }

  // 行动：梗图和题目不替她做事；ask 只在看着像旧照时才有
  if (!['meme', 'question'].includes(type)) {
    const seen = new Set();
    for (const a of r.actions || []) {
      if (a.kind === 'ask' && !out.looksOld) continue;
      if (seen.has(a.kind)) continue;
      const text = fix(clean(a.text, 120));
      if (!text) continue;
      seen.add(a.kind);
      out.actions.push({ kind: a.kind, text, why: fix(clean(a.why, 120)) });
    }
    out.actions = out.actions.slice(0, 2);
  }
  return out;
}

// 节制：同一类行动近几天提过就不再提
const COOLDOWN_HOURS = { weather: 12, remind: 0, todo: 24, buy: 72, care: 24, ask: 24 * 7 };

function throttle(actions, recentActions, now = Date.now()) {
  return actions.filter(a => {
    const hours = COOLDOWN_HOURS[a.kind] ?? 24;
    if (!hours) return true;
    return !recentActions.some(r => r.kind === a.kind && now - Date.parse(r.created_at) < hours * 3600e3);
  });
}

module.exports = { route, throttle, redact, NEVER_MEMORY, COARSE, COOLDOWN_HOURS };
