'use strict';
// 走 Claude API（按量计费）：只在订阅不通时当备用，每天有上限。
// 需要 `npm i @anthropic-ai/sdk` 和环境变量 ANTHROPIC_API_KEY（不进仓库）。
function create(cfg) {
  const model = cfg.model || 'claude-sonnet-5-5';
  let client;
  function sdk() {
    if (client) return client;
    let Anthropic;
    try { Anthropic = require('@anthropic-ai/sdk'); } catch { return null; }
    Anthropic = Anthropic.default || Anthropic;
    client = new Anthropic();
    return client;
  }

  async function run({ system, text, images, schema, signal }) {
    const c = sdk();
    if (!c) return { ok: false, error: '没装 @anthropic-ai/sdk', retryable: false };
    const content = (images || []).map(img => ({
      type: 'image', source: { type: 'base64', media_type: img.mime, data: img.data.toString('base64') },
    }));
    content.push({ type: 'text', text });
    try {
      const res = await c.beta.messages.create({
        model,
        max_tokens: 4000,
        system,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: 'low', ...(schema ? { format: { type: 'json_schema', schema } } : {}) },
        messages: [{ role: 'user', content }],
      }, { signal });
      if (res.stop_reason === 'refusal') return { ok: false, error: '模型拒绝了：' + (res.stop_details?.category || ''), retryable: false };
      const out = res.content.filter(b => b.type === 'text').map(b => b.text).join('');
      return { ok: true, json: null, text: out, usage: res.usage };
    } catch (e) {
      const status = e?.status;
      return { ok: false, error: `API ${status || ''} ${e.message}`.trim(), auth: status === 401 || status === 403, retryable: !status || status === 429 || status >= 500 };
    }
  }
  return { name: 'anthropic', model, dailyLimit: cfg.dailyLimit ?? 20, run };
}
module.exports = { create };
