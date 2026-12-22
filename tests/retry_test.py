# A channel that is down for a moment (e.g. right after an update) comes back by itself — no stuck "not available".
# And a channel that stays down says so after a few tries.   usage: python3 retry_test.py
import asyncio, time
from playwright.async_api import async_playwright
from common import launch
m3u = ('#EXTM3U\n#EXTINF:-1 tvg-id="FlakyA.xx" group-title="General",Flaky A\nhttp://127.0.0.1:8099/flaky/k12-%d-2/live.livx/playlist.m3u8\n'
       '#EXTINF:-1 tvg-id="FlakyB.xx" group-title="General",Flaky B\nhttp://127.0.0.1:8099/flaky/k11-%d-99/live.livx/playlist.m3u8\n') % (time.time(), time.time())
async def main():
    async with async_playwright() as p:
        b = await launch(p); pg = await (await b.new_context(viewport={'width': 1920, 'height': 1080})).new_page()
        errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        async def route(r):
            u = r.request.url
            if 'iptv-org.github.io' in u and u.endswith('.m3u'): await r.fulfill(body=m3u, headers={'access-control-allow-origin': '*'})
            elif 'iptv-org.github.io' in u: await r.fulfill(body='[]', headers={'access-control-allow-origin': '*'})
            elif '127.0.0.1' in u: await r.continue_()
            else: await r.abort()
        await pg.route('**/*', route)
        await pg.goto('http://127.0.0.1:8099/app/index.html'); await pg.wait_for_timeout(2500)
        res = {}
        name = await pg.evaluate("document.querySelector('.card.focus .name').textContent")
        if 'A' not in name: await pg.keyboard.press('ArrowLeft'); await pg.wait_for_timeout(300)
        await pg.keyboard.press('Enter')
        st = lambda: pg.evaluate("[document.getElementById('stage-status').textContent, !document.getElementById('video').paused && document.getElementById('video').readyState > 2]")
        seen_retry = False; ok = False
        for _ in range(40):
            await pg.wait_for_timeout(500); s = await st()
            if 'מנסה שוב' in s[0]: seen_retry = True
            if s[1]: ok = True; break
        res['down for a moment: says "trying again"'] = seen_retry
        res['and comes back by itself, playing'] = ok and 'לא זמין' not in (await st())[0]
        # a channel that stays down: after the tries, says so and stops
        await pg.keyboard.press('PageDown'); t0 = time.time(); last = ''
        for _ in range(100):
            await pg.wait_for_timeout(500); last = (await st())[0]
            if _ % 10 == 0: print('  t=%.0f status=%r' % (time.time() - t0, last))
            if last == 'השידור לא זמין כרגע': break
        res['stays down: after the tries, "not available" (%.0f s)' % (time.time() - t0)] = last == 'השידור לא זמין כרגע'
        res['last status'] = last; res['osd'] = await pg.evaluate("document.getElementById('osd-title').textContent")
        res['log'] = await pg.evaluate("JSON.parse(localStorage.getItem('tv.dbg')||'[]').slice(-15).join(' / ')")
        res['errors'] = errs
        for k, v in res.items(): print(k, ':', v)
        print('RETRY', 'PASS' if all(v is True for v in res.values() if isinstance(v, bool)) and not errs else 'FAIL')
        await b.close()
asyncio.run(main())
