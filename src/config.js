'use strict';
// 所有配置都从环境变量来，不在仓库里放任何钥匙。
const path = require('path');

function bool(v, d) {
  if (v === undefined || v === '') return d;
  return /^(1|true|yes|on)$/i.test(String(v));
}
function int(v, d) {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : d;
}

function load(env = process.env) {
  const dataDir = path.resolve(env.SEEN_DATA_DIR || path.join(__dirname, '..', 'data'));
  return {
    port: int(env.SEEN_PORT, 3210),
    host: env.SEEN_HOST || '127.0.0.1',
    token: env.SEEN_TOKEN || '',
    dataDir,
    dbFile: path.join(dataDir, 'seen.db'),
    photoDir: path.join(dataDir, 'photos'),
    faceDir: path.join(dataDir, 'faces'),

    // 她叫什么、我叫什么：只用在提示词里，不写进仓库
    ownerName: env.SEEN_OWNER_NAME || '她',
    companionName: env.SEEN_COMPANION_NAME || '我',
    timezone: env.SEEN_TZ || 'Asia/Shanghai',
    hemisphere: env.SEEN_HEMISPHERE || 'north',

    // 看图模型：按顺序试，前一条不通再走下一条
    // 例：SEEN_PROVIDERS=claude-cli,openai
    providers: (env.SEEN_PROVIDERS || 'claude-cli').split(',').map(s => s.trim()).filter(Boolean),
    claudeCli: {
      bin: env.SEEN_CLAUDE_BIN || 'claude',
      model: env.SEEN_CLAUDE_MODEL || 'claude-sonnet-5-5',
      timeoutMs: int(env.SEEN_CLAUDE_TIMEOUT_MS, 120000),
      tokenFile: env.SEEN_CLAUDE_TOKEN_FILE || '',
    },
    anthropic: {
      model: env.SEEN_ANTHROPIC_MODEL || 'claude-sonnet-5-5',
      dailyLimit: int(env.SEEN_ANTHROPIC_DAILY_LIMIT, 20),
    },
    openai: {
      baseUrl: (env.SEEN_OPENAI_BASE_URL || '').replace(/\/+$/, ''),
      apiKey: env.SEEN_OPENAI_API_KEY || '',
      model: env.SEEN_OPENAI_MODEL || '',
      dailyLimit: int(env.SEEN_OPENAI_DAILY_LIMIT, 20),
    },
    fixtureFile: env.SEEN_FIXTURE_FILE || '',

    // 默认关：只有她长按「记下这张图」的才看（11/30 她定的开关）
    autoDefault: bool(env.SEEN_AUTO, false),
    maxImageBytes: int(env.SEEN_MAX_IMAGE_BYTES, 20 * 1024 * 1024),
    // 允许「只记位置不复制」的目录（逗号分隔，例如陪伴服务的上传目录）；空就不允许
    externalRoots: (env.SEEN_EXTERNAL_ROOT || '').split(',').map(s => s.trim()).filter(Boolean).map(s => path.resolve(s)),

    // 记忆和行动交给陪伴那边去做（例如陪伴服务的记忆库、提醒、买东西）
    webhook: env.SEEN_WEBHOOK || '',
    webhookToken: env.SEEN_WEBHOOK_TOKEN || '',
    // 或者直接写进 Tidemark 记忆库（例：http://127.0.0.1:8765）；口令只在前面套了带鉴权的反代时才要
    tidemark: { url: (env.SEEN_TIDEMARK_URL || '').replace(/\/+$/, ''), token: env.SEEN_TIDEMARK_TOKEN || '' },

    faces: {
      mode: env.SEEN_FACES || 'off', // off | reference | command
      maxRefs: int(env.SEEN_FACE_REFS, 3),
      command: env.SEEN_FACE_CMD || '',
      timeoutMs: int(env.SEEN_FACE_TIMEOUT_MS, 30000),
    },
  };
}

module.exports = { load, bool, int };
