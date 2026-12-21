# Smoothness on a TV-class processor (CPU slowed 6x): stutters while browsing, key → picture when switching channels
import asyncio, json, sys, statistics
from playwright.async_api import async_playwright
from common import launch, APP_DIR, ENGINE
S='http://127.0.0.1:8099/redir/ch%d/master.m3u8'
import urllib.parse
def lg(i): return 'data:image/svg+xml,'+urllib.parse.quote(f'<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><text x="300" y="260" font-size="200" text-anchor="middle" fill="#{(i*40)%255:02x}8af0">C{i}</text></svg>')
il='#EXTM3U\n'+''.join(f'#EXTINF:-1 tvg-id="X{i}.il@SD" tvg-logo="{lg(i)}" group-title="{g}",Channel {i}\n{S%(1+i%3)}\n' for i,g in zip(range(48),['General','News','Sports','Kids','Movies','Entertainment']*8))
RATE=float(sys.argv[1]) if len(sys.argv)>1 else 6
async def main():
  async with async_playwright() as p:
    b=await launch(p); ctx=await b.new_context(viewport={'width':1920,'height':1080}); pg=await ctx.new_page()
    await pg.add_init_script("window.tizen={tvinputdevice:{registerKey(){}},application:{getCurrentApplication(){return{exit(){}}}}};CSS.supports=()=>false;")
    errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
    async def route(r):
      u=r.request.url
      if 'iptv-org.github.io' in u and u.endswith('.m3u'): await r.fulfill(body=il,headers={'access-control-allow-origin':'*'})
      elif 'iptv-org.github.io' in u: await r.fulfill(body='[]',headers={'access-control-allow-origin':'*'})
      elif '127.0.0.1' in u: await r.continue_()
      else: await r.abort()
    await pg.route('**/*',route)
    await pg.goto('http://127.0.0.1:8099/app/index.html'); await pg.wait_for_timeout(2500)
    cdp=await ctx.new_cdp_session(pg); await cdp.send('Emulation.setCPUThrottlingRate',{'rate':RATE})
    await pg.evaluate("window.__f=[];(function t(ts){__f.push(ts);requestAnimationFrame(t)})(performance.now())")
    await pg.wait_for_timeout(800)
    await pg.evaluate("__f=[]")
    for i in range(14):
        await pg.keyboard.press('ArrowLeft'); await pg.wait_for_timeout(220)
    for i in range(3):
        await pg.keyboard.press('ArrowDown'); await pg.wait_for_timeout(350)
    f=await pg.evaluate("__f.slice(1).map((t,i)=>t-__f[i])")
    jank=[x for x in f if x>50]
    print(f'BROWSE frames {len(f)} | avg {statistics.mean(f):.1f} ms | over 50ms: {len(jank)} | worst {max(f):.0f} ms')
    # switching channels in the player: key → picture
    await pg.keyboard.press('Enter'); await pg.wait_for_timeout(3000)
    lat=[]
    for i in range(5):
        await pg.evaluate("window.__k=performance.now();window.__p=0;document.getElementById('video').addEventListener('playing',function h(){window.__p=performance.now();this.removeEventListener('playing',h)})")
        await pg.keyboard.press('PageUp'); await pg.wait_for_timeout(3000)
        d=await pg.evaluate("__p?__p-__k:-1"); lat.append(round(d))
    print('ZAP key→picture ms:', lat, '| median', statistics.median(lat))
    print('errors:', errs)
    await b.close()
asyncio.run(main())
