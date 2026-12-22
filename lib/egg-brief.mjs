/**
 * lib/egg-brief.mjs —— 鸡蛋刷抖音 · 「今日 AI 干了什么」素材收集
 * ============================================================================
 * 它不调 AI，只负责把「今天的痕迹」从磁盘捞出来，交给 egg-ai.mjs 的 eggDigest 去压成大事。
 * 数据来源（都在 $DOUYIN_HOME）：
 *   out/<日期>.md / out/forward-<日期>*.md  —— 当天报告
 *   state.json                              —— 今天挑了几条 / 跑了几轮
 *   duty.log                                —— 日志（只取当天的行，截前 4000 字）
 *   runs/*.submission.json                  —— 结构化回执（有没有发评论等）
 * 规则：小事不提（轮次、cron）——只把「报告里的推荐条目」「非零的发送/评论」「账号」当素材。
 */
import { readdirSync, readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'

export function todayStr(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

function read(p, cap = 4000) {
  try { return readFileSync(p, 'utf8').slice(0, cap) } catch { return '' }
}

/** 把当天所有报告里「### <id>」下面的头两行抽出来（真正的"刷到了什么"）。 */
export function extractPicks(text) {
  const out = []
  const lines = String(text || '').split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const m = /^###\s+(\d+)\s*$/.exec(lines[i])
    if (!m) continue
    const title = (lines[i + 1] || '').replace(/^-\s*/, '').trim().slice(0, 120)
    const meta = (lines[i + 2] || '').replace(/^-\s*/, '').trim().slice(0, 120)
    if (title) out.push({ id: m[1], title, meta })
  }
  return out.slice(0, 20)
}

/** 组装「今天」的素材文本（给 AI 压缩用）。 */
export function buildTodayMaterials(home, dateStr = todayStr()) {
  const parts = []
  let files = []
  try { files = readdirSync(join(home, 'out')).filter((f) => f.includes(dateStr)).slice(0, 6) } catch { /* 没报告 */ }

  const picks = []
  for (const f of files) {
    const t = read(join(home, 'out', f), 8000)
    if (t) parts.push(`# ${f}\n${t.slice(0, 2500)}`)
    picks.push(...extractPicks(t).map((x) => ({ ...x, from: f })))
  }

  let state = {}
  try { state = JSON.parse(read(join(home, 'state.json'), 4000) || '{}') } catch { /* ignore */ }
  const hist = []
  try {
    const rd = join(home, 'runs')
    for (const f of readdirSync(rd).slice(-12)) {
      if (!f.endsWith('.submission.json')) continue
      try {
        const j = JSON.parse(read(join(rd, f), 4000))
        if (j && (j.commented || j.posted || j.sent || j.picks?.length)) hist.push({ file: f, ...j })
      } catch { /* ignore */ }
    }
  } catch { /* ignore */ }

  // duty.log 只取「当天 + 大事词」的行
  const logText = read(join(home, 'duty.log'), 60000)
  const dayLines = logText.split(/\r?\n/).filter((l) => l.includes(dateStr) && /刷抖音结束|挑到|评论|作品|登录|扫码|发布/.test(l)).slice(-10)

  const acct = (() => { try { return JSON.parse(read(join(home, 'account.json'), 400)) } catch { return null } })()
  return {
    dateStr,
    files,
    picks: picks.slice(0, 20),
    state: { day: state.day, picked: state.picked, count: state.count },
    hist, dayLines, acct,
    materials: parts.join('\n\n'),
  }
}

/** 没 AI 时的本地兜底「大事记」（不调模型也能给你一条可读的）。 */
export function localDigest(m) {
  const lines = []
  if (m.acct?.nick) lines.push(`账号：${m.acct.nick}（${m.acct.alive ? '在线' : '登录过期'}）`)
  if (m.picks.length) {
    lines.push(`今天挑中 ${m.picks.length} 条：`)
    for (const p of m.picks.slice(0, 5)) lines.push(`  · ${p.title}（${p.meta || p.id}）`)
  } else lines.push('今天还没挑中内容。')
  for (const l of m.dayLines.slice(-3)) lines.push('· ' + l.replace(/^\S+\s+/, '').slice(0, 100))
  return lines.join('\n')
}
