import asyncio
from playwright.async_api import async_playwright
from common import launch, APP_DIR, ENGINE
names=["Kan 11","Keshet 12","Reshet 13","i24NEWS Hebrew","5Gold","5Sport 4K","Junior","Yalduti"]
cats=["News;General","General","General","News","Sports","Sports","Kids","Kids"]
m3u="#EXTM3U\n"+"".join(f'#EXTINF:-1 tvg-id="C{i}.il@SD" group-title="{cats[i]}",{n} (720p)\nhttp://127.0.0.1:8099/redir/ch{i%3+1}/master.m3u8\n' for i,n in enumerate(names))
async def run(p, name, vp, landscape=False):
    dev=dict(viewport=vp, has_touch=True, is_mobile=True, device_scale_factor=2)
    b=await launch(p)
    ctx=await b.new_context(**dev); pg=await ctx.new_page()
    errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
    async def route(r):
      u=r.request.url
      if 'iptv-org.github.io' in u and u.endswith('.m3u'): await r.fulfill(body=m3u,headers={'access-control-allow-origin':'*'})
      elif 'iptv-org.github.io' in u: await r.fulfill(body='[{"name":"Israel","code":"IL","flag":"🇮🇱"},{"name":"Greece","code":"GR","flag":"🇬🇷"},{"name":"Cyprus","code":"CY","flag":"🇨🇾"}]',headers={'access-control-allow-origin':'*'})
      elif '127.0.0.1' in u: await r.continue_()
      else: await r.abort()
    await pg.route('**/*',route)
    await pg.goto('http://127.0.0.1:8099/app/index.html'); await pg.wait_for_timeout(1500)
    await pg.screenshot(path=f'm_{name}_1.png')
    cards=pg.locator('.row').nth(0).locator('.card')
    await cards.nth(1).tap(); await pg.wait_for_timeout(2500)
    await pg.screenshot(path=f'm_{name}_2.png')
    await pg.locator('#stage').tap(); await pg.wait_for_timeout(300)
    await pg.evaluate("document.getElementById('fp').classList.contains('on')||document.getElementById('stage').click()"); await pg.wait_for_timeout(300); await pg.locator('#fp [data-p=full]').tap(); await pg.wait_for_timeout(2000)
    await pg.screenshot(path=f'm_{name}_3.png')
    # swipe up on stage = next channel number
    n0=int(await pg.evaluate("document.getElementById('osd-num').textContent"))
    nums=sorted(await pg.evaluate("()=>[...document.querySelectorAll('.all-row .card .num, .row .card .num')].map(e=>+e.textContent)"))
    await pg.evaluate("""()=>{const s=document.getElementById('stage');const mk=(t,y)=>new TouchEvent(t,{bubbles:true,cancelable:true,touches:t=='touchend'?[]:[new Touch({identifier:1,target:s,clientX:200,clientY:y})],changedTouches:[new Touch({identifier:1,target:s,clientX:200,clientY:y})]});s.dispatchEvent(mk('touchstart',500));s.dispatchEvent(mk('touchend',300));}""")
    await pg.wait_for_timeout(1500)
    t=await pg.evaluate("()=>document.getElementById('osd-title').textContent")
    await pg.screenshot(path=f'm_{name}_4.png')
    n1=int(await pg.evaluate("document.getElementById('osd-num').textContent"))
    print(name,'after swipe OSD shows:',t,n0,'->',n1,'| next number:',n1>n0,'| errors:',errs)
    await b.close()
async def main():
  async with async_playwright() as p:
    await run(p,'phone',{'width':390,'height':844})
    await run(p,'tablet',{'width':1180,'height':820})
asyncio.run(main())
