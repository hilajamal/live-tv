# "Play it on the television": a phone and a television signed in to the same server; the film moves to the television, at the same moment.
#   python3 tv_remote_test.py        (a made-up server between them)      python3 tv_remote_test.py real   (a real Jellyfin, in CI)
import asyncio, json, re, sys, urllib.request
from playwright.async_api import async_playwright
from common import launch
import native_film_test as N
from phone_back_test import AN, IP, M3U
REAL = 'real' in sys.argv; SAM = 'Mozilla/5.0 (SMART-TV; LINUX; Tizen 5.5) AppleWebKit/537.36 (KHTML, like Gecko) 69.0.3497.106/5.5 TV Safari/537.36'
XIA = 'Mozilla/5.0 (Linux; Android 11; MiTV-MOOQ0 Build/RTT2; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/110.0 Safari/537.36'
WS = "(()=>{window.__ws=[];window.WebSocket=class{constructor(u){this.u=u;__ws.push(this);setTimeout(()=>{if(!window.__nows){this.up=true;this.onopen&&this.onopen()}else this.onclose&&this.onclose()},50)}send(){}close(){this.up=false;this.onclose&&this.onclose()}}})();"
def creds(dev):
    if not REAL: return N.CREDS + "localStorage.setItem('tv.jf.dev',JSON.stringify('%s'));" % dev
    J = json.load(open('real_jf.json')); rq = urllib.request.Request(J['s'] + '/Users/AuthenticateByName', data=json.dumps({'Username': 'ci', 'Pw': 'ci-throwaway'}).encode(), headers={'Content-Type': 'application/json', 'Authorization': 'MediaBrowser Client="Hila TV", Device="TV", DeviceId="%s", Version="1"' % dev}, method='POST')
    a = json.loads(urllib.request.urlopen(rq).read()); return "localStorage.setItem('tv.jf',JSON.stringify({s:'%s',t:'%s',u:'%s',n:'ci',sn:'CI'}));localStorage.setItem('tv.jf.dev',JSON.stringify('%s'));" % (J['s'], a['AccessToken'], J['u'], dev)
