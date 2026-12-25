# The app against a REAL Jellyfin server. For every test film:
#  tizen – what the app hands to Samsung's player: is the address valid, how long until the server delivers it, is the
#          picture passed through untouched. (The TV's player itself is faked: only a real TV can test that part.)
#  page  – the page's own player in a real Chrome: does the film really play, how fast, is the conversion 8-bit H.264.
# Also: Hebrew text subtitles are drawn by the app, right-to-left, and never burned in.
import asyncio, json, re, subprocess, sys, time
from playwright.async_api import async_playwright
from native_film_test import TIZEN, ANDROID
from lg_film_test import HOOK, UA as LG_UA
J = json.load(open('real_jf.json')); UA = 'Mozilla/5.0 (SMART-TV; LINUX; Tizen 6.0) AppleWebKit/537.36 (KHTML, like Gecko) 76.0.3809.146/6.0 TV Safari/537.36'
CREDS = "localStorage.setItem('tv.jf', %s);" % json.dumps(json.dumps({k: J[k] for k in ('s', 't', 'u', 'n', 'sn')}))
fails = []
def check(name, ok, extra=''):
    print(('  ok   ' if ok else '  FAIL ') + name + (' — ' + str(extra) if extra != '' else ''))
    if not ok: fails.append(name)
def probe(url):
    t = time.time()
    r = subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'stream=codec_type,codec_name,pix_fmt,height,channels,codec_tag_string', '-of', 'json', url], capture_output=True, text=True, timeout=150)
    try: st = json.loads(r.stdout).get('streams', [])
    except Exception: st = []
    return round(time.time() - t, 1), st, r.stderr[-400:]
async def session(p, kind):
    b = await p.chromium.launch(channel='chrome', args=['--autoplay-policy=no-user-gesture-required'])
    ctx = await b.new_context(viewport={'width': 1920, 'height': 1080}, **({'user_agent': UA} if kind == 'tizen' else {'user_agent': LG_UA} if kind == 'lg' else {}))
    await ctx.add_init_script(CREDS + ({'tizen': TIZEN, 'android': ANDROID, 'lg': HOOK}.get(kind, '') + "window.__avFail='.';"))
    pg = await ctx.new_page(); seen = []
    async def route(r):
        u = r.request.url
        if 'iptv-org.github.io' in u: await r.fulfill(body='#EXTM3U\n#EXTINF:-1 tvg-id="Kan11.il@SD" group-title="General",Kan 11\nhttp://127.0.0.1:8099/live/kan11/live.livx/playlist.m3u8\n' if u.endswith('.m3u') else '[]', headers={'access-control-allow-origin': '*'})
        elif '127.0.0.1' in u: await r.continue_()
        else: await r.abort()
    await pg.route('**/*', route)
    pg.on('request', lambda r: seen.append(r.url) if 'master.m3u8' in r.url else None)
    await pg.goto('http://127.0.0.1:8099/app/index.html'); await pg.wait_for_timeout(3000)
    await pg.evaluate("document.querySelector('[data-action=jf]').click()"); await pg.wait_for_timeout(3500)
    return b, pg, seen
async def open_film(pg, name):
    # through the search box, as a viewer would
    for _ in range(12): await pg.keyboard.press('ArrowUp'); await pg.wait_for_timeout(60)
    for _ in range(9):
        if await pg.evaluate("document.getElementById('vod-q').parentNode.classList.contains('f')"): break
        await pg.keyboard.press('ArrowLeft'); await pg.wait_for_timeout(100)
    await pg.keyboard.press('Enter'); await pg.wait_for_timeout(200); await pg.keyboard.type(name.split(' (')[0]); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(2500)
    if not await pg.evaluate("!!document.querySelector('#vod-rows .vc.f')"): await pg.keyboard.press('ArrowDown'); await pg.wait_for_timeout(300)
    t = time.time(); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(700)
    if await pg.evaluate("!document.getElementById('vod-ask').classList.contains('hidden')"): await pg.keyboard.press('ArrowLeft'); await pg.keyboard.press('Enter')
    return t
