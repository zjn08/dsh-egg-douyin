#!/usr/bin/env node
/**
 * tools/egg-graph.mjs —— 生成「记忆图」HTML/JSON（out/graph-<日期>.html）
 * 用法: node tools/egg-graph.mjs [--json]
 */
import { buildGraph, writeGraph } from '../lib/egg-graph.mjs'
import { homeDir } from '../lib/paths.mjs'

const home = homeDir()
const { html, json, stats } = writeGraph(home)
if (process.argv.includes('--json')) {
  console.log(JSON.stringify({ ok: true, html, json, ...buildGraph(home).stats }, null, 2))
} else {
  console.log(`记忆图已写：${html}`)
  console.log(`节点 ${stats.nodes}（作品 ${stats.works} / 知识 ${stats.knowledge} / 日期 ${stats.dates}）`)
}
