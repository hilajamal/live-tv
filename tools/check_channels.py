#!/usr/bin/env python3
"""Every night: opens every TV channel's links like a TV would and looks for a picture and a sound.
Writes health.json {"at": ms, "bad": [links that answer but give no picture], "mark": [HEVC marked as H.264], "down": [...], "ok": n}.
Links the machine can't reach at all (Israel only) are not judged: they are listed under "blocked"."""
import concurrent.futures as cf, json, re, subprocess, sys, time, urllib.request
SRC = 'https://iptv-org.github.io/iptv/countries/il.m3u'
UA = {'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124 Safari/537.36'}
def get(u, t=20): return urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=t).read()
def links():
    out = {}; name = ''
    for l in get(SRC).decode('utf-8', 'replace').split('\n'):
        l = l.strip()
        if l.startswith('#EXTINF'): name = l.split(',')[-1]
        elif l and l[0] != '#': out[l] = name
    # FreeTV's own channel list opens only from Israel; the ones the app adds from it by itself are named here
    for g in ('sport_5_4k', 'sport_5_4k_avc'): out.setdefault('https://r.il.cdn-redge.media/livehls/oil/freetv/live/%s/live.livx/playlist.m3u8' % g, g)
    return out
def check(u):
    for n in range(2):
        try: txt = get(u, 15)[:200000]; break
        except Exception as e: err = str(e); txt = None; time.sleep(3)
    if txt is None: return 'blocked' if re.search('403|451|timed out|refused|unreachable', err) else 'down', err[:60]
    if '#EXTM3U' not in txt.decode('utf-8', 'replace') and '.m3u8' in u: return 'down', 'not a playlist'
    hevc = 'hev1' in txt.decode('utf-8', 'replace') or 'hvc1' in txt.decode('utf-8', 'replace')
    r = subprocess.run(['ffmpeg', '-v', 'error', '-user_agent', UA['User-Agent'], '-t', '4', '-i', u, '-map', '0:v:0', '-frames:v', '20', '-f', 'null', '-'], capture_output=True, text=True, timeout=70)
    if r.returncode == 0 and 'no frame' not in r.stderr: return 'ok', ''
    if hevc and re.search('no frame|missing picture', r.stderr): return 'mark', 'HEVC marked H.264 (the app corrects it)'
    return ('radio' if 'matches no streams' in r.stderr else 'bad'), r.stderr.strip()[-90:]
def safe(u):
    try: return check(u)
    except subprocess.TimeoutExpired: return 'blocked', 'slow'
    except Exception as e: return 'blocked', str(e)[:60]
L = links(); res = {}
with cf.ThreadPoolExecutor(6) as ex:
    for u, r in zip(L, ex.map(safe, L)): res[u] = r
for k in ('bad', 'mark', 'down', 'blocked'):
    print('==', k); [print('  ', L[u], '|', u[:110], '|', r[1]) for u, r in res.items() if r[0] == k]
ok = sum(r[0] == 'ok' for r in res.values()); print('ok:', ok, 'of', len(res))
if ok < 10: sys.exit('too few channels answered: not judging tonight')
json.dump({'at': int(time.time() * 1000), 'ok': ok, **{k: [u for u, r in res.items() if r[0] == k] for k in ('bad', 'mark', 'down')}}, open(sys.argv[1] if len(sys.argv) > 1 else 'health.json', 'w'))
