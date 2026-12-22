/**
 * lib/egg-ai.mjs —— 鸡蛋刷抖音 · AI 大脑出口（OpenAI 兼容 Chat Completions）
 * ============================================================================
 * 默认走本机网关（http://127.0.0.1:3425/v1，与 phone-pilot/vision 同一个），
 * 也可在设置里改成任意 OpenAI 兼容端点（DeepSeek / 火山 / 自建…）。
 *
 * 只用 Node 自带 fetch —— 不引第三方依赖。
 * 任何失败都**返回 {ok:false,error}**（不抛），让上层决定要不要降级。
 */
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'

export const EGG_AI_DEFAULTS = {
  baseUrl: 'http://127.0.0.1:3425/v1',
  model: 'auto/deepseek-v4.1-flash',
  apiKey: 'magpie',
}

function pick(cfg = {}) {
  const baseUrl = String(cfg.eggAiBase || process.env.EGG_AI_BASE || EGG_AI_DEFAULTS.baseUrl).replace(/\/+$/, '')
  const model = String(cfg.eggAiModel || process.env.EGG_AI_MODEL || EGG_AI_DEFAULTS.model)
  const apiKey = String(cfg.eggAiKey || process.env.EGG_AI_KEY || EGG_AI_DEFAULTS.apiKey)
  return { baseUrl, model, apiKey }
}

/** 调一次 chat/completions（不带流式）。 */
export async function eggChat({ messages, cfg = {}, temperature = 0.7, maxTokens = 1200, timeoutMs = 90_000 } = {}) {
  const { baseUrl, model, apiKey } = pick(cfg)
  if (!Array.isArray(messages) || !messages.length) return { ok: false, error: 'messages 为空' }
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ model, messages, temperature, max_tokens: maxTokens }),
      signal: ctrl.signal,
    })
    clearTimeout(timer)
    const text = await res.text().catch(() => '')
    if (!res.ok) return { ok: false, error: `HTTP ${res.status} ${text.slice(0, 200)}` }
    let j
    try { j = JSON.parse(text) } catch { return { ok: false, error: 'AI 返回不是 JSON: ' + text.slice(0, 200) } }
    const content = j?.choices?.[0]?.message?.content || ''
    return { ok: true, content, model: j?.model || model, usage: j?.usage || null }
  } catch (e) {
    clearTimeout(timer)
    return { ok: false, error: String(e?.message ?? e) }
  }
}

/** 「学一轮」：把证据包压成可读的学习笔记（结构化 Markdown）。 */
export async function eggLearnFromEvidence({ evidence, persona = '', cfg = {}, dateStr = '' }) {
  const pack = JSON.stringify(evidence).slice(0, 12000)
  const sys = [
    '你是「鸡蛋刷抖音」的 AI 大脑。',
    persona ? `人设：${persona}` : '',
    '任务：阅读今天这轮抖音证据包（标题/作者/互动数据/高赞评论），提炼真正值得学的 3-6 条知识，',
    '输出 Markdown：## 今天学到了什么 / ### 知识点（每条：是什么 + 为什么有用 + 可信度）/ ### 一条可复用的表达 or 钩子 / ### 我不确定的。',
    '规则：不要罗列所有视频；小事不提，只写大事和新知识。引用数字要准确。',
  ].filter(Boolean).join('\n')
  const user = `日期：${dateStr || new Date().toISOString().slice(0, 10)}\n证据包：\n${pack}`
  const r = await eggChat({ messages: [{ role: 'system', content: sys }, { role: 'user', content: user }], cfg, temperature: 0.4, maxTokens: 1500 })
  if (!r.ok) return r
  return { ok: true, markdown: r.content, usage: r.usage }
}

/** 让 AI 决定要不要评论 / 写什么评论（只给建议，发不发由 confirm 闸决定）。 */
export async function eggDraftComment({ evidence, persona = '', cfg = {}, style = '真诚、不尬吹、有信息量' }) {
  const pack = JSON.stringify(evidence).slice(0, 8000)
  const sys = `你是「鸡蛋刷抖音」的 AI 大脑，人设：${persona || '一个会认真看内容的普通中国人'}。\n风格要求：${style}\n给我读到的这条视频，写一条 10-40 字的中文评论（不吹不黑，不要说自己是 AI）。只输出评论正文，不要引号。`
  const r = await eggChat({ messages: [{ role: 'system', content: sys }, { role: 'user', content: pack }], cfg, temperature: 0.8, maxTokens: 200 })
  if (!r.ok) return r
  return { ok: true, draft: String(r.content || '').trim().slice(0, 200) }
}

/** 给「发布作品」润色文案（标题 + 话题标签）。 */
export async function eggDraftPost({ idea, persona = '', cfg = {} }) {
  const sys = `你是「鸡蛋刷抖音」的 AI 大脑，人设：${persona || '一个爱分享的普通人'}。\n把一个想法写成抖音作品文案：第一行是标题（≤20字），第二行是 3-6 个 #话题，然后 2-3 行正文。只输出文案。`
  const r = await eggChat({ messages: [{ role: 'system', content: sys }, { role: 'user', content: String(idea || '').slice(0, 2000) }], cfg, temperature: 0.8, maxTokens: 500 })
  if (!r.ok) return r
  return { ok: true, text: String(r.content || '').trim() }
}

/** 今天大事记：把当天素材压成「大事 3 条以内」（小事不提）。 */
export async function eggDigest({ materials, cfg = {}, dateStr = '' }) {
  const sys = [
    '你是「鸡蛋刷抖音」的 AI 大脑，要写「今日 AI 做了什么」的简报。',
    '规则：只讲大事（挑中了什么、学到什么新知识、发了什么评论/作品、账号状态变化），',
    '小事不提（比如跑了几轮、cron、日志）。**最多 5 条**，每条一句话，可带 1 个数字或链接。',
  ].join('\n')
  const r = await eggChat({ messages: [{ role: 'system', content: sys }, { role: 'user', content: `日期 ${dateStr}\n素材：\n${String(materials).slice(0, 12000)}` }], cfg, temperature: 0.4, maxTokens: 700 })
  if (!r.ok) return r
  return { ok: true, text: String(r.content || '').trim() }
}

/** 从 stateDir 里读 persona（如果有 prompts/persona.md 或 stateDir/persona.txt）。 */
export function readPersona(stateDir, pluginDir) {
  // 三层（与插件主链路一致）：① $DOUYIN_HOME/persona.md ② 插件 prompts/persona.md ③ persona.default.md
  for (const f of [join(stateDir, 'persona.md'), join(pluginDir || '', 'prompts', 'persona.md'), join(pluginDir || '', 'prompts', 'persona.default.md')]) {
    try {
      if (existsSync(f)) { const s = readFileSync(f, 'utf8').trim(); if (s) return s.slice(0, 3000) }
    } catch { /* ignore */ }
  }
  return ''
}
