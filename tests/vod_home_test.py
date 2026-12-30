# "Home" in the VOD: leaves a search, comes back from another tab, and from the library's first screen leads to the app's home page.   python3 vod_home_test.py
import asyncio
from playwright.async_api import async_playwright
from common import launch
from phone_back_test import IP, AN, M3U
import native_film_test as N
CASES = {'iphone, touch': (IP, 390, 844, True), 'android, touch': (AN, 412, 915, True), 'tv, remote': (None, 1920, 1080, False)}
async def main():
    async with async_playwright() as p:
        b = await launch(p); allok = True
        for name, (ua, vw, vh, touch) in CASES.items():
            o = dict(viewport={'width': vw, 'height': vh}); o.update(dict(is_mobile=True, has_touch=True, user_agent=ua) if touch else {})
            ctx = await b.new_context(**o); await ctx.add_init_script(N.CREDS); pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
            async def route(r):
                u = r.request.url
                if 'iptv-org.github.io' in u: await r.fulfill(body=M3U if u.endswith('.m3u') else '[]', headers={'access-control-allow-origin': '*'})
                elif '127.0.0.1' in u: await r.continue_()
                else: await r.abort()
            await pg.route('**/*', route); await pg.goto('http://127.0.0.1:8099/app/index.html'); ev = pg.evaluate; w = pg.wait_for_timeout; res = {}; await w(3500)
            vod = lambda: ev("document.body.classList.contains('vod-open')"); on = lambda: ev("(document.querySelector('.vt-tab.on')||{getAttribute(){}}).getAttribute('data-tab')")
            first = lambda: ev("(document.querySelector('#vod-rows h3')||{}).textContent"); box = lambda: ev("document.getElementById('vod-q').value")
            async def enter(): await ev("document.querySelector('[data-action=jf]').click()"); await w(2500)
            async def key(*ks):
                for k in ks: await pg.keyboard.press(k); await w(250)
            async def press(i):                                    # the i-th tab, with a finger or with the remote
                if touch:
                    q = await ev("i=>{document.querySelector('#vod').scrollTop=0;const r=document.querySelectorAll('.vt-tab')[i].getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]}", i); await pg.touchscreen.tap(*q)
                else:
                    await key(*['ArrowUp'] * 4, *['ArrowRight'] * 7, *['ArrowLeft'] * i, 'Enter')
                await w(700)
            async def search(t): await ev("t=>{const i=document.getElementById('vod-q');i.value=t;i.dispatchEvent(new Event('input',{bubbles:true}))}", t); await w(1500)
            await ev("document.querySelector('[data-action=jf]').click()"); await w(300)
            if not touch: await key('Enter'); res['a double OK on the way in does not lead out'] = await vod()
            if not await vod() or await ev("document.body.classList.contains('player')") or not await on(): await ev("tvBack()"); await w(500)
            if not await vod(): await enter()
            if await ev("!document.getElementById('vod-ask').classList.contains('hidden')"): await ev("tvBack()")            # the double OK asked about the first film
            await w(2200); home = await first()
            await press(1); res['movies opens'] = await vod() and await on() == 'movies' and await first() != home
            await press(0); res['movies → home of the library'] = await vod() and await first() == home if touch else True
            if not await vod(): await enter()
            await search('סרט'); a = await first(); await press(0)
            res['search → home: out of the results, empty box'] = 'סרט' in a and await vod() and await first() == home and await box() == ''
            await search('סרט'); await press(1); res['search → movies: movies, empty box'] = await vod() and await on() == 'movies' and '"' not in await first() and await box() == ''
            if touch: await press(0)
            await press(0); res['home of the library → home page'] = not await vod() and await ev("!!document.querySelector('#rows .card').offsetParent")
            await enter(); res['the library opens again'] = await vod() and await on() == 'home' and await first() == home
            await ev("tvBack()"); await w(500); res['back still leads out'] = not await vod(); res['no errors'] = not errs
            ok = all(res.values()); allok &= ok; print(name, 'OK' if ok else 'FAIL ' + str([k for k, v in res.items() if not v]) + str(errs[:2]), flush=True); await ctx.close()
        print('VODHOME PASS' if allok else 'VODHOME FAIL'); await b.close()
if __name__ == '__main__': asyncio.run(main())
