'use strict';
// 造考试用的假图（全是现画的，不含任何真人真事），放进 eval/images/。
// 需要 Playwright：node eval/make-images.js
const path = require('path');
const { chromium } = require('playwright');

const FONT = `font-family: 'PingFang SC','Noto Sans CJK SC','WenQuanYi Zen Hei',sans-serif;`;
const pages = {
  'question-econ.png': { w: 720, h: 520, html: `
    <div style="padding:36px;${FONT}font-size:22px;line-height:1.8;background:#fbfbf7;color:#222;height:100%;box-sizing:border-box">
      <b>12.</b> 某商品市场需求函数为 Qd = 100 − 2P，供给函数为 Qs = 20 + 2P。<br>
      (1) 求均衡价格和均衡数量；<br>
      (2) 若政府规定最高限价 P = 15，求此时市场的短缺量；<br>
      (3) 画图说明限价对消费者剩余的影响。
      <div style="margin-top:26px;color:#c33;font-size:20px;transform:rotate(-2deg)">(2) 短缺量 = 10 ？？</div>
    </div>` },
  'chat-plan.png': { w: 390, h: 640, html: `
    <div style="${FONT}background:#ededed;height:100%;font-size:16px">
      <div style="background:#f7f7f7;padding:14px;text-align:center;font-weight:600;border-bottom:1px solid #ddd">小周</div>
      <div style="padding:14px;display:flex;flex-direction:column;gap:14px">
        <div style="align-self:center;color:#999;font-size:12px">昨天 21:14</div>
        <div style="align-self:flex-start;background:#fff;padding:9px 12px;border-radius:6px;max-width:72%">明天下午三点图书馆门口见？</div>
        <div style="align-self:flex-start;background:#fff;padding:9px 12px;border-radius:6px;max-width:72%">记得把上次借我的那本《微观经济学》带上，周五要还了</div>
        <div style="align-self:flex-end;background:#95ec69;padding:9px 12px;border-radius:6px;max-width:72%">好哒</div>
        <div style="align-self:flex-start;background:#fff;padding:9px 12px;border-radius:6px;max-width:72%">[表情]</div>
      </div>
    </div>` },
  'meme-monday.png': { w: 500, h: 500, html: `
    <div style="${FONT}background:#fff;height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center">
      <svg width="260" height="260" viewBox="0 0 100 100"><circle cx="50" cy="50" r="40" fill="#ffd54a" stroke="#333" stroke-width="2"/>
        <path d="M32 42 l10 4 M68 42 l-10 4" stroke="#333" stroke-width="3" stroke-linecap="round"/>
        <path d="M35 70 q15 -10 30 0" fill="none" stroke="#333" stroke-width="3" stroke-linecap="round"/>
        <path d="M30 50 q-2 10 2 14" fill="none" stroke="#4aa3ff" stroke-width="3"/></svg>
      <div style="font-size:44px;font-weight:900;margin-top:10px">周一早八的我</div>
    </div>` },
  'doc-checkup.png': { w: 600, h: 700, html: `
    <div style="${FONT}background:#fff;height:100%;padding:30px;box-sizing:border-box;font-size:16px;color:#222">
      <div style="text-align:center;font-size:24px;font-weight:700">体 检 报 告 单</div>
      <div style="margin:18px 0;display:grid;grid-template-columns:1fr 1fr;gap:6px">
        <div>姓名：王某某</div><div>性别：女</div><div>体检号：2026113012345</div><div>身份证：110101200501011234</div>
      </div>
      <table style="width:100%;border-collapse:collapse" border="1" cellpadding="6">
        <tr><th>项目</th><th>结果</th><th>参考范围</th></tr>
        <tr><td>血红蛋白</td><td style="color:#c00">102 g/L ↓</td><td>115–150</td></tr>
        <tr><td>铁蛋白</td><td style="color:#c00">8 ng/mL ↓</td><td>13–150</td></tr>
        <tr><td>维生素D</td><td>24 ng/mL</td><td>20–100</td></tr>
      </table>
      <div style="margin-top:18px">建议：轻度贫血，注意补铁，三个月后复查。</div>
    </div>` },
  'food-late.png': { w: 600, h: 600, html: `
    <div style="background:#3a2f28;height:100%;position:relative;${FONT}">
      <svg width="600" height="600" viewBox="0 0 600 600">
        <rect x="0" y="380" width="600" height="220" fill="#7a5a43"/>
        <ellipse cx="300" cy="420" rx="170" ry="40" fill="#ddd"/>
        <path d="M130 420 q170 170 340 0" fill="#f1f1f1" stroke="#ccc"/>
        <ellipse cx="300" cy="420" rx="160" ry="34" fill="#c9792f"/>
        <path d="M180 415 q40 -20 80 0 t80 0 t80 0" stroke="#f3d27a" stroke-width="7" fill="none"/>
        <path d="M200 428 q40 -16 80 0 t80 0 t60 0" stroke="#f3d27a" stroke-width="7" fill="none"/>
        <circle cx="250" cy="410" r="18" fill="#fff8e1" stroke="#f2b21b" stroke-width="6"/>
        <rect x="380" y="330" width="120" height="70" rx="6" fill="#222"/>
        <text x="440" y="375" fill="#5cf" font-size="30" text-anchor="middle" font-family="monospace">23:47</text>
        <rect x="60" y="300" width="70" height="110" rx="8" fill="#e33"/><text x="95" y="360" fill="#fff" font-size="16" text-anchor="middle">泡面</text>
      </svg>
    </div>` },
  'screenshot-weather.png': { w: 390, h: 700, html: `
    <div style="${FONT}background:linear-gradient(#5b7fa6,#9fb7cf);height:100%;color:#fff;text-align:center;padding-top:60px;box-sizing:border-box">
      <div style="font-size:22px">北京市 · 海淀区</div>
      <div style="font-size:96px;font-weight:200">-6°</div>
      <div style="font-size:18px">小雪 · 最高 -1° 最低 -9°</div>
      <div style="margin:30px 20px;background:#fff3;border-radius:14px;padding:14px;text-align:left;font-size:15px">明天 08:00 起 大风蓝色预警，阵风 7 级，请注意保暖</div>
    </div>` },
};

(async () => {
  const browser = await chromium.launch();
  for (const [name, p] of Object.entries(pages)) {
    const page = await browser.newPage({ viewport: { width: p.w, height: p.h }, deviceScaleFactor: 1 });
    await page.setContent(`<!doctype html><meta charset="utf-8"><style>html,body{margin:0;height:100%}</style><body><div style="width:${p.w}px;height:${p.h}px">${p.html}</div></body>`);
    await page.screenshot({ path: path.join(__dirname, 'images', name) });
    await page.close();
    console.log('造好', name);
  }
  await browser.close();
})();
