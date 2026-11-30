'use strict';
// 看图模型可插拔：按 SEEN_PROVIDERS 的顺序排，前一条不通再走下一条。
const makers = {
  'claude-cli': cfg => require('./claude-cli').create(cfg.claudeCli),
  anthropic: cfg => require('./anthropic').create(cfg.anthropic),
  openai: cfg => require('./openai').create(cfg.openai),
  fixture: cfg => require('./fixture').create({ file: cfg.fixtureFile }),
};
function build(cfg) {
  return cfg.providers.map(name => {
    if (!makers[name]) throw Error('不认识的看图模型：' + name);
    return makers[name](cfg);
  });
}
module.exports = { build, makers };
