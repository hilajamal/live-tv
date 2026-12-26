# the new home screen and what came with it: sport today, reminders, one search, screensaver, report, "started … ago"
import asyncio, json, re, time, base64, io
from PIL import Image, ImageDraw
from playwright.async_api import async_playwright
from common import launch
NOW = time.time(); iso = lambda t: time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime(t))
L = lambda s: 'http://127.0.0.1:8099/live/%s/live.livx/playlist.m3u8' % s
CH = [('Kan11.il', 'Kan 11', 'kan11'), ('Keshet12.il', 'Keshet 12', 'keshet12'), ('Reshet13.il', 'Reshet 13', 'reshet13'), ('Now14.il', 'Now 14', 'now14'), ('5Sport.il', '5Sport', 'sport_5'), ('5Live.il', '5Live', 'sport_5_live'), ('5Gold.il', '5Gold', 'sport_5_gold')]
m3u = '#EXTM3U\n' + ''.join('#EXTINF:-1 tvg-id="%s" group-title="%s",%s\n%s\n' % (i, 'Sports' if '5' == i[0] else 'General', n, L(s)) for i, n, s in CH)
lives = [{'id': k + 1, 'title': n, 'slides': {'16x9': [{'url': '//x/live/' + s + '/live.livx/i.jpg'}]}} for k, (i, n, s) in enumerate(CH)]
def pic(n):
    im = Image.new('RGB', (480, 270), [(170, 60, 50), (40, 90, 160), (30, 120, 80), (150, 100, 30), (100, 50, 140)][n % 5]); d = ImageDraw.Draw(im); d.ellipse((160, 40, 320, 200), fill=(240, 200, 170)); b = io.BytesIO(); im.save(b, 'PNG'); return b.getvalue()
T = {5: [(-30, 60, 'ליגת העל: מכבי נגד הפועל'), (60, 90, 'אולפן'), (95, 200, 'ליגת האלופות: ריאל נגד באיירן')], 6: [(-20, 40, 'כדורסל: חצי גמר גביע המדינה')], 7: [(2.3, 100, 'טניס: גמר הטורניר'), (100, 200, 'שידור חוזר: משחק')]}
def progs(ids):
    out = []
    for i in ids:
        for k, (a, b, t) in enumerate(T.get(int(i), [(-100, -12, 'תוכנית קודמת'), (-12, 45, ['חדשות הערב', 'ארץ נהדרת', 'המרדף', 'הפטריוטים'][(int(i) - 1) % 4]), (45, 100, 'הסרט הגדול בירושלים')])):
            out.append({'title': t, 'description': 'תקציר של ' + t + ' עם עוד כמה מילים שמסבירות על מה מדובר בתוכנית.', 'since': iso(NOW + a * 60), 'till': iso(NOW + b * 60), 'live': {'id': int(i)}, 'images': {'16x9': [{'url': '//pic.test/%d.png?dstw=300&dsth=170' % (int(i) + k)}]}})
    return out
