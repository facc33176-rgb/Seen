'use strict';
// 照片墙：按天摆记过的图，点开看当时那句观察；可以按类型筛、搜；两个按钮「记下这张图」「这条别记」。
(() => {
  const TYPES = { question: '题目', chat: '聊天', meme: '梗图', scenery: '风景', selfie: '她', people: '合照', food: '吃的', document: '单据', screenshot: '截图', other: '其他' };
  const ACTS = { weather: '天气', remind: '提醒', todo: '待办', buy: '买', care: '关心', ask: '问一句' };
  const STATUS = { stored: '没看', queued: '在看', unseen: '没看成', failed: '出错' };
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const W = ['日', '一', '二', '三', '四', '五', '六'];

  let token = localStorage.getItem('seen-token') || '';
  let type = '', q = '', photos = [], more = false, polling = null;

  async function api(path, opt = {}) {
    const res = await fetch(path, { ...opt, headers: { ...(opt.headers || {}), ...(token ? { Authorization: 'Bearer ' + token } : {}) } });
    if (res.status === 401) {
      const t = prompt('输入 Seen 的口令');
      if (t) { token = t.trim(); localStorage.setItem('seen-token', token); return api(path, opt); }
      throw Error('口令不对');
    }
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw Error(j.error || res.status);
    return j;
  }
  const img = id => `/api/photos/${id}/image${token ? '?t=' + encodeURIComponent(token) : ''}`;

  function toast(text) {
    const el = document.createElement('div');
    el.className = 'toast'; el.textContent = text;
    document.body.append(el);
    setTimeout(() => el.remove(), 2200);
  }

  // ---------- 列表 ----------
  function chips() {
    $('#chips').innerHTML = [['', '全部'], ...Object.entries(TYPES)]
      .map(([k, v]) => `<button data-type="${k}" class="${k === type ? 'on' : ''}">${v}</button>`).join('');
  }

  async function load(append = false) {
    const params = new URLSearchParams({ limit: 60 });
    if (type) params.set('type', type);
    if (q) params.set('q', q);
    if (append && photos.length) params.set('before', photos[photos.length - 1].id);
    const { photos: got } = await api('/api/photos?' + params);
    photos = append ? photos.concat(got) : got;
    more = got.length === 60;
    render();
  }

  function dayLabel(day) {
    if (!day) return ['还没看', ''];
    const d = new Date(day + 'T00:00:00');
    return [`${d.getMonth() + 1}月${d.getDate()}日`, '周' + W[d.getDay()]];
  }

  function render() {
    const groups = new Map();
    for (const p of photos) {
      const key = p.day || (p.createdAt || '').slice(0, 10);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(p);
    }
    $('#wall').innerHTML = [...groups].map(([day, list]) => {
      const [a, b] = dayLabel(day);
      return `<div class="day">${a}<small>${b} · ${list.length} 张</small></div><div class="grid">${list.map(tile).join('')}</div>`;
    }).join('');
    $('#empty').hidden = photos.length > 0;
    $('#more').hidden = !more;
    $('#count').textContent = photos.length ? `${photos.length}${more ? '+' : ''} 张` : '';
    const busy = photos.some(p => p.status === 'queued');
    if (busy && !polling) polling = setTimeout(() => { polling = null; load(); }, 4000);
  }

  function tile(p) {
    const wait = p.status !== 'seen';
    const tag = wait ? STATUS[p.status] || p.status : TYPES[p.type] || '';
    return `<button class="tile${wait ? ' wait' : ''}" data-id="${p.id}" title="${esc(p.caption || '')}">
      <img loading="lazy" src="${img(p.id)}" alt="${esc(p.caption || '')}">
      ${tag ? `<span class="tag">${esc(tag)}</span>` : ''}${p.remember ? '<span class="dot" title="她让记下的"></span>' : ''}
    </button>`;
  }

  // ---------- 详情 ----------
  async function open(id) {
    const d = await api('/api/photos/' + id);
    const p = d.photo;
    const parts = [];
    parts.push(`<button class="close" data-close aria-label="关上">✕</button>`);
    parts.push(`<img class="pic" src="${img(p.id)}" alt="">`);
    parts.push('<div class="body">');
    parts.push(`<div class="meta"><span>${esc(TYPES[p.type] || STATUS[p.status] || '')}</span><span>${esc(p.createdAt ? new Date(p.createdAt).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }) : '')}</span>${p.looksOld ? '<span>可能是旧照片</span>' : ''}</div>`);
    parts.push(`<h2>${esc(p.caption || (p.status === 'stored' ? '这张还没看（自动记关着）' : '还在看…'))}</h2>`);
    if (p.text) parts.push(`<p class="said">她说：${esc(p.text)}</p>`);
    if (p.observation) parts.push(`<section><b>看到的</b><p>${esc(p.observation)}</p></section>`);
    if (p.unsaid?.length) parts.push(`<section><b>她没说的</b><ul>${p.unsaid.map(u => `<li>${esc(u)}</li>`).join('')}</ul></section>`);
    if (d.memory) parts.push(`<section><b>记进记忆的${d.memory.forced ? '（她让记的）' : ''}</b><p class="memory">${esc(d.memory.text)}</p></section>`);
    if (d.actions.length) parts.push(`<section><b>想替她做的</b>${d.actions.map(a => `<div class="act"><em>${esc(ACTS[a.kind] || a.kind)}</em><div>${esc(a.text)}<small>${esc(a.why)}</small></div></div>`).join('')}</section>`);
    if (d.question) {
      parts.push(`<section><b>题库 · ${esc(d.question.subject)} · ${esc(d.question.points.join('、'))}</b><p class="q">${esc(d.question.text)}</p></section>`);
      parts.push(`<section><label class="sim"><input type="checkbox" data-wrong="${p.id}" ${d.question.wrong ? 'checked' : ''}> 这题做错了</label></section>`);
      if (d.similar.length) parts.push(`<section><b>以前像这题的</b>${d.similar.map(s => `<p class="sim"><a href="#" data-open="${s.photoId}">${esc(s.caption)}</a>${s.wrong ? ' · 做错过' : ''}</p>`).join('')}</section>`);
    }
    if (p.error) parts.push(`<section><p class="err">没看成：${esc(p.error.slice(0, 160))}</p></section>`);
    parts.push('</div>');
    parts.push(`<div class="buttons">
      <button class="keep" data-remember="${p.id}" ${d.memory?.forced ? 'disabled' : ''}>${d.memory?.forced ? '已记下' : '记下这张图'}</button>
      <button class="drop" data-forget="${p.id}">这条别记</button>
    </div>`);
    $('#card').innerHTML = parts.join('');
    $('#sheet').hidden = false;
    $('#card').scrollTop = 0;
  }
  const close = () => { $('#sheet').hidden = true; };

  // ---------- 事件（只绑一次，用委托，避免重画后叠加） ----------
  $('#chips').addEventListener('click', e => {
    const b = e.target.closest('button[data-type]');
    if (!b) return;
    type = b.dataset.type; chips(); load();
  });
  let timer;
  $('#q').addEventListener('input', e => { clearTimeout(timer); timer = setTimeout(() => { q = e.target.value.trim(); load(); }, 300); });
  $('#wall').addEventListener('click', e => { const t = e.target.closest('.tile'); if (t) open(t.dataset.id).catch(err => toast(err.message)); });
  $('#moreBtn').addEventListener('click', () => load(true));
  $('#sheet').addEventListener('click', async e => {
    const t = e.target;
    if (t.closest('[data-close]')) return close();
    const o = t.closest('[data-open]');
    if (o) { e.preventDefault(); return open(o.dataset.open); }
    const r = t.closest('[data-remember]');
    if (r && !r.disabled) {
      r.disabled = true; r.textContent = '在看…';
      try { await api(`/api/photos/${r.dataset.remember}/remember?wait=1`, { method: 'POST' }); toast('记下了'); await open(r.dataset.remember); load(); }
      catch (err) { toast(err.message); r.disabled = false; r.textContent = '记下这张图'; }
      return;
    }
    const f = t.closest('[data-forget]');
    if (f) {
      if (!confirm('这张图和记下的东西会一起删掉，哪儿都不留。确定吗？')) return;
      await api('/api/photos/' + f.dataset.forget, { method: 'DELETE' }).catch(err => toast(err.message));
      close(); toast('删掉了'); load();
    }
  });
  $('#sheet').addEventListener('change', e => {
    const w = e.target.closest('[data-wrong]');
    if (w) api(`/api/questions/${w.dataset.wrong}/wrong`, { method: 'POST', body: JSON.stringify({ wrong: w.checked }) }).catch(err => toast(err.message));
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });

  $('#auto').addEventListener('change', async e => {
    try { const s = await api('/api/settings', { method: 'PUT', body: JSON.stringify({ auto: e.target.checked }) }); toast(s.auto ? '自动记开了：每张图都会看' : '自动记关了：只记长按的'); }
    catch (err) { e.target.checked = !e.target.checked; toast(err.message); }
  });

  $('#file').addEventListener('change', async e => {
    const files = [...e.target.files];
    e.target.value = '';
    for (const f of files) {
      const auto = $('#auto').checked;
      try {
        await api('/api/photos?source=wall' + (auto ? '' : '&remember=1'), { method: 'POST', headers: { 'Content-Type': f.type || 'application/octet-stream' }, body: f });
      } catch (err) { toast(err.message); }
    }
    toast(files.length + ' 张放进来了，正在看');
    load();
  });

  (async () => {
    chips();
    try { $('#auto').checked = (await api('/api/settings')).auto; await load(); }
    catch (err) { toast(err.message); }
  })();
})();
