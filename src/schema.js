'use strict';
// 看图模型只能交回这一种 JSON。结构定死，校验不过就重试，再不过就只记「有张图」。

const TYPES = {
  question: '题目、作业、试卷、课件',
  chat: '聊天记录截图',
  meme: '梗图、表情包、好笑的图',
  scenery: '风景、街景、地方',
  selfie: '她自己（自拍、别人给她拍的）',
  people: '合照、别人',
  food: '吃的喝的',
  document: '证件、单据、病历、账单、成绩单',
  screenshot: '其他截图（网页、App、地图、购物）',
  other: '以上都不是',
};
const MEMORY_KINDS = ['event', 'state'];
const MEMORY_KEYS = ['外貌', '近况', '地点', '人', ''];
const ACTION_KINDS = ['weather', 'remind', 'todo', 'buy', 'care', 'ask'];
const PRESENT = ['yes', 'no', 'unsure'];

const str = (description, maxLength) => ({ type: 'string', description, ...(maxLength ? { maxLength } : {}) });

// 结构化输出要求：每个对象 additionalProperties:false，所有字段都 required，不用 null。
const RESULT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['type', 'caption', 'observation', 'unsaid', 'people_count', 'memory', 'actions', 'question', 'time'],
  properties: {
    type: { type: 'string', enum: Object.keys(TYPES) },
    caption: str('图片目录里的一行，30 字以内', 80),
    observation: str('细看写下的观察，第三人称；粗看的类型可以很短', 400),
    unsaid: { type: 'array', maxItems: 3, items: str('她没说出口、但图里看得出的线索', 80) },
    people_count: { type: 'integer', minimum: 0, maximum: 50 },
    memory: {
      type: 'object',
      additionalProperties: false,
      required: ['save', 'kind', 'key', 'text'],
      properties: {
        save: { type: 'boolean' },
        kind: { type: 'string', enum: MEMORY_KINDS },
        key: { type: 'string', enum: MEMORY_KEYS },
        text: str('要进记忆的一两句；不存就给空字符串', 300),
      },
    },
    actions: {
      type: 'array',
      maxItems: 2,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['kind', 'text', 'why'],
        properties: {
          kind: { type: 'string', enum: ACTION_KINDS },
          text: str('要做的事', 120),
          why: str('从图里哪一点看出来的', 120),
        },
      },
    },
    question: {
      type: 'object',
      additionalProperties: false,
      required: ['subject', 'points', 'text', 'her_wrong'],
      properties: {
        her_wrong: { type: 'boolean', description: '图里她写的答案看得出是错的' },
        subject: str('科目；不是题目就给空字符串', 20),
        points: { type: 'array', maxItems: 5, items: str('知识点', 30) },
        text: str('把题目抄成文字；不是题目就给空字符串', 1500),
      },
    },
    time: {
      type: 'object',
      additionalProperties: false,
      required: ['looks_old', 'why'],
      properties: {
        looks_old: { type: 'boolean' },
        why: str('为什么觉得不是最近拍的；不觉得就给空字符串', 120),
      },
    },
  },
};

const FACE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['present', 'where'],
  properties: {
    present: { type: 'string', enum: PRESENT },
    where: str('她在图里哪个位置；不在就给空字符串', 60),
  },
};

const DIGEST_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['line'],
  properties: { line: str('一句话的近况', 120) },
};

// 一个够用的小校验器，只覆盖上面用到的 JSON Schema 子集
function validate(schema, value, at = '$') {
  const errs = [];
  const t = schema.type;
  if (t === 'object') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return [`${at} 应该是对象`];
    for (const k of schema.required || []) if (!(k in value)) errs.push(`${at}.${k} 缺了`);
    for (const k of Object.keys(value)) {
      if (!schema.properties[k]) { if (schema.additionalProperties === false) errs.push(`${at}.${k} 多余`); continue; }
      errs.push(...validate(schema.properties[k], value[k], `${at}.${k}`));
    }
  } else if (t === 'array') {
    if (!Array.isArray(value)) return [`${at} 应该是数组`];
    if (schema.maxItems !== undefined && value.length > schema.maxItems) errs.push(`${at} 超过 ${schema.maxItems} 项`);
    value.forEach((v, i) => errs.push(...validate(schema.items, v, `${at}[${i}]`)));
  } else if (t === 'string') {
    if (typeof value !== 'string') return [`${at} 应该是字符串`];
    if (schema.enum && !schema.enum.includes(value)) errs.push(`${at} 只能是 ${schema.enum.join('/')}`);
  } else if (t === 'integer') {
    if (!Number.isInteger(value)) return [`${at} 应该是整数`];
    if (schema.minimum !== undefined && value < schema.minimum) errs.push(`${at} 太小`);
    if (schema.maximum !== undefined && value > schema.maximum) errs.push(`${at} 太大`);
  } else if (t === 'boolean') {
    if (typeof value !== 'boolean') return [`${at} 应该是 true/false`];
  }
  return errs;
}

// 模型偶尔会把 JSON 包在说明文字或代码块里，取出第一个完整对象
function extractJson(text) {
  if (text && typeof text === 'object') return text;
  const s = String(text || '');
  const start = s.indexOf('{');
  if (start < 0) return null;
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) {
      try { return JSON.parse(s.slice(start, i + 1)); } catch { return null; }
    }
  }
  return null;
}

module.exports = { TYPES, MEMORY_KINDS, MEMORY_KEYS, ACTION_KINDS, PRESENT, RESULT_SCHEMA, FACE_SCHEMA, DIGEST_SCHEMA, validate, extractJson };
