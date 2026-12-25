# The "new version" ring: after the reload it is on the screen BEFORE the app's start-up work begins, turns by itself (nothing
# restarts or removes its animation until the celebration), and before the reload the cover stands still without it.
import asyncio
from playwright.async_api import async_playwright
from common import launch
import update_play_src as U
async def main():
    async with async_playwright() as p:
        b = await launch(p); pg = await (await b.new_context(viewport={'width': 1920, 'height': 1080})).new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.add_init_script("""window.__f=[];(function t(){var o=document.querySelector('#upcover .uc-orbit'),c=document.getElementById('upcover');
          if(o&&c.className!=='uc-hidden'){var a=o.getAnimations?o.getAnimations()[0]:null;__f.push([performance.now(),c.className,getComputedStyle(o).opacity,getComputedStyle(o).animationName,a?a.startTime:null,!!window.tvUpdateFx])}requestAnimationFrame(t)})();""")
        pub = {'v': 1000}; await pg.route('**/*', U.router(pub)); await pg.goto('http://127.0.0.1:8099/app/index.html'); await pg.wait_for_timeout(3500)
        res = {}; pub['v'] = 1001
        await pg.evaluate("localStorage.setItem('tv.lastRunVer','1.1.60'); window.addEventListener('beforeunload',()=>{sessionStorage.before=JSON.stringify(__f)}); window.__f.length=0; window.tvCheckUpdate()")
        for _ in range(12):
            await pg.wait_for_timeout(500)
            try:
                if await pg.evaluate("window.APP_V===1001"): break
                await pg.evaluate("window.tvResume&&window.tvResume()")
            except Exception: pass                              # just reloading
        await pg.wait_for_timeout(5000)
        before = await pg.evaluate("JSON.parse(sessionStorage.before||'[]')"); f = await pg.evaluate("__f")
        res['before the reload: cover without a ring (%d frames)' % len(before)] = len(before) > 5 and all(x[2] == '0' for x in before)
        ring = [x for x in f if x[1] == '']
        res['after it: the ring is drawn before the app starts'] = bool(ring) and not ring[0][5] and any(not x[5] for x in ring[1:])
        res['one turn without a restart'] = len({x[4] for x in ring if x[4] is not None}) == 1 and all(x[3] == 'ucSpin' for x in ring)
        res['then what is new'] = await pg.evaluate("document.querySelector('#upcover.uc-wait')!==null")
        res['errors'] = errs
        for k, v in res.items(): print(k, ':', v)
        print('RING', 'PASS' if all(v is True for v in res.values() if not isinstance(v, list)) and not errs else 'FAIL', '' if all(v is True for v in list(res.values())[:-1]) else (before[:2], f[:3]))
        await b.close()
asyncio.run(main())
