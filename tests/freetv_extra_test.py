# FreeTV channels missing from the public list (e.g. a special live-concert channel) are added automatically
import asyncio, json, time
from playwright.async_api import async_playwright
from common import launch, APP_DIR, ENGINE
m3u='#EXTM3U\n#EXTINF:-1 tvg-id="Kan11.il@SD" group-title="General",Kan 11\nhttp://127.0.0.1:8099/live/kan11/live.livx/playlist.m3u8\n#EXTINF:-1 tvg-id="Channel13.il@SD" group-title="General",Channel 13\nhttp://127.0.0.1:8099/nothing/c13.m3u8\n'
def iso(t): return time.strftime('%Y-%m-%dT%H:%M:%SZ',time.gmtime(t))
sl=lambda s: {'16x9':[{'url':f'https://d1.cloudfront.net/file/streams/oil/freetv/live/{s}/live.livx/slides(id=1)'}]}
lives={'items':[
  {'id':3370462,'title':'ערוץ 11','slides':sl('kan11'),'createdAt':'2023-02-01T10:00:00Z'},
  {'id':999,'title':'הופעה חיה: עומר אדם בפארק הירקון','slides':sl('omer_live'),'createdAt':iso(time.time()-5*86400),'images':{'1x1':[{'url':'//d1.cloudfront.net/logo999.png'}]}},
  {'id':998,'title':'ערוץ 11 - כבדי שמיעה','slides':sl('kan11_ci'),'createdAt':'2023-02-01T10:00:00Z'},
  {'id':3328044,'title':'ערוץ 13','slides':sl('reshet_13'),'createdAt':'2023-02-01T10:00:00Z'},
  {'id':997,'title':'FreeTV סדרות דרמה','slides':sl('free_series'),'createdAt':'2023-02-01T10:00:00Z','mainCategory':{'name':'דרמה'}}]}
async def main():
  async with async_playwright() as p:
    b=await launch(p); ctx=await b.new_context(viewport={'width':1920,'height':1080}); pg=await ctx.new_page()
    errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
    tried=[]
    async def route(r):
      u=r.request.url
      if 'cdn-redge.media' in u: tried.append(u); await r.abort(); return
      if 'iptv-org.github.io' in u and u.endswith('.m3u'): await r.fulfill(body=m3u,headers={'access-control-allow-origin':'*'})
      elif 'iptv-org.github.io' in u: await r.fulfill(body='[]',headers={'access-control-allow-origin':'*'})
      elif 'web.freetv.tv' in u and '/programmes' in u: await r.fulfill(body='[]',headers={'access-control-allow-origin':'*','content-type':'application/json'})
      elif 'web.freetv.tv' in u: await r.fulfill(body=json.dumps(lives),headers={'access-control-allow-origin':'*','content-type':'application/json'})
      elif '127.0.0.1' in u: await r.continue_()
      else: await r.abort()
    await pg.route('**/*',route)
    await pg.goto('http://127.0.0.1:8099/app/index.html'); await pg.wait_for_timeout(3000)
    rows=await pg.evaluate("[...document.querySelectorAll('.row')].map(r=>r.querySelector('.row-title').textContent.trim().replace(/\\d+$/,'')+': '+[...r.querySelectorAll('.card .name')].map(n=>n.textContent).join(', '))")
    for r in rows: print(r)
    ok = any(r.startswith('אירועים מיוחדים ב-FreeTV') and 'עומר אדם' in r for r in rows) and rows[0].startswith('אירועים') \
         and any(r.startswith('בידור') for r in rows) and not any('כבדי שמיעה' in r for r in rows) and not errs
    # FreeTV's "ערוץ 13" is the channel already in the list: no second card, its stream becomes channel 13's backup
    no_dup = not any('ערוץ 13' in r for r in rows)
    await pg.keyboard.press('1'); await pg.wait_for_timeout(200); await pg.keyboard.press('3'); await pg.wait_for_timeout(12000)
    backup = any('reshet_13' in u for u in tried)
    print('no second "ערוץ 13" card:', no_dup, '| channel 13 plays the FreeTV stream:', backup)
    ok = ok and no_dup and backup
    print('errors:', errs); print('FREETV_EXTRA', 'PASS' if ok else 'FAIL')
    await b.close()
asyncio.run(main())
