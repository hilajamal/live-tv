# A 4K film on a phone: taken as it is, a server that needs a moment is waited for, conversions are of a size it can make, and a film that can't open says so.   python3 phone_film_test.py
import asyncio, json, re
from playwright.async_api import async_playwright
from common import launch
import native_film_test as N
from phone_back_test import IP, M3U
HEVC = "(()=>{const o=HTMLMediaElement.prototype.canPlayType;HTMLMediaElement.prototype.canPlayType=function(m){return /hvc1|ac-3|ec-3/.test(m)?'probably':o.call(this,m)}; if(%s)delete window.MediaSource})();"
CASES = {'4K, the server ready after two errors': (True, 2, 60e6), 'a file heavier than the line': (True, 0, 900e6), 'a phone without HEVC': (False, 0, 60e6), 'a server that never manages': (True, 999, 60e6), 'the original gets stuck': (True, 0, 61e6)}
async def main():
    async with async_playwright() as p:
        b = await launch(p); allok = True
        for name, (hevc, fails, rate) in CASES.items():
            ctx = await b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, user_agent=IP)
            await ctx.add_init_script(N.CREDS + (HEVC % 'true' if hevc else 'delete window.MediaSource;')); pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e))); asks = []; opened = []; dels = []
            async def route(r):
                u = r.request.url
                if 'iptv-org.github.io' in u: await r.fulfill(body=M3U if u.endswith('.m3u') else '[]', headers={'access-control-allow-origin': '*'})
                elif 'ActiveEncodings' in u: dels.append((r.request.method, len(asks))); await r.fulfill(status=204, headers={'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'})
                elif '/PlaybackInfo' in u and r.request.method == 'POST':
                    asks.append(json.loads(r.request.post_data)); q = await r.fetch(); j = await q.json(); j['MediaSources'][0]['Bitrate'] = rate; await r.fulfill(response=q, json=j)
                elif '127.0.0.1' in u and re.search(r'/(videos|Videos)/[^/]+/(master|main|live)', u):
                    opened.append(u)
                    if len(opened) <= fails: await r.fulfill(status=500, body='')
                    elif 'hevc' in u and rate == 61e6 and len(opened) < 2: return                 # taken, and nothing comes
                    elif 'hevc' in u: q = await r.fetch(url=u.replace('hevc%2C', '')); await r.fulfill(response=q)              # this browser can't draw HEVC: the same film in H.264
                    else: await r.continue_()
                elif '127.0.0.1' in u: await r.continue_()
                else: await r.abort()
            await pg.route('**/*', route); await pg.goto('http://127.0.0.1:8099/app/index.html'); w = pg.wait_for_timeout; ev = pg.evaluate; await w(3000)
            await ev("document.querySelector('[data-action=jf]').click()"); await w(2300); await ev("[...document.querySelectorAll('.vt-tab')].find(e=>/סרטים/.test(e.textContent)).click()"); await w(700); await ev("document.querySelectorAll('#vod-rows .vc')[4].click()"); await w(900)
            if await ev("!document.getElementById('vod-ask').classList.contains('hidden')"): await ev("document.querySelector('#vod-ask button').click()")
            seen = 0
            for _ in range(140 if fails < 99 and rate != 61e6 else 240):
                await w(250); q = await ev("[document.getElementById('video').currentTime>1.5&&!document.getElementById('video').paused,document.body.classList.contains('jfl')]"); seen += q[1]
                if q[0] and not q[1]: break
            tp = lambda a: a['DeviceProfile']['TranscodingProfiles'][0]; wide = lambda a: any(c['Property'] == 'Width' and c['Value'] == '1920' for c in a['DeviceProfile']['CodecProfiles'][0]['Conditions']); res = {}; first, last = asks[0], asks[-1]
            log = await ev("JSON.parse(localStorage.getItem('tv.dbg')||'[]').filter(x=>/jf|load|fail/.test(x)).slice(-14)"); mem = await ev("localStorage.getItem('tv.jf.caps')")
            if hevc: res['asked for as it is: %s in %s, up to %d Mb/s' % (tp(first)['VideoCodec'], tp(first)['Container'], first['MaxStreamingBitrate'] / 1e6)] = tp(first)['VideoCodec'].startswith('hevc') and tp(first)['Container'] == 'mp4' and first['MaxStreamingBitrate'] >= rate or rate > 4e8
            conv = lambda a: tp(a)['VideoCodec'] == 'h264' and a['MaxStreamingBitrate'] <= 12e6 and wide(a)
            if fails < 99: res['it plays'] = q[0]
            if fails == 2: res['the loading screen stayed meanwhile, and nothing was converted'] = seen > 8 and len(asks) == 1 and len(opened) >= 3
            if rate > 4e8 or not hevc: res['converted to 1080p at %d Mb/s' % (last['MaxStreamingBitrate'] / 1e6)] = conv(last)
            if fails > 99: res['ends with a message, not a spinner'] = not await ev("document.body.classList.contains('jfl')") and 'לא נפתח' in await ev("document.getElementById('stage').innerText + document.getElementById('toast').textContent"); res['tried it converted too'] = conv(last) and len(asks) >= 2
            if rate == 61e6:
                pr = [x for x in await ev("JSON.parse(localStorage.getItem('tv.dbg')||'[]')") if 'probe:' in x]; res['looked at what got stuck: %s' % (pr or ['-'])[0][:150]] = bool(pr) and 'first piece' in pr[0]
                res['the old one is stopped before the new one is asked for'] = ('DELETE', 1) in dels and conv(last) and len(asks) == 2
                await ev("tvBack()"); await w(1500); n = len(asks); await ev("document.querySelectorAll('#vod-rows .vc')[4].click()"); await w(1500); res['next time straight to the one that works'] = len(asks) == n + 1 and conv(asks[-1])
            res['HEVC is not given up for good'] = 'nohevc' not in (mem or ''); res['errors %s' % errs[:2]] = not errs
            print(name)
            for k, v in res.items(): print('  ' if v else 'XX', k); allok = allok and bool(v)
            if not all(res.values()): print(len(asks), opened[:3], log)
            await ctx.close()
        print('PHONEFILM', 'PASS' if allok else 'FAIL'); await b.close()
asyncio.run(main())
