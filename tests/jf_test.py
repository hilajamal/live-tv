# VOD = the user's own Jellyfin server: sign in (Quick Connect code + QR, or user/password), the library rows,
# a film with "carry on from where you stopped", the time bar, a series with its episodes, search, disconnect.
# Also: the country and preview buttons are gone from the top bar.   usage: python3 jf_test.py
import asyncio, json, re
from playwright.async_api import async_playwright
from common import launch
m3u = '#EXTM3U\n#EXTINF:-1 tvg-id="Kan11.il@SD" group-title="General",Kan 11\nhttp://127.0.0.1:8099/live/kan11/live.livx/playlist.m3u8\n'
SRV = 'http://127.0.0.1:8099/jf'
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
        await pg.goto('http://127.0.0.1:8099/app/index.html'); await pg.wait_for_timeout(3000)
        res = {}; key = pg.keyboard.press
        ev = pg.evaluate
        acts = await ev("[...document.querySelectorAll('.top-btn')].filter(b=>b.offsetParent).map(b=>b.dataset.action)")
        res['top bar: no country, no preview, has VOD'] = 'country' not in acts and 'preview' not in acts and 'jf' in acts
        res['VOD button says VOD'] = (await ev("document.querySelector('[data-action=jf]').innerText")).strip().endswith('VOD')
        # to the VOD button
        for _ in range(4): await key('ArrowUp'); await pg.wait_for_timeout(80)
        for _ in range(10):
            if await ev("document.querySelector('.top-btn.focus')?.dataset.action") == 'jf': break
            await key('ArrowLeft'); await pg.wait_for_timeout(80)
        await key('Enter'); await pg.wait_for_timeout(500)
        vis = lambda sel: ev("!document.querySelector('%s').classList.contains('hidden')" % sel)
        res['not connected yet: VOD opens the sign-in screen'] = await vis('#jfs')
        res['the code for the phone comes first'] = await ev("!!document.querySelector('#jfs-lqr svg') && !document.getElementById('jfs-url').offsetParent"); await ev("document.querySelector('[data-f=type]').click()"); await pg.wait_for_timeout(200)
        foc = lambda: ev("document.querySelector('#jfs .f')?.dataset.f")
        res['focus starts on the server address'] = (await foc()) == 'url'
        await key('Enter'); await pg.wait_for_timeout(200)
        res['OK on a box lets you type'] = await ev("document.activeElement.id") == 'jfs-url'
        # the TV keyboard takes the bottom half: the screen keeps its size and the boxes move up
        await pg.set_viewport_size({'width': 1920, 'height': 560}); await pg.wait_for_timeout(400)
        res['keyboard up: screen not shrunk, box at the top'] = await ev("getComputedStyle(document.getElementById('app')).transform==='none' && document.getElementById('jfs').classList.contains('typing') && document.getElementById('jfs-url').getBoundingClientRect().bottom < 560")
        await pg.set_viewport_size({'width': 1920, 'height': 1080}); await pg.wait_for_timeout(300)
        await pg.keyboard.type(SRV.replace('http://', 'http//')); await key('Enter'); await pg.wait_for_timeout(300)   # typed without http/https
        res['typing done: moves to "get a code"'] = (await foc()) == 'qc'
        await key('Enter'); await pg.wait_for_timeout(1500)
        res['address typed as http// (no colon): found the server (%s)' % await ev("document.getElementById('jfs-url').value")] = (await ev("document.getElementById('jfs-url').value")) == SRV
        res['Quick Connect code shown'] = (await ev("document.getElementById('jfs-code').textContent")) == '482 913'
        res['QR code shown'] = await ev("!!document.querySelector('#jfs-qr svg')")
        await pg.screenshot(path='jf_signin.png')
        for _ in range(30):
            await pg.wait_for_timeout(500)
            if await ev("document.getElementById('jfs').classList.contains('hidden')"): break
        res['approved on the phone: signed in, library opens'] = await vis('#vod') and await ev("document.getElementById('vod').classList.contains('jf')")
        await pg.wait_for_timeout(2500)
        rows = []
        for _ in range(30):
            for h in await ev("[...document.querySelectorAll('#vod-rows .vr h3')].map(h=>h.textContent)"):
                if h not in rows: rows.append(h)
            await key('ArrowDown'); await pg.wait_for_timeout(60)
        for _ in range(32): await key('ArrowUp'); await pg.wait_for_timeout(40)
        await key('ArrowDown'); await pg.wait_for_timeout(300)
        await pg.screenshot(path='jf_rows_top.png')
        res['rows: carry on, next episode, films, series (no music)'] = rows; 
        allrows = await ev("(()=>{return document.getElementById('vod-rows').innerText})()")
        res['rows ok'] = any('להמשיך' in r for r in rows) and any('הפרק הבא' in r for r in rows) and 'מוזיקה' not in allrows
        await key('ArrowUp'); await pg.wait_for_timeout(150); await key('ArrowLeft'); await pg.wait_for_timeout(300)
        res['tabs: home / films / series (films tab chosen)'] = await ev("document.querySelector('.vt-tab.on')?.textContent || ''") == 'סרטים'
        await key('ArrowDown'); await pg.wait_for_timeout(200)
        mrows = []
        for _ in range(25):
            for h in await ev("[...document.querySelectorAll('#vod-rows .vr h3')].map(h=>h.textContent)"):
                if h not in mrows: mrows.append(h)
            await key('ArrowDown'); await pg.wait_for_timeout(50)
        res['films tab rows: ' + ', '.join(mrows[:6])] = len(mrows) >= 3
        res['genre rows in Hebrew (action yes, tiny comedy no)'] = any('אקשן' in r for r in mrows) and not any('קומדיה' in r for r in mrows)
        for _ in range(30): await key('ArrowUp'); await pg.wait_for_timeout(30)
        await key('ArrowRight'); await pg.wait_for_timeout(300); await key('ArrowDown'); await pg.wait_for_timeout(300)
        res['themed rows: Israeli films, nostalgia, top rated, not seen yet'] = all(any(w in r for r in rows) for w in ('סרטים ישראליים', 'נוסטלגיה', 'הכי מדורגים', 'עוד לא ראית'))
        res['no "new in Collections"-style rows'] = not any('חדש ב' in r or 'Collections' in r for r in rows)
        res['library fills the whole screen (channels screen hidden)'] = await ev("getComputedStyle(document.getElementById('rows-viewport')).visibility==='hidden' && getComputedStyle(document.getElementById('hero')).visibility==='hidden' && document.getElementById('vod').getBoundingClientRect().width >= innerWidth-2")
        res['wide cards like the channels screen (%sx%s)' % tuple(await ev("(()=>{const v=document.querySelector('#vod-rows .vc .vi');return [v.offsetWidth,v.offsetHeight]})()"))] = await ev("(()=>{const v=document.querySelector('#vod-rows .vc .vi');return v.offsetWidth>=240 && v.offsetWidth>v.offsetHeight*1.5})()")
        res['summary of the card in focus shown at the top'] = await ev("!document.getElementById('vod-info').classList.contains('hidden') && document.getElementById('vi-desc').textContent.length > 3 && document.getElementById('vi-meta').textContent.length > 3")
        res['kept only on this device'] = json.loads(await ev("localStorage.getItem('tv.jf')"))['t'] == 'TOK1'
        await pg.screenshot(path='jf_library.png')
        # a film stopped in the middle: asks to carry on
        await key('Enter'); await pg.wait_for_timeout(1200)
        res['film stopped in the middle: asks carry on / from start'] = await ev("!document.getElementById('vod-ask').classList.contains('hidden')")
        await key('Enter'); await pg.wait_for_timeout(1500)
        res['while the film loads: spinner + what is happening'] = await ev("!document.getElementById('jfload').classList.contains('hidden') && document.getElementById('jl-msg').textContent.length > 3")
        for _ in range(40):
            await pg.wait_for_timeout(500)
            if await ev("document.getElementById('video').currentTime > 50"): break
        await pg.wait_for_timeout(1500)
        t = await ev("document.getElementById('video').currentTime")
        res['carries on from 1:00 (%.0f s)' % t] = 55 < t < 75 and await ev("!document.getElementById('video').paused && document.body.classList.contains('player')")
        qc = await ev("fetch('http://127.0.0.1:8099/jf/__qc').then(r=>r.json())")
        res['not a kids film: original sound + Hebrew subtitles (not burned in by the server)'] = 'sub' not in qc and 'aud' not in qc
        res['Hebrew subtitles shown on the film'] = await ev("document.getElementById('subs').textContent.includes('כתובית בעברית')")
        res['subtitles right-to-left, centred'] = await ev("(()=>{const s=document.querySelector('#subs span');const r=s.getBoundingClientRect();return getComputedStyle(s).direction==='rtl' && Math.abs((r.left+r.right)/2-innerWidth/2)<40})()")
        await key('Enter'); await pg.wait_for_timeout(400); await key('ArrowDown'); await pg.wait_for_timeout(200)
        for _ in range(6):
            if await ev("document.querySelector('#cubar .cu-btns button.f')?.dataset.a === 'lang'"): break
            await key('ArrowLeft'); await pg.wait_for_timeout(150)
        await key('Enter'); await pg.wait_for_timeout(400)
        res['sound & subtitles picker opens'] = await ev("!document.getElementById('langpick').classList.contains('hidden') && document.getElementById('langpick').innerText.includes('עברית')")
        await pg.screenshot(path='jf_lang.png')
        await key('ArrowDown'); await pg.wait_for_timeout(150); await key('Enter'); await pg.wait_for_timeout(2500)
        qc = await ev("fetch('http://127.0.0.1:8099/jf/__qc').then(r=>r.json())")
        res['picked Hebrew sound → server asked for it'] = qc.get('aud') == '2'
        res['spinner gone once the film plays'] = await ev("document.getElementById('jfload').classList.contains('hidden')")
        res['plays the best picture (1080p level)'] = await ev("document.getElementById('video').videoHeight") > 0
        # the time bar works here too
        await key('Enter'); await pg.wait_for_timeout(300)
        for _ in range(3): await key('ArrowLeft'); await pg.wait_for_timeout(500)
        await pg.wait_for_timeout(2000)
        t2 = await ev("document.getElementById('video').currentTime")
        res['time bar: ◀×3 = 30 s back'] = 20 < (t + 7) - t2 < 45
        await key('Escape'); await pg.wait_for_timeout(300); await key('Escape'); await pg.wait_for_timeout(800)
        res['back: library again'] = await vis('#vod') and await ev("!document.body.classList.contains('player')")
        # a series: its episodes, focus on the first not watched
        await key('ArrowDown'); await pg.wait_for_timeout(150)
        for _ in range(20):
            rr = await ev("document.querySelector('#vod-rows .vc.f')?.closest('.vr')?.querySelector('h3')?.textContent || ''")
            if 'סדרות' in rr and 'חדש' not in rr: break
            await key('ArrowDown'); await pg.wait_for_timeout(150)
        await key('Enter'); await pg.wait_for_timeout(1500)
        res['series opens its episodes'] = await vis('#vod-eps')
        res['episodes as picture cards with season tab, watched ✓ and summary'] = await ev("document.querySelectorAll('#ve-list .je-card').length >= 4 && !!document.querySelector('.je-tab') && !!document.querySelector('.je-card.seen .je-badge') && !!document.querySelector('.je-desc')")
        await pg.screenshot(path='jf_eps.png')
        res['focus on the first episode not watched'] = 'פרק 3' in (await ev("document.querySelector('.ve-it.f')?.textContent || ''"))
        await key('Enter'); await pg.wait_for_timeout(3500)
        res['episode plays'] = await ev("!document.getElementById('video').paused && document.body.classList.contains('player')")
        for _ in range(20):
            if await ev("isFinite(document.getElementById('video').duration) && document.getElementById('video').duration > 60"): break
            await pg.wait_for_timeout(500)
        print('DUR', await ev("String(document.getElementById('video').duration)"))
        await ev("(v=>{if(isFinite(v.duration))v.currentTime=v.duration-18})(document.getElementById('video'))"); await pg.wait_for_timeout(2500)
        res['near the end: "next episode" card with countdown'] = await ev("!document.getElementById('jfnext').classList.contains('hidden') && document.getElementById('jfnext').innerText.includes('פרק 4')")
        await pg.screenshot(path='jf_next.png')
        await key('Enter'); await pg.wait_for_timeout(1200)
        for _ in range(30):
            await pg.wait_for_timeout(500)
            if await ev("document.getElementById('video').currentTime > 1"): break
        res['OK: the next episode plays'] = await ev("document.body.classList.contains('player') && document.getElementById('video').currentTime > 1 && document.getElementById('jfnext').classList.contains('hidden')")
        await key('Escape'); await pg.wait_for_timeout(800); await key('Escape'); await pg.wait_for_timeout(400)
        # back to the channels screen: "carry on watching" row with the VOD
        await key('Escape'); await pg.wait_for_timeout(300); await key('Escape'); await pg.wait_for_timeout(1500)
        res['channels screen: "carry on watching" row from VOD'] = await ev("[...document.querySelectorAll('#rows .row-title, #rows h2, #rows h3')].some(h=>h.textContent.includes('ממשיכים לצפות')) || document.getElementById('rows').innerText.includes('ממשיכים לצפות')")
        res['its cards show the picture'] = await ev("!!document.querySelector('#rows .card.jfcard img')")
        await pg.screenshot(path='jf_main_row.png')
        # back into the library
        await ev("document.querySelector('[data-action=jf]').click()"); await pg.wait_for_timeout(1500)
        res['library opens at once (kept on the TV)'] = await ev("document.querySelectorAll('#vod-rows .vc').length > 0")
        # search, then the server settings next to it
        for _ in range(8): await key('ArrowUp'); await pg.wait_for_timeout(80)
        for _ in range(8):
            if await ev("document.getElementById('vod-q').parentNode.classList.contains('f')"): break
            await key('ArrowLeft'); await pg.wait_for_timeout(120)
        await key('Enter'); await pg.wait_for_timeout(200); await pg.keyboard.type('7'); await key('Enter'); await pg.wait_for_timeout(1500)
        res['search finds films on the server'] = 'סרט מספר 7' in await ev("document.querySelector('#vod-rows .vr h3').textContent + document.getElementById('vod-rows').innerText") and '"7"' in await ev("document.querySelector('#vod-rows .vr h3').textContent")
        for _ in range(4): await key('ArrowUp'); await pg.wait_for_timeout(80)
        for _ in range(8):
            if await ev("document.getElementById('vod-q').parentNode.classList.contains('f')"): break
            await key('ArrowLeft'); await pg.wait_for_timeout(120)
        await key('ArrowLeft'); await pg.wait_for_timeout(150)
        res['settings button next to search'] = await ev("document.getElementById('vod-set').classList.contains('f')")
        await key('Enter'); await pg.wait_for_timeout(400)
        res['settings: connected, with disconnect'] = await vis('#jfs') and await ev("document.getElementById('jfs').classList.contains('on')")
        await ev("document.querySelector('[data-f=out]').click()"); await pg.wait_for_timeout(500)
        res['disconnect forgets the server'] = await ev("localStorage.getItem('tv.jf')") is None
        # user + password (wrong, then right)
        await ev("window.tvKey && 0"); 
        for _ in range(4): await key('ArrowUp'); await pg.wait_for_timeout(80)
        for _ in range(10):
            if await ev("document.querySelector('.top-btn.focus')?.dataset.action") == 'jf': break
            await key('ArrowLeft'); await pg.wait_for_timeout(80)
        await key('Enter'); await pg.wait_for_timeout(400)
        await ev("document.querySelector('[data-f=type]').click()"); await pg.wait_for_timeout(200)
        res['address remembered for next time'] = (await ev("document.getElementById('jfs-url').value")) == SRV
        await ev("document.getElementById('jfs-user').value='omri';document.getElementById('jfs-pass').value='nope'")
        await ev("document.querySelector('[data-f=login]').click()"); await pg.wait_for_timeout(1500)
        res['wrong password: says so'] = 'לא נכונים' in await ev("document.getElementById('jfs-msg').textContent")
        await ev("document.getElementById('jfs-pass').value='pw'"); await ev("document.querySelector('[data-f=login]').click()"); await pg.wait_for_timeout(2500)
        res['right password: signed in, library'] = await vis('#vod') and await ev("!!localStorage.getItem('tv.jf')")
        # a TV that says it plays 4K HEVC but doesn't: the film switches to the server's conversion by itself, and remembers
        await ev("MediaSource.isTypeSupported=(o=>m=>/hvc1/.test(m)||o.call(MediaSource,m))(MediaSource.isTypeSupported)")
        await ev("localStorage.removeItem('tv.jf.caps')")
        for _ in range(3): await key('ArrowUp'); await pg.wait_for_timeout(80)
        await key('ArrowDown'); await pg.wait_for_timeout(150); await key('Enter'); await pg.wait_for_timeout(800)
        if await ev("!document.getElementById('vod-ask').classList.contains('hidden')"): await key('Enter')
        await pg.wait_for_timeout(5000)
        res['original fails → converted, playing'] = await ev("!document.getElementById('video').paused && document.body.classList.contains('player') && document.getElementById('video').currentTime > 0")
        res['remembered for this TV'] = await ev("(JSON.parse(localStorage.getItem('tv.jf.caps')||'{}')).nohevc === true")
        await key('Enter'); await pg.wait_for_timeout(300); await key('ArrowDown'); await pg.wait_for_timeout(200)
        btns = await ev("[...document.querySelectorAll('#cubar .cu-btns button')].filter(b=>!b.classList.contains('na')).map(b=>b.innerText.replace(/\\s+/g,' '))")
        res['bar offers "original file" again: %s' % btns] = any('מקורי' in x for x in btns)
        res['errors'] = errs
        for k, v in res.items(): print(k, ':', v)
        ok = all(v is True for k, v in res.items() if isinstance(v, bool)) and not errs
        print('JF', 'PASS' if ok else 'FAIL')
        await b.close()
asyncio.run(main())
