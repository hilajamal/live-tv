#!/usr/bin/env python3
"""The concerts category keeps itself up to date: runs once a day on GitHub (.github/workflows/gigs.yml).
  find  <found.json>            looks for new whole concerts, checks that the ones we have still play; writes found.json
  merge <found.json> <gigs.json> puts what was found into the list the apps read ("added lately" first)
Only what passes every check gets in: a whole concert (45 minutes and up), of an artist on the list or from a channel that
uploads concerts, allowed outside YouTube, and with a moving picture (not sound over a still photo)."""
import datetime, io, json, os, re, sys, time, urllib.parse, urllib.request
UA = {'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36', 'Accept-Language': 'en-US,en;q=0.9', 'Cookie': 'CONSENT=YES+1; SOCS=CAI'}
TODAY = datetime.date.today().isoformat()
# channel, whose concerts: 'all' = everything whole there fits; 'known' = only artists on the lists below
CHANNELS = [c.split('|') for c in '''
UClKdKffs7VnlfOdEzmjInZA|all|Lior Neromberg
UCnhgpxp7g4ZPKTIyDoN1Olw|known|Yaniv Levi
UCKqFqiCe1dCUxRe0_YNZ6gg|known|כאן 11
UCTj3QwLXmFNAjqqSiQ6FP-A|known|ישראל מחוברת
UC_lDrMzLkw6eWx72sZFVQ6w|known|נדב רוזמן
UCLR3FbvzVM-5rN2sWaT2qZQ|known|Front Row Music
UCUAVzSGkkTa-IoMx_x1XK4Q|known|Live Aid
UCckKR1kDbRKXJArtGYh6drQ|known|Live 8
UC5TUbV6OXrGhXI4W0fK5wvw|known|Pinkpop
UCqXk3Lmgjj_hbN9cb6ht4wA|known|Rockpalast
UCnms0vz7g8JoqKY_Bpkm_TA|known|Rockpalast (MIG)
UCq19-LqvG35A-30oyAiPiqA|all|Radiohead
UCcvnDgwSH5Dl2b3Bxfz4OCQ|all|Scorpions
UCZU9T1ceaOgwfLRq7OKFU4Q|all|Linkin Park
UCbulh9WdLtEXiooRcYK7SWw|all|Metallica
UC7eaRqtonpyiYw0Pns0Au_g|all|R.E.M.
UCMRlJWmG6i7LP3TMSGpZVfw|all|Mark Knopfler
UC9HKX4sDEYdgDEQTV9iy9yw|all|Dire Straits
UCi2KNss4Yx73NG0JARSFe0A|all|Foo Fighters
UClh2CI968a1tE8pQ31pg_Ww|known|Rock & Roll Hall of Fame
'''.strip().split('\n')]
IL = ['אביב גפן', 'נשף רוק', 'מאיר אריאל', 'קורין אלאל', 'ברי סחרוף', 'היהודים', 'איפה הילד', 'חמי רודנר', 'ד"ר קספר', 'דוקטור קספר', 'ד״ר קספר', 'מוניקה סקס', 'פורטיס', 'החברים של נטאשה', 'ארקדי דוכין',
      'מיכה שטרית', 'שלום חנוך', 'ערן צור', 'שלומי שבן', 'אסף אמדורסקי', 'אביתר בנאי', 'אהוד בנאי', 'מאיר בנאי', 'כנסיית השכל', 'רוקפור', 'משינה', 'תיסלם', 'כוורת', 'אתניקס', 'יזהר אשדות', 'דודי לוי', 'יהודית רביץ',
      'גידי גוב', 'דני סנדרסון', 'יהודה פוליקר', 'בנזין', 'נושאי המגבעת', 'זקני צפת', 'הבילויים', 'רונה קינן', 'אלונה דניאל', 'דנה ברגר', 'עמיר לב', 'גבריאל בלחסן', 'אלג׳יר', "אלג'יר", 'טאטרן', 'ג׳ירפות', "ג'ירפות", 'מרסדס בנד', 'פונץ׳', 'שלמה ארצי', 'מתי כספי', 'דודו טסה', 'נינט', 'איה כורם', 'סינרגיה', 'אורפנד לנד']
