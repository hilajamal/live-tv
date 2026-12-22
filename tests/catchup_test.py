# catch-up: start over (red), rewind 30 s (◀), back to live (blue), pause live and resume, replay a past programme from the guide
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
    res['live plays']=await playing(); res['catch-up channel']=await pg.evaluate("document.body.classList.contains('cu')")
    # red: from the start of the programme on now (started 40 min ago)
    await pg.keyboard.press('s'); await pg.wait_for_timeout(5000)
    t=await bar(); res['start over banner']=t; res['start over ~40 min back']=39<=mins(t)<=41; res['start over plays']=await playing()
    t0=await pg.evaluate("document.getElementById('video').currentTime"); await pg.wait_for_timeout(2000)
    res['time moves']=(await pg.evaluate("document.getElementById('video').currentTime"))>t0+1
    # ◀ on the time bar: 10 s a press (held: faster); 6 presses = one more minute
    for _ in range(6): await pg.keyboard.press('ArrowLeft'); await pg.wait_for_timeout(500)   # ◀ = back
    await pg.wait_for_timeout(2500)
    t=await bar(); res['rewind 6×10 s']=t; res['rewind ~41 min back']=40<=mins(t)<=42
    # blue: back to live
    await pg.keyboard.press('l'); await pg.wait_for_timeout(3000)
    res['live again']=(await bar())=='' and not await pg.evaluate("document.body.classList.contains('ts')") and await playing()
    # guide: the programme that ended 40 min ago, from its start (100 min back)
    await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)   # closes the time bar
    await pg.keyboard.press('Escape'); await pg.wait_for_timeout(600)   # leaves the player
    for _ in range(6): await pg.keyboard.press('ArrowUp'); await pg.wait_for_timeout(60)
    for _ in range(8):
      if await pg.evaluate("()=>document.querySelector('.top-btn.focus')?.dataset.action")=='guide': break
      await pg.keyboard.press('ArrowLeft')
    await pg.keyboard.press('Enter'); await pg.wait_for_timeout(800)
    sel=await pg.evaluate("document.querySelector('.g-dtitle')?.textContent")
    for _ in range(4):
      if sel=='תוכנית שהסתיימה': break
      await pg.keyboard.press('ArrowRight'); await pg.wait_for_timeout(300)
      sel=await pg.evaluate("document.querySelector('.g-dtitle')?.textContent")
    res['guide picked']=sel
    await pg.keyboard.press('Enter'); await pg.wait_for_timeout(5000)
    t=await bar(); res['guide replay banner']=t; res['guide replay ~100 min back']=99<=mins(t)<=101 and 'תוכנית שהסתיימה' in t; res['guide replay plays']=await playing()
    await pg.screenshot(path='catchup_player.png')
    # pause live 22 s, then resume continues from the pause point
    await pg.keyboard.press('l'); await pg.wait_for_timeout(3000)
    await pg.evaluate("window.tvKey(10252)"); await pg.wait_for_timeout(22000); await pg.evaluate("window.tvKey(10252)"); await pg.wait_for_timeout(4500)
    t=await bar(); res['pause live → resume behind']=t; m=re.search(r'לפני (\d+) שנ',t); res['resumed ~22 s back']=bool(m) and 20<=int(m.group(1))<=34 and await playing()
    res['errors']=errs
    for k,v in res.items(): print(k,':',v)
    ok=all(v is True for k,v in res.items() if isinstance(v,bool)) and not errs
    print('CATCHUP', 'PASS' if ok else 'FAIL')
    await b.close()
asyncio.run(main())