async def log(pg): return [l for l in json.loads(await pg.evaluate("localStorage.getItem('tv.dbg')||'[]'")) if any(k in l for k in ('jf', 'avplay', 'native', 'hls', 'subs', 'v:error', 'TV player'))][-12:]
async def main():
    async with async_playwright() as p:
        for f in J['items']:
            print('\n===', f['name'])
            for kind in ('tizen', 'android', 'lg', 'page'):
                b, pg, seen = await session(p, kind); print(' [' + kind + ']')
                t = await open_film(pg, f['name'])
                if kind != 'page':
                    # the TV player refuses every way, so the app goes through all of them; each address is then really fetched
                    way = lambda u: 'file' if 'static=true' in u else 'repack' if 'hevc' in (re.search(r'[?&]VideoCodec=([^&]*)', u) or ['', ''])[1] else 'conv'
                    urls = {}
                    for _ in range(100):
                        for x in await pg.evaluate("window.__av||(window.__src||[]).filter(u=>/Videos/i.test(u)).map(u=>'open '+u)"):
                            if x.startswith('open '): urls.setdefault(way(x), x[5:])
                        # LG: the "TV" here is this Chrome's own <video>, which may really play one of the ways
                        plays = kind == 'lg' and await pg.evaluate("(v=>v.currentTime>1&&v.videoWidth>0)(document.getElementById('video'))")
                        if 'conv' in urls or plays: break
                        await pg.wait_for_timeout(300)
                    check('ways the app offers: ' + ', '.join(urls), ('file' in urls) == (kind == 'android' or 'Alpha' not in f['name']) and (plays or 'repack' in urls and 'conv' in urls), 'and it plays' if plays else '')
                    for w, url in urls.items():
                        sec, st, err = await asyncio.to_thread(probe, url); v = next((x for x in st if x['codec_type'] == 'video'), {}); a = next((x for x in st if x['codec_type'] == 'audio'), {})
                        check(w + ': the server delivers it', bool(v), '%ss %s %s' % (sec, v, a) if v else err)
                        check(w + ': fast enough', sec < {'file': 3, 'repack': 15, 'conv': 60}[w], sec)
                        if w != 'conv': check(w + ': picture untouched', v.get('codec_name') == ('hevc' if 'HEVC' in f['name'] else 'h264'), v.get('codec_name'))
                        else: check('conv: 8-bit H.264', v.get('codec_name') == 'h264' and v.get('pix_fmt') in ('yuv420p', 'yuvj420p'), v.get('pix_fmt'))
                else:
                    ok = False
                    for _ in range(180):
                        await pg.wait_for_timeout(500)
                        if await pg.evaluate("(v=>v.currentTime>1&&v.videoWidth>0)(document.getElementById('video'))"): ok = True; break
                    check('plays in the page player', ok, '%.1fs' % (time.time() - t))
                    if seen:
                        sec, st, err = await asyncio.to_thread(probe, seen[-1]); v = next((x for x in st if x['codec_type'] == 'video'), {})
                        check('8-bit picture', v.get('pix_fmt') in ('yuv420p', 'yuvj420p'), v or err)
                if kind != 'page': await pg.screenshot(path='real_%s_%s.png' % (kind, f['id'][:6]))
                if kind != 'page':
                    for l in await log(pg): print('      ' + l)
                    await b.close(); continue
                # subtitles from the server, on the film
                sub = ''
                for _ in range(24):
                    sub = await pg.evaluate("document.getElementById('subs').textContent")
                    if sub: break
                    await pg.wait_for_timeout(500)
                check('Hebrew subtitles drawn by the app', 'שלום' in sub, sub)
                if sub: check('right-to-left, centred', await pg.evaluate("(()=>{const s=document.querySelector('#subs span');if(!s)return false;const r=s.getBoundingClientRect();return getComputedStyle(s).direction==='rtl'&&Math.abs((r.left+r.right)/2-innerWidth/2)<40})()"))
                await pg.screenshot(path='real_%s_%s.png' % (kind, f['id'][:6]))
                for l in await log(pg): print('      ' + l)
                await b.close()
    if not J['items']: fails.append('no films')
    print('\nREALJF', 'PASS' if not fails else 'FAIL: ' + ', '.join(fails)); sys.exit(1 if fails else 0)
asyncio.run(main())