async def main():
    async with async_playwright() as p:
        b = await (p.chromium.launch(channel='chrome', args=['--autoplay-policy=no-user-gesture-required']) if REAL else launch(p)); allok = True
        for kind, ua, native in ((('chrome', XIA, ''),) if REAL else (('samsung', SAM, N.TIZEN), ('xiaomi', XIA, N.ANDROID))):
            S = {'now': None, 'deaf': False, 'cmd': []}; errs = []; dels = []; res = {}
            tc = await b.new_context(viewport={'width': 1920, 'height': 1080}, user_agent=ua); await tc.add_init_script(creds('dev-tv') + native + ('' if REAL else WS)); tv = await tc.new_page()
            pc = await b.new_context(viewport={'width': 412, 'height': 915}, is_mobile=True, has_touch=True, user_agent=AN); await pc.add_init_script(creds('dev-phone')); ph = await pc.new_page()
            for who, pg in (('tv', tv), ('phone', ph)):
                pg.on('pageerror', lambda e, w=who: errs.append(w + ' ' + str(e)))
                async def route(r, _=None, who=who):
                    u = r.request.url; m = r.request.method
                    if 'iptv-org.github.io' in u: await r.fulfill(body=M3U if u.endswith('.m3u') else '[]', headers={'access-control-allow-origin': '*'}); return
                    if '127.0.0.1' not in u: await r.abort(); return
                    if 'ActiveEncodings' in u and m == 'DELETE': dels.append(who)
                    if REAL or m == 'OPTIONS': await r.continue_(); return
                    ok = lambda o: r.fulfill(json=o, headers={'access-control-allow-origin': '*'})
                    if re.search(r'/Sessions(\?|$)', u):
                        up = await tv.evaluate("!!(window.__ws||[]).some(w=>w.up)")
                        await ok([{'Id': 'p', 'Client': 'Hila TV', 'DeviceId': 'dev-phone', 'DeviceName': 'Phone', 'RemoteEndPoint': '192.168.1.20'}, {'Id': 'dad', 'Client': 'Hila TV', 'DeviceId': 'dev-dad', 'DeviceName': 'TCL', 'SupportsRemoteControl': True, 'RemoteEndPoint': '80.1.2.3', 'UserId': 'U1'}] + ([{'Id': 's-tv', 'Client': 'Hila TV', 'DeviceId': 'dev-tv', 'DeviceName': S.get('name', '?'), 'SupportsRemoteControl': True, 'RemoteEndPoint': '192.168.1.30', 'UserId': 'U1', 'NowPlayingItem': S['now']}] if up else [])); return
                    if '/Capabilities/Full' in u: S['name'] = re.search(r'Device="([^"]*)"', r.request.headers['authorization']).group(1); await r.fulfill(status=204, headers={'access-control-allow-origin': '*'}); return
                    if '/Sessions/s-tv/Playing' in u:
                        S['cmd'].append(u); await r.fulfill(status=204, headers={'access-control-allow-origin': '*'}); i = re.search('itemIds=([^&]+)', u).group(1); t = int(re.search('startPositionTicks=([0-9]+)', u).group(1))
                        if not S['deaf']: await tv.evaluate("d=>__ws.filter(w=>w.up).pop().onmessage({data:JSON.stringify({MessageType:'Play',Data:d})})", {'ItemIds': [i, 'M9'], 'StartPositionTicks': t, 'PlayCommand': 'PlayNow'})
                        return
                    if who == 'tv' and u.endswith('/Sessions/Playing') and m == 'POST': S['now'] = {'Id': json.loads(r.request.post_data)['ItemId'], 'Name': 'סרט'}
                    q = re.search(r'/Users/U1/Items/(M\d+)$', u)
                    if q: await ok({'Id': q.group(1), 'Name': 'סרט מספר ' + q.group(1)[1:], 'Type': 'Movie', 'ProductionYear': 1990, 'MediaType': 'Video', 'UserData': {}, 'ImageTags': {'Primary': 't'}}); return
                    await r.continue_()
                await pg.route('**/*', route); await pg.goto('http://127.0.0.1:8099/app/index.html')
            w = ph.wait_for_timeout; T = tv.evaluate; P = ph.evaluate; await w(3500)
            async def film(i):
                if not await P("document.body.classList.contains('vod-open')"): await P("document.querySelector('[data-action=jf]').click()"); await w(2500)
                await P("[...document.querySelectorAll('.vt-tab')].find(e=>/סרטים/.test(e.textContent)).click()"); await w(900); 
                if REAL: await P("[...document.querySelectorAll('#vod-rows .vc')].find(e=>/Charlie/.test(e.textContent+e.innerHTML)).click()"); await w(3500); return
                await P("i=>document.querySelectorAll('#vod-rows .vc')[i].click()", i); await w(900)
            async def tap(sel):
                q = await P("s=>{const e=document.querySelector(s);if(!e)return null;const r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2,t=document.elementFromPoint(x,y);return [x,y,!!t&&e.contains(t)&&r.left>=0&&r.right<=innerWidth&&r.height>=40]}", sel)
                if not q or not q[2]: return False
                await ph.touchscreen.tap(q[0], q[1]); await w(500); return True
            async def playing(pg, n=60):
                for _ in range(n):
                    await w(300)
                    if await pg.evaluate("(()=>{const v=document.getElementById('video');return v.readyState>=3&&v.currentTime>1&&!document.body.classList.contains('jfl')})()"): return True
            tvin = lambda: T("document.body.classList.contains('player')&&!document.body.classList.contains('vod-open')")
            nat = lambda: T("JSON.parse(localStorage.getItem('tv.dbg')||'[]').filter(x=>/from the phone|jf way|failed|native on|tv line/.test(x)).slice(-9)")
            sheet = lambda: P("document.getElementById('tvpick').innerText"); idx = 0 if REAL else 1
            # 1. the television on a live channel; the phone in the middle of a film
            await T("document.querySelectorAll('#rows .card')[0].click()"); await w(11000)
            await film(idx if not REAL else 2)
            if await P("!document.getElementById('vod-ask').classList.contains('hidden')"): await P("document.querySelector('#vod-ask button').click()")
            res['the film plays on the phone'] = await playing(ph); await P("document.getElementById('video').currentTime=40"); await w(2500)
            if not await P("document.getElementById('fp').classList.contains('on')"): await ph.touchscreen.tap(206, 270); await w(300)
            res['the button in the film'] = await tap('#fp [data-p=cast]'); await w(2500); t = await sheet(); await ph.screenshot(path='/tmp/tvp_%s.png' % kind)
            if REAL: print('on the phone:', t.replace(chr(10), ' | '), await P("JSON.parse(localStorage.getItem('tv.dbg')||'[]').slice(-14)"), 'on the television:', await nat())
            names = await P("[...document.querySelectorAll('#tvpick [data-tv]')].map(b=>b.innerText.replace(/\\n/g,' '))"); res['the list: %s' % names] = ('סמסונג' if kind == 'samsung' else 'MiTV') in (names or [''])[0]
            if not REAL: res['one in another home is marked, and last'] = 'מחוץ לבית' in names[1] and 'מחוץ לבית' not in names[0]
            at = await P("document.getElementById('video').currentTime"); res['tapped'] = await tap('#tvpick [data-tv="0"]')
            for _ in range(24):
                await w(500)
                if await P("document.getElementById('tvpick').classList.contains('hidden')"): break
            res['the phone is back in the library'] = await P("document.body.classList.contains('vod-open')&&!document.body.classList.contains('player')&&!document.getElementById('video').getAttribute('src')")
            res['what the server prepared for the phone is dropped'] = 'phone' in dels
            await w(3000); D = await nat(); res['the television left its channel for the film'] = await tvin() and any('from the phone' in x for x in D)
            if REAL: ok = await playing(tv, 120); t = await T("document.getElementById('video').currentTime"); res['and plays it from there (%.0f → %.0f)' % (at, t)] = ok and at - 8 < t < at + 45
            else: res['by its own player at once, from %.0f' % at] = any('native on' in x for x in D) and any('jf way: file' in x for x in D) and not any('failed' in x for x in D) and any('film at %d' % x in ' '.join(D) for x in (int(at), int(at) + 1))
            await T("tvBack()"); await w(900); await T("document.body.classList.contains('player')&&tvBack()"); await w(700); res['back on the remote: the channels screen'] = await T("!document.body.classList.contains('player')&&!document.body.classList.contains('vod-open')&&!!document.querySelector('#rows .card').offsetParent")
            if not REAL:
                # 2. from "carry on from where you stopped", straight away
                S['now'] = None; await film(idx); res['asked where from, with a television button'] = await tap('#vod-ask [data-v="2"]'); await w(1500); await tap('#tvpick [data-tv="0"]'); await w(4500)
                res['sent without opening it here'] = S['now'] is not None and await P("document.getElementById('tvpick').classList.contains('hidden')&&document.getElementById('vod-ask').classList.contains('hidden')&&!document.body.classList.contains('player')") and int(re.search('Ticks=([0-9]+)', S['cmd'][-1]).group(1)) > 3e8
                await T("tvBack()"); await w(500); await T("document.body.classList.contains('player')&&tvBack()"); await w(500)
                # 3. a television that doesn't answer: the phone goes on
                S['deaf'] = True; S['now'] = None; await film(4)
                if await P("!document.getElementById('vod-ask').classList.contains('hidden')"): await P("document.querySelector('#vod-ask button').click()")
                await playing(ph); await ph.touchscreen.tap(206, 270); await w(300)
                if not await P("document.getElementById('fp').classList.contains('on')"): await ph.touchscreen.tap(206, 270); await w(300)
                await tap('#fp [data-p=cast]'); await w(1500); await tap('#tvpick [data-tv="0"]'); await w(21000); res['no answer: says so, and the phone goes on'] = await P("document.getElementById('tvpick').classList.contains('hidden')&&!document.getElementById('video').paused&&document.body.classList.contains('player')")
                # 4. no television open: told what to do, and it shows up once it is
                await T("window.__nows=1;__ws.filter(w=>w.up).forEach(w=>w.close())"); S['deaf'] = False; await ph.touchscreen.tap(206, 270); await w(300)
                if not await P("document.getElementById('fp').classList.contains('on')"): await ph.touchscreen.tap(206, 270); await w(300)
                await tap('#fp [data-p=cast]'); await w(1500); n1 = await P("document.querySelectorAll('#tvpick [data-tv]').length"); await T("window.__nows=0"); 
                for _ in range(50):
                    await w(1000)
                    if await P("document.querySelectorAll('#tvpick [data-tv]').length") > n1: break
                res['a television opened meanwhile shows up by itself'] = await P("document.querySelectorAll('#tvpick [data-tv]').length") == n1 + 1; await tap('#tvpick [data-tv=x]')
            res['errors %s' % errs[:2]] = not errs; print(kind)
            for k, v in res.items(): print('  ' if v else 'XX', k); allok = allok and bool(v)
            if not all(res.values()): print(await nat(), S, await sheet(), await P("JSON.parse(localStorage.getItem('tv.dbg')||'[]').slice(-12)"))
            await tc.close(); await pc.close()
        if not REAL:                                              # a television without a server: no line, nothing at all
            c = await b.new_context(viewport={'width': 1920, 'height': 1080}, user_agent=SAM); await c.add_init_script(WS); pg = await c.new_page()
            async def r0(r, _=None): await (r.fulfill(body=M3U if r.request.url.endswith('.m3u') else '[]', headers={'access-control-allow-origin': '*'}) if 'iptv-org' in r.request.url else r.continue_() if '127.0.0.1' in r.request.url else r.abort())
            await pg.route('**/*', r0); await pg.goto('http://127.0.0.1:8099/app/index.html'); await pg.wait_for_timeout(16000); ok = await pg.evaluate("__ws.length") == 0; allok = allok and ok; print('  ' if ok else 'XX', 'not signed in: nothing runs')
        print('TVREMOTE', 'PASS' if allok else 'FAIL'); await b.close()
asyncio.run(main())
