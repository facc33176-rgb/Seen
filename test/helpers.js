'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { load } = require('../src/config');

// 造一张 2x2 的小 PNG，颜色不同 sha256 就不同
function png(r, g = 0, b = 0) {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(2, 0); ihdr.writeUInt32BE(2, 4); ihdr[8] = 8; ihdr[9] = 2;
  const row = Buffer.from([0, r, g, b, r, g, b]);
  const raw = Buffer.concat([row, row]);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

function tmpCfg(extra = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'seen-test-'));
  const cfg = load({ SEEN_DATA_DIR: dir, SEEN_PROVIDERS: 'fixture', SEEN_OWNER_NAME: '她', ...extra });
  return cfg;
}

// 一份合格的模型输出，按需覆盖
function result(over = {}) {
  return {
    type: 'selfie', caption: '她的自拍，室内', observation: '她穿着薄外套，有黑眼圈', unsaid: ['可能熬夜了'], people_count: 1,
    memory: { save: false, kind: 'event', key: '', text: '' },
    actions: [], question: { subject: '', points: [], text: '', her_wrong: false }, time: { looks_old: false, why: '' },
    ...over,
  };
}

// 可编程的假模型：按调用顺序给答案
function scripted(name, answers, extra = {}) {
  const calls = [];
  return {
    name, model: name, dailyLimit: extra.dailyLimit || 0, calls,
    async run(args) {
      calls.push(args);
      const a = answers.length > 1 ? answers.shift() : answers[0];
      return typeof a === 'function' ? a(args) : a;
    },
  };
}

const quiet = { error() {}, log() {} };

module.exports = { png, tmpCfg, result, scripted, quiet };
