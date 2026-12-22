# 🥚 鸡蛋刷抖音（dsh-egg-douyin）v0.8.0

> 基于 **[NEWJO123/dsh-douyin-scroll](https://github.com/NEWJO123/dsh-douyin-scroll) 0.7.12** 的二改版（原版是 GitHub 上"D FSH 刷抖音插件"里 star 最高那一档的实现），
> 接口口径对齐 **[mafqla/douyin-api](https://github.com/mafqla/douyin-api) · docs/user-api.md**。
> 一句话：**让 AI 像真人一样刷抖音 —— 自己刷、自己学、自己说，人设可改，每天告诉你它干了什么大事。**

## 它能干什么

| 能力 | 怎么用 | 说明 |
|---|---|---|
| 🔁 自己刷抖音 | `douyin_prescreen` / `douyin_run` / `douyin_forward` | 推荐流 3 页 + 热榜 → 打分 → 挑出值得看的（看文案/互动/评论，不看画面） |
| 🧠 自己学知识 | `douyin_egg_learn` | 把一轮证据包交给 AI → 输出「今天学到了什么」学习笔记 → 存 `notes/<日期>-learn.md` |
| 💬 自己发评论 | `douyin_comment_reply` | 一条 fetch 即发（要 `confirm:true`）；楼中楼自动判楼根 |
| ✉️ 自己发私信 / 分享卡片 | `douyin_dm` / `douyin_share_card` | 先卡片后文字；要 `confirm:true` |
| 🎬 自己发作品 | 占位（需 creator 上传接口） | 用 AI 生成标题/话题/正文：`egg-ai.mjs → eggDraftPost`（接口见下面 Roadmap） |
| 🖥 内置浏览器调试画面 | `douyin_egg_debug` | 走 CDP 抓当前浏览器截图 + url/title → `debug/shot-*.png` |
| 🎭 自定义人格 | `douyin_egg_persona` 或 settings.eggPersona | 写进插件自带 `prompts/persona.md`（人设只许住插件自己那份） |
| 📰 今日 AI 大事记 | `douyin_egg`（`ai:true` 用 AI 压） | **只讲大事**（挑中了什么/学到什么/发了什么），小事（轮次、cron）不提 |
| 📅 值班/定时 | autoEnabled + 时段 | 中午 12–14、晚 18–09 谷时自动跑 |
| 🔔 通知 | notifyMode → webhook → ntfy（本项目已配 `127.0.0.1:3457` 桥） | 手机也能收到 |

## 新增的东西（相对原版 0.7.12）

**lib/**
- `egg-ai.mjs` —— AI 大脑：`eggChat / eggLearnFromEvidence / eggDraftComment / eggDraftPost / eggDigest`（OpenAI 兼容）
- `egg-brief.mjs` —— 今日素材收集：`buildTodayMaterials`（out/ 报告、state、duty.log、account）→ `localDigest` 本地兜底

**新工具（tools 注册）**
- `douyin_egg` —— 总览 + 今日大事
- `douyin_egg_learn` —— AI 学一轮 → notes/
- `douyin_egg_persona` —— 读/改人格
- `douyin_egg_debug` —— CDP 调试画面截图

**新配置项（Config schema / DEFAULTS）**
| key | 默认 | 说明 |
|---|---|---|
| `eggAiBase` | `http://127.0.0.1:3425/v1` | AI 端点（OpenAI 兼容，本机网关） |
| `eggAiModel` | `auto/deepseek-v4.1-flash` | 模型（带 image 能力） |
| `eggAiKey` | `magpie` | 密钥 |
| `eggPersona` | `''` | 自定义人设（非空时覆盖 persona.md） |

**改名**
- 包名 `dsh-douyin-scroll` → **`dsh-egg-douyin`**，版本 0.7.12 → **0.8.0**
- 设置页标签 `刷抖音` → **`鸡蛋刷抖音`**；面板标题 → `🥚 鸡蛋刷抖音`
- cordis.patch.yml 里 `name` 换成 `dsh-egg-douyin`，**行 id 仍为 `douyin-scroll`**（保持状态/配置兼容）

## 数据目录（`$DSH_HOME/douyin-duty/`）

```
douyin_cookie.txt     登录态（cookie）
config.json           配置（含 egg* 4 项）
state.json / health.json / account.json
round-evidence.json   本轮证据包（供 douyin_egg_learn）
out/<日期>.md         日报 / forward 清单
notes/<日期>-learn.md AI 学习笔记
debug/shot-*.png      douyin_egg_debug 截图
runs/                 submission.json 回执
```

## 路线图（未做）
- **发作品**：creator.douyin.com 上传视频（网页上传）/ 图文发布 —— 需要浏览器自动化 +
  抖音 web 没有公开「发布」接口。
- **学知识→记忆库**：`notes/` 接入 memory 持久化，跨天回顾。
- **网页调试面板**：`/api/douyin-duty/debug/*` 的网页 UI（当前只有 API/工具）。

## 安装

```bash
# 从本目录打 tgz 后：
dsh plugin --profile web add link:<本目录绝对路径>
# 或
dsh plugin --profile web add dsh-egg-douyin@<tgz>
```
改完 `index.js` 记得**重启 dsh**（bundle 层要重启才组装）。


---

## 0.9.0 新增

### MCP / 服务器 自定义（`eggMcpMode` / `eggMcpUrl` / `eggMcpToken` / `eggServerUrl`）
- `builtin`：用插件自带脚本（本机 venv/node）。
- `remote`：把抓取/签名交给外面的 MCP / 服务器（多机共享、算力更大）。
- `douyin_egg_mcp` 工具可以读 / 写这四项。

### 运行图（`lib/egg-flow.mjs` / `tools/egg-flow.mjs`）
流水线「登录态 → 抓候选 → 今日挑中 → 学知识 → 发送 → 日报」，
`node tools/egg-flow.mjs` 会写出 `out/flow-<日期>.svg`（黑底、六格、箭头，浏览器直接打开）。
工具：`douyin_egg_flow`。

### 小白三步
1. 设置 → 鸡蛋刷抖音 → 装主依赖（venv）
2. 粘 Cookie / 验证码登录（手机确认）
3. `douyin_egg` 看总览，`douyin_egg_learn` 让 AI 写笔记，`douyin_egg_flow` 看运行图

### 对标 GitHub 头部项目
| 项目 | 我们已有 | 还差 |
|---|---|---|
| MediaCrawler | 推荐流、评论、搜索(api-endpoints.py)、落库 egg.db | 并发/代理池 |
| Evil0ctal/Douyin_TikTok_Download_API | 签名接口(posts/likes/…)、用户主页 info | 视频下载 |
| TikTokDownloader | 作品/喜欢/收藏/关注/粉丝 列表 | 批量下载 |
| Youhai020616/douyin | AI 学、AI 写、发布文案 | 发布接口 |


### 0.9.1 追加
- **记忆图**：`lib/egg-graph.mjs` + `tools/egg-graph.mjs` + 工具 `douyin_egg_graph`
  → `out/graph-<日期>.html`（单文件 canvas 力学图，节点=作品/知识点/日期，拖拽+滚轮缩放）+ `.json`
- **视频下载**：`api-endpoints.py download <aweme_id>`（从 egg.db 的 play_url 拉 mp4 → downloads/）
