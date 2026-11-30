'use strict';
// 认图片格式、必要时缩小。装了 sharp 就缩到长边 1568 像素再交给模型，没装就原图（太大会拒）。
const API_LIMIT = 5 * 1024 * 1024; // 单张图 base64 后的上限

function sniff(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.slice(0, 6).toString('ascii') === 'GIF87a' || buf.slice(0, 6).toString('ascii') === 'GIF89a') return 'image/gif';
  if (buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  if (buf.slice(4, 8).toString('ascii') === 'ftyp' && /hei[cx]|mif1|heim|heis/.test(buf.slice(8, 12).toString('ascii'))) return 'image/heic';
  return null;
}

const EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/gif': '.gif', 'image/webp': '.webp', 'image/heic': '.heic' };

let sharp;
function getSharp() {
  if (sharp !== undefined) return sharp;
  try { sharp = require('sharp'); } catch { sharp = null; }
  return sharp;
}

// 给模型看的版本
async function forModel(buf, mime) {
  const s = getSharp();
  if (s) {
    try {
      const data = await s(buf).rotate().resize({ width: 1568, height: 1568, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
      return { ok: true, data, mime: 'image/jpeg' };
    } catch (e) {
      if (mime === 'image/heic') return { ok: false, error: '这张是 HEIC，转不了格式：' + e.message };
    }
  }
  if (mime === 'image/heic') return { ok: false, error: '这张是 HEIC，要装 sharp（带 HEIF 支持）才能看' };
  if (Math.ceil(buf.length / 3) * 4 > API_LIMIT) return { ok: false, error: '图太大了（装上 sharp 会自动缩小）' };
  return { ok: true, data: buf, mime };
}

module.exports = { sniff, EXT, forModel, API_LIMIT };
