#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
tools/api-endpoints.py —— 抖音 web 用户/关系/搜索 接口合集（签名只读）
============================================================================
对应 mafqla/douyin-api docs/user-api.md 的接口：
  info <sec_uid>                       GET /aweme/v1/web/user/profile/other/
  posts <sec_uid> [count] [cursor]     GET /aweme/v1/web/aweme/post/
  likes <sec_uid> [count] [cursor]     GET /aweme/v1/web/aweme/favorite/
  favorites [count] [cursor]           GET /aweme/v1/web/aweme/listcollection/
  following <sec_uid> [count] [off]    GET /aweme/v1/web/user/following/list/
  followers <sec_uid> [count] [off]    GET /aweme/v1/web/user/follower/list/
  search <keyword> [count] [off]       GET /aweme/v1/web/general/search/single/

签名走 tools/dy-signer.mjs（a_bogus）；Cookie 来自 douyin_cookie.txt。
输出一行 JSON。
"""
import json
import os
import subprocess
import sys
import urllib.parse
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _home import bootstrap, home_str, node_bin  # noqa: E402

COOKIE = bootstrap(hint="先在设置页扫码登录（或粘一条 Cookie），再用这些接口")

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

PROXY_FILE = os.path.join(HOME, "proxies.txt")


def load_proxies():
    try:
        with open(PROXY_FILE, encoding="utf-8") as f:
            return [l.strip() for l in f if l.strip() and not l.startswith("#")]
    except Exception:
        return []


def pick_proxy():
    ps = load_proxies()
    if not ps:
        return None
    return ps[int(time.time()) % len(ps)]


COMMON = {
    "device_platform": "webapp", "aid": "6383", "channel": "channel_pc_web",
    "pc_client_type": "1", "version_code": "190500", "version_name": "19.5.0",
    "cookie_enabled": "true", "screen_width": "1920", "screen_height": "1080",
    "browser_language": "zh-CN", "browser_platform": "Win32",
    "browser_name": "Chrome", "browser_version": "141.0.0.0",
    "engine_name": "Blink", "engine_version": "141.0.0.0",
    "os_name": "Windows", "os_version": "10", "platform": "PC",
}


def qs(d):
    return "&".join("%s=%s" % (urllib.parse.quote(str(k)), urllib.parse.quote(str(v)))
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


def signed_get(rel):
    s = sign(rel)
    if not isinstance(s, dict) or s.get("err") or not s.get("signedUrl"):
        return None, "签名失败: %s" % (s.get("err") if isinstance(s, dict) else s)
    u = s["signedUrl"]
    if not u.startswith("http"):
        u = "https://www.douyin.com" + u
    h = {"User-Agent": UA, "Accept": "application/json, text/plain, */*",
         "Referer": "https://www.douyin.com/", "Origin": "https://www.douyin.com",
         "Cookie": COOKIE, **(s.get("headers") or {})}
    try:
        px = pick_proxy()
        try:
            r = httpx.get(u, headers=h, timeout=30, follow_redirects=True, proxy=px)
        except TypeError:
            r = httpx.get(u, headers=h, timeout=30, follow_redirects=True, proxies=px)
        j = r.json()
    except Exception as e:  # noqa: BLE001
        return None, "请求失败: %s" % str(e)[:200]
    if j.get("status_code") not in (0, "0", None):
        return None, "接口 status_code=%s msg=%s" % (j.get("status_code"), str(j.get("status_msg") or "")[:80])
    return j, ""


def save_items(rows, source=""):
    """落库：$DOUYIN_HOME/egg.db 的 items 表（sqlite，去重）。失败不影响返回。"""
    try:
        import sqlite3, time
        db = os.path.join(HOME, "egg.db")
        con = sqlite3.connect(db)
        con.execute("CREATE TABLE IF NOT EXISTS items (aweme_id TEXT PRIMARY KEY, desc TEXT, author TEXT, "
                    "digg INTEGER, comment INTEGER, share INTEGER, collect INTEGER, create_time INTEGER, "
                    "url TEXT, source TEXT, seen_at INTEGER, play_url TEXT)")
        try: con.execute("ALTER TABLE items ADD COLUMN play_url TEXT")
        except Exception: pass
        now = int(time.time())
        for r in rows:
            con.execute("INSERT OR IGNORE INTO items (aweme_id, desc, author, digg, comment, share, collect, create_time, url, source, seen_at, play_url) "
                        "VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
                        (r.get("aweme_id") or "", r.get("desc") or "", r.get("author") or "",
                         r.get("digg"), r.get("comment"), r.get("share"), r.get("collect"),
                         r.get("create_time"), r.get("url") or "", source, now, r.get("play_url") or ""))
        con.commit(); con.close()
    except Exception:  # noqa: BLE001
        pass


def norm_aweme(w):
    st = w.get("statistics") or {}
    v = w.get("video") or {}
    au = ((w.get("author") or {}).get("nickname")) or ""
    pu = ((v.get("play_addr") or {}).get("url_list") or [])
    pu = pu or ((v.get("play_addr_h264") or {}).get("url_list") or [])
    return {
        "play_url": pu[0] if pu else "",
        "aweme_id": str(w.get("aweme_id") or ""), "desc": (w.get("desc") or "")[:200],
        "author": au, "create_time": w.get("create_time"),
        "duration_s": round(float(v.get("duration") or 0) / 1000, 1) if v.get("duration") else None,
        "digg": st.get("digg_count"), "comment": st.get("comment_count"),
        "share": st.get("share_count"), "collect": st.get("collect_count"),
        "url": "https://www.douyin.com/video/%s" % w.get("aweme_id"),
    }


def norm_user(u):
    return {
        "nickname": u.get("nickname"), "uid": str(u.get("uid") or ""),
        "sec_uid": u.get("sec_uid"), "unique_id": u.get("unique_id") or u.get("short_id") or "",
        "signature": (u.get("signature") or "")[:200],
        "follower_count": u.get("follower_count"), "following_count": u.get("following_count"),
        "total_favorited": u.get("total_favorited"), "aweme_count": u.get("aweme_count"),
        "is_verified": u.get("is_verified"), "verify_info": u.get("custom_verify") or u.get("enterprise_verify_reason") or "",
    }


def main():
    if len(sys.argv) < 2:
        print(json.dumps({"ok": False, "error": "用法: api-endpoints.py <info|posts|likes|favorites|following|followers|search> [参数] [count] [cursor]"}, ensure_ascii=False))
        return 2
    action = sys.argv[1].lower()
    rest = sys.argv[2:]
    arg = rest[0] if rest else ""
    count = 20
    cursor = "0"
    if len(rest) > 1:
        try: count = max(1, min(int(rest[1]), 50))
        except ValueError: pass
    if len(rest) > 2: cursor = rest[2]

    q = dict(COMMON)
    if action == "info":
        if not arg: return _err("要 sec_user_id")
        q.update({"sec_user_id": arg})
        j, err = signed_get("/aweme/v1/web/user/profile/other/?" + qs(q))
        if err: return _err(err)
        return _out({"ok": True, "user": norm_user(j.get("user") or {})})

    if action == "posts":
        if not arg: return _err("要 sec_user_id")
        q.update({"sec_user_id": arg, "max_cursor": cursor, "count": str(count),
                  "locate_query": "false", "show_live_replay_strategy": "1",
                  "need_time_list": "1", "time_list_query": "0", "cut_version": "1",
                  "publish_video_strategy_type": "2"})
        j, err = signed_get("/aweme/v1/web/aweme/post/?" + qs(q))
        if err: return _err(err)
        items = [norm_aweme(w) for w in (j.get("aweme_list") or [])]
        save_items(items, action)
        return _out({"ok": True, "count": len(items), "has_more": j.get("has_more"),
                     "max_cursor": str(j.get("max_cursor") or ""), "items": items})

    if action == "posts_all":
        if not arg: return _err("要 sec_user_id")
        pages = 3
        if len(rest) > 1:
            try: pages = max(1, min(int(rest[1]), 20))
            except ValueError: pass
        cur = cursor
        out_items = []
        hmore = True
        for _i in range(pages):
            qq = dict(COMMON)
            qq.update({"sec_user_id": arg, "max_cursor": cur, "count": str(count),
                       "locate_query": "false", "show_live_replay_strategy": "1",
                       "need_time_list": "1", "time_list_query": "0", "cut_version": "1",
                       "publish_video_strategy_type": "2"})
            j, err = signed_get("/aweme/v1/web/aweme/post/?" + qs(qq))
            if err:
                if out_items:
                    break
                return _err(err)
            its = [norm_aweme(w) for w in (j.get("aweme_list") or [])]
            out_items.extend(its)
            save_items(its, "posts_all")
            cur = str(j.get("max_cursor") or "")
            hmore = bool(j.get("has_more"))
            if not hmore or not its:
                break
            time.sleep(1.0)
        return _out({"ok": True, "count": len(out_items), "has_more": hmore, "max_cursor": cur, "items": out_items})

    if action == "likes":
        if not arg: return _err("要 sec_user_id")
        q.update({"sec_user_id": arg, "max_cursor": cursor, "count": str(count)})
        j, err = signed_get("/aweme/v1/web/aweme/favorite/?" + qs(q))
        if err: return _err(err)
        items = [norm_aweme(w) for w in (j.get("aweme_list") or [])]
        save_items(items, action)
        return _out({"ok": True, "count": len(items), "has_more": j.get("has_more"),
                     "max_cursor": str(j.get("max_cursor") or ""), "items": items})

    if action == "favorites":
        q.update({"cursor": cursor, "count": str(count)})
        j, err = signed_get("/aweme/v1/web/aweme/listcollection/?" + qs(q))
        if err: return _err(err)
        items = [norm_aweme(w) for w in (j.get("aweme_list") or j.get("collect_list") or [])]
        save_items(items, action)
        return _out({"ok": True, "count": len(items), "has_more": j.get("has_more"), "items": items})

    if action in ("following", "followers"):
        if not arg: return _err("要 sec_user_id")
        q.update({"sec_user_id": arg, "count": str(count), "offset": cursor, "source_type": "following" if action == "following" else "follower"})
        path = "following" if action == "following" else "follower"
        j, err = signed_get("/aweme/v1/web/user/%s/list/?" % path + qs(q))
        if err: return _err(err)
        lst = j.get("followings") or j.get("followers") or j.get("user_list") or []
        users = [norm_user(u.get("user_info") if isinstance(u, dict) and u.get("user_info") else (u.get("user") or u)) for u in lst[:count]]
        return _out({"ok": True, "count": len(users), "has_more": j.get("has_more"), "total": j.get("total"), "users": users})

    if action == "search":
        if not arg: return _err("要 keyword")
        q.update({"keyword": arg, "search_channel": "aweme_general", "count": str(count),
                  "offset": cursor, "search_source": "normal_search", "query_correct_type": "1",
                  "is_filter_search": "0", "from_group_id": "", "need_filter_settings": "0"})
        j, err = signed_get("/aweme/v1/web/general/search/single/?" + qs(q))
        if err: return _err(err)
        items = []
        for it in (j.get("data") or []):
            a = it.get("aweme_info") or {}
            if a: items.append(norm_aweme(a))
        save_items(items, "search")
        return _out({"ok": True, "count": len(items), "has_more": j.get("has_more"), "items": items})

    if action == "download":
        if not arg: return _err("要 aweme_id")
        import sqlite3
        db = os.path.join(HOME, "egg.db")
        pu = ""
        try:
            con = sqlite3.connect(db)
            row = con.execute("SELECT play_url FROM items WHERE aweme_id=?", (arg,)).fetchone()
            con.close()
            pu = (row[0] if row else "") or ""
        except Exception:
            pu = ""
        if not pu:
            return _err("egg.db 里没这个 aweme_id 的 play_url（先 posts/likes/search 拉一次）")
        d = os.path.join(HOME, "downloads"); os.makedirs(d, exist_ok=True)
        f = os.path.join(d, "%s.mp4" % arg)
        try:
            r = httpx.get(pu, headers={"User-Agent": UA, "Referer": "https://www.douyin.com/"}, timeout=60, follow_redirects=True)
            if r.status_code != 200:
                return _err("下载 HTTP %s" % r.status_code)
            with open(f, "wb") as fh:
                fh.write(r.content)
        except Exception as e:
            return _err("下载失败: %s" % str(e)[:160])
        return _out({"ok": True, "file": f, "bytes": os.path.getsize(f)})

    return _err("未知 action: %s" % action)


def _out(obj):
    print(json.dumps(obj, ensure_ascii=False))
    return 0


def _err(msg):
    print(json.dumps({"ok": False, "error": msg}, ensure_ascii=False))
    return 2


if __name__ == "__main__":
    sys.exit(main())
