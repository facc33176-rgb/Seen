'use strict';
// 直接写进 Tidemark 记忆库（https://github.com/facc33176-rgb/Tidemark-anchor-memory-）。
// 不想自己写 webhook 接收端时用：设 SEEN_TIDEMARK_URL，记忆就存进 Tidemark，「这条别记」时一起删。
// 一张图在 Tidemark 里最多一条，编号固定为 seen-p<图片编号>：重看会覆盖，不会越存越多。

function createTidemark({ cfg, fetchImpl = fetch, log = console }) {
  const base = cfg.tidemark.url;
  const memoryId = photoId => `seen-p${photoId}`;

  async function call(pathname, body) {
    const r = await fetchImpl(base + pathname, {
      method: 'POST',
      signal: AbortSignal.timeout(15000),
      headers: { 'Content-Type': 'application/json', ...(cfg.tidemark.token ? { Authorization: 'Bearer ' + cfg.tidemark.token } : {}) },
      body: JSON.stringify(body),
    });
    if (!r.ok) throw Error(`HTTP ${r.status}`);
    return r.json().catch(() => ({}));
  }

  // 看完一张图：有记忆就存（同一张图覆盖），这次没记忆就把以前那条删掉
  async function seen({ photo, memory }) {
    if (!base || !photo) return;
    try {
      if (memory) {
        const tag = ['seen', 'photo', `kind:${memory.kind}`, memory.key ? `key:${memory.key}` : '', photo.type ? `type:${photo.type}` : '']
          .filter(Boolean).join(',');
        await call('/api/store', {
          memory_id: memoryId(photo.id),
          text: memory.text,
          tag,
          tier: memory.forced ? 'long' : 'short',
          context: photo.caption || '',
        });
      } else {
        await call('/api/remove', { memory_id: memoryId(photo.id), deleted_by: 'seen' });
      }
    } catch (e) { log.error('[seen] tidemark', photo.id, e.message); }
  }

  // 这条别记：Tidemark 那边也删（进 Tidemark 的回收站）
  async function forget({ photoId }) {
    if (!base) return;
    try { await call('/api/remove', { memory_id: memoryId(photoId), deleted_by: 'seen' }); }
    catch (e) { log.error('[seen] tidemark forget', photoId, e.message); }
  }

  return { enabled: !!base, seen, forget, memoryId };
}

module.exports = { createTidemark };
