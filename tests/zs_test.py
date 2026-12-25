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
            out.append({'title':t,'description':'תקציר: '+t+' — יומן חדשות החוץ שלוקח אתכם למסע יומי חוצה יבשות. סיקור האירועים, ניתוח, ודיווחים מיוחדים מכל נקודות ההתרחשות המרכזיות מעבר לים, ב׳ סמ׳ ועוד הרבה. ועוד משפט ארוך שמוסיף עוד שתי שורות לפחות כדי לבדוק תקציר ארוך במיוחד שממלא את כל הכרטיס מלמעלה עד למטה.','since':iso(NOW+a*60),'till':iso(NOW+b*60),'live':{'id':int(i)},'images':{}})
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
    res={}
    zs=lambda: pg.evaluate("document.getElementById('zs').classList.contains('show')")
    name=lambda: pg.evaluate("document.querySelector('#zs .zs-name')?.childNodes[0].textContent.trim()")
    foc=lambda: pg.evaluate("(()=>{const f=document.querySelector('#zs .zs-p.f');return f?f.querySelector('.zs-lab').textContent+' | '+f.querySelector('.zs-t').textContent:''})()")
    src=lambda: pg.evaluate("document.getElementById('video').currentSrc||document.getElementById('video').src")
    await pg.keyboard.press('Enter'); await pg.wait_for_timeout(3000)
    title0=await pg.evaluate("document.getElementById('osd-title').textContent"); s0=await src()
    for k0 in ('ArrowDown', 'ArrowUp'):
        await pg.keyboard.press(k0); await pg.wait_for_timeout(200)
        res['first '+k0+' opens the guide of the channel being watched: '+str(await name())]=await zs() and '11' in (await name()) and (await foc()).startswith('עכשיו')
        if k0=='ArrowDown':
            await pg.keyboard.press('ArrowDown'); await pg.wait_for_timeout(200)
            res['second ▼ goes to another channel']='12' in (await name())
            await pg.keyboard.press('Escape'); await pg.wait_for_timeout(400)
    await pg.keyboard.press('ArrowUp'); await pg.wait_for_timeout(120)
    res['no summary right away']=not await pg.evaluate("!!document.querySelector('#zs .zs-desc')")
    res['second ▲ = the next channel']=await zs() and '12' in (await name())
    res['still watching the same channel']=(await src())==s0
    res['focus starts on now: '+await foc()]=(await foc()).startswith('עכשיו')
    await pg.wait_for_timeout(900)
    d=await pg.evaluate("document.querySelector('#zs .zs-p.f .zs-desc.show')?.textContent||''")
    res['summary after a moment, on the focused card: '+d[:30]]=d.startswith('תקציר') and await pg.evaluate("document.querySelectorAll('#zs .zs-desc').length")==1
    await pg.screenshot(path='zs_desc.png')
    await pg.keyboard.press('ArrowLeft'); await pg.wait_for_timeout(200)
    res['moving hides it']=not await pg.evaluate("!!document.querySelector('#zs .zs-desc')")
    res['◀ = next programme: '+await foc()]=(await foc()).startswith('הבא')
    await pg.keyboard.press('ArrowDown'); await pg.wait_for_timeout(200)
    res['▼ back to Kan 11']='11' in (await name())
    await pg.keyboard.press('ArrowRight'); await pg.wait_for_timeout(200)
    res['▶ = an earlier programme (catch-up): '+await foc()]='צפייה חוזרת' in await foc()
    await pg.screenshot(path='zs.png')
    await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)
    res['back closes, nothing changed']=(not await zs()) and (await src())==s0 and await pg.evaluate("document.body.classList.contains('player')")
    await pg.keyboard.press('ArrowUp'); await pg.wait_for_timeout(300); await pg.keyboard.press('ArrowUp'); await pg.wait_for_timeout(300); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(2500)
    res['OK switches: '+await pg.evaluate("document.getElementById('osd-title').textContent")]='12' in await pg.evaluate("document.getElementById('osd-title').textContent") and not await zs()
    await pg.keyboard.press('PageDown'); await pg.wait_for_timeout(2500)
    res['CH- switches at once: '+await pg.evaluate("document.getElementById('osd-title').textContent")]='11' in await pg.evaluate("document.getElementById('osd-title').textContent") and not await zs()
    await pg.keyboard.press('ArrowUp'); await pg.wait_for_timeout(11500)
    res['closes by itself after a few seconds']=not await zs()
    for k,v in res.items(): print(('PASS ' if v else 'FAIL ')+k)
    print('errors:',errs); print('ZS', 'PASS' if all(res.values()) and not errs else 'FAIL')
    await b.close()
asyncio.run(main())
