#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
tools/api-user-posts.py —— 拉某个抖音号的作品列表（签名只读）
============================================================================
对应 mafqla/douyin-api 的「2. 获取用户作品列表」：GET /aweme/v1/web/aweme/post/

用法:
  python tools/api-user-posts.py <sec_user_id> [count] [max_cursor]

输出 JSON:
  { ok, sec_user_id, count, has_more, max_cursor,
    items: [{aweme_id, desc, create_time, duration_s, digg, comment, share, collect, url}] }
"""
import json
import os
import subprocess
import sys
import urllib.parse

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _home import bootstrap, home_str, node_bin  # noqa: E402

COOKIE = bootstrap(hint="先在设置页扫码登录（或粘一条 Cookie），再拉作品列表")

import httpx  # noqa: E402

HOME = home_str()
PLUGIN = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
NODE = node_bin()
SIGNER = os.path.join(PLUGIN, "tools", "dy-signer.mjs")

UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36")
JAR = {}
for p in COOKIE.split(";"):
    if "=" in p:
        k, v = p.split("=", 1)
        JAR[k.strip()] = v.strip()

COMMON = {
    "device_platform": "webapp", "aid": "6383", "channel": "channel_pc_web",
    "pc_client_type": "1", "version_code": "190500", "version_name": "19.5.0",
    "cookie_enabled": "true", "screen_width": "1920", "screen_height": "1080",
    "browser_language": "zh-CN", "browser_platform": "Win32",
    "browser_name": "Chrome", "browser_version": "141.0.0.0",
    "engine_name": "Blink", "engine_version": "141.0.0.0",
    "os_name": "Windows", "os_version": "10", "platform": "PC",
}
qs = lambda d: "&".join("%s=%s" % (urllib.parse.quote(str(k)), urllib.parse.quote(str(v)))
                       for k, v in d.items())


def sign(rel):
    env = dict(os.environ, DY_COOKIES=json.dumps(JAR, ensure_ascii=False), DOUYIN_HOME=HOME)
    try:
        p = subprocess.run([NODE, SIGNER, rel], capture_output=True, cwd=PLUGIN, env=env, timeout=240)
    except FileNotFoundError:
        return {"err": "找不到 node（%s）" % NODE}
    out = p.stdout.decode("utf-8", "replace")
    i = out.find("{")
    if i < 0:
        return {"err": out[-300:]}
    return json.loads(out[i:out.rfind("}") + 1])


def ok(resp):
    return isinstance(resp, dict) and resp.get("status_code") in (0, "0", None)


def main():
    if len(sys.argv) < 2:
        print(json.dumps({"ok": False, "error": "用法: api-user-posts.py <sec_user_id> [count] [max_cursor]"},
                         ensure_ascii=False))
        return 2
    sec = sys.argv[1].strip()
    try:
        count = max(1, min(int(sys.argv[2]), 50)) if len(sys.argv) > 2 else 18
    except ValueError:
        count = 18
    cursor = sys.argv[3] if len(sys.argv) > 3 else "0"

    q = dict(COMMON)
    q.update({"sec_user_id": sec, "max_cursor": str(cursor), "locate_query": "false",
              "show_live_replay_strategy": "1", "need_time_list": "1",
              "time_list_query": "0", "whale_cut_token": "", "cut_version": "1", "count": str(count),
              "publish_video_strategy_type": "2"})
    rel = "/aweme/v1/web/aweme/post/?" + qs(q)

    s = sign(rel)
    if not isinstance(s, dict) or s.get("err") or not s.get("signedUrl"):
        print(json.dumps({"ok": False, "error": "签名失败: %s" % (s.get("err") if isinstance(s, dict) else s)},
                         ensure_ascii=False))
        return 2
    u = s["signedUrl"]
    if not u.startswith("http"):
        u = "https://www.douyin.com" + u
    h = {"User-Agent": UA, "Accept": "application/json, text/plain, */*",
         "Referer": "https://www.douyin.com/", "Origin": "https://www.douyin.com",
         "Cookie": COOKIE, **(s.get("headers") or {})}
    try:
        r = httpx.get(u, headers=h, timeout=30, follow_redirects=True)
        j = r.json()
    except Exception as e:  # noqa: BLE001
        print(json.dumps({"ok": False, "error": "请求失败: %s" % str(e)[:200]}, ensure_ascii=False))
        return 2

    if not ok(j):
        print(json.dumps({"ok": False, "error": "接口 status_code=%s" % j.get("status_code"),
                          "raw_keys": list(j)[:10]}, ensure_ascii=False))
        return 2

    items = []
    for w in (j.get("aweme_list") or []):
        st = w.get("statistics") or {}
        v = w.get("video") or {}
        items.append({
            "aweme_id": str(w.get("aweme_id") or ""),
            "desc": (w.get("desc") or "")[:200],
            "create_time": w.get("create_time"),
            "duration_s": round(float(v.get("duration") or 0) / 1000, 1) if v.get("duration") else None,
            "digg": st.get("digg_count"), "comment": st.get("comment_count"),
            "share": st.get("share_count"), "collect": st.get("collect_count"),
            "url": "https://www.douyin.com/video/%s" % w.get("aweme_id"),
        })
    print(json.dumps({"ok": True, "sec_user_id": sec, "count": len(items),
                      "has_more": j.get("has_more"), "max_cursor": str(j.get("max_cursor") or ""),
                      "items": items}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
