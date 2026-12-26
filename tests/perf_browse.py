# Main-screen browsing on a TV-class processor (CPU slowed RATE x, default 6).
# Measures, like a customer would feel it:
#   press   = key → next painted frame (Event Timing API), per arrow press, normal pace
#   hold    = arrow held (key repeat ~16/s): frame times while moving, and how long the screen lags after letting go
#   picture = after stopping on a channel: time until a picture of it is on the big screen, and until it plays live
#   work    = main-thread work per press, split into script / style+layout / paint (Chrome trace)
# usage: python3 perf_browse.py [tizen|tv] [RATE]   (APP_DIR=... to measure another copy of the app)
import asyncio, json, sys, statistics, time, io, os
from playwright.async_api import async_playwright
from common import launch, APP_DIR, ENGINE
from PIL import Image, ImageDraw
PROFILE = sys.argv[1] if len(sys.argv) > 1 else 'tizen'
RATE = float(sys.argv[2]) if len(sys.argv) > 2 else 6
N = 60
NOW = time.time()
def iso(t): return time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime(t))
def jpg(i, w=640, h=360):
    im = Image.new('RGB', (w, h), ((i * 53) % 255, (i * 97) % 255, (i * 31) % 255)); d = ImageDraw.Draw(im)
    for k in range(0, w, 40): d.line([(k, 0), (k + 200, h)], fill=(255, 255, 255), width=3)
    b = io.BytesIO(); im.save(b, 'JPEG', quality=80); return b.getvalue()
