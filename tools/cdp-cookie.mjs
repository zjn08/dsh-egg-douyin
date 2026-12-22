#!/usr/bin/env node
/**
 * tools/cdp-cookie.mjs —— 从「已经在跑的浏览器」里捞抖音 Cookie（安卓 / 无桌面 Chrome 时用）
 * ============================================================================
 * 背景：安卓上没有可 spawn 的 chrome 可执行文件；但手机上的 Edge 暴露了
 * chrome_devtools_remote，经 adb forward tcp:9334 之后 9334 上就是一个现成的 CDP。
 * 本脚本连上去 Network.getAllCookies，把 douyin 域下的 cookie 写回 douyin_cookie.txt。
 *
 * 用法: node tools/cdp-cookie.mjs [--port 9334] [--json]
 * 退出码 0 = 写成功；2 = 没连上 / 没找到已登录的 sessionid
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { homeDir } from '../lib/paths.mjs'

const HOME = homeDir()

const argPort = (() => {
  const i = process.argv.indexOf('--port')
  return i > 0 ? Number(process.argv[i + 1]) : 0
})()

async function alive(port) {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(1200) })
    return r.ok
  } catch { return false }
}

async function pickPort() {
  if (argPort) return argPort
  try {
    const rt = JSON.parse(readFileSync(join(HOME, 'runtime.json'), 'utf8'))
    if (rt.cdpPort && await alive(Number(rt.cdpPort))) return Number(rt.cdpPort)
  } catch { /* ignore */ }
  for (let p = 9334; p < 9374; p++) if (await alive(p)) return p
  return 0
}

async function main() {
  const port = await pickPort()
  if (!port) { console.log(JSON.stringify({ ok: false, error: '没有活着的 CDP 端口（9334–9373 扫了一遍）' })); process.exit(2) }
  const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
  const page = (list || []).find((t) => t.type === 'page' && String(t.url || '').includes('douyin'))
    || (list || []).find((t) => t.type === 'page')
  if (!page) { console.log(JSON.stringify({ ok: false, error: 'CDP 上没有可用 page target' })); process.exit(2) }

  // webSocketDebuggerUrl 里 host 是 localhost（没带端口）→ 改写成 127.0.0.1:port
  const u = new URL(page.webSocketDebuggerUrl)
  const wsUrl = `ws://127.0.0.1:${port}${u.pathname}${u.search}`

  const got = await new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl)
    const timer = setTimeout(() => { try { ws.close() } catch {} ; reject(new Error('CDP WebSocket 超时')) }, 15000)
    let id = 0
    ws.addEventListener('open', () => {
      ws.send(JSON.stringify({ id: ++id, method: 'Network.getAllCookies', params: {} }))
    })
    ws.addEventListener('message', (e) => {
      try {
        const m = JSON.parse(e.data)
        if (m.id === 1 && m.result) { clearTimeout(timer); ws.close(); resolve(m.result.cookies || []) }
      } catch { /* ignore */ }
    })
    ws.addEventListener('error', () => { clearTimeout(timer); reject(new Error('CDP WebSocket 连接失败')) })
  })

  const jar = {}
  for (const c of got) {
    const d = String(c.domain || '')
    if (d.includes('douyin')) jar[c.name] = c.value || ''
  }
  if (!jar.sessionid && !jar.sessionid_ss) {
    console.log(JSON.stringify({ ok: false, error: '浏览器里没有抖音登录态（sessionid 缺失）', keys: Object.keys(jar).length }))
    process.exit(2)
  }
  const line = Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ')
  writeFileSync(join(HOME, 'douyin_cookie.txt'), line, 'utf8')
  console.log(JSON.stringify({ ok: true, port, count: jar.length, hasSession: true }))
  process.exit(0)
}

main().catch((e) => { console.log(JSON.stringify({ ok: false, error: String(e?.message || e) })); process.exit(2) })