EN = ['Queen', 'Pink Floyd', 'David Gilmour', 'Roger Waters', 'Dire Straits', 'Knopfler', 'U2', 'The Police', 'Sting', 'INXS', 'Depeche Mode', 'The Cure', 'Radiohead', 'Red Hot Chili', 'Foo Fighters', 'Metallica', 'Guns N', 'Pearl Jam', 'Oasis', 'Muse', 'Green Day', 'Bon Jovi',
      'Scorpions', 'Bowie', 'Simple Minds', 'Aerosmith', 'R.E.M', 'Cranberries', 'Nirvana', 'Springsteen', 'Coldplay', 'Rolling Stones', 'Alanis', 'Skunk Anansie', 'Garbage', 'Placebo', 'Roxette', 'Linkin Park', 'Smashing Pumpkins', 'Soundgarden', 'Audioslave', 'Alice In Chains', 'Stone Temple',
      'Lenny Kravitz', 'Faith No More', 'Evanescence', 'Offspring', 'Blur', 'Pulp', 'Suede', 'The Verve', 'Travis', 'Keane', 'Snow Patrol', 'The Killers', 'Kings Of Leon', 'Franz Ferdinand', 'Arctic Monkeys', 'The Strokes', 'White Stripes', 'Duran Duran', 'Tears For Fears', 'a-ha', 'Eurythmics',
      'Annie Lennox', 'Genesis', 'Phil Collins', 'Peter Gabriel', 'Toto', 'Journey', 'Foreigner', 'Def Leppard', 'Europe', 'Van Halen', 'AC/DC', 'Iron Maiden', 'Deep Purple', 'ZZ Top', 'Eric Clapton', 'Tom Petty', 'Billy Joel', 'Elton John', 'The Who', 'Paul McCartney', 'George Harrison', 'Midnight Oil', 'Pixies',
      'Rage Against', 'System Of A Down', 'Bryan Adams', 'Heart', 'Pretenders', 'Blondie', 'Talking Heads', 'Joy Division', 'New Order', 'Live Aid', 'Live 8', 'Farm Aid', 'Rock & Roll Hall of Fame', 'Freddie Mercury Tribute', 'Queens Of The Stone', 'Incubus', 'Creed', 'Nickelback', '3 Doors Down', 'Bush']
WHOLE = re.compile(r'full (?:live )?(?:concert|show|set|performance|gig)|complete (?:concert|show)|\(full\)|הופעה מלאה|ההופעה המלאה|מופע מלא|המופע המלא|מופע שלם|המופע השלם|הופעה שלמה', re.I)
NOT = re.compile(r'\b(?:cover|tribute (?:band|to)|karaoke|reaction|playlist|greatest hits|best of|full album|audio only|interview|podcast|trailer|teaser|lyrics|documentary|making of|red carpet|classic albums|the story of|on repeat|\w*bootleg|backing track|a\.?i\.?|guitar cover|drum cam)\b|קאבר|קריוקי|רצף|להיטים הגדולים|מיטב השירים|אלבום מלא|האלבום המלא|אודיו|ראיון|פודקאסט|סטנדאפ|הצגה|מחזמר|הרצאה|שיעור|פרק \d|טריילר|זהבה בן|עופר לוי|ילדים', re.I)
SEARCH = ['היהודים הופעה מלאה', 'ברי סחרוף הופעה מלאה', 'איפה הילד הופעה מלאה', 'נשף רוק הופעה מלאה', 'אביב גפן הופעה מלאה', 'מופע הארנבות של ד"ר קספר הופעה מלאה', 'רוק ישראלי מארח הופעה מלאה', 'שרים מאיר אריאל מופע מלא', 'קורין אלאל מופע מלא', 'ערן צור מארח הופעה מלאה', 'פורטיס סחרוף הופעה מלאה', 'משינה הופעה מלאה', 'אהוד בנאי הופעה מלאה', 'כאן 11 מופע שלם']
RULES = 2          # raise it when the rules above change: what was found by the older ones is looked at again
log = []
def say(*a): s = ' '.join(str(x) for x in a); log.append(s); print(s, flush=True)
def get(url, n=2):
    for i in range(n):
        try: return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30).read()
        except urllib.error.HTTPError as e:
            if e.code in (400, 401, 403, 404) or i == n - 1: raise
        except Exception:
            if i == n - 1: raise
        time.sleep(3)
def page(url):
    h = get(url).decode('utf-8', 'replace'); i = h.find('ytInitialData = ')
    return json.JSONDecoder().raw_decode(h, i + 16)[0] if i >= 0 else None
def mins(s):
    p = [int(x) for x in s.split(':')]; return p[0] * 60 + p[1] if len(p) == 3 else p[0]