def png(i):
    im = Image.new('RGBA', (512, 512), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.rectangle([60, 180, 452, 332], fill=(255, 255, 255, 255)); d.ellipse([200, 40, 312, 152], fill=(200, 60, 90, 255))
    b = io.BytesIO(); im.save(b, 'PNG'); return b.getvalue()
IMGS = {i: jpg(i) for i in range(24)}; LOGO = png(0)
GROUPS = ['General', 'General', 'General', 'News', 'Sports', 'Kids']
m3u = '#EXTM3U\n' + ''.join(
    f'#EXTINF:-1 tvg-id="T{i}.il@SD" tvg-logo="https://logo.test/l{i}.png" group-title="{GROUPS[i % 6]}",ערוץ בדיקה {i}\n'
    f'http://127.0.0.1:8099/live/chan{i}/live.livx/playlist.m3u8\n' for i in range(N))
lives = {'items': [{'id': 9000 + i, 'title': f'ערוץ בדיקה {i}', 'slides': {'16x9': [{'url': f'https://x.test/live/chan{i}/live.livx/a.jpg'}]},
                    'images': {}} for i in range(N)]}
def progs(ids):
    out = []
    for lid in ids:
        for k, (a, b) in enumerate(((-100, -40), (-40, 20), (20, 80), (80, 140))):
            out.append({'title': f'תוכנית {lid}-{k}', 'description': 'תקציר ארוך של התוכנית, עם כמה משפטים כדי למלא שתיים-שלוש שורות על המסך הראשי. ' * 2,
                        'since': iso(NOW + a * 60), 'till': iso(NOW + b * 60), 'live': {'id': int(lid)},
                        'images': {'16x9': [{'url': f'//img.test/p{lid}_{k}.jpg'}]}})
    return out
MEASURE = r"""
window.__ev=[];window.__lt=[];window.__fr=[];window.__k=[];
new PerformanceObserver(l=>l.getEntries().forEach(e=>{if(e.name==='keydown')__ev.push({t:e.startTime,d:e.duration,p:e.processingEnd-e.processingStart})})).observe({type:'event',durationThreshold:16,buffered:false});
new PerformanceObserver(l=>l.getEntries().forEach(e=>__lt.push({t:e.startTime,d:e.duration}))).observe({type:'longtask'});
addEventListener('keydown',e=>__k.push(performance.now()),true);window.__play=[];document.getElementById('video').addEventListener('playing',()=>__play.push(Date.now()));
(function f(t){__fr.push(t);requestAnimationFrame(f)})(performance.now());
window.__pic=function(){const s=document.getElementById('stage'),v=document.getElementById('video'),cs=getComputedStyle;
  const im=[...s.querySelectorAll('img')].filter(x=>x.id!=='stage-logo'&&x.complete&&x.naturalWidth&&+cs(x).opacity>0.5&&cs(x).display!=='none'&&cs(x).visibility!=='hidden');
  return {img:im.map(x=>x.src).join(' '),live:v.classList.contains('on')&&!v.classList.contains('switching')&&v.readyState>=2&&!v.paused,src:v.currentSrc||'',title:document.getElementById('hero-title').textContent}};
"""
REQ = {}
async def main():
    async with async_playwright() as p:
        UA = 'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/79.0.3945.79 Safari/537.36 WebAppManager' if PROFILE == 'webos' else None
        b = await launch(p); ctx = await b.new_context(viewport={'width': 1920, 'height': 1080}, **({'user_agent': UA} if UA else {})); pg = await ctx.new_page()
        if PROFILE == 'tizen':
            await pg.add_init_script("window.tizen={tvinputdevice:{registerKey(){}},application:{getCurrentApplication(){return{exit(){}}}}};CSS.supports=()=>false;")
        errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        async def route(r):
            u = r.request.url
            if 'iptv-org.github.io' in u and u.endswith('.m3u'): await r.fulfill(body=m3u, headers={'access-control-allow-origin': '*'})
            elif 'iptv-org.github.io' in u: await r.fulfill(body='[]', headers={'access-control-allow-origin': '*'})
            elif 'web.freetv.tv' in u and '/programmes' in u:
                import re
                ids = [a or c for a, c in re.findall(r'liveId%5B%5D=(\d+)|liveId\[\]=(\d+)', u)]
                await r.fulfill(body=json.dumps(progs(ids)), headers={'access-control-allow-origin': '*', 'content-type': 'application/json'})
            elif 'web.freetv.tv' in u: await r.fulfill(body=json.dumps(lives), headers={'access-control-allow-origin': '*', 'content-type': 'application/json'})
            elif 'img.test' in u:
                await asyncio.sleep(0.15)
                n = int(''.join(ch for ch in u.split('/p')[-1].split('_')[0] if ch.isdigit()) or 0)
                await r.fulfill(body=IMGS[n % 24], headers={'access-control-allow-origin': '*', 'content-type': 'image/jpeg', 'cache-control': 'max-age=3600'})
            elif 'logo.test' in u:
                await r.fulfill(body=LOGO, headers={'access-control-allow-origin': '*', 'content-type': 'image/png', 'cache-control': 'max-age=3600'})
            elif '127.0.0.1' in u:
                import re as _re
                m_ = _re.search(r'/live/chan(\d+)/', u)
                if m_ and int(m_.group(1)) not in REQ: REQ[int(m_.group(1))] = time.time() * 1000
                await r.continue_()
            else: await r.abort()
        await pg.route('**/*', route)
        await pg.goto('http://127.0.0.1:8099/app/index.html'); await pg.wait_for_timeout(5000)
        await pg.evaluate(MEASURE)
        if os.environ.get('CSS'): await pg.add_style_tag(content=os.environ['CSS'])
        cdp = await ctx.new_cdp_session(pg); await cdp.send('Emulation.setCPUThrottlingRate', {'rate': RATE})
        await pg.wait_for_timeout(1500)
        res = {}
        if os.environ.get('SHOT'):
            await cdp.send('Emulation.setCPUThrottlingRate', {'rate': 1})
            await pg.keyboard.press('ArrowLeft'); await pg.wait_for_timeout(2500); await pg.keyboard.press('ArrowLeft'); await pg.wait_for_timeout(150)
            await pg.screenshot(path=os.environ['SHOT'] + '_a.png'); await pg.wait_for_timeout(2500)
            await pg.screenshot(path=os.environ['SHOT'] + '_b.png')
            print(await pg.evaluate("[document.getElementById('hero-tags').innerHTML, localStorage.getItem('tv.res')]")); await b.close(); return
        # --- 1. normal pace: one press every 450 ms (trace the work done) ---
        tev = []
        cdp.on('Tracing.dataCollected', lambda d: tev.extend(d['value']))
        done = asyncio.get_event_loop().create_future()
        cdp.on('Tracing.tracingComplete', lambda d: done.set_result(1))
        await cdp.send('Tracing.start', {'categories': 'devtools.timeline,disabled-by-default-devtools.timeline', 'transferMode': 'ReportEvents'})
        await pg.evaluate("__ev=[];__lt=[];__fr=[]")
        PRESSES = 12
        for i in range(PRESSES):
            await pg.keyboard.press('ArrowLeft'); await pg.wait_for_timeout(int(os.environ.get('GAP', 450)))
        await pg.wait_for_timeout(400)
        await cdp.send('Tracing.end'); await done
        ev = await pg.evaluate("__ev"); lt = await pg.evaluate("__lt"); fr = await pg.evaluate("__fr.slice(1).map((t,i)=>t-__fr[i])")
        d = [e['d'] for e in ev] or [0]
        res['press_ms_median'] = statistics.median(d); res['press_ms_worst'] = max(d); res['press_count_measured'] = len(ev)
        res['press_longtasks_total_ms'] = round(sum(x['d'] for x in lt)); res['press_frames_over_50ms'] = len([x for x in fr if x > 50])
        main_tid = None
        for e in tev:
            if e.get('name') == 'EventDispatch' and e.get('args', {}).get('data', {}).get('type') == 'keydown': main_tid = (e['pid'], e['tid']); break
        cat = {'script': ('FunctionCall', 'EventDispatch', 'TimerFire', 'FireAnimationFrame', 'EvaluateScript', 'v8.execute', 'XHRLoad', 'XHRReadyStateChange'),
               'style_layout': ('UpdateLayoutTree', 'Layout', 'RecalculateStyles', 'PrePaint', 'Layerize', 'UpdateLayer'),
               'paint': ('Paint', 'PaintImage', 'Decode Image', 'ImageDecodeTask', 'Rasterize', 'RasterTask', 'Commit', 'CompositeLayers')}
        work = {k: 0.0 for k in cat}
        # top-level only on the main thread (avoid counting nested events twice)
        for e in tev:
            if e.get('ph') != 'X' or (e['pid'], e['tid']) != main_tid: continue
            for k, names in cat.items():
                if e['name'] in names: work[k] += e.get('dur', 0) / 1000
        # nested FunctionCall inside EventDispatch double counts: keep it simple, report as is but per press
        res['work_per_press_ms'] = {k: round(v / PRESSES, 1) for k, v in work.items()}
        if os.environ.get('TOP'):
            from collections import Counter
            tot = Counter(); names = {}
            for e in tev:
                if e.get('ph') == 'M' and e.get('name') == 'thread_name': names[(e['pid'], e['tid'])] = e['args']['name']
            for e in tev:
                if e.get('ph') == 'X': tot[(names.get((e['pid'], e['tid']), '?'), e['name'])] += e.get('dur', 0) / 1000 / PRESSES
            for (th, n), v in tot.most_common(int(os.environ.get('TOP'))): print(f'{v:8.1f}  {th:25s} {n}')
            fc = Counter()
            for e in tev:
                if e.get('ph') == 'X' and e['name'] == 'FunctionCall' and (e['pid'], e['tid']) == main_tid:
                    dd = e.get('args', {}).get('data', {}); fc[(dd.get('functionName'), dd.get('lineNumber'))] += e.get('dur', 0) / 1000 / PRESSES
            print('functions:', fc.most_common(10))
        # --- 2. picture: stop on a channel, time until a picture of it / live video ---
        async def to_picture():
            await pg.keyboard.press('ArrowLeft')
            t0 = time.time(); title = await pg.evaluate("document.querySelector('.card.focus .name').textContent"); first_img = first_live = None
            n = int(title.split()[-1]); REQ.pop(n, None)
            while time.time() - t0 < 6 * (RATE / 6 + 0.5):
                s = await pg.evaluate("[__pic(), __play]")
                live = bool(any(x >= t0 * 1000 for x in s[1]) and s[0]['live'])
                ok_img = ('/p%d_' % (9000 + n)) in s[0]['img']
                if first_img is None and (ok_img or live): first_img = time.time() - t0
                if live: first_live = time.time() - t0; break
                await asyncio.sleep(0.03)
            return first_img, first_live
        pics = []
        for i in range(4):
            await pg.wait_for_timeout(2500); pics.append(await to_picture())
        res['picture_first_s'] = [round(a, 2) if a else None for a, _ in pics]
        res['picture_live_s'] = [round(b_, 2) if b_ else None for _, b_ in pics]
        # --- 3. hold an arrow: key repeat at ~16/s for 20 presses ---
        await pg.wait_for_timeout(2500)
        await pg.evaluate("__ev=[];__lt=[];__fr=[]")
        target = None
        for i in range(20):
            await pg.keyboard.press('ArrowLeft'); await pg.wait_for_timeout(60)
        t_up = await pg.evaluate("performance.now()")
        await pg.wait_for_timeout(1500)
        fr = await pg.evaluate("__fr.map(x=>x)"); lt = await pg.evaluate("__lt"); ev = await pg.evaluate("__ev")
        moving = [fr[i + 1] - fr[i] for i in range(len(fr) - 1) if fr[i] < t_up]
        res['hold_frame_ms_avg'] = round(statistics.mean(moving), 1) if moving else None
        res['hold_frames_over_50ms'] = len([x for x in moving if x > 50])
        res['hold_worst_frame_ms'] = round(max(moving)) if moving else None
        # lag after letting go: the last key's event timing end
        ends = [e['t'] + e['d'] for e in ev]
        res['hold_lag_after_release_ms'] = round(max(0, max(ends) - t_up)) if ends else 0
        res['hold_longtasks_total_ms'] = round(sum(x['d'] for x in lt))
        # --- 4. row changes ---
        await pg.evaluate("__ev=[]")
        for i in range(3):
            await pg.keyboard.press('ArrowDown'); await pg.wait_for_timeout(500)
        ev = await pg.evaluate("__ev"); res['row_press_ms_median'] = statistics.median([e['d'] for e in ev] or [0])
        res['errors'] = errs
        print(json.dumps(res, ensure_ascii=False))
        await b.close()
if __name__ == "__main__": asyncio.run(main())
