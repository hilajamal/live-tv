# signing in to the films server from the phone: the TV shows a code, the phone's form opens from it, and the TV signs in by itself.
# What passes through the message service must be unreadable and never hold the password.   python3 link_test.py [real]
import asyncio, json, sys
from playwright.async_api import async_playwright
from common import launch
REAL = 'real' in sys.argv                                    # CI: a real Jellyfin server and the real message service
SRV, USER, PW = ('http://127.0.0.1:8096', 'ci', 'ci-throwaway') if REAL else ('http://127.0.0.1:8099/jf', 'hila', 'correct horse')
box = {}; sent = []; H = {'access-control-allow-origin': '*'}
async def main():
    async with async_playwright() as p:
        b = await launch(p); res = {}; errs = []
        async def route(r):
            u = r.request.url
            if 'ntfy' in u:
                t = u.split('/')[3]
                if not REAL and 'ntfy.sh' in u and r.request.method == 'POST': return await r.abort()      # one service refuses: the other is enough
                if r.request.method == 'POST': sent.append(r.request.post_data)
                if REAL: return await r.continue_()
                if r.request.method == 'POST': box.setdefault(t, []).append(json.dumps({'id': str(len(sent)), 'event': 'message', 'message': r.request.post_data})); return await r.fulfill(body='{}', headers=H)
                if u.endswith('/sse'): return await r.abort()
                return await r.fulfill(body='\n'.join(['{"id":"x","event":"message","message":"garbage"}'] + box.get(t, [])), headers=H)
            if '127.0.0.1' in u: await r.continue_()
            elif 'iptv-org.github.io' in u and u.endswith('.m3u'): await r.fulfill(body='#EXTM3U\n#EXTINF:-1 tvg-id="Kan11.il@SD" group-title="General",Kan 11\nhttp://127.0.0.1:8099/live/kan11/live.livx/playlist.m3u8\n', headers=H)
            else: await r.abort()
        tv = await (await b.new_context(viewport={'width': 1920, 'height': 1080})).new_page(); await tv.route('**/*', route); tv.on('pageerror', lambda e: errs.append('tv ' + str(e)))
        ph = await (await b.new_context(viewport={'width': 390, 'height': 844}, has_touch=True, is_mobile=True, device_scale_factor=2)).new_page(); await ph.route('**/*', route); ph.on('pageerror', lambda e: errs.append('phone ' + str(e)))
        await tv.goto('http://127.0.0.1:8099/app/index.html'); await tv.wait_for_timeout(3500)
        await tv.evaluate("document.querySelector('[data-action=jf]').click()"); await tv.wait_for_timeout(900); await tv.screenshot(path='link_tv.png')
        url = await tv.evaluate("(document.getElementById('jfs-lqr')||{}).getAttribute('data-url')")
        res['a code on the TV, no typing'] = bool(url) and '/c.html#' in url and await tv.evaluate("!document.getElementById('jfs-url').offsetParent && !!document.querySelector('#jfs-lqr svg')")
        await ph.goto('http://127.0.0.1:8099/app/c.html#' + url.split('#')[1]); await ph.wait_for_timeout(500); await ph.screenshot(path='link_phone.png')
        res['the key leaves the address'] = '#' not in ph.url
        async def fill(pw):
            await ph.fill('#s', SRV); await ph.fill('#u', USER); await ph.fill('#p', pw); await ph.tap('#go')
        if REAL:
            await fill('wrong'); await ph.wait_for_timeout(4000); res['wrong password is said'] = 'לא נכונים' in await ph.inner_text('#m')
        await fill(PW)
        for _ in range(60):
            if await tv.evaluate("!!localStorage.getItem('tv.jf')"): break
            await tv.wait_for_timeout(500)
        res['the TV is signed in'] = await tv.evaluate("(()=>{const j=JSON.parse(localStorage.getItem('tv.jf')||'{}');return !!(j.t&&j.u)&&j.s.startsWith('http')&&document.getElementById('jfs').classList.contains('hidden')})()")
        for _ in range(30):
            if await ph.evaluate("!document.getElementById('done').classList.contains('hide')"): break
            await ph.wait_for_timeout(500)
        await ph.screenshot(path='link_phone2.png'); await tv.wait_for_timeout(1500); await tv.screenshot(path='link_tv2.png')
        res['the phone says so'] = await ph.evaluate("!document.getElementById('done').classList.contains('hide')") and 'מחוברת' in await ph.inner_text('#dt')
        import base64
        raw = ' '.join(sent) + ' '.join(base64.b64decode(x).decode('latin1') for x in sent)
        res['nothing readable on the way'] = len(sent) >= 2 and not any(w in raw for w in (PW, USER, '127.0.0.1', 'Secret', 'http'))
        # someone else's message on the same subject is ignored
        ok = all(res.values()) and not errs
        for k, v in res.items(): print(k, ':', v)
        print('errors :', errs[:3]); print('LINK', 'PASS' if ok else 'FAIL'); await b.close()
asyncio.run(main())
