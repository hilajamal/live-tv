# Samsung: subtitles stay with the picture after jumps and "carry on". The player here behaves like the TV's: a jump lands on
# the full picture before the asked second, while its clock counts from the asked second. Every second has its own subtitle.
import asyncio, json, re, sys
from playwright.async_api import async_playwright
from common import launch
import native_film_test as N
NOFIX = 'nofix' in sys.argv                                  # shows that the test really catches it: the file's index can't be read
DATA = open('kf.mkv', 'rb').read(); H = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*'}
KEYS = [0.0,4.417,8.833,8.917,13.25,17.667,17.833,22.083,26.5,26.75,30.917,35.333,35.667,39.75,44.167,44.583,48.583,53.0,53.5,57.417,61.833,62.417,66.25,70.667,71.333,75.083,79.5,80.25,83.917,88.333,89.167,92.75,97.167,98.083,101.583,106.0,107.0,110.417,114.833,115.917,119.25,123.667,124.833,128.083,132.5,133.75,136.917,141.333,142.667,145.75,150.167,151.583,154.583,159.0,160.5,163.417,167.833,169.417,172.25,176.667,178.333]      # kf.mkv's full pictures, as ffprobe lists them
tc = lambda t: '%02d:%02d:%02d.000' % (t // 3600, t // 60 % 60, t % 60)
VTT = 'WEBVTT\n\n' + ''.join('%s --> %s\nשנייה %d\n\n' % (tc(i), tc(i + 1), i) for i in range(180))
TV = N.TIZEN.replace("seekTo:function(m,ok){ms=m;", "seekTo:function(m,ok){ms=m;var K=%s.filter(function(k){return k*1000<=m+1}).pop()||0;window.__off=m/1000-K;" % json.dumps(KEYS)).replace("play:function(){st='PLAYING'", "real:function(){return ms/1000-(window.__off||0)},play:function(){st='PLAYING'")
# the way a real one behaved (Tizen 5.5, Dec 2026): on to the first full picture at or after the asked moment, clock and all
if 'next' in sys.argv: TV = N.TIZEN.replace("seekTo:function(m,ok){ms=m;", "seekTo:function(m,ok){var K=%s.filter(function(k){return k*1000>=m-.5})[0];ms=K*1000;window.__off=0;window.__land=[m/1000,K];" % json.dumps(KEYS)).replace("play:function(){st='PLAYING'", "real:function(){return ms/1000-(window.__off||0)},play:function(){st='PLAYING'")
async def main():
    async with async_playwright() as p:
        b = await launch(p); ctx = await b.new_context(viewport={'width': 1920, 'height': 1080}, user_agent='Mozilla/5.0 (SMART-TV; LINUX; Tizen 6.0) AppleWebKit/537.36 (KHTML, like Gecko) 76.0.3809.146/6.0 TV Safari/537.36')
        await ctx.add_init_script(N.CREDS + TV + "if(!localStorage.getItem('tv.t')){localStorage.setItem('tv.t','1');}"); pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e))); got = [0]
        async def route(r):
            u = r.request.url; rg = r.request.headers.get('range')
            if 'iptv-org.github.io' in u: await r.fulfill(body='#EXTM3U\n#EXTINF:-1 tvg-id="Kan11.il@SD" group-title="General",Kan 11\nhttp://127.0.0.1:8099/live/kan11/live.livx/playlist.m3u8\n' if u.endswith('.m3u') else '[]', headers=H)
            elif '/stream.mkv' in u and r.request.method == 'OPTIONS': await r.fulfill(status=204, headers=H)
            elif '/stream.mkv' in u and rg:
                if NOFIX: return await r.fulfill(status=404, headers=H)
                a, z = map(int, re.findall(r'\d+', rg)); d = DATA[a:z + 1]; got[0] += len(d); await r.fulfill(status=206, body=d, headers=H)
            elif 'Stream.vtt' in u: await r.fulfill(body=VTT, headers=H)
            elif '127.0.0.1' in u: await r.continue_()
            else: await r.abort()
        await pg.route('**/*', route); await pg.goto('http://127.0.0.1:8099/app/index.html'); await pg.wait_for_timeout(2500)
        ev = pg.evaluate; key = pg.keyboard.press; res = {}; w = pg.wait_for_timeout
        async def off():                                       # how far the subtitle on screen is from the picture, worst of 6 looks
            m = 0
            for _ in range(6):
                await w(400); s, real = await ev("[document.getElementById('subs').textContent, webapis.avplay.real()]"); n = re.search(r'\d+', s); m = max(m, abs(int(n.group()) + .5 - real) if n else 99)
            return round(m, 2)
        def ok(x): return x <= 1.05                            # each subtitle lasts a second: half a second either side, and the 0.45 s the screen may lag
        await ev("document.querySelector('[data-action=jf]').click()"); await w(2500); await key('Enter'); await w(1500)
        if await ev("!document.getElementById('vod-ask').classList.contains('hidden')"): await key('Enter')
        for _ in range(40):
            await w(300)
            if await ev("document.body.classList.contains('native') && document.getElementById('video').currentTime > 1"): break
        x = await off(); res['carry on from the middle: %s s' % x] = ok(x)
        for t, name in ((100.3, 'forward'), (151.7, 'forward far'), (63.9, 'back'), (75.0, 'forward again')):
            await ev("t=>{document.getElementById('video').currentTime=t}", t); await w(600); x = await off(); pos = await ev("webapis.avplay.real()")
            res['jump %s to %s: %s s, landed near (%.1f)' % (name, t, x, pos)] = ok(x) and abs(pos - t - 3) < 6 and ('next' not in sys.argv or await ev('Math.abs(__land[0]-__land[1])<.01'))
        a = await ev("webapis.avplay.real()"); await ev("t=>{document.getElementById('video').currentTime=t}", a + 2); await w(300); z = await ev("webapis.avplay.real()"); res['a small step forward does go forward (%.1f → %.1f)' % (a, z)] = z > a + .5
        res['read from the file: %d KB' % (got[0] // 1024)] = NOFIX or 0 < got[0] < 600000; res['errors ' + str(errs[:2])] = not errs
        for k, v in res.items(): print('  ' if v else 'XX', k)
        print('SUBSYNC', 'PASS' if all(res.values()) else 'FAIL'); await b.close()
asyncio.run(main())
