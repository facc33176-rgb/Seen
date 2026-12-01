# Seen

让陪伴型 AI 看懂她发来的每一张图：细心地看，安静地记，偶尔替她做点事。

[English](#english)

> **禁止商用，转载和改用须署名、不得冒充原创。** 许可证是 [PolyForm Noncommercial 1.0.0](LICENSE)，不是 MIT，详见文末[许可](#许可)。
>
> 可选的认脸功能推荐配合 [InsightFace](https://github.com/deepinsight/insightface) 使用。Seen 不附带它的模型，需要自己下载；它的预训练模型仅限非商业用途，详见文末[致谢](#致谢)。

<p>
  <img src="docs/img/wall.png" width="260" alt="照片墙">
  <img src="docs/img/detail.png" width="260" alt="一张聊天截图：看到的、记进记忆的、想替她做的">
  <img src="docs/img/question.png" width="260" alt="题目进题库，看出她算错了">
</p>

<sub>截图里全是现画的假图，用 `npm run demo` 就能在本机看到同样的页面。</sub>

它不是相册，也不是给图片打标签的工具。多数照片它只默默记一句，方便以后搜；只有真正值得记住的才进长期记忆；看出她没说出口的事（穿少了、很晚才吃饭、药快吃完了），才交出一条「想替她做的事」，由陪伴那边决定怎么说、怎么做。

## 它会做什么

收到一张图 → 交给看图模型（结构定死的 JSON）→ 按规则再卡一遍 → 分两层存：

| 层 | 放什么 | 用来 |
| --- | --- | --- |
| 图片目录 | 每张图一行：日期、类型、一句话、细看的观察 | 搜索、照片墙；多了也不碍事 |
| 记忆 | 只放值得记住的一两句 | 给陪伴那边翻记忆 |
| 题库 | 题目抄成文字 + 科目 + 知识点，看得出她算错了会标出来 | 「这题和之前哪道像」，本地比对，不调模型 |
| 行动 | 天气、提醒、待办、买东西、关心、问一句 | 交给陪伴那边去做，同类事有冷却期 |

按类型的规矩（模型说了不算，`src/rules.js` 最后再卡）：

- 题目：永远不进记忆，进题库。
- 聊天截图：不描述截图，只记里面和她有关的事（谁约她、定了什么）。
- 梗图：没配话就只进目录；配了「这就是我」才记，记的是她的状态，不是图。
- 风景：只有新地方、出去玩才进记忆。
- 她自己：发型、发色、穿搭等变化进记忆，不评价长相。
- 合照：记「和谁干了什么」，不记别人长相。
- 吃的：只进目录。
- 单据：只记类别，长串数字一律抹掉。
- 看着不像最近拍的：记忆里注明，必要时问一句。

## 两个开关、两个按钮

- **自动记**（默认关）：开着时每张图都看；关着时只看她长按「记下这张图」的。
- **记下这张图**：不管类型，一定进记忆。
- **这条别记**：图、目录、记忆、题库、行动一起删，哪儿都不留，并通知陪伴那边删掉它那边的副本。

## 看图模型

按 `SEEN_PROVIDERS` 的顺序试，前一条不通再走下一条：

| 名字 | 是什么 | 花钱 |
| --- | --- | --- |
| `claude-cli` | 本机 `claude -p`，走 Claude 订阅；用 `--json-schema` 把输出框死，不给任何工具，不留会话 | 只占订阅额度 |
| `anthropic` | Claude API（需 `npm i @anthropic-ai/sdk` 和 `ANTHROPIC_API_KEY`） | 按量，默认每天最多 20 张 |
| `openai` | OpenAI 兼容的中转站 | 按量，默认每天最多 20 张 |
| `fixture` | 假模型，按图片返回写好的答案 | 不花钱，测试用 |

默认模型 `claude-sonnet-5-5`。结构不合格会让同一个模型重来一次；都不行就只记「有张图（没看成）」，以后可以点重试。

## 跑起来

需要 Node 22.5+（用 Node 自带的 SQLite，没有必装依赖）。

```bash
SEEN_TOKEN=换成你自己的口令 npm start
```

打开 `http://127.0.0.1:3210` 就是照片墙。只想先看看长什么样：`npm run demo`，用假图和写好的答案起一个照片墙，不调模型、不花钱。页面用相对路径，可以挂在别的服务的子路径下（例如反代到 `/seen/`）。不在本机监听时必须设 `SEEN_TOKEN`。

常用环境变量（全部见 `src/config.js`）：

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `SEEN_PORT` / `SEEN_HOST` | 3210 / 127.0.0.1 | |
| `SEEN_TOKEN` | 空 | 接口口令（`Authorization: Bearer`） |
| `SEEN_DATA_DIR` | `./data` | 数据库和图片放哪 |
| `SEEN_PROVIDERS` | `claude-cli` | 例：`claude-cli,openai` |
| `SEEN_OWNER_NAME` / `SEEN_COMPANION_NAME` | 她 / 我 | 只用在提示词里 |
| `SEEN_AUTO` | 关 | 自动记的初始值（之后在照片墙上切） |
| `SEEN_WEBHOOK` / `SEEN_WEBHOOK_TOKEN` | 空 | 看完、删掉时通知陪伴那边 |
| `SEEN_TIDEMARK_URL` / `SEEN_TIDEMARK_TOKEN` | 空 | 直接把记忆写进 [Tidemark](#和-tidemark-一起用)，例 `http://127.0.0.1:8765` |
| `SEEN_FACES` | off | `off` / `reference` / `command`，见 [docs/人脸.md](docs/人脸.md) |
| `SEEN_EXTERNAL_ROOT` | 空 | 允许「只记位置不复制」的目录（逗号分隔）。收图时给 `{path}`，Seen 直接读原图，删记录不删原图 |
| `SEEN_FACE_CMD` | 空 | command 模式的认脸命令：标准输入是图，标准输出是 JSON |
| `SEEN_CLAUDE_TOKEN_FILE` | 空 | 订阅长期令牌所在的私密文件（`{"token":"..."}`），只交给 `claude` 子进程 |

装了 `sharp` 会把图缩到长边 1568 像素再给模型（省额度，也能看 HEIC）；没装就原图，太大的会拒。

## 接口

都要带口令（看图片可以用 `?t=口令`）。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/photos` | 收图。请求体直接放图片，参数放查询串：`text`（她配的话）、`source`、`remember=1`、`wait=1`（等看完再回）；也收 JSON `{image: base64, text, ...}`，或 `{path, text, ...}`（原图在 `SEEN_EXTERNAL_ROOT` 里时只记位置，不复制） |
| GET | `/api/photos` | 照片墙列表：`type`、`q`（搜目录、观察、配话、记忆）、`before`、`limit` |
| GET | `/api/photos/:id` | 一张图的全部：目录、记忆、行动、题库、像的题 |
| GET | `/api/photos/:id/image` | 原图 |
| POST | `/api/photos/:id/remember` | 记下这张图 |
| DELETE | `/api/photos/:id` | 这条别记 |
| DELETE | `/api/photos?source=...` | 按来源删（聊天里删了那条消息时用） |
| POST | `/api/photos/:id/retry` | 没看成的再看一次 |
| POST | `/api/questions/:id/wrong` | `{wrong: true/false}` |
| GET | `/api/memories`、`/api/actions` | 记忆、还没做的行动 |
| POST | `/api/actions/:id` | `{status: done/dropped}` |
| POST | `/api/digest` | 看最近三天，写一句近况（适合并进每晚的日记任务） |
| GET/PUT | `/api/settings` | `{auto}` |
| GET/POST/DELETE | `/api/faces`、`/api/faces/:id` | 她的参考照（只认她一个人） |

Webhook 收到的是 `{event: "seen", photo, memory, actions, question, similar}` 或 `{event: "forget", photoId, source, memoryIds}`。

## 测试和考卷

```bash
npm test          # 假模型跑全部规则和流程，不花钱
npm run eval      # 真模型考 eval/cases.json，对答案
```

`eval/images/` 里的图全是现画的假图。自己的照片放 `eval/private/`（不进仓库），写一份同样格式的 `cases.json`，用 `node eval/run.js --cases eval/private/cases.json` 考。

## 和 Tidemark 一起用

[Tidemark](https://github.com/facc33176-rgb/Tidemark-anchor-memory-) 是我们的另一个开源项目：给陪伴型 AI 用的长期记忆库（会召回、会联想、常被想起的越来越容易浮现）。Seen 负责看图，Tidemark 负责记住，两个一起用，就不用自己写 webhook 接收端：

```bash
SEEN_TIDEMARK_URL=http://127.0.0.1:8765 SEEN_TOKEN=换成你自己的口令 npm start
```

- 值得记住的图，记忆写进 Tidemark（`POST /api/store`），tag 带 `seen,photo` 和类型；她长按记下的存成长期（tier long）。
- 一张图在 Tidemark 里最多一条，编号固定为 `seen-p<图片编号>`：重看会覆盖，重看后不该记了会删掉，不会越存越多。
- 「这条别记」时 Tidemark 那条一起删（`POST /api/remove`，进 Tidemark 的回收站）。
- 之后在对话里用 Tidemark 的 `/api/recall` 或 MCP，照片里的事会和聊天里的事一起被想起。
- Tidemark 本身没有登录验证，保持只听本机；前面套了带口令的反代时再设 `SEEN_TIDEMARK_TOKEN`。
- Tidemark 连不上不影响看图，只在日志里记一句。

webhook 和 Tidemark 可以同时开。

## 接进你自己的陪伴服务

见 [docs/接进陪伴服务.md](docs/接进陪伴服务.md)：转图、这条别记、收 webhook、照片墙反代、每晚近况、认脸、订阅令牌。

## 致谢

- **[InsightFace](https://github.com/deepinsight/insightface)**：认脸（`SEEN_FACES=command`）推荐用它的 buffalo_s 小模型做人脸检测和向量比对，我们自己就是这么用的。InsightFace 的代码是 MIT 许可，但**预训练模型只许非商业研究使用**；商用请先取得 InsightFace 的授权，或换成许可允许商用的模型。Seen 仓库不包含任何 InsightFace 的代码或模型。

## 隐私

- 仓库里没有任何钥匙、口令、真实照片。
- 图片和数据库只在你自己的机器上（`data/`，已忽略）。
- 「这条别记」是真删。
- 人脸只注册她一个人，不存别人的脸。

## 许可

[PolyForm Noncommercial 1.0.0](LICENSE)。

- **禁止商用**：个人、学习、研究、非营利用途可以用、可以改、可以分享；任何商业用途（卖钱、接单、放进收费产品或服务）都不行。想商用请先联系我们。
- **禁止抄袭**：转载、改写、二次发布都必须保留 LICENSE 文件和开头那行 `Required Notice`（出处），写明是在 Seen 基础上改的，不得冒充原创。
- 0.1.0 那一版发布时用的是 MIT，从这一版起改为 PolyForm Noncommercial。

---

## English

**Seen** gives an AI companion eyes for the photos its person sends: look carefully, remember quietly, and occasionally do something for them.

It is not a photo album or a tagging tool. Every photo gets one catalog line for search and the photo wall; only what is genuinely worth remembering goes into long-term memory; and when a photo reveals something left unsaid (dressed too lightly, eating at midnight, medicine running out) it produces a suggested *action* that the companion decides how to act on.

- **Vision providers, tried in order:** local `claude -p` on a Claude subscription (output locked to a JSON schema, no tools, no session), the Claude API, any OpenAI-compatible endpoint, or a fixture model for tests.
- **Per-type rules** (`src/rules.js`) have the final say: homework goes to a question bank and never to memory; chat screenshots record only what concerns her; memes are remembered only when she says "this is me"; numbers on documents are scrubbed; other people's looks are never recorded.
- **Two switches:** *auto* (off by default — only photos she long-presses are looked at) and *remember this* / *forget this*. Forget is a real delete, cascading to every table and notifying the companion via webhook.
- **Optional face check** that recognises only her, via a local command (e.g. InsightFace on your own server); no other faces are stored.
- **Zero required dependencies:** Node 22.5+ with built-in SQLite. `sharp` and `@anthropic-ai/sdk` are optional.

```bash
npm run demo                      # offline demo with fake images, no model calls
SEEN_TOKEN=your-token npm start   # real thing, http://127.0.0.1:3210
npm test                          # rules and flows with a fake model
```

**Acknowledgements:** the optional face check is designed to work with [InsightFace](https://github.com/deepinsight/insightface) (we use its buffalo_s model). Seen does not bundle any InsightFace code or models. InsightFace code is MIT-licensed, but its pretrained models are for **non-commercial research use only** — obtain a licence from InsightFace or use a commercially licensed model for commercial use.

**Works with [Tidemark](https://github.com/facc33176-rgb/Tidemark-anchor-memory-)**, our long-term memory server for AI companions: set `SEEN_TIDEMARK_URL=http://127.0.0.1:8765` and memories from photos are stored there directly (one entry per photo, id `seen-p<photo id>`, removed again on *forget*), so they surface in recall alongside chat memories.

Configuration is entirely through environment variables (see `src/config.js`). The UI, prompts and docs are in Chinese; the prompts can be adapted to other languages in `src/prompt.js`.

**License:** [PolyForm Noncommercial 1.0.0](LICENSE) — **no commercial use**; any redistribution or derivative must keep the LICENSE and the `Required Notice` line and credit Seen as the source. (Release 0.1.0 was published under MIT; later versions are PolyForm Noncommercial.)
