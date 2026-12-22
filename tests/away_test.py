# Coming back to the app after a long time: a live channel starts again from NOW (it must not go on from hours ago).
# A short absence just continues. Main screen preview and full-screen player.   usage: python3 away_test.py
import asyncio, json, re, time
from playwright.async_api import async_playwright
from common import launch
import sys
import perf_browse as P
PROFILE = sys.argv[1] if len(sys.argv) > 1 else 'tv'
HIDE = """(()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>'hidden'});document.dispatchEvent(new Event('visibilitychange'))})()"""
SHOW = """(ms)=>{const o=Date.now.bind(Date),b=window.__shift||0;window.__shift=b+ms;Date.now=()=>o()+ms;
  Object.defineProperty(document,'hidden',{configurable:true,get:()=>false});Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>'visible'});
  window.__ls=[];document.dispatchEvent(new Event('visibilitychange'))}"""
async def main():
    async with async_playwright() as p:
        b = await launch(p); ctx = await b.new_context(viewport={'width': 1920, 'height': 1080}); pg = await ctx.new_page()
        if PROFILE == 'tizen':
            await pg.add_init_script("window.tizen={tvinputdevice:{registerKey(){}},application:{getCurrentApplication(){return{exit(){}}}}};CSS.supports=()=>false;")
        errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        async def route(r):
            u = r.request.url
            if 'iptv-org.github.io' in u and u.endswith('.m3u'): await r.fulfill(body=P.m3u, headers={'access-control-allow-origin': '*'})
            elif 'iptv-org.github.io' in u: await r.fulfill(body='[]', headers={'access-control-allow-origin': '*'})
            elif '127.0.0.1' in u: await r.continue_()
            else: await r.abort()
        await pg.route('**/*', route)
        await pg.goto('http://127.0.0.1:8099/app/index.html'); await pg.wait_for_timeout(4500)
        await pg.evaluate("window.__ls=[];const v=document.getElementById('video');v.addEventListener('loadstart',()=>__ls.push(1));v.addEventListener('playing',()=>__ls.push(2))")
        res = {}
        async def away(ms):
            await pg.evaluate(HIDE); await pg.wait_for_timeout(600)
            paused = await pg.evaluate("document.getElementById('video').paused")
            await pg.evaluate(SHOW, ms); await pg.wait_for_timeout(5000)
            ev = await pg.evaluate("__ls"); log = await pg.evaluate("JSON.parse(localStorage.getItem('tv.dbg')||'[]').slice(-12).join(' | ')")
            playing = await pg.evaluate("!document.getElementById('video').paused")
            return paused, ev, 'live again' in log, playing
        await pg.keyboard.press('ArrowLeft'); await pg.wait_for_timeout(3000)
        pa, ev, again, pl = await away(5000)
        res['short absence (5 s): the picture just continues'] = pa and not again and pl
        pa, ev, again, pl = await away(3 * 3600e3)
        res['main screen, back after 3 hours: the preview starts again from now'] = again and 2 in ev and pl
        await pg.keyboard.press('Enter'); await pg.wait_for_timeout(3000)
        pa, ev, again, pl = await away(2 * 3600e3)
        res['full screen, back after 2 hours: the channel starts again from now'] = again and 2 in ev and pl
        res['full screen, still in the player, with sound'] = await pg.evaluate("document.body.classList.contains('player') && !document.getElementById('video').muted")
        for k, v in res.items(): print(('ok  ' if v else 'FAIL ') + k)
        print('errors:', errs)
        print('AWAY PASS' if all(res.values()) and not errs else 'AWAY FAIL')
        await b.close()
asyncio.run(main())