def videos(j):                                                   # every video on a channel's or a search's page: id, title, minutes, channel
    out = []
    def walk(x):
        if isinstance(x, list): [walk(v) for v in x]; return
        if not isinstance(x, dict): return
        v = x.get('videoRenderer') or x.get('gridVideoRenderer')
        if v:
            t = v.get('title', {}); t = t.get('simpleText') or ''.join(r['text'] for r in t.get('runs', [])); l = (v.get('lengthText') or {}).get('simpleText')
            if l: out.append((v['videoId'], t, mins(l), ''.join(r['text'] for r in (v.get('ownerText') or {}).get('runs', []))))
            return
        v = x.get('lockupViewModel')
        if v:
            l = re.search(r'"text": "(\d+(?::\d\d)+)"', json.dumps(v)); t = v.get('metadata', {}).get('lockupMetadataViewModel', {}).get('title', {}).get('content', '')
            if l and t and len(v.get('contentId', '')) == 11: out.append((v['contentId'], t, mins(l.group(1)), ''))
            return
        for k in x: walk(x[k])
    walk(j); return out
def known(t):
    for n in IL:
        if n in t: return 'il', 'אביב גפן' if n == 'נשף רוק' else 'קספר' if 'קספר' in n else n
    for n in EN:
        if re.search(r'(?<![\w])' + re.escape(n) + r'(?![a-z])', t, re.I): return 'en', n
    return '', ''
def plays(i):                                                    # True: there and allowed outside YouTube; False: gone; None: couldn't ask
    try: get('https://www.youtube.com/oembed?format=json&url=' + urllib.parse.quote('https://www.youtube.com/watch?v=' + i)); return True
    except urllib.error.HTTPError as e: return False if e.code in (400, 401, 403, 404) else None
    except Exception: return None
def moves(i):                                                    # sound over a still photo: the pictures from the start, the middle and the end are the same
    from PIL import Image, ImageChops, ImageStat
    p = [Image.open(io.BytesIO(get('https://i.ytimg.com/vi/%s/%d.jpg' % (i, n)))).convert('L').resize((60, 45)) for n in (1, 2, 3)]
    d = lambda a, b: ImageStat.Stat(ImageChops.difference(a, b)).mean[0]
    return min(d(p[0], p[1]), d(p[1], p[2]), d(p[0], p[2])) > 4
def tidy(t):
    t = re.sub(r'(?:אוצרות\s+)?ארכיון (?:שיר )?ישראלי|רון בכר|israeli (?:archive|song)', ' - ', t, flags=re.I)
    t = re.sub(r'\s*[\[(](?:full[^\])]*|hd|4k|official[^\])]*|pro-?shot|hq)[\])]', '', t, flags=re.I)
    t = re.sub(r'\s*[-–|:]*\s*\(?ב?(?:full (?:live )?(?:concert|show)(?: live)?|הופעה מלאה|ההופעה המלאה|המופע המלא|מופע מלא|מופע שלם|המופע השלם)\)?\s*', ' | ', t, flags=re.I)
    return re.sub(r'(?:\s*[|–-]\s*){2,}', ' | ', re.sub(r'\s+', ' ', t)).strip(' |-–:.,')[:80]
def load(p, d):
    try: return json.load(open(p, encoding='utf-8'))
    except Exception: return d
