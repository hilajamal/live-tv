# Samsung Smart Remote (no colour or ⏪⏩ keys): only OK, arrows, back and ⏯ — start over, rewind, live
import asyncio, json, time, re
from playwright.async_api import async_playwright
from common import launch, APP_DIR, ENGINE
m3u='#EXTM3U\n#EXTINF:-1 tvg-id="Kan11.il@SD" group-title="General",Kan 11\nhttp://127.0.0.1:8099/live/kan11/live.livx/playlist.m3u8\n#EXTINF:-1 tvg-id="Keshet12.il@SD" group-title="General",Keshet 12\nhttp://127.0.0.1:8099/redir/ch2/master.m3u8\n'
NOW=time.time()
def iso(t): return time.strftime('%Y-%m-%dT%H:%M:%SZ',time.gmtime(t))
def progs(ids):
    out=[]
    for i in ids:
        for a,b,t in ((-160,-100,'תוכנית מוקדמת'),(-100,-40,'תוכנית שהסתיימה'),(-40,20,'תוכנית עכשיו'),(20,80,'תוכנית הבאה')):
            out.append({'title':t,'description':'','since':iso(NOW+a*60),'till':iso(NOW+b*60),'live':{'id':int(i)},'images':{}})
    return out
async def main():
  async with async_playwright() as p:
    b=await launch(p); ctx=await b.new_context(viewport={'width':1920,'height':1080}); pg=await ctx.new_page()
    errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
    async def route(r):
      u=r.request.url
      if 'iptv-org.github.io' in u and u.endswith('.m3u'): await r.fulfill(body=m3u,headers={'access-control-allow-origin':'*'})
      elif 'iptv-org.github.io' in u: await r.fulfill(body='[]',headers={'access-control-allow-origin':'*'})
      elif 'web.freetv.tv' in u and '/programmes' in u:
        ids=[a or c for a,c in re.findall(r'liveId%5B%5D=(\d+)|liveId\[\]=(\d+)',u)]
        await r.fulfill(body=json.dumps(progs(ids)),headers={'access-control-allow-origin':'*','content-type':'application/json'})
      elif 'web.freetv.tv' in u: await r.fulfill(body='{"items":[]}',headers={'access-control-allow-origin':'*'})
      elif '127.0.0.1' in u: await r.continue_()
      else: await r.abort()
    await pg.route('**/*',route)
    await pg.goto('http://127.0.0.1:8099/app/index.html'); await pg.wait_for_timeout(2500)
    ok=True; res={}
    bar=lambda: pg.evaluate("[...document.getElementById('tsbar').children].map(e=>e.textContent).join(' ')")
    playing=lambda: pg.evaluate("(()=>{const v=document.getElementById('video');return !v.paused&&v.readyState>2})()")
    def mins(t):
        m=re.search(r'לפני (\d+):(\d+) שע',t)
        if m: return int(m.group(1))*60+int(m.group(2))
        m=re.search(r'לפני (\d+) דק',t); return int(m.group(1)) if m else -1
    await pg.keyboard.press('Enter'); await pg.wait_for_timeout(3000)
    vis=lambda: pg.evaluate("document.getElementById('cubar').classList.contains('show')")
    foc=lambda: pg.evaluate("document.querySelector('#cubar .cu-btns .f')?.dataset.a")
    onbar=lambda: pg.evaluate("document.getElementById('cubar').classList.contains('on-bar')")
    paused=lambda: pg.evaluate("document.getElementById('video').paused")
    res['live plays']=await playing()
    # OK: the bar opens on the time bar, the broadcast keeps running (like Sting)
    await pg.keyboard.press('Enter'); await pg.wait_for_timeout(500)
    res['OK opens the bar, on the time bar']=await vis() and await onbar()
    res['first OK does not pause']=not await paused()
    await pg.screenshot(path='remote_bar.png')
    # OK again: pause; and again: play
    await pg.keyboard.press('Enter'); await pg.wait_for_timeout(500); res['second OK pauses']=await paused()
    await pg.wait_for_timeout(7500); res['bar stays while paused']=await vis()
    await pg.keyboard.press('Enter'); await pg.wait_for_timeout(2500); res['third OK plays']=not await paused()
    await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)
    # ◀ on the bar: moves a marker (10 s a press), the picture jumps there once you stop
    await pg.keyboard.press('Enter'); await pg.wait_for_timeout(400)
    for _ in range(3): await pg.keyboard.press('ArrowLeft'); await pg.wait_for_timeout(600)
    res['marker shows where you will be']='לפני' in await pg.evaluate("document.getElementById('cu-tip').textContent")
    await pg.screenshot(path='seek_bar_moving.png')
    await pg.wait_for_timeout(3500)
    t=await bar(); res['3×◀ banner']=t; res['moved back about 30 s']='שנ' in t and await playing()
    # holding ◀: faster and faster
    for _ in range(30): await pg.keyboard.press('ArrowLeft'); await pg.wait_for_timeout(50)
    await pg.wait_for_timeout(4000)
    t=await bar(); res['held ◀ banner']=t; res['holding ◀ went far back (>30 min)']=mins(t)>30 and await playing()
    # ▼ to the buttons: "from the start"
    await pg.keyboard.press('ArrowDown'); await pg.wait_for_timeout(200)
    for _ in range(3):
        if await foc()=='start': break
        await pg.keyboard.press('ArrowLeft'); await pg.wait_for_timeout(150)
    res['▼ then ◀ reaches "from the start"']=(await foc())=='start'
    await pg.keyboard.press('Enter'); await pg.wait_for_timeout(5000)
    t=await bar(); res['start over banner']=t; res['start over = start of the programme being watched (~100 min)']=99<=mins(t)<=101 and await playing()
    # ◀ while the bar is closed (watching back): opens the bar and moves
    await pg.keyboard.press('Escape'); await pg.wait_for_timeout(400)
    res['back closes bar, stays in player']=(not await vis()) and await pg.evaluate("document.body.classList.contains('player')")
    await pg.keyboard.press('ArrowLeft'); await pg.wait_for_timeout(300)
    res['◀ watching back opens the bar on the time bar']=await vis() and await onbar()
    await pg.wait_for_timeout(2500)
    # "back to live"
    await pg.keyboard.press('ArrowDown'); await pg.wait_for_timeout(200)
    for _ in range(4):
        if await foc()=='live': break
        await pg.keyboard.press('ArrowLeft'); await pg.wait_for_timeout(150)
    res['"back to live" button']=(await foc())=='live'
    await pg.keyboard.press('Enter'); await pg.wait_for_timeout(3000)
    res['live again']=(await bar())=='' and await playing()
    res['no 30-second buttons']=await pg.evaluate("!document.querySelector('#cubar [data-a=back],#cubar [data-a=fwd],#cubar [data-a=pp]')")
    # programme list inside the channel: OK → ▶ (to "all programmes") → OK, browse ▲▼, OK on a past one plays it from its start
    await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)   # close the bar left open after "live"
    plf=lambda: pg.evaluate("document.querySelector('#plist .pl-it.f .pl-n')?.textContent")
    await pg.keyboard.press('Enter'); await pg.wait_for_timeout(300); await pg.keyboard.press('ArrowDown'); await pg.wait_for_timeout(200)
    for _ in range(3):
        if await foc()=='list': break
        await pg.keyboard.press('ArrowRight'); await pg.wait_for_timeout(150)
    res['focus on list']=(await foc())=='list'
    await pg.keyboard.press('Enter'); await pg.wait_for_timeout(500)
    res['list open']=await pg.evaluate("document.getElementById('plist').classList.contains('show')")
    res['list starts on now']=(await plf())=='תוכנית עכשיו'
    await pg.keyboard.press('ArrowUp'); await pg.wait_for_timeout(200); await pg.keyboard.press('ArrowUp'); await pg.wait_for_timeout(200)
    res['up×2 = earlier']=(await plf())=='תוכנית מוקדמת'
    for _ in range(3): await pg.keyboard.press('ArrowDown'); await pg.wait_for_timeout(150)
    res['down×3 = next']=(await plf())=='תוכנית הבאה'
    await pg.screenshot(path='programme_list.png')
    await pg.keyboard.press('Enter'); await pg.wait_for_timeout(600)
    res['future: stays live, list open']=(await bar())=='' and await pg.evaluate("document.getElementById('plist').classList.contains('show')")
    await pg.keyboard.press('ArrowUp'); await pg.wait_for_timeout(150); await pg.keyboard.press('ArrowUp'); await pg.wait_for_timeout(150)
    res['picked']=await plf()
    await pg.keyboard.press('Enter'); await pg.wait_for_timeout(5000)
    t=await bar(); res['past programme banner']=t; res['plays ~100 min back']=99<=mins(t)<=101 and await playing()
    res['list closed']=not await pg.evaluate("document.getElementById('plist').classList.contains('show')")
    # back closes the list without leaving the player
    await pg.keyboard.press('Enter'); await pg.wait_for_timeout(300); await pg.keyboard.press('ArrowDown'); await pg.wait_for_timeout(200)
    for _ in range(3):
        if await foc()=='list': break
        await pg.keyboard.press('ArrowRight'); await pg.wait_for_timeout(150)
    await pg.keyboard.press('Enter'); await pg.wait_for_timeout(400)
    res['list marks the programme being watched']=await pg.evaluate("!!document.querySelector('#plist .pl-it.watch')")
    await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)
    res['back closes list only']=(not await pg.evaluate("document.getElementById('plist').classList.contains('show')")) and await pg.evaluate("document.body.classList.contains('player')")
    # CH+ still switches channel and hides the bar
    await pg.keyboard.press('Enter'); await pg.wait_for_timeout(300); await pg.keyboard.press('PageUp'); await pg.wait_for_timeout(2500)
    t=await pg.evaluate("document.getElementById('osd-title').textContent"); res['after up']=t; res['up hides bar + zaps']=(not await vis()) and ('Keshet' in t or '12' in t)
    res['errors']=errs
    for k,v in res.items(): print(k,':',v)
    ok=all(v is True for k,v in res.items() if isinstance(v,bool)) and not errs
    print('REMOTE_BAR', 'PASS' if ok else 'FAIL')
    await b.close()
asyncio.run(main())
