# A jump inside a film that the TV's player never finishes (seen on Samsung: a minute's wait).
#  reopen = opening the film again at that moment works      repack = only the repacked stream works
#  file   = the repacked stream doesn't start at all → back to the film's own file, which did play
import asyncio, sys, time
from playwright.async_api import async_playwright
from common import launch
import native_film_test as N
KIND = sys.argv[1] if len(sys.argv) > 1 else 'reopen'
JAM = """window.__jam=0;(function(){var a=webapis.avplay,o=a.seekTo,op=a.open,pr=a.prepareAsync,url='',stuck=false,g=a.setListener;
 a.setListener=function(l){var c=l.oncurrentplaytime;l.oncurrentplaytime=function(m){if(!stuck)c(m)};g(l)};
 a.open=function(u){url=u;stuck=false;op(u)};
 a.prepareAsync=function(ok,e){if('%s'==='file'&&window.__jam&&!/static=true/.test(url)){return}pr(ok,e)};
 a.seekTo=function(m,ok,e){if(!window.__jam||!/static=true/.test(url)||('%s'==='reopen'&&a.getState()==='READY')||window.__free){o(m,ok);return}__av.push('jam');stuck=true};})();""" % (KIND, KIND)
async def main():
    async with async_playwright() as p:
        b = await launch(p); ctx = await b.new_context(viewport={'width': 1920, 'height': 1080}, user_agent='Mozilla/5.0 (SMART-TV; LINUX; Tizen 6.0) AppleWebKit/537.36 (KHTML, like Gecko) 76.0.3809.146/6.0 TV Safari/537.36')
        await ctx.add_init_script(N.CREDS + N.TIZEN + JAM); pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        async def route(r):
            u = r.request.url
            if 'iptv-org.github.io' in u: await r.fulfill(body='#EXTM3U\n#EXTINF:-1 tvg-id="Kan11.il@SD" group-title="General",Kan 11\nhttp://127.0.0.1:8099/live/kan11/live.livx/playlist.m3u8\n' if u.endswith('.m3u') else '[]', headers={'access-control-allow-origin': '*'})
            elif '127.0.0.1' in u: await r.continue_()
            else: await r.abort()
        await pg.route('**/*', route); await pg.goto('http://127.0.0.1:8099/app/index.html'); await pg.wait_for_timeout(2500)
        ev = pg.evaluate; key = pg.keyboard.press; res = {}
        await ev("document.querySelector('[data-action=jf]').click()"); await pg.wait_for_timeout(2500); await key('Enter'); await pg.wait_for_timeout(1500)
        if await ev("!document.getElementById('vod-ask').classList.contains('hidden')"): await key('Enter')
        ct = lambda: ev("document.getElementById('video').currentTime")
        for _ in range(40):
            await pg.wait_for_timeout(250)
            if await ev("document.body.classList.contains('native')") and await ct() > 1: break
        await pg.wait_for_timeout(2500); await ev("window.__jam=1")
        async def jump(limit):
            c0 = await ct(); t0 = time.time()
            await key('ArrowRight'); await pg.wait_for_timeout(700); p = await ct(); moving = 0
            while time.time() - t0 < limit:
                await pg.wait_for_timeout(250); n = await ct(); moving = moving + 1 if 0 < n - p < 2 else 0; p = n
                if moving >= 4: break
            return time.time() - t0 - 1, await ct() - c0
        ways = lambda: ev("__av.filter(x=>x.startsWith('open ')).map(x=>/static=true/.test(x)?'file':/hevc/.test(x)?'repack':'conv')")
        t, d = await jump(40); w = await ways(); lim = {'reopen': 9, 'repack': 17, 'file': 40}[KIND]
        if KIND == 'file': await ev("window.__free=1") if False else None
        res['first time: film goes on after %.0f s (was 60), %+.0f s in the film, %s' % (t, d, w)] = t < lim and 5 < d < 60 if KIND != 'file' else w[:3] == ['file', 'file', 'repack'] and w[-1] == 'file' and 'conv' not in w
        if KIND != 'file':
            t, d = await jump(40); w2 = (await ways())[len(w):]
            res['second time: %.1f s, %+.0f s, %s' % (t, d, w2)] = t < 4 and 5 < d < 25 and 'conv' not in w2
            res['same film, still the TV\'s player'] = await ev("document.body.classList.contains('native')")
        res['errors'] = errs
        for k, v in res.items(): print(k, ':', v)
        if not all(v is True for v in res.values() if not isinstance(v, list)): print('\n'.join(__import__('json').loads(await ev("localStorage.getItem('tv.dbg')||'[]'"))[-45:]))
        print('JUMPSTUCK', 'PASS' if all(v is True for v in res.values() if not isinstance(v, list)) and not errs else 'FAIL')
        await b.close()
asyncio.run(main())
