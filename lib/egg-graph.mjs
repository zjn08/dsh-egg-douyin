/**
 * lib/egg-graph.mjs —— 鸡蛋刷抖音 · 「记忆图」数据 + 可视化 HTML
 * ============================================================================
 * 节点来源（全部读磁盘，不编数）：
 *   out/*.md           → 每天挑中的作品（### <id> 下面的标题）
 *   notes/*-learn.md   → AI 学出来的知识点（### / ## 里的行）
 *   notes/*.md ...     其它笔记
 * 边：日期 → 作品、日期 → 知识点、知识点 → 它提到的作品 id（能对上就画一条）
 *
 * 输出：
 *   buildGraph(home)  → { nodes:[{id,label,type,date}], edges:[{from,to}], stats }
 *   renderGraphHtml(g) → 一个自带 canvas 力学布局的单文件 HTML（双击就能看，不联网）
 *   writeGraph(home)  → out/graph-<日期>.html + graph-<日期>.json
 */
import { existsSync, readFileSync, readdirSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))

export function buildGraph(home) {
  const nodes = new Map()
  const edges = []
  const add = (id, label, type, date) => {
    if (!nodes.has(id)) nodes.set(id, { id, label: String(label).slice(0, 80), type, date })
    return id
  }
  const addEdge = (a, b) => { if (a !== b) edges.push({ from: a, to: b }) }

  // 1) 日报里的作品
  let outFiles = []
  try { outFiles = readdirSync(join(home, 'out')).filter((f) => /\.md$/.test(f)).sort() } catch { /* */ }
  for (const f of outFiles.slice(-14)) {
    const date = (f.match(/\d{4}-\d{2}-\d{2}/) || ['?'])[0]
    const dateId = add(`date:${date}`, date, 'date', date)
    const t = (() => { try { return readFileSync(join(home, 'out', f), 'utf8') } catch { return '' } })()
    const lines = t.split(/\r?\n/)
    for (let i = 0; i < lines.length; i++) {
      const m = /^###\s+(\d+)\s*$/.exec(lines[i])
      if (!m) continue
      const vid = `w:${m[1]}`
      const title = (lines[i + 1] || '').replace(/^-\s*/, '').trim() || m[1]
      add(vid, title, 'work', date)
      addEdge(dateId, vid)
    }
  }

  // 2) 学习笔记里的知识点
  let noteFiles = []
  try { noteFiles = readdirSync(join(home, 'notes')).filter((f) => f.endsWith('.md')).sort() } catch { /* */ }
  let k = 0
  for (const f of noteFiles.slice(-14)) {
    const date = (f.match(/\d{4}-\d{2}-\d{2}/) || ['?'])[0]
    const dateId = add(`date:${date}`, date, 'date', date)
    const t = (() => { try { return readFileSync(join(home, 'notes', f), 'utf8') } catch { return '' } })()
    for (const line of t.split(/\r?\n/)) {
      const m = /^#{2,4}\s+(.+)$/.exec(line.trim())
      if (!m) continue
      const label = m[1].trim()
      if (!label || /^(今天学到了什么|知识点|一条可复用的|我不确定的)/.test(label)) continue
      const id = `k:${++k}`
      add(id, label, 'knowledge', date)
      addEdge(dateId, id)
      const ref = /\b(\d{18,19})\b/.exec(label)
      if (ref && nodes.has(`w:${ref[1]}`)) addEdge(id, `w:${ref[1]}`)
    }
  }

  const arr = [...nodes.values()]
  const deg = {}
  for (const e of edges) { deg[e.from] = (deg[e.from] || 0) + 1; deg[e.to] = (deg[e.to] || 0) + 1 }
  for (const n of arr) n.deg = deg[n.id] || 0
  return {
    generatedAt: new Date().toISOString(),
    nodes: arr, edges,
    stats: {
      nodes: arr.length,
      works: arr.filter((n) => n.type === 'work').length,
      knowledge: arr.filter((n) => n.type === 'knowledge').length,
      dates: arr.filter((n) => n.type === 'date').length,
    },
  }
}

