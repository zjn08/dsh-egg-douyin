/**
 * lib/egg-flow.mjs —— 鸡蛋刷抖音 · 「运行图」数据 + SVG 渲染
 * ============================================================================
 * 一条流水线：登录 → 抓候选 → 打分 → 挑选 → 学知识 → 发送 → 日报
 * 数据全部来自磁盘（state.json / health.json / round-evidence.json / notes / out），
 * 不编数：没有就是 0 / 未知。
 *
 * 输出：{ nodes:[{key,label,value,state}], edges:[], generatedAt }
 * 以及 renderFlowSvg(data) → 一段 <svg>（可存成 out/flow-<日期>.svg 打开看）
 */
import { existsSync, readFileSync, readdirSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const J = (p) => { try { return JSON.parse(readFileSync(p, 'utf8')) } catch { return null } }

export function buildFlowData(home) {
  const state = J(join(home, 'state.json')) || {}
  const health = J(join(home, 'health.json')) || {}
  const ev = J(join(home, 'round-evidence.json')) || {}
  const acct = J(join(home, 'account.json')) || {}
  const today = new Date().toISOString().slice(0, 10)

  let reports = 0
  try { reports = readdirSync(join(home, 'out')).filter((f) => f.endsWith('.md') && f.includes(today)).length } catch { /* 没报告 */ }
  let notes = 0
  try { notes = readdirSync(join(home, 'notes')).filter((f) => f.includes(today)).length } catch { /* 没笔记 */ }

  const n = (v) => (v === undefined || v === null ? '—' : v)
  const nodes = [
    { key: 'login', label: '登录态', value: health.loggedIn ? `在线 · ${acct.nick || '?'}` : '未登录', state: health.loggedIn ? 'ok' : 'bad' },
    { key: 'candidates', label: '抓候选', value: n(ev.count ?? (ev.list || []).length), state: (ev.count || 0) ? 'ok' : 'idle' },
    { key: 'pick', label: '今日挑中', value: n(state.picked ?? 0), state: (state.picked || 0) ? 'ok' : 'idle' },
    { key: 'learn', label: '学知识', value: notes ? `${notes} 篇笔记` : '还没学', state: notes ? 'ok' : 'idle' },
    { key: 'send', label: '发送', value: state.lastRunAt ? '上一轮已跑' : '—', state: state.lastRunAt ? 'ok' : 'idle' },
    { key: 'report', label: '日报', value: reports ? `${reports} 份` : '还没出', state: reports ? 'ok' : 'idle' },
  ]
  const edges = []
  for (let i = 0; i < nodes.length - 1; i++) edges.push({ from: nodes[i].key, to: nodes[i + 1].key })
  return { generatedAt: new Date().toISOString(), today, nodes, edges, running: Boolean(state.dutyRunning || state.roundActive) }
}

/** 极简 SVG 运行图：6 个方块 + 箭头（无外部依赖，浏览器直接能开） */
export function renderFlowSvg(d) {
  const W = 1120, H = 260, bw = 160, bh = 78, gap = 36, y = 90
  const color = (s) => (s === 'ok' ? '#22c55e' : s === 'bad' ? '#ef4444' : '#94a3b8')
  let x = 24
  let boxes = ''
  let arrows = ''
  const pos = {}
  for (const n of d.nodes) {
    pos[n.key] = x
    const c = color(n.state)
    boxes += `<g><rect x="${x}" y="${y}" width="${bw}" height="${bh}" rx="12" fill="#0f172a" stroke="${c}" stroke-width="2"/>
<text x="${x + bw / 2}" y="${y + 26}" text-anchor="middle" fill="#e2e8f0" font-size="15" font-family="sans-serif">${esc(n.label)}</text>
<text x="${x + bw / 2}" y="${y + 56}" text-anchor="middle" fill="${c}" font-size="14" font-family="sans-serif">${esc(String(n.value))}</text></g>`
    x += bw + gap
  }
  for (const e of d.edges) {
    const x1 = pos[e.from] + bw, x2 = pos[e.to]
    arrows += `<line x1="${x1}" y1="${y + bh / 2}" x2="${x2 - 8}" y2="${y + bh / 2}" stroke="#64748b" stroke-width="2" marker-end="url(#a)"/>`
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<defs><marker id="a" markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="#64748b"/></marker></defs>
<rect width="${W}" height="${H}" fill="#020617"/>
<text x="24" y="38" fill="#f8fafc" font-size="20" font-family="sans-serif">🥚 鸡蛋刷抖音 · 运行图 ${esc(d.today)}</text>
<text x="24" y="64" fill="#94a3b8" font-size="13" font-family="sans-serif">生成于 ${esc(d.generatedAt)} · ${d.running ? '🟢 正在跑' : '⚪ 空闲'}</text>
${arrows}${boxes}
</svg>`
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))

/** 写一份 out/flow-<日期>.svg，返回路径 */
export function writeFlowSvg(home, dateStr = new Date().toISOString().slice(0, 10)) {
  const d = buildFlowData(home)
  const dir = join(home, 'out'); mkdirSync(dir, { recursive: true })
  const f = join(dir, `flow-${dateStr}.svg`)
  writeFileSync(f, renderFlowSvg(d), 'utf8')
  return { file: f, data: d }
}
