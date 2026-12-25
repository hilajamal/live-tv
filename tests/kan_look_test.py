# Kan's library: which row a programme lands in, the summary of the programme in focus, and tall posters shown whole
import asyncio, json, io
from PIL import Image, ImageDraw
from playwright.async_api import async_playwright
from common import launch
def pic(w, h):
    im = Image.new('RGB', (w, h), (40, 90, 140)); d = ImageDraw.Draw(im)
    d.ellipse((w*.25, 4, w*.75, 4 + w*.5), fill=(240, 200, 170)); d.rectangle((0, h*.85, w, h), fill=(200, 60, 60)); b = io.BytesIO(); im.save(b, 'PNG'); return b.getvalue()
def card(href, alt, desc, img): return f'<a href="{href}"><img src="/media/{img}.png" alt="{alt}"><h3>{desc}</h3></a>'
A = '/content/archive1/vod/'
SERIES = [('p-1', 'קרובים קרובים', 'קומדיית המצבים המיתולוגית אודות עלילותיהם של דיירי ויטק 9', 'tall'), ('p-2', 'בבית של פיסטוק', 'הרפתקאותיהם ומופעיהם של פיסטוק והבובה רגע, מוצגות לילדים', 'wide'),
          ('p-3', 'תיאטרון מצולם 2', 'הצגות', 'wide'), ('p-5', 'זהו זה', 'שרים, רוקדים ומופיעים', 'tall')] + [('p-%d' % i, 'סדרה %d' % i, 'סדרה', 'tall' if i % 2 else 'wide') for i in range(20, 30)]
MUSIC = [('p-6', 'להקה על הבמה', 'לילות יפו העתיקה 1997', 'wide'), ('p-7', 'שלום חנוך', 'חגיגת יום הולדת 80', 'tall'), ('p-8', 'עוד להיט', 'תוכנית מוזיקה', 'wide')]
H2 = lambda t: '<h2>%s</h2>' % t
SER_PAGE = lambda: '<html><body>' + H2('מי אתה חושב שאתה?') + H2('קומדיה וסאטירה מהארכיון') + ''.join(card(A + h + '/', t, d, i) for h, t, d, i in (SERIES[0], SERIES[3])) + H2('ילדים ונוער מהארכיון') + card(A + SERIES[1][0] + '/', *SERIES[1][1:]) + H2('תרבות ופנאי מהארכיון') + card(A + SERIES[2][0] + '/', *SERIES[2][1:]) + H2('דרמה מהארכיון') + ''.join(card(A + h + '/', t, d, i) for h, t, d, i in SERIES[4:]) + '</body></html>'
page = lambda l: '<html><body>' + ''.join(card(A + h + '/', t, d, i) for h, t, d, i in l) + '</body></html>'
LONG = 'זהו התקציר המלא מהעמוד של התוכנית, ארוך יותר מהכיתוב הקצר שברשימה, ומספר על מה היא.'
async def main():
    async with async_playwright() as p:
        b = await launch(p); ctx = await b.new_context(viewport={'width': 1920, 'height': 1080}); pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e))); hits = []
        async def route(r):
            u = r.request.url; H = {'access-control-allow-origin': '*', 'content-type': 'text/html; charset=utf-8'}
            if 'iptv-org.github.io' in u: await r.fulfill(body='#EXTM3U\n#EXTINF:-1 tvg-id="Kan11.il@SD" group-title="General",Kan 11\nhttp://127.0.0.1:8099/live/kan11/live.livx/playlist.m3u8\n' if u.endswith('.m3u') else '[]', headers={'access-control-allow-origin': '*'})
            elif 'lobby/series' in u: await r.fulfill(body=SER_PAGE(), headers=H)
            elif 'lobby/archive_music' in u: await r.fulfill(body=page(MUSIC), headers=H)
            elif 'kan.org.il/media/' in u: await r.fulfill(body=pic(300, 450) if 'tall' in u else pic(490, 272), headers={'content-type': 'image/png', 'access-control-allow-origin': '*'})
            elif 'kan.org.il/content/' in u: hits.append(u); await r.fulfill(body='<html><head><meta name="description" content="%s"></head><body></body></html>' % LONG, headers=H)
            elif '127.0.0.1' in u: await r.continue_()
            else: await r.abort()
        await pg.route('**/*', route)
        await pg.goto('http://127.0.0.1:8099/app/index.html'); await pg.wait_for_timeout(2000)
        ev = pg.evaluate; res = {}
        await ev("document.querySelector('[data-action=vod]').click()"); await pg.wait_for_timeout(2500)
        rows = await ev("Object.fromEntries(JSON.parse(localStorage.getItem('tv.vod.cat6')).rows.map(r=>[r.title,r.items.map(i=>i.t)]))")
        res['each under its kind'] = (rows.get('😂 קומדיה וסאטירה') == ['קרובים קרובים', 'זהו זה'] and rows.get('🧸 ילדים ונוער') == ['בבית של פיסטוק'] and
            len(rows.get('🎞 סדרות ודרמה', [])) == 10 and len(rows.get('🎵 מוזיקה והופעות', [])) == 4 and any('תיאטרון מצולם 2' in v for k, v in rows.items() if 'הצגות' in k)) or json.dumps(rows, ensure_ascii=False)
        for _ in range(8):
            if await ev("document.getElementById('vi-title').textContent") == 'קרובים קרובים': break
            await pg.keyboard.press('ArrowDown'); await pg.wait_for_timeout(200)
        res['name of the programme in focus at the top'] = await ev("document.getElementById('vi-title').textContent") == 'קרובים קרובים'
        res['short line at once'] = 'קומדיית' in await ev("document.getElementById('vi-desc').textContent")
        await pg.wait_for_timeout(1200)
        res['then the full summary from its page'] = await ev("document.getElementById('vi-desc').textContent") == LONG
        await pg.screenshot(path='kan_look.png')
        n = len(hits); await pg.keyboard.press('ArrowLeft'); await pg.wait_for_timeout(100); await pg.keyboard.press('ArrowLeft'); await pg.wait_for_timeout(100); await pg.keyboard.press('ArrowRight'); await pg.wait_for_timeout(100); await pg.keyboard.press('ArrowRight'); await pg.wait_for_timeout(1000)
        res['passing quickly downloads nothing, a known one is not fetched again'] = len(hits) == n
        g = await ev("""[...document.querySelectorAll('#vod .vc')].filter(c=>c.querySelector('img').naturalHeight>c.querySelector('img').naturalWidth).map(c=>[c.querySelector('.vi').classList.contains('por'),getComputedStyle(c.querySelector('img')).objectFit])""")
        res['tall posters shown whole (%d)' % len(g)] = len(g) > 2 and all(x == [True, 'contain'] for x in g)
        res['focused card fully on the screen'] = await ev("(()=>{const r=document.querySelector('#vod .vc.f').getBoundingClientRect();return r.top>=0&&r.bottom<=1080&&r.left>=0&&r.right<=1920})()")
        for _ in range(6): await pg.keyboard.press('ArrowDown'); await pg.wait_for_timeout(100)
        await pg.wait_for_timeout(500); await pg.screenshot(path='kan_look2.png')
        res['last row: focused card fully on the screen'] = await ev("(()=>{const r=document.querySelector('#vod .vc.f').getBoundingClientRect();return r.top>=0&&r.bottom<=1080})()")
        res['errors'] = errs
        for k, v in res.items(): print(k, ':', v)
        print('KANLOOK', 'PASS' if all(v is True for v in res.values() if not isinstance(v, list)) and not errs else 'FAIL')
        await b.close()
asyncio.run(main())
