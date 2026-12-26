# hundreds of quick, random remote presses on every kind of TV: no errors, no hang, always a way back home, and a channel still opens
# python3 monkey_test.py [tizen|android|webos] [seed] [presses]
import asyncio, json, random, re, sys, time, base64, io
import native_film_test as N
KIND = sys.argv[1] if len(sys.argv) > 1 else 'tizen'; SEED = int(sys.argv[2]) if len(sys.argv) > 2 else 1; N_KEYS = int(sys.argv[3]) if len(sys.argv) > 3 else 300
UA = {'tizen': 'Mozilla/5.0 (SMART-TV; LINUX; Tizen 6.0) AppleWebKit/537.36 (KHTML, like Gecko) 76.0.3809.146/6.0 TV Safari/537.36', 'webos': 'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/79.0.3945.79 Safari/537.36 WebAppManager'}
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
        b = await launch(p); ctx = await b.new_context(viewport={'width': 1920, 'height': 1080}, **({'user_agent': UA[KIND]} if KIND in UA else {}))
        await ctx.add_init_script(N.CREDS + {'tizen': N.TIZEN, 'android': N.ANDROID, 'webos': ''}[KIND] + "window.__left=0;window.close=function(){window.__left++};")
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e) + ' ' + str(getattr(e, 'stack', ''))[:300])); H = {'access-control-allow-origin': '*'}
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
        ev = pg.evaluate; rnd = random.Random(SEED); trail = []; bad = []; slow = 0
        keys = ['ArrowLeft'] * 6 + ['ArrowRight'] * 5 + ['ArrowUp'] * 5 + ['ArrowDown'] * 6 + ['Enter'] * 6 + ['Escape'] * 3 + ['PageUp', 'PageDown', '1', '5', '2', 'r', 'g', 'y', 'b', 'i', 'MediaPlayPause']
        STATE = """(()=>{const v=id=>{const e=document.getElementById(id);return !!e&&!e.classList.contains('hidden')&&getComputedStyle(e).display!=='none'};
          return {player:document.body.classList.contains('player'),vod:v('vod'),guide:v('guide'),lang:v('langpick'),report:v('report'),ask:v('vod-ask'),load:v('jfload'),focus:document.querySelectorAll('.card.focus,.top-btn.focus').length}})()"""
        home = lambda s: not (s['player'] or s['vod'] or s['guide'] or s['lang'] or s['report'])
        async def go_home():
            for n in range(12):
                s = await ev(STATE)
                if home(s): return n
                await pg.keyboard.press('Escape'); await pg.wait_for_timeout(350)
            return -1
        for i in range(N_KEYS):
            k = rnd.choice(keys); trail.append(k)
            if (await ev("(document.activeElement||{}).tagName")) == 'INPUT' and len(k) == 1: k = 'ArrowDown'
            t0 = time.time(); await pg.keyboard.press(k); await ev('1'); d = time.time() - t0; slow = max(slow, d)
            if d > 2: bad.append('hang %.1fs after %s' % (d, trail[-8:]))
            await pg.wait_for_timeout(rnd.choice([20, 40, 80, 150, 400, 900]))
            if errs: bad.append('error after %s: %s' % (trail[-10:], errs[0])); errs.clear()
            if i % 60 == 59:
                n = await go_home()
                if n < 0: bad.append('no way back home after %s: %s' % (trail[-12:], await ev(STATE))); await pg.screenshot(path='monkey_stuck.png'); break
        n = await go_home(); await pg.wait_for_timeout(600)
        s = await ev(STATE)
        if n < 0 or s['focus'] != 1: bad.append('home without one focused card: %s' % s); await pg.screenshot(path='monkey_stuck.png')
        if await ev("document.body.classList.contains('radio')"): await pg.keyboard.press('g'); await pg.wait_for_timeout(900)      # it may have ended on the radio list
        for _ in range(12): await pg.keyboard.press('ArrowUp'); await pg.wait_for_timeout(60)
        await pg.keyboard.press('ArrowDown'); await pg.wait_for_timeout(900)
        await pg.keyboard.press('1'); await pg.keyboard.press('2'); await pg.wait_for_timeout(5500)
        a = await ev("({p:document.body.classList.contains('player'),t:document.getElementById('osd-title').textContent,b:document.body.className,err:(document.getElementById('status')||{}).textContent})")
        if not a['p'] or '12' not in a['t']: bad.append('channel 12 did not open at the end: %s' % a); await pg.screenshot(path='monkey_end.png')
        for x in bad[:6]: print('  !!', x[:700])
        print(KIND, 'seed', SEED, 'presses', len(trail), '| slowest answer %.2fs' % slow); print('MONKEY', 'FAIL' if bad else 'PASS'); await b.close()
if __name__ == '__main__': asyncio.run(main())
