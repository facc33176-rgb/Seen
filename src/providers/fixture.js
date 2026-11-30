'use strict';
// 假模型：按图片的 sha256 或文件名返回事先写好的答案。用于测试、离线演示，不花任何额度。
const fs = require('fs');
const crypto = require('crypto');
function create(cfg = {}) {
  let table = cfg.table || {};
  if (cfg.file) table = JSON.parse(fs.readFileSync(cfg.file, 'utf8'));
  async function run({ images }) {
    const img = (images || [])[images.length - 1];
    const sha = img ? crypto.createHash('sha256').update(img.data).digest('hex') : '';
    const hit = table[sha] ?? table[img?.name] ?? table['*'];
    if (hit === undefined) return { ok: false, error: '假模型里没有这张图', retryable: false };
    if (typeof hit === 'string') return { ok: true, json: null, text: hit };
    return { ok: true, json: hit, text: JSON.stringify(hit) };
  }
  return { name: 'fixture', model: 'fixture', dailyLimit: 0, run, table };
}
module.exports = { create };