/** 单文件 HTML：canvas 力学布局（无外部库、不联网） */
export function renderGraphHtml(g) {
  const data = JSON.stringify({ nodes: g.nodes, edges: g.edges }).replace(/</g, '\\u003c')
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<title>🥚 鸡蛋刷抖音 · 记忆图</title>
<style>html,body{margin:0;height:100%;background:#0a0a0a;color:#fafafa;font-family:Geist,system-ui,sans-serif}
#h{padding:10px 14px;font-size:14px;color:#a1a1a1}canvas{display:block}</style></head>
<body><div id="h">🥚 鸡蛋刷抖音 · 记忆图（滚轮缩放/拖拽平移）</div><canvas id="c"></canvas>
<script>
const G=${data};
const c=document.getElementById('c'),x=c.getContext('2d');let W,H;
function rs(){W=c.width=innerWidth;H=c.height=innerHeight-44;c.style.height=H+'px';}
addEventListener('resize',rs);rs();
const N=G.nodes.map((n,i)=>({...n,x:Math.cos(i)*200+W/2||W/2,y:Math.sin(i)*200+H/2||H/2,vx:0,vy:0}));
const idx=new Map(N.map((n,i)=>[n.id,i]));
const E=G.edges.map(e=>({a:idx.get(e.from),b:idx.get(e.to)})).filter(e=>e.a!==undefined&&e.b!==undefined);
let scale=1,tx=0,ty=0;
function tick(){for(const a of N){a.vx*=.9;a.vy*=.9}
 for(let i=0;i<N.length;i++)for(let j=i+1;j<N.length;j++){const A=N[i],B=N[j];let dx=B.x-A.x,dy=B.y-A.y,d=Math.hypot(dx,dy)||1,f=900/(d*d);A.vx-=dx/d*f;A.vy-=dy/d*f;B.vx+=dx/d*f;B.vy+=dy/d*f}
 for(const e of E){const A=N[e.a],B=N[e.b];let dx=B.x-A.x,dy=B.y-A.y,d=Math.hypot(dx,dy)||1,f=(d-120)*0.004;A.vx+=dx/d*f;A.vy+=dy/d*f;B.vx-=dx/d*f;B.vy-=dy/d*f}
 for(const n of N){n.x+=n.vx;n.y+=n.vy;n.x=Math.max(20,Math.min(W-20,n.x));n.y=Math.max(20,Math.min(H-20,n.y))}}
const col={work:'#00bcbd',knowledge:'#00bb7f',date:'#f99c00'};
function draw(){x.setTransform(1,0,0,1,0,0);x.clearRect(0,0,W,H);x.setTransform(scale,0,0,scale,tx,ty);
 x.strokeStyle='#ffffff26';x.lineWidth=1;for(const e of E){x.beginPath();x.moveTo(N[e.a].x,N[e.a].y);x.lineTo(N[e.b].x,N[e.b].y);x.stroke()}
 for(const n of N){x.beginPath();x.arc(n.x,n.y,n.type==='date'?12:6,0,6.3);x.fillStyle=col[n.type]||'#a1a1a1';x.fill();
  if(n.type!=='knowledge'||n.deg>1){x.fillStyle='#fafafa';x.font='11px sans-serif';x.fillText(n.label.slice(0,20),n.x+8,n.y+4)}}}
let drag=null;
c.onmousedown=e=>drag={x:e.clientX-tx,y:e.clientY-ty};
addEventListener('mouseup',()=>drag=null);
addEventListener('mousemove',e=>{if(drag){tx=e.clientX-drag.x;ty=e.clientY-drag.y}});
addEventListener('wheel',e=>{e.preventDefault();scale=Math.max(.2,Math.min(4,scale*(e.deltaY<0?1.1:.9)))});
(function loop(){tick();draw();requestAnimationFrame(loop)})();
</script></body></html>`
}

export function writeGraph(home, dateStr = new Date().toISOString().slice(0, 10)) {
  const g = buildGraph(home)
  const dir = join(home, 'out'); mkdirSync(dir, { recursive: true })
  const html = join(dir, `graph-${dateStr}.html`)
  const json = join(dir, `graph-${dateStr}.json`)
  writeFileSync(html, renderGraphHtml(g), 'utf8')
  writeFileSync(json, JSON.stringify(g, null, 1), 'utf8')
  return { html, json, stats: g.stats }
}