def key(t): return re.sub(r'\W+', '', t.lower())
def find(path, limit=6):
    st = load(path, {})
    if st.get('rules') != RULES: st = {'gone': st.get('gone', {})}
    items = st.get('items', []); seen = set(st.get('seen', [])); gone = st.get('gone', {}); base = load(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'www', 'gigs.json'), {'rows': []})
    have = [i for r in base['rows'] for i in r['items']]; ids = {i['id'] for i in have} | {i['id'] for i in items}; titles = {key(i['t']) for i in items}
    first = not items; limit = 14 if first else limit; cand = []; ok = 0
    for cid, who, name in CHANNELS:
        try: vs = videos(page('https://www.youtube.com/channel/%s/videos?hl=en' % cid)); ok += bool(vs)
        except Exception as e: say('channel', name, repr(e)); continue
        for v in vs: cand.append((v, who, name))
        time.sleep(1)
    for q in SEARCH:
        try: vs = videos(page('https://www.youtube.com/results?hl=en&sp=EgIYAg%253D%253D&search_query=' + urllib.parse.quote(q))); ok += bool(vs)
        except Exception as e: say('search', q, repr(e)); continue
        for v in vs: cand.append((v, 'search', v[3]))
        time.sleep(1)
    say('pages read:', ok, 'of', len(CHANNELS) + len(SEARCH), '| videos:', len(cand))
    if not ok: say('YouTube gave nothing today: the list stays as it is'); sys.exit(3)
    added = 0; per = {}; did = set(); shows = [(known(i['t'])[1] or known(str(i['d']))[1], i['y'], i['min']) for i in have + items]
    for (i, t, m, _), who, name in cand:
        if added >= limit: break
        if i in ids or i in seen: continue
        k, art = known(t); art = art or name; why = ''; y = re.findall(r'(?<!\d)(19[6-9]\d|20[0-4]\d)(?!\d)', t); y = int(y[-1]) if y else 0
        if m < 45 or m > 260: why = 'length'
        elif NOT.search(t): why = 'words'
        elif not WHOLE.search(t) and not (who == 'all' and re.search(r'live (?:at|in|from)|rockpalast', t, re.I)): why = 'not whole'
        elif who != 'all' and not k: why = 'artist'
        elif key(tidy(t)) in titles: why = 'twice'
        elif any(a == art and abs(m - n) < 13 and (not y or not z or y == z) for a, z, n in shows): why = 'the same concert'
        elif art in did or per.get(name, 0) >= (3 if first else 2): continue      # not everything from one place; the rest on other days
        if not why:
            p = plays(i)
            if p is None: continue
            if not p: why = 'not outside YouTube'
            else:
                try:
                    if not moves(i): why = 'still picture'
                except Exception as e: say('pictures', i, repr(e)); continue
        if why:
            if why not in ('length',): seen.add(i)
            continue
        it = {'id': i, 't': tidy(t), 'y': y, 'min': m, 'q': 0, 'd': name, 'a': TODAY, 'il': 1 if k == 'il' or re.search('[א-ת]', t) else 0}
        items.append(it); ids.add(i); titles.add(key(it['t'])); per[name] = per.get(name, 0) + 1; added += 1; did.add(art); shows.append((art, y, m)); say('+', it['t'], '|', m, 'min |', name)
    n = 0
    for i in sorted(ids):                                         # still there? two days in a row without it, and the card is hidden until it is back
        p = plays(i)
        if p is None: continue
        if p: gone.pop(i, None)
        else:
            g = gone.setdefault(i, []); n += 1
            if TODAY not in g: g.append(TODAY)
            gone[i] = g[-3:]
        time.sleep(.1)
    if n > max(5, len(ids) // 5): say('too many missing at once (%d): not believed' % n); gone = st.get('gone', {})
    json.dump({'day': TODAY, 'rules': RULES, 'items': items, 'gone': gone, 'seen': sorted(seen)[-4000:]}, open(path, 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
    say('new:', added, '| found so far:', len(items), '| not playing:', [k for k, v in gone.items()])
def merge(path, out):
    st = load(path, {}); g = load(out, {'rows': []}); off = {k for k, v in st.get('gone', {}).items() if len(v) >= 2}; items = [i for i in st.get('items', []) if i['id'] not in off]
    rows = g['rows']; by = lambda w: next((r for r in rows if w in r['title']), rows[-1])
    lim = (datetime.date.today() - datetime.timedelta(days=45)).isoformat()
    have = {i['id'] for r in rows for i in r['items']}
    for it in items:
        if it['id'] in have: continue
        y = it['y']; r = by('רוק ישראלי') if it.get('il') else by('ה-80') if 1960 < y < 1990 else by('ה-90') if 1990 <= y < 2000 else by('ה-2000') if 2000 <= y < 2009 else by('אגדות')
        r['items'].append({k: v for k, v in it.items() if k != 'il'})
    for r in rows: r['items'] = [i for i in r['items'] if i['id'] not in off]
    new = sorted([i for i in items if i['a'] >= lim and i['id'] not in have], key=lambda i: i['a'], reverse=True)[:20]
    if new: rows.insert(0, {'title': '🆕 התווסף לאחרונה', 'k': 'new', 'items': [{k: v for k, v in i.items() if k != 'il'} for i in new]})
    g['rows'] = [r for r in rows if r['items']]; json.dump(g, open(out, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':')); say('list:', sum(len(r['items']) for r in rows), 'cards,', len(new), 'new')
if __name__ == '__main__': {'find': find, 'merge': merge}[sys.argv[1]](*sys.argv[2:])
