#!/usr/bin/env node
/**
 * tools/egg-flow.mjs —— 把「运行图」写成 out/flow-<日期>.svg 并打印数据
 * 用法: node tools/egg-flow.mjs [--json]
 */
import { buildFlowData, writeFlowSvg } from '../lib/egg-flow.mjs'
import { homeDir } from '../lib/paths.mjs'

const home = homeDir()
const { file, data } = writeFlowSvg(home)
if (process.argv.includes('--json')) {
  console.log(JSON.stringify({ ok: true, file, ...data }, null, 2))
} else {
  console.log(`运行图已写：${file}`)
  for (const n of data.nodes) console.log(`  ${n.state === 'ok' ? '🟢' : n.state === 'bad' ? '🔴' : '⚪'} ${n.label}：${n.value}`)
}