async def main():
    async with async_playwright() as p:
        b = await launch(p); ctx = await b.new_context(viewport={'width': 1920, 'height': 1080}); pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e))); H = {'access-control-allow-origin': '*'}
        async def route(r):
            u = r.request.url
            if 'iptv-org.github.io' in u: await r.fulfill(body=m3u if u.endswith('.m3u') else '[]', headers=H)
            elif 'pic.test' in u: await r.fulfill(body=pic(int(re.search(r'/(\d+)\.png', u).group(1))), headers={**H, 'content-type': 'image/png'})
            elif 'web.freetv.tv' in u and '/programmes' in u: await r.fulfill(body=json.dumps(progs([a or c for a, c in re.findall(r'liveId%5B%5D=(\d+)|liveId\[\]=(\d+)', u)])), headers={**H, 'content-type': 'application/json'})
            elif 'web.freetv.tv' in u: await r.fulfill(body=json.dumps({'items': lives}), headers=H)
            elif 'kan-index.json' in u: await r.fulfill(body=json.dumps({'at': 1, 'p': [['סיפורי ירושלים', '/content/archive1/vod/p-1/', '']], 'e': [[0, 'פרק 1 | ירושלים של פעם', 's1/5/']]}), headers=H)
            elif '127.0.0.1' in u: await r.continue_()
            else: await r.abort()
        await pg.route('**/*', route); await pg.goto('http://127.0.0.1:8099/app/index.html'); await pg.wait_for_timeout(5000)
        ev = pg.evaluate; key = pg.keyboard.press; res = {}
        titles = await ev("[...document.querySelectorAll('.row-title')].map(e=>e.textContent)")
        res['sport today right after the main channels: ' + ' | '.join(titles[:3])] = any('ספורט היום' in t for t in titles) and titles.index('ספורט היום') == titles.index('ערוצים מרכזיים') + 1
        res['cards show the programme'] = await ev("document.querySelectorAll('.card.cp .cpic').length") >= 4
        res['picture fills the screen'] = await ev("(r=>r.width>=1900&&r.height>=1060)(document.getElementById('stage').getBoundingClientRect())")
        await pg.wait_for_timeout(2500); await pg.screenshot(path='home1.png')
        await key('ArrowDown'); await pg.wait_for_timeout(1800); await pg.screenshot(path='home2.png')
        sp = await ev("[...document.querySelectorAll('.spcard')].map(e=>e.querySelector('.sp-t').textContent+' '+e.querySelector('.name').textContent)")
        res['games: live first, no reruns: ' + ' ; '.join(sp)] = sp[0].startswith('עכשיו') and sp[1].startswith('עכשיו') and len(sp) == 4 and not any('חוזר' in x or 'אולפן' in x for x in sp)
        await key('ArrowLeft'); await key('ArrowLeft'); await pg.wait_for_timeout(500); await key('Enter'); await pg.wait_for_timeout(500)
        res['OK on a coming game sets a reminder'] = len(await ev("JSON.parse(localStorage.getItem('tv.remind')||'[]')")) == 1 and not await ev("document.body.classList.contains('player')")
        await key('ArrowUp'); await pg.wait_for_timeout(300); await key('Escape'); await pg.wait_for_timeout(300)
        await key('Enter'); await pg.wait_for_timeout(1200); await pg.screenshot(path='home3.png')
        res['banner: ' + (await ev("(document.querySelector('.o-ago')||{}).textContent||''"))] = 'לפני 1' in await ev("(document.querySelector('.o-ago')||{}).textContent||''")
        for _ in range(110):
            await pg.wait_for_timeout(1000)
            if await ev("!document.getElementById('remind').classList.contains('hidden')"): break
        await pg.screenshot(path='home4.png'); res['the reminder shows while watching: ' + (await ev("document.getElementById('remind').innerText")).replace('\n', ' ')] = 'טניס' in await ev("document.getElementById('remind').innerText")
        await key('Enter'); await pg.wait_for_timeout(1500); res['OK goes to that channel'] = 'Gold' in await ev("document.getElementById('osd-title').textContent")
        await key('Escape'); await pg.wait_for_timeout(700)
        await ev("document.querySelector('[data-action=search]').click()"); await pg.wait_for_timeout(500); await pg.keyboard.type('ירושלים'); await pg.wait_for_timeout(1500)
        hs = await ev("[...document.querySelectorAll('#vod .vr h3')].map(e=>e.textContent)"); await pg.screenshot(path='home5.png')
        res['one search: ' + ' | '.join(hs)] = hs == ['בלוח השידורים', 'ספריית כאן']
        await ev("document.getElementById('vod-q').value='12'; document.getElementById('vod-q').dispatchEvent(new Event('input'))"); await pg.wait_for_timeout(700); await key('Enter'); await pg.wait_for_timeout(300); await key('Enter'); await pg.wait_for_timeout(1500)
        res['a channel by number, OK plays it'] = '12' in await ev("document.getElementById('osd-title').textContent") and await ev("document.body.classList.contains('player')")
        await key('Escape'); await pg.wait_for_timeout(500)
        await ev("document.querySelector('[data-action=report]').click()"); await pg.wait_for_timeout(400); await pg.screenshot(path='home6.png')
        res['report with a code'] = await ev("!!document.querySelector('#report svg') && /Hila TV/.test(document.querySelector('#report pre').textContent)")
        await key('Escape'); await ev("window.tvSaver()"); await pg.wait_for_timeout(3000); await pg.screenshot(path='home7.png')
        res['screensaver'] = await ev("!!document.querySelector('#saver img.on') && /\\d\\d:\\d\\d/.test(document.getElementById('sv-c').textContent)")
        await key('ArrowLeft'); await pg.wait_for_timeout(200); res['any key closes it'] = await ev("document.getElementById('saver').classList.contains('hidden')")
        res['channel 14 is gone for good'] = await ev("!/עכשיו 14|Now 14/.test(document.getElementById('rows').textContent)")
        res['errors'] = errs
        for k, v in res.items(): print(k, ':', v)
        print('HOME', 'PASS' if all(v is True for v in res.values() if not isinstance(v, list)) and not errs else 'FAIL'); await b.close()
asyncio.run(main())
