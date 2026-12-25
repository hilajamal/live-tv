# A 4K channel that plays sound but no picture on this TV: the app goes by itself to a version of the stream the TV
# can show (here the 720p one next to the 4K). usage: python3 nopic_test.py
import asyncio, time, json
from playwright.async_api import async_playwright
from common import launch
m3u = '#EXTM3U\n#EXTINF:-1 tvg-id="FourK.xx" group-title="General",Sport 4K\nhttp://127.0.0.1:8099/fourk/x%d/live.livx/playlist.m3u8\n' % time.time()
async def main():
    async with async_playwright() as p:
        b = await launch(p); ctx = await b.new_context(viewport={'width': 1920, 'height': 1080})
        # this TV's player decodes the sound but never draws the 4K picture
        await ctx.add_init_script("Object.defineProperty(HTMLVideoElement.prototype,'videoWidth',{get(){return window.__pic?1280:0}});")
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        async def route(r):
            u = r.request.url
            if 'iptv-org.github.io' in u and u.endswith('.m3u'): await r.fulfill(body=m3u, headers={'access-control-allow-origin': '*'})
            elif 'iptv-org.github.io' in u: await r.fulfill(body='[]', headers={'access-control-allow-origin': '*'})
            elif '127.0.0.1' in u: await r.continue_()
            else: await r.abort()
        await pg.route('**/*', route)
        await pg.goto('http://127.0.0.1:8099/app/index.html'); await pg.wait_for_timeout(2500)
        await pg.keyboard.press('Enter'); res = {}
        ok = False
        for _ in range(60):                                    # the picture comes once the 720p version is what's loaded
            await pg.wait_for_timeout(400)
            qc = await pg.evaluate("fetch('http://127.0.0.1:8099/jf/__qc').then(r=>r.json())")
            if qc.get('lv1'): ok = True; await pg.evaluate("window.__pic=1"); break
        res['no picture → the 720p version is loaded by itself'] = ok
        await pg.wait_for_timeout(8000)
        res['no message left on the screen'] = await pg.evaluate("!/לא מצליחה/.test(document.getElementById('stage-status').textContent)")
        res['still playing'] = await pg.evaluate("!document.getElementById('video').paused")
        res['errors'] = errs
        for k, v in res.items(): print(k, ':', v)
        print('NOPIC', 'PASS' if all(v is True for v in res.values() if isinstance(v, bool)) and not errs else 'FAIL')
        await b.close()
asyncio.run(main())
