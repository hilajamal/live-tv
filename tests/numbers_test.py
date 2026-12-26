# yes channel numbers, number entry, remote direction (up = higher number), instant radio switching
import asyncio, json, sys
from playwright.async_api import async_playwright
from common import launch, APP_DIR, ENGINE
exec(open('radio_test.py').read().split('TIZEN =')[0].split('from playwright.async_api import async_playwright')[1])
S='http://127.0.0.1:8099/redir/ch%d/master.m3u8'
il='#EXTM3U\n'+''.join(f'#EXTINF:-1 tvg-id="{k}@SD" group-title="{g}",{n}\n{S%(1+i%3)}\n' for i,(k,g,n) in enumerate([
 ('Keshet12.il','General','Keshet 12'),('5Sport.il','Sports','Sport 5'),('Kan11.il','General','Kan 11'),('Channel13.il','General','Channel 13'),
 ('Now14.il','General','Now 14'),('One.il','Sports','ONE'),('Some.il','Entertainment','Some Channel'),('KnessetChannel.il','News','Knesset')]))
async def main():
  async with async_playwright() as p:
    b=await launch(p); ctx=await b.new_context(viewport={'width':1920,'height':1080}); pg=await ctx.new_page()
    errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
    async def route(r):
      u=r.request.url
      if 'radio-browser.info' in u: await r.fulfill(body=json.dumps(data),headers={'access-control-allow-origin':'*'})
      elif 'iptv-org.github.io' in u and u.endswith('.m3u'): await r.fulfill(body=il,headers={'access-control-allow-origin':'*'})
      elif 'iptv-org.github.io' in u: await r.fulfill(body='[]',headers={'access-control-allow-origin':'*'})
      elif '127.0.0.1' in u: await r.continue_()
      else: await r.abort()
    await pg.route('**/*',route)
    await pg.goto('http://127.0.0.1:8099/app/index.html'); await pg.wait_for_timeout(1800)
    ok=True
    # the full list is the last row: go down to it to render it, read numbers, come back
    for i in range(12): await pg.keyboard.press('ArrowDown'); await pg.wait_for_timeout(120)
    await pg.wait_for_timeout(600)
    nums=await pg.evaluate("()=>[...document.querySelectorAll('.all-row .card')].map(c=>c.querySelector('.num').textContent+' '+c.querySelector('.name').textContent)")
    for i in range(12): await pg.keyboard.press('ArrowUp'); await pg.wait_for_timeout(80)
    await pg.keyboard.press('ArrowDown'); await pg.wait_for_timeout(400)
    print('numbers:', nums)
    want=['11 כאן 11','12 קשת 12','13 רשת 13','50 ONE','55 ספורט 5','99 ערוץ הכנסת','100 Some Channel']
    ok &= nums[:6]==want[:6] and want[6] in nums and all(int(x.split()[0])>300 for x in nums if 'News' in x or 'English' in x or 'Reuters' in x or 'Al Jazeera' in x)   # English news: 301+
    async def osd(): return await pg.evaluate("document.getElementById('osd-num').textContent+' '+document.getElementById('osd-title').textContent")
    for d in '55': await pg.keyboard.press(d)
    await pg.wait_for_timeout(2600); a=await osd(); print('typed 55 ->', a); ok &= a=='55 ספורט 5'
    await pg.keyboard.press('PageUp'); await pg.wait_for_timeout(1200); a=await osd(); print('up ->', a); ok &= a.startswith('99 ')
    await pg.keyboard.press('PageDown'); await pg.wait_for_timeout(1200); a=await osd(); print('down ->', a); ok &= a.startswith('55 ')
    await pg.keyboard.press('PageDown'); await pg.wait_for_timeout(1200); a=await osd(); print('down ->', a); ok &= a.startswith('50 ')
    await pg.keyboard.press('Escape'); await pg.wait_for_timeout(500)
    # entered from the sports row (ONE, Sport 5): ▲▼ still go by channel number over all channels — 50 ▼ 14, then ▲▲▲ 99
    await pg.evaluate("[...document.querySelectorAll('.row:not(.all-row) .card')].find(c=>c.querySelector('.name').textContent=='ONE').click()"); await pg.wait_for_timeout(400)
    await pg.keyboard.press('Enter'); await pg.wait_for_timeout(1500); a=await osd(); print('from sports row ->', a); ok &= a.startswith('50 ')
    await pg.keyboard.press('PageDown'); await pg.wait_for_timeout(1200); a=await osd(); print('50 down ->', a); ok &= a.startswith('13 ')
    for _ in range(3): await pg.keyboard.press('PageUp'); await pg.wait_for_timeout(1200)
    a=await osd(); print('14 up×3 ->', a); ok &= a.startswith('99 ')
    await pg.keyboard.press('Escape'); await pg.wait_for_timeout(500)
    # radio: neighbours pre-started, switch is instant (the warm stream is used, no new load)
    await pg.evaluate("document.querySelector('[data-action=radio]').click()"); await pg.wait_for_timeout(1500)
    await pg.keyboard.press('Enter'); await pg.wait_for_timeout(3000)
    await pg.keyboard.press('PageUp'); await pg.wait_for_timeout(250)
    r=await pg.evaluate("({playing: document.getElementById('stage').classList.contains('playing'), videoIdle: !document.getElementById('video').getAttribute('src'), title: document.getElementById('osd-title').textContent})")
    print('radio switch after 250ms:', r)
    if ENGINE=='chromium': ok &= r['playing'] and r['videoIdle']
    print('errors:', errs); ok &= not errs
    print('NUMBERS', 'PASS' if ok else 'FAIL')
    await b.close()
asyncio.run(main())
