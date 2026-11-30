'use strict';
// 走 OpenAI 兼容的中转站（按量计费的备用线路），每天有上限。
// SEEN_OPENAI_BASE_URL / SEEN_OPENAI_API_KEY / SEEN_OPENAI_MODEL 都从环境变量来。
function create(cfg) {
  const { baseUrl, apiKey, model } = cfg;
  async function run({ system, text, images, signal, fetchImpl = fetch }) {
    if (!baseUrl || !model) return { ok: false, error: '备用线路没配置', retryable: false };
    const content = (images || []).map(img => ({
      type: 'image_url', image_url: { url: `data:${img.mime};base64,${img.data.toString('base64')}` },
    }));
    content.push({ type: 'text', text });
    try {
      const res = await fetchImpl(baseUrl + '/chat/completions', {
        method: 'POST',
        signal: signal || AbortSignal.timeout(120000),
        headers: { 'Content-Type': 'application/json', ...(apiKey ? { Authorization: 'Bearer ' + apiKey } : {}) },
        body: JSON.stringify({
          model, max_tokens: 4000, response_format: { type: 'json_object' },
          messages: [{ role: 'system', content: system }, { role: 'user', content }],
        }),
      });
      if (!res.ok) {
        const body = (await res.text().catch(() => '')).slice(0, 300);
        return { ok: false, error: `备用线路 ${res.status} ${body}`, auth: res.status === 401 || res.status === 403, retryable: res.status === 429 || res.status >= 500 };
      }
      const d = await res.json();
      return { ok: true, json: null, text: d.choices?.[0]?.message?.content || '', usage: d.usage || null };
    } catch (e) {
      return { ok: false, error: '备用线路连不上：' + e.message, retryable: true };
    }
  }
  return { name: 'openai', model, dailyLimit: cfg.dailyLimit ?? 20, run };
}
module.exports = { create };
