'use strict';
// 走 Claude 订阅：调本机的 `claude -p`，不按次花钱，只占订阅额度。
// 图用 stream-json 输入，结构用 --json-schema 框死；不给任何工具，不留会话。
const { spawn } = require('child_process');

const fs = require('fs');

// 订阅令牌放在私密文件里（{"token":"..."}），只交给子进程，不进日志
function childEnv(tokenFile) {
  const env = { ...process.env };
  if (!tokenFile) return env;
  let token = '';
  try { token = JSON.parse(fs.readFileSync(tokenFile, 'utf8')).token || ''; } catch {}
  if (token) {
    for (const k of Object.keys(env)) if (k.startsWith('ANTHROPIC_')) delete env[k];
    env.CLAUDE_CODE_OAUTH_TOKEN = token;
  }
  return env;
}

function create(cfg) {
  const { bin = 'claude', model = 'claude-sonnet-5-5', timeoutMs = 120000, tokenFile = '' } = cfg;

  function args({ system, schema }) {
    const a = [
      '-p',
      '--input-format', 'stream-json',
      '--output-format', 'stream-json',
      '--verbose',
      '--model', model,
      '--system-prompt', system,
      '--tools', '',
      '--strict-mcp-config',
      '--no-session-persistence',
    ];
    if (schema) a.push('--json-schema', JSON.stringify(schema));
    return a;
  }

  function message({ text, images }) {
    const content = [];
    for (const img of images || []) {
      content.push({ type: 'image', source: { type: 'base64', media_type: img.mime, data: img.data.toString('base64') } });
    }
    content.push({ type: 'text', text });
    return JSON.stringify({ type: 'user', message: { role: 'user', content } }) + '\n';
  }

  async function run({ system, text, images, schema, signal }) {
    return new Promise(resolve => {
      let child;
      try {
        child = spawn(bin, args({ system, schema }), { stdio: ['pipe', 'pipe', 'pipe'], env: childEnv(tokenFile) });
      } catch (e) {
        return resolve({ ok: false, error: 'claude 启动不了：' + e.message, retryable: false });
      }
      let out = '', err = '', done = false, result = null;
      const finish = r => { if (done) return; done = true; clearTimeout(timer); try { child.kill('SIGTERM'); } catch {} resolve(r); };
      const timer = setTimeout(() => finish({ ok: false, error: '看图超时', retryable: true }), timeoutMs);
      signal?.addEventListener('abort', () => finish({ ok: false, error: '取消了', retryable: false }));

      child.on('error', e => finish({ ok: false, error: 'claude 启动不了：' + e.message, retryable: false }));
      child.stderr.on('data', c => { err = (err + c).slice(-4000); });
      child.stdout.on('data', c => {
        out += c;
        let i;
        while ((i = out.indexOf('\n')) >= 0) {
          const line = out.slice(0, i); out = out.slice(i + 1);
          let ev; try { ev = JSON.parse(line); } catch { continue; }
          if (ev.type !== 'result') continue;
          result = ev;
          // 拿到结果就关输入，让进程自己退出
          try { child.stdin.end(); } catch {}
          if (ev.is_error || ev.subtype !== 'success') {
            const why = String(ev.result || ev.subtype || 'error');
            finish({ ok: false, error: why, auth: /401|auth|token|log ?in/i.test(why), retryable: !/401|auth|token|log ?in/i.test(why) });
          } else {
            finish({ ok: true, json: ev.structured_output ?? null, text: String(ev.result || ''), usage: ev.usage || null });
          }
        }
      });
      child.on('close', code => {
        if (!result) finish({ ok: false, error: `claude 退出了（${code}）${err ? '：' + err.slice(-300) : ''}`, retryable: code !== 127 });
      });
      child.stdin.on('error', () => {});
      child.stdin.write(message({ text, images }));
    });
  }

  return { name: 'claude-cli', model, dailyLimit: 0, run, _args: args, _message: message };
}

module.exports = { create, childEnv };
