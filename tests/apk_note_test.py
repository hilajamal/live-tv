# an old installation package on an Android device: a clear note how to install again, once a day; a new package or Samsung/LG: nothing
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
      b = await launch(p); ok = True
      for name, js, want in (('old package, no updater', 'window.AndroidApp={}', True), ('package 3', 'window.AndroidApp={nativeVer:()=>3,installApk:u=>{window.__apk=u}}', True), ('new app, old one still there', 'window.AndroidApp={nativeVer:()=>5,installApk:()=>{},hasOld:()=>!window.__rm,removeOld:()=>{window.__rm=1},takeClip:()=>{var c=window.__c===undefined&&!localStorage.getItem("tv.moved")?"HILATV1:"+JSON.stringify({"tv.favs":"[\\"Keshet12.il\\"]"}):"";window.__c=1;return c}}', True), ('new package', 'window.AndroidApp={nativeVer:()=>4,installApk:()=>{}}', False), ('Samsung / LG', '', False), ('phone, old package', 'window.AndroidApp={}', True)):
        ph = name[0] == 'p' and 'phone' in name
        ctx = await b.new_context(**(dict(viewport={'width': 390, 'height': 844}, has_touch=True, is_mobile=True) if ph else dict(viewport={'width': 1920, 'height': 1080}))); await ctx.add_init_script(js); pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e))); H = {'access-control-allow-origin': '*'}
        async def route(r):
            u = r.request.url
            if 'iptv-org.github.io' in u: await r.fulfill(body=m3u if u.endswith('.m3u') else '[]', headers=H)
            elif 'apk.json' in u: await r.fulfill(body='{"v":4}', headers=H)
            elif 'pic.test' in u: await r.fulfill(body=pic(int(re.search(r'/(\d+)\.png', u).group(1))), headers={**H, 'content-type': 'image/png'})
            elif 'web.freetv.tv' in u and '/programmes' in u: await r.fulfill(body=json.dumps(progs([a or c for a, c in re.findall(r'liveId%5B%5D=(\d+)|liveId\[\]=(\d+)', u)])), headers={**H, 'content-type': 'application/json'})
            elif 'web.freetv.tv' in u: await r.fulfill(body=json.dumps({'items': lives}), headers=H)
            elif 'kan-index.json' in u: await r.fulfill(body=json.dumps({'at': 1, 'p': [['סיפורי ירושלים', '/content/archive1/vod/p-1/', '']], 'e': [[0, 'פרק 1 | ירושלים של פעם', 's1/5/']]}), headers=H)
            elif '127.0.0.1' in u: await r.continue_()
            else: await r.abort()
        await pg.route('**/*', route); await pg.goto('http://127.0.0.1:8099/app/index.html'); await pg.wait_for_timeout(5000)
        ev = pg.evaluate; key = pg.keyboard.press; res = {}
        await pg.wait_for_timeout(9500); vis = "!document.getElementById('apkup').classList.contains('hidden')"
        got = await ev(vis); good = got == want
        if want:
            await pg.screenshot(path='apk_%s.png' % name.replace(' ', '_').replace(',', ''))
            good = good and await ev("(r=>r.top>=0&&r.bottom<=innerHeight&&r.left>=0&&r.right<=innerWidth)(document.querySelector('.au-box').getBoundingClientRect())") and (name[:3] == 'new' or name == 'package 3' or 'tv.apk' in await ev("document.getElementById('apkup').innerText"))
            if ph: await pg.tap('#au-later')
            else: await key('Enter' if name == 'package 3' or name[:3] == 'new' else 'Escape')
            await pg.wait_for_timeout(300); good = good and not await ev(vis)
            if name == 'package 3': good = good and str(await ev("window.__apk")).endswith('tv.apk')
            if name[:3] == 'new': good = good and await ev("window.__rm===1 && localStorage.getItem('tv.favs')==='[\"Keshet12.il\"]'")
            if name == 'package 3': await ev('window.tvResume()'); await pg.wait_for_timeout(3500); good = good and await ev(vis) and 'להמשיך' in await ev("document.getElementById('au-go').textContent"); await key('Enter'); await pg.wait_for_timeout(500)   # the installer closed without installing
            if name == 'package 3': await pg.reload(); await pg.wait_for_timeout(7000); good = good and await ev(vis); await key('Escape')   # tried, Android closed the app: it goes on from there at once
            await pg.reload(); await pg.wait_for_timeout(14000); good = good and not await ev(vis)      # not again on the same day
        ok = ok and good and not errs; print(name, '| shown:', got, '|', 'ok' if good else 'BAD', errs[:1]); await ctx.close()
      print('APKNOTE', 'PASS' if ok else 'FAIL'); await b.close()
asyncio.run(main())
