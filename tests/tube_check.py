# (information only) does the trailer page really play a YouTube trailer from here? YouTube often refuses data centres
import asyncio
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(channel='chrome', args=['--autoplay-policy=no-user-gesture-required']); pg = await b.new_page(viewport={'width': 1190, 'height': 500})
        await pg.goto('http://127.0.0.1:8099/app/r.html')
        await pg.evaluate("window.__m=[];addEventListener('message',e=>{if(typeof e.data==='string'&&e.data.startsWith('tr:'))__m.push(e.data)});var f=document.createElement('iframe');f.allow='autoplay';f.style='position:fixed;left:0;top:0;width:1190px;height:500px';f.src='/app/t.html#aqz-KE-bpKQ';document.body.appendChild(f)")
        await pg.wait_for_timeout(12000); print('YouTube said:', await pg.evaluate('__m')); await pg.screenshot(path='real_tube.png'); await b.close()
asyncio.run(main())
