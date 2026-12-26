# films: small pictures while moving along the bar, "skip the intro", subtitles to taste — on Samsung / Android's own player
import asyncio, sys
from playwright.async_api import async_playwright
from common import launch
import native_film_test as N
KIND = sys.argv[1] if len(sys.argv) > 1 else 'tizen'
async def main():
    async with async_playwright() as p:
        b = await launch(p); ctx = await b.new_context(viewport={'width': 1920, 'height': 1080}, **({'user_agent': 'Mozilla/5.0 (SMART-TV; LINUX; Tizen 6.0) AppleWebKit/537.36 (KHTML, like Gecko) 76.0.3809.146/6.0 TV Safari/537.36'} if KIND == 'tizen' else {}))
        await ctx.add_init_script(N.CREDS + (N.TIZEN if KIND == 'tizen' else N.ANDROID)); pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        async def route(r):
            u = r.request.url
            if 'iptv-org.github.io' in u: await r.fulfill(body='#EXTM3U\n#EXTINF:-1 tvg-id="Kan11.il@SD" group-title="General",Kan 11\nhttp://127.0.0.1:8099/live/kan11/live.livx/playlist.m3u8\n' if u.endswith('.m3u') else '[]', headers={'access-control-allow-origin': '*'})
            elif '/MediaSegments/' in u: await r.fulfill(body='{"Items":[{"Type":"Intro","StartTicks":0,"EndTicks":900000000}]}', headers={'access-control-allow-origin': '*', 'content-type': 'application/json'})
            elif '127.0.0.1' in u: await r.continue_()
            else: await r.abort()
        await pg.route('**/*', route); await pg.goto('http://127.0.0.1:8099/app/index.html'); await pg.wait_for_timeout(2500)
        ev = pg.evaluate; key = pg.keyboard.press; res = {}
        await ev("document.querySelector('[data-action=jf]').click()"); await pg.wait_for_timeout(2500); await key('Enter'); await pg.wait_for_timeout(1500)
        if await ev("!document.getElementById('vod-ask').classList.contains('hidden')"): await key('Enter')
        for _ in range(40):
            await pg.wait_for_timeout(250)
            if await ev("document.body.classList.contains('native') && document.getElementById('video').currentTime > 1"): break
        await pg.wait_for_timeout(2500); vis = lambda i: ev("(e=>getComputedStyle(e).display!=='none')(document.getElementById('%s'))" % i)
        res['"skip the intro" shows'] = await vis('skip'); await pg.screenshot(path='extras1.png')
        await key('Enter'); await pg.wait_for_timeout(2200)
        t = await ev("document.getElementById('video').currentTime"); res['OK skips to its end (%.0f s)' % t] = 89 <= t < 96 and not await vis('skip')
        await pg.keyboard.down('ArrowRight'); await pg.keyboard.up('ArrowRight'); await key('ArrowRight'); await pg.wait_for_timeout(200); await pg.screenshot(path='extras2.png')
        g = await ev("(e=>[getComputedStyle(e).display,e.style.backgroundImage,e.style.backgroundPosition,e.style.width])(document.getElementById('cu-trick'))")
        res['the picture really loads'] = await ev("new Promise(r=>{const i=new Image();i.onload=()=>r(i.naturalWidth===3200);i.onerror=()=>r(false);i.src=document.getElementById('cu-trick').style.backgroundImage.slice(5,-2)})")
        res['picture of the moment: ' + str(g[2])] = g[0] == 'block' and '/Trickplay/320/0.jpg' in g[1] and g[2].split(' ')[1] in ('-191px', '-191.0px')
        await pg.wait_for_timeout(1800); res['gone after the jump'] = not await vis('cu-trick')
        await key('ArrowDown'); await pg.wait_for_timeout(200)
        for _ in range(4):
            if await ev("(document.querySelector('.cu-btns .f')||{dataset:{}}).dataset.a") == 'lang': break
            await key('ArrowLeft'); await pg.wait_for_timeout(100)
        await key('Enter'); await pg.wait_for_timeout(300); cols = await ev("[...document.querySelectorAll('#langpick h4')].map(e=>e.textContent)"); await pg.screenshot(path='extras3.png')
        await key('ArrowLeft'); await key('ArrowLeft'); await key('Enter'); await pg.wait_for_timeout(200)
        res['subtitle size changes, the window stays: ' + ' | '.join(cols)] = await ev("document.getElementById('subs').dataset.size") == '2' and await vis('langpick')
        for _ in range(4): await key('ArrowDown')
        await key('Enter'); await pg.wait_for_timeout(200); res['sync by half a second'] = '0.5' in await ev("document.getElementById('langpick').textContent")
        await key('Escape'); res['errors'] = errs
        for k, v in res.items(): print(k, ':', v)
        print('EXTRAS', 'PASS' if all(v is True for v in res.values() if not isinstance(v, list)) and not errs else 'FAIL'); await b.close()
asyncio.run(main())
