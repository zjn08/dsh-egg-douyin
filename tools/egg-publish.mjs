#!/usr/bin/env node
/**
 * tools/egg-publish.mjs —— 用 CDP 在 creator.douyin.com 上传并发布视频（脚手架）
 * ============================================================================
 * ⚠️ 需要：登录态有效 + Edge 前台（CDP 9334 活着）。
 * 用法:
 *   node tools/egg-publish.mjs <视频文件绝对路径> "<标题/正文>" [--dry]
 * 流程:
 *   1) 打开 https://creator.douyin.com/creator-micro/content/upload
 *   2) 用 DOM.setFileInputFiles 把视频塞进 <input type=file>
 *   3) 等页面进入编辑态，填标题（contenteditable / textarea）
 *   4) --dry 只停在编辑态不入库；否则点「发布」
 * 说明：抖音改版会换选择器，失败时把当前 page 的 DOM 摘要打出来方便调。
 */
import { readFileSync } from 'node:fs'

const args = process.argv.slice(2)
const file = args[0]
const text = args[1] || ''
const dry = args.includes('--dry')
if (!file) { console.log('用法: node tools/egg-publish.mjs <视频文件> "<标题/正文>" [--dry]'); process.exit(2) }

const home = process.env.DOUYIN_HOME || ''
let port = Number(process.env.EGG_CDP_PORT || 0)
if (!port) {
  try { port = JSON.parse(readFileSync(`${home}/runtime.json`, 'utf8')).cdpPort || 9334 } catch { port = 9334 }
}

const json = async (u) => (await fetch(u, { signal: AbortSignal.timeout(4000) })).json()

async function main() {
  let list
  try { list = await json(`http://127.0.0.1:${port}/json/list`) } catch { throw new Error('CDP 连不上：' + port) }
  let page = (list || []).find((t) => t.type === 'page' && /creator\.douyin\.com/.test(t.url || '')) || (list || []).find((t) => t.type === 'page')
  if (!page) throw new Error('没有可用的 page')

  const ws = new WebSocket(`ws://127.0.0.1:${port}${new URL(page.webSocketDebuggerUrl).pathname}`)
  let id = 0
  const pending = new Map()
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data)
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id) }
  })
  await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', () => rej(new Error('ws error'))) })
  const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })) })
  const ev = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true })).result?.result?.value

  await send('Page.enable'); await send('DOM.enable'); await send('Runtime.enable')
  await send('Page.navigate', { url: 'https://creator.douyin.com/creator-micro/content/upload' })
  await new Promise((r) => setTimeout(r, 6000))

  // 1) 找 file input
  const doc = (await send('DOM.getDocument')).result.root.nodeId
  let nodeId = null
  for (const sel of ['input[type=file]']) {
    const q = await send('DOM.querySelector', { nodeId: doc, selector: sel })
    if (q.result?.nodeId) { nodeId = q.result.nodeId; break }
  }
  if (!nodeId) { console.log(JSON.stringify({ ok: false, error: '找不到 input[type=file]', pageText: await ev('document.body.innerText.slice(0,300)') })); process.exit(1) }

  await send('DOM.setFileInputFiles', { nodeId, files: [file] })
  console.log('已塞入文件，等上传…')
  await new Promise((r) => setTimeout(r, 10000))

  // 2) 填标题（尽力而为：先找 textarea，再找 contenteditable）
  if (text) {
    const r = await ev(`(() => {
      const ta = document.querySelector('textarea');
      const ce = [...document.querySelectorAll('[contenteditable=true]')].find(e => e.getBoundingClientRect().width>100);
      const el = ta || ce; if (!el) return 'none';
      el.focus();
      if (ta) { ta.value = ${JSON.stringify(text)}; ta.dispatchEvent(new Event('input', {bubbles:true})); }
      else { document.execCommand('selectAll'); document.execCommand('insertText', false, ${JSON.stringify(text)}); }
      return 'filled';
    })()`)
    console.log('填标题:', r)
  }

  if (dry) { console.log(JSON.stringify({ ok: true, dry: true, pageText: await ev('document.body.innerText.slice(0,200)') })); ws.close(); return }

  // 3) 点「发布」（按文字找按钮）
  const click = await ev(`(() => {
    const b = [...document.querySelectorAll('button,div')].find(e => /发布/.test(e.textContent||'') && e.textContent.length < 12 && e.getBoundingClientRect().width>0);
    if (!b) return 'none'; b.click(); return 'clicked';
  })()`)
  console.log('点发布:', click)
  await new Promise((r) => setTimeout(r, 5000))
  console.log(JSON.stringify({ ok: true, pageText: await ev('document.body.innerText.slice(0,200)') }))
  ws.close()
}
main().catch((e) => { console.log(JSON.stringify({ ok: false, error: String(e) })); process.exit(1) })
