# "what's new" after an update: lists every version since the last run, waits for OK / back, OK does nothing else
import asyncio
from playwright.async_api import async_playwright
from common import launch
# the last 12 versions of the changelog (older ones are not kept in the app)
import os, re
V = re.findall(r'^## (\S+)', open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'CHANGELOG.md'), encoding='utf-8').read(), re.M)
NEW, OLD = V[0], V[12]
async def main():
  async with async_playwright() as p:
    b=await launch(p); pg=await b.new_page(viewport={'width':1600,'height':900}); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
    async def route(r):
      if '127.0.0.1' in r.request.url: await r.continue_()
      else: await r.abort()
    await pg.route('**/*',route)
    await pg.goto('http://127.0.0.1:8099/app/index.html'); await pg.wait_for_timeout(2000)
    await pg.evaluate("window.tvUpdateFx('%s','%s')" % (OLD, NEW)); await pg.wait_for_timeout(4000)
    n=await pg.evaluate("document.querySelectorAll('#upcover .uc-notes li').length")
    await pg.screenshot(path='notes.png')
    await pg.wait_for_timeout(66000)
    still=await pg.evaluate("document.getElementById('upcover').className.indexOf('uc-wait')>=0")
    await pg.keyboard.press('Enter'); await pg.wait_for_timeout(1200)
    closed=await pg.evaluate("document.getElementById('upcover').className==='uc-hidden'")
    player=await pg.evaluate("document.body.classList.contains('player')")
    await pg.evaluate("window.tvUpdateFx('1.1.50','1.1.52')"); await pg.wait_for_timeout(3500)
    await pg.keyboard.press('Escape'); await pg.wait_for_timeout(1200)
    closed2=await pg.evaluate("document.getElementById('upcover').className==='uc-hidden'")
    print('lines:',n,'| still open after 70s:',still,'| OK closes:',closed,'| OK did not open a channel:',not player,'| back closes:',closed2,'| errors:',errs)
    print('NOTES', 'PASS' if n>=8 and still and closed and not player and closed2 and not errs else 'FAIL')
    await b.close()
asyncio.run(main())
