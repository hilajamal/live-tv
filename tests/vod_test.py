# "Concerts & plays": Kan archive catalogue (mocked pages), programme → episodes, play with the remote, seek, back to the list
import asyncio, json
from playwright.async_api import async_playwright
from common import launch, APP_DIR, ENGINE
m3u='#EXTM3U\n#EXTINF:-1 tvg-id="Kan11.il@SD" group-title="General",Kan 11\nhttp://127.0.0.1:8099/live/kan11/live.livx/playlist.m3u8\n'
def card(href,alt,desc=''):
    return f'<a href="{href}" class="card-link"><div class="block-img"><img src="/media/{abs(hash(href))%999}.jpg" alt="{alt}"></div><div class="card-body"><h3>{desc}</h3></div></a>'
MUSIC='<html><body>'+card('/content/archive1/vod/p-991351/','ימי הפסטיבלים','מופעי מחווה לפסטיבלי הזמר')+card('/content/kan/eurovision-2023/p-11212/159594/','עפרה חזה','קדם אירוויזיון | 1983')+card('/content/archive1/archivemusic/p-731841/','Poster Image Small 239X360 בטברנה','תוכנית אירוח מוזיקלית')+'</body></html>'
SERIES='<html><body>'+card('/content/archive1/projects/p-839450/','תיאטרון מצולם','שידורים טלוויזיונים של הצגות מופת')+card('/content/archive1/vod/p-1/','משהו אחר','סדרת דרמה')+'</body></html>'
MAN='http://127.0.0.1:8099/vod/x/Manifest.ism/playlist.m3u8?fmp4'
PLAYS='<html><head><meta name="description" content="הצגות מופת מהתיאטרות"></head><body><a href="/content/archive1/projects/p-839450/s1/">פרקים מלאים</a><script>var x="'+MAN+'";</script></body></html>'
SEASON='<html><body>'+''.join(f'<a href="/content/archive1/projects/p-839450/s1/84{i}/"><h3>תיאטרון מצולם | הצגה {i}</h3></a>' for i in range(1,4))+'</body></html>'
EP='<html><body><div data-player-id="x"></div><script>var src="'+MAN+'";</script></body></html>'
async def main():
  async with async_playwright() as p:
    b=await launch(p); ctx=await b.new_context(viewport={'width':1920,'height':1080}); pg=await ctx.new_page()
    errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
    async def route(r):
      u=r.request.url; H={'access-control-allow-origin':'*','content-type':'text/html; charset=utf-8'}
      if 'iptv-org.github.io' in u and u.endswith('.m3u'): await r.fulfill(body=m3u,headers={'access-control-allow-origin':'*'})
      elif 'iptv-org.github.io' in u: await r.fulfill(body='[]',headers={'access-control-allow-origin':'*'})
      elif 'kan-index.json' in u: await r.fulfill(body=json.dumps({'at':1,'p':[['שישי בטברנה','/content/archive1/vod/p-1080443/','']],'e':[[0,'פרק 3 | גידי גוב בטברנה','s1/55/']]}),headers={'access-control-allow-origin':'*','content-type':'application/json'})
      elif 'kan.org.il/lobby/archive_music' in u: await r.fulfill(body=MUSIC,headers=H)
      elif 'kan.org.il/lobby/series' in u: await r.fulfill(body=SERIES,headers=H)
      elif 'kan.org.il/content/archive1/projects/p-839450/s1/84' in u: await r.fulfill(body=EP,headers=H)
      elif 'kan.org.il/content/archive1/projects/p-839450/s1/' in u: await r.fulfill(body=SEASON,headers=H)
      elif 'kan.org.il/content/archive1/projects/p-839450/' in u: await r.fulfill(body=PLAYS,headers=H)
      elif 'kan.org.il/content/' in u: await r.fulfill(body=EP,headers=H)
      elif 'kan.org.il/media/' in u: await r.fulfill(status=404,body='')
      elif '127.0.0.1' in u: await r.continue_()
      else: await r.abort()
    await pg.route('**/*',route)
    await pg.goto('http://127.0.0.1:8099/app/index.html'); await pg.wait_for_timeout(2000)
    res={}
    # top bar → "הופעות והצגות"
    for _ in range(6): await pg.keyboard.press('ArrowUp'); await pg.wait_for_timeout(50)
    for _ in range(10):
      if await pg.evaluate("()=>document.querySelector('.top-btn.focus')?.dataset.action")=='vod': break
      await pg.keyboard.press('ArrowLeft')
    await pg.keyboard.press('Enter'); await pg.wait_for_timeout(1500)
    rows=await pg.evaluate("()=>[...document.querySelectorAll('#vod .vr h3')].map(h=>h.textContent)")
    res['rows']=rows; res['music first, all of it in one row']=bool(rows) and 'מוזיקה והופעות' in rows[0]
    cat0=await pg.evaluate("JSON.parse(localStorage.getItem('tv.vod.cat6')||'{}')")
    byrow={r['title']:[i['t'] for i in r['items']] for r in cat0.get('rows',[])}
    res['by row']=byrow
    res['festivals with Eurovision']=all(any(w in t for t in byrow.get('🏆 אירוויזיון ופסטיבלי זמר',[])) for w in ('פסטיבל','אירוויזיון'))
    res['no Eurovision in music']=not any('אירוויזיון' in t for t in byrow.get('🎵 מוזיקה והופעות',[]))
    res['plays row']='🎭 הצגות ותיאטרון' in byrow
    # the whole library: other series land in their own row; search finds programmes by name
    await pg.keyboard.press('ArrowUp'); await pg.wait_for_timeout(200)
    res['▲ from first row = search box']=await pg.evaluate("document.querySelector('.vod-search').classList.contains('f')")
    await pg.keyboard.press('Enter'); await pg.wait_for_timeout(300)
    res['OK opens typing']=await pg.evaluate("document.activeElement.id==='vod-q'")
    await pg.keyboard.type('חזה'); await pg.wait_for_timeout(600)
    res['search results']=await pg.evaluate("document.querySelector('#vod .vr h3').textContent")
    res['finds עפרה חזה (by artist)']=await pg.evaluate("[...document.querySelectorAll('#vod .vr')][0].textContent.includes('1983')")
    res['typing s/l/r not taken as shortcuts']=await pg.evaluate("document.body.classList.contains('radio')")==False
    await pg.keyboard.press('Enter'); await pg.wait_for_timeout(300)
    res['OK leaves the box, focus on result']=await pg.evaluate("document.activeElement.id!=='vod-q' && !!document.querySelector('#vod .vc.f')")
    # episodes too: "גידי" finds an episode inside a programme, OK plays it
    await pg.keyboard.press('ArrowUp'); await pg.wait_for_timeout(150); await pg.keyboard.press('ArrowUp'); await pg.wait_for_timeout(150)
    await pg.keyboard.press('Enter'); await pg.wait_for_timeout(200)
    await pg.evaluate("document.getElementById('vod-q').value=''"); await pg.keyboard.type('גידי'); await pg.wait_for_timeout(1200)
    res['episode search row']=await pg.evaluate("[...document.querySelectorAll('#vod .vr h3')].map(h=>h.textContent)[0]")
    res['finds episode by name']=await pg.evaluate("[...document.querySelectorAll('#vod .vr')][0].textContent.includes('גידי גוב')")
    await pg.keyboard.press('Enter'); await pg.wait_for_timeout(300); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(3500)
    res['episode plays']=await pg.evaluate("document.body.classList.contains('player') && document.getElementById('osd-title').textContent.includes('גידי')")
    await pg.keyboard.press('Escape'); await pg.wait_for_timeout(600)
    res['back to results']=await pg.evaluate("!document.getElementById('vod').classList.contains('hidden')")
    await pg.evaluate("document.getElementById('vod-q').value=''; document.getElementById('vod-q').dispatchEvent(new Event('input'))"); await pg.wait_for_timeout(500)
    cat=await pg.evaluate("JSON.parse(localStorage.getItem('tv.vod.cat6')||'{}')")
    res['other series in their row']=any('דרמה' in r['title'] and any(i['t']=='משהו אחר' for i in r['items']) for r in cat.get('rows',[]))
    res['rest of the music there too']=any(i['t']=='בטברנה' for r in cat.get('rows',[]) if 'מוזיקה' in r['title'] for i in r['items'])
    res['poster title cleaned']=any(i['t']=='בטברנה' for r in cat.get('rows',[]) for i in r['items'])
    await pg.screenshot(path='vod_rows.png')
    await pg.keyboard.press('ArrowUp'); await pg.wait_for_timeout(150); await pg.keyboard.press('ArrowDown'); await pg.wait_for_timeout(150)
    for _ in range(12):
      if 'תיאטרון מצולם' in await pg.evaluate("document.querySelector('#vod .vc.f .vt').textContent"): break
      await pg.keyboard.press('ArrowDown'); await pg.wait_for_timeout(120)
    # OK on "תיאטרון מצולם" → its plays
    await pg.keyboard.press('Enter'); await pg.wait_for_timeout(1500)
    eps=await pg.evaluate("()=>[...document.querySelectorAll('#ve-list .ve-it')].map(e=>e.textContent)")
    res['episodes']=eps; res['3 plays listed']=len(eps)==3
    await pg.keyboard.press('ArrowDown'); await pg.wait_for_timeout(200)
    res['focus moves']='הצגה 2' in (await pg.evaluate("document.querySelector('#ve-list .f')?.textContent||''"))
    await pg.screenshot(path='vod_eps.png')
    await pg.keyboard.press('Enter'); await pg.wait_for_timeout(4000)
    res['in player']=await pg.evaluate("document.body.classList.contains('player')")
    res['playing']=await pg.evaluate("(()=>{const v=document.getElementById('video');return !v.paused&&v.readyState>2})()")
    t=await pg.evaluate("document.getElementById('tsbar').innerText"); res['progress banner']=t; res['shows duration']='2:00' in t
    # ▶ ×2 = +60 s
    t0=await pg.evaluate("document.getElementById('video').currentTime")
    for _ in range(5): await pg.keyboard.press('ArrowRight'); await pg.wait_for_timeout(150)   # ▶ = forward on the time bar, faster as you go (10 s ×4, then 30 s)
    await pg.wait_for_timeout(2500)
    t1=await pg.evaluate("document.getElementById('video').currentTime"); res['▶×5 = forward ~70 s']=60<t1-t0<85
    cur=lambda: pg.evaluate("document.getElementById('video').currentTime")
    await pg.keyboard.press('ArrowLeft'); await pg.wait_for_timeout(2200); t2=await cur(); res['◀ = back 10 s']=4<t1-t2<18
    res['◀ ▶ open the time bar']=await pg.evaluate("document.getElementById('cubar').classList.contains('show')")
    await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)
    # the bar: OK opens it, ◀◀◀ moves back 30 s, ▶▶▶ forward again
    async def bar_move(key,n):
      await pg.keyboard.press('Enter'); await pg.wait_for_timeout(300)
      for _ in range(n): await pg.keyboard.press(key); await pg.wait_for_timeout(600)
      await pg.wait_for_timeout(1800); await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)
    t3=await cur(); await bar_move('ArrowLeft',3); t4=await cur(); res['bar: ◀×3 goes back 30 s']=20<t3-t4<40
    await bar_move('ArrowRight',1); t5=await cur(); res['bar: ▶ goes forward 10 s']=5<t5-t4<20
    # left by mistake and back in: carries on from the same moment, not from the start
    await pg.keyboard.press('Escape'); await pg.wait_for_timeout(600)
    await pg.keyboard.press('Enter'); await pg.wait_for_timeout(1500)
    res['asks: carry on or from the start']=await pg.evaluate("!document.getElementById('vod-ask').classList.contains('hidden') && !document.body.classList.contains('player')")
    res['ask text']=await pg.evaluate("document.getElementById('vod-ask').innerText.replace(/\\n/g,' | ')")
    await pg.screenshot(path='vod_ask.png')
    res['carry on is the default']='להמשיך' in await pg.evaluate("document.querySelector('#vod-ask button.f').textContent")
    await pg.keyboard.press('ArrowLeft'); await pg.wait_for_timeout(150)
    res['arrow moves to from-start']='מההתחלה' in await pg.evaluate("document.querySelector('#vod-ask button.f').textContent")
    await pg.keyboard.press('ArrowRight'); await pg.wait_for_timeout(150)
    await pg.keyboard.press('Enter'); await pg.wait_for_timeout(3500)
    t6=await cur(); res['carry on: resumes where it stopped (%.0f→%.0f)'%(t5,t6)]=abs(t6-t5)<8 and t6>20
    # and the other choice
    await pg.keyboard.press('Escape'); await pg.wait_for_timeout(600)
    await pg.keyboard.press('Enter'); await pg.wait_for_timeout(1500)
    await pg.keyboard.press('ArrowLeft'); await pg.wait_for_timeout(150); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(3500)
    res['from the start: starts at 0']=(await cur())<8 and await pg.evaluate("document.body.classList.contains('player')")
    await bar_move('ArrowRight',6)
    # back on the ask closes it and stays in the list
    await pg.keyboard.press('Escape'); await pg.wait_for_timeout(600); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(1500)
    await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)
    res['back cancels the question']=await pg.evaluate("document.getElementById('vod-ask').classList.contains('hidden') && !document.getElementById('vod-eps').classList.contains('hidden') && !document.body.classList.contains('player')")
    await pg.keyboard.press('Enter'); await pg.wait_for_timeout(1500); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(3000)
    # OK menu: "from the start"
    await pg.keyboard.press('Enter'); await pg.wait_for_timeout(300); await pg.keyboard.press('ArrowDown'); await pg.wait_for_timeout(200)
    for _ in range(4):
      if await pg.evaluate("document.querySelector('#cubar .f')?.dataset.a")=='start': break
      await pg.keyboard.press('ArrowLeft'); await pg.wait_for_timeout(100)
    await pg.keyboard.press('Enter'); await pg.wait_for_timeout(1500)
    res['from start']=(await pg.evaluate("document.getElementById('video').currentTime"))<5
    res['no live button']=await pg.evaluate("getComputedStyle(document.querySelector('#cubar [data-a=live]')).display=='none'")
    await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)
    # the banner is not on screen all the time: gone after a few seconds, back on any key
    hid=False
    for _ in range(40):                                   # gone within ~10 s (slow machines included)
      await pg.wait_for_timeout(250)
      if await pg.evaluate("getComputedStyle(document.getElementById('tsbar')).opacity==='0'"): hid=True; break
    res['banner hides by itself']=hid
    if not res['banner hides by itself']: print('debug: bar open', await pg.evaluate("document.getElementById('cubar').className"), await pg.evaluate("document.getElementById('tsbar').className"))
    await pg.keyboard.press('ArrowUp'); shown=False
    for _ in range(12):
      await pg.wait_for_timeout(150)
      if await pg.evaluate("getComputedStyle(document.getElementById('tsbar')).opacity==='1'"): shown=True; break
    res['banner shows on a key']=shown
    # ▲ does not zap away from the show
    await pg.keyboard.press('ArrowUp'); await pg.wait_for_timeout(800)
    res['up keeps the show']='הצגה 2' in await pg.evaluate("document.getElementById('osd-title').textContent")
    # back → episode list, playback stopped
    await pg.keyboard.press('Escape'); await pg.wait_for_timeout(600)
    res['back to episodes']=await pg.evaluate("!document.getElementById('vod').classList.contains('hidden') && !document.getElementById('vod-eps').classList.contains('hidden') && !document.body.classList.contains('player')")
    res['stopped']=await pg.evaluate("!document.getElementById('video').getAttribute('src') || document.getElementById('video').paused")
    await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300); await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)
    res['back to channels']=await pg.evaluate("document.getElementById('vod').classList.contains('hidden')")
    res['errors']=errs
    for k,v in res.items(): print(k,':',v)
    print('VOD', 'PASS' if all(v is True for v in res.values() if isinstance(v,bool)) and not errs else 'FAIL')
    await b.close()
asyncio.run(main())
