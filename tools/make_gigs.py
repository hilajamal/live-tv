#!/usr/bin/env python3
"""The concerts list (www/gigs.json). Every line was opened, is a whole concert and plays in YouTube's own player inside the app.
id | title | year | minutes | picture height | who and where [| series: parts that go on one after the other]
The apps read the file from the site, so a line that is changed here reaches every device without a new version."""
import json, os, re
L = '''
# 🎸 מופעים משותפים ואורחים
X-M0nWzAedc|אביב גפן מארח: נשף רוק 7|2018|103|1080|עם ברי סחרוף, אורית שחף מהיהודים, ארקדי דוכין ומיכה שטרית, יזהר אשדות ודני בסן, מיקיאגי ודודי לוי. אמפי פארק, ראשון לציון
4-Hkej2lEac|שרים מאיר אריאל, חלק א׳|2024|65|2160|שלום חנוך, שלומי שבן, עמיר בניון, נינט, מירי מסיקה, ג׳ימבו ג׳יי ועוד. 25 שנה למותו, כאן 11|meir
ZFErWhmc_yM|שרים מאיר אריאל, חלק ב׳|2024|67|2160|אהוד בנאי, מוש בן ארי, אסתר רדא, שולי רנד ועוד. כאן 11|meir
O1S5T604muE|עם הגב לים: שרים מאיר אריאל|2000|111|480|מופע המחווה הגדול בקיסריה, עם אביב גפן, יהודית רביץ, דני ליטני, דני סנדרסון ועוד
o2mPC0-PB9g|חברים שרים קורין אלאל|2024|81|1080|ברי סחרוף, אביתר בנאי, אסף אמדורסקי, נגה ארז, קרולינה, ערן צור ועוד. 50 שנות יצירה, כאן 11
k9fo1htbL-E|קורין אלאל וחברים בבארבי|2024|77|2160|שלומי שבן, אסף אמדורסקי, אהוד בנאי, ערן צור, מירי מסיקה, יזהר אשדות וריקי גל
3i30BrcBABk|חברים שרים קורין|0|59|480|ארנה בנאי, יהודית רביץ, אביתר בנאי, ערן צור, אורלי פרל, דודי לוי ואסף אמדורסקי. כאן 11
yhG4eH_11PM|שלומי שבן מארח את קורין אלאל ואלון עדר|2020|66|360|אמפי שוני
68-pUC838Sc|שלום חנוך ומתי כספי: העיקר זה השירים|0|61|1080|מופע משותף של שניהם עם הלהיטים הגדולים. כאן 11
gGKHehFDxM4|שלמה ארצי ושלום חנוך בקיסריה|2005|118|480|סיבוב ההופעות המשותף, שבו כל אחד שר גם את שיריו של השני
Qpv614Q-jkQ|ערן צור, עמיר לב ואביתר בנאי|2001|67|480|ערב משותף בבארבי, 31.12.2001
CJoHabtagx0|ערן צור ושלומי שבן|2002|94|480|הופעה משותפת בירושלים
25KJE7TJw0Q|ערן צור: עיוור בלב ים|2022|62|1080|מופע מחווה לאלבום, עם אפרת בן צור. פסטיבל הפסנתר, כאן 11
5tF5h0bPIzg|אסף אמדורסקי מארח את יעל קראוס|2023|62|1080|מחווה לשירים של בני אמדורסקי. פסטיבל הפסנתר, כאן 11
# 🎸 לילה גוב, הכבש וגידי גוב: ישראלי של פעם
I84EucKJ44s|לילה גוב: איחוד הכבש השישה עשר|1995|59|480|יהונתן גפן, גידי גוב, יהודית רביץ, דויד ברוזה ויוני רכטר יחד. השידור המלא
2MJHdva6XsE|לילה גוב, מרץ 1996|1996|62|480|שלמה ארצי, יהודה פוליקר, יוני רכטר, רמי קלינשטיין ודויד גרוסמן. השידור המלא
InB0iU2v3D4|לילה גוב: ספיישל שבועות|1997|81|480|אביתר בנאי, קרח 9, אילן שושן, אלון אולארצ׳יק ועוד
jjSIxFKPQs4|לילה גוב, 1997|1997|68|480|נורית גלרון, בילי ברנץ׳, אורנה בנאי, אדיר מילר ועוד
NB0UY-xqupQ|לילה גוב: התוכנית האחרונה|1998|61|480|הפרידה של גידי גוב מהתוכנית
_BqNpT2vu4Q|לילה גוב, מאי 1995|1995|49|480|השידור המלא
KNjJ1Z5L9Hk|גידי גוב בהופעה|1991|56|480|הופעה מצולמת מתחילת שנות ה-90
6Jdbu-RVuzI|דני סנדרסון, גידי גוב וחברים בניו יורק|2007|106|480|עם אלון אולארצ׳יק ואפרים שמיר. חצי כוורת על הבמה
mC3r7EQ7MaE|נורית גלרון חוגגת: אחד לאחד|1993|129|480|עם אורחים, ובהם גידי גוב. נווה אילן
qhVdhFzAovc|חמישים שנה לצוותא|0|94|480|שלמה ארצי, דני סנדרסון, גידי גוב ועוד
53cRGhmuNLk|גל״צ בפארק|1990|68|480|משינה, תיסלם, יהודה פוליקר, גידי גוב, דני סנדרסון ונוער שוליים. פארק הירקון
K66BQGaFpYs|העיקר זה הרומנטיקה: יוני רכטר וחברים|1990|75|480|עם גידי גוב, יהודית רביץ ומזי כהן. פסטיבל ישראל
# 🎸 השירים שגדלנו עליהם, ישראלי
HkpdAOTNPQU|חוה אלברשטיין בצוותא|1976|53|480|מהארכיון של כאן 11
T0Y9MRuYJAs|חוה אלברשטיין בצוותא|1985|54|480|הופעה מלאה
yk9TEDGf9Os|בצוותא עם הדודאים|1979|64|480|עם יהודית רביץ, נורית גלרון, ג׳וזי כץ וחנה מרון
3gJRouOfmU0|חברים שרים בני אמדורסקי|2003|61|480|ישראל גוריון, הפרברים, שלמה בר, חנן יובל ועוד. כאן 11
pkuyAYg-gFs|מסיבת גג עם בני אמדורסקי וחברים|0|80|480|אריק איינשטיין, שלום חנוך, יהורם גאון, הפרברים, בועז שרעבי ועוד
TWtT2KELcwA|הגבעטרון בצוותא|0|53|480|הופעה מלאה
teNJGTQKGjk|הגבעטרון: ים השיבולים|2007|62|480|מופע חגיגי
SvestrlCaOY|הגבעטרון לחברי קיבוץ גבים|2023|70|1080|מופע מלא, אוקטובר 2023
QM6z7iDDfBA|שירים עד כאן: הצדעה לנחום היימן|1989|82|480|עם הגבעטרון, חוה אלברשטיין ועוד, והתזמורת הסימפונית ראשון לציון. כאן 11
C1urI7SoFGo|אני ואתה: תזמורת המהפכה ואריק איינשטיין|0|94|2160|עם מוני מושונוב, רוני דלומי וסיון טלמור. כאן 11
7RavTn5VQ-A|הטרנזיסטור: מחווה לאריק איינשטיין|2020|86|1080|המופע המלא, ישראל מחוברת
iuh-zIfl6fo|מתי כספי ושלמה גרוניך: מאחורי הצלילים|2002|108|720|פסטיבל הפסנתר
lAaydtq0NW8|מתי כספי בהופעה חיה|0|48|720|שירים שאוהבים, כאן חינוכית
KggXAwI5NIQ|דויד ברוזה: האישה שאיתי|1994|72|480|מופע העשור בקיסריה
rg2Elyzu2OQ|דויד ברוזה במצדה|2014|82|720|הופעת הזריחה
rQLrJaX9UkA|דויד ברוזה במצדה, 1993|1993|41|480|הופעה חיה
YuP1_k8u2YE|יהודית רביץ בהיכל התרבות|0|114|480|הופעה מלאה
Gbz7GYZn0S8|יהודית רביץ בפסטיבל הג׳אז|1994|61|480|ג׳אז, סרטים ווידאוטייפ
mjAoPL3PJN0|יהודית רביץ בצוותא|0|45|480|כאן 11
saFbyuYzDfU|יהודית רביץ בהופעה חיה|0|47|480|שירים שאוהבים, כאן חינוכית
Agy3g8C5p-4|נורית גלרון: בקול שלי|2021|59|1080|פסטיבל הפסנתר, כאן 11
tJSNFw-SeMY|יוני רכטר ואלי דג׳יברי|2020|58|1080|פסטיבל הפסנתר, כאן 11
XMIggfF8JvE|שלמה גרוניך|2020|45|1080|המופע המלא, ישראל מחוברת
Oo5U0chnTIo|מיקי גבריאלוב|2020|58|1080|המופע המלא, ישראל מחוברת
M5b030r91K8|המנגינה היא שקובעת: הוקרה ליאיר רוזנבלום|0|65|1080|עם החצר האחורית, יובל דיין, בעז בנאי ועוד. כאן 11
# 🎸 אואזיס, U2, קולדפליי והחברים
7hCykIuvUts|Oasis במיין רואד, מנצ׳סטר|1996|88|1080|השידור המלא
XLz4B7fYK1c|Oasis בוומבלי|2000|95|1080|Familiar to Millions
BbEEcP79IDI|Noel Gallagher|2015|88|1080|High Flying Birds, Rockpalast
moSbjhKf87Q|Noel Gallagher בדיסלדורף|2023|86|1080|High Flying Birds, Rockpalast
37BDUBe6Tfg|Liam Gallagher במנצ׳סטר|0|60|1080|The Ritz, Radio X
pByY7ybCC4E|U2: Zoo TV בסידני|1993|118|480|הסיבוב המפורסם
PeCPXW3Bv6Q|U2: PopMart בסנטיאגו|1998|140|1080|Santiago, Chile
f93hKi-oCTE|U2 ברג׳ו אמיליה|1997|171|480|ההופעה הגדולה ביותר של הלהקה
NFPqu1oYHrk|U2: Rockpalast|1983|62|720|U2 בתחילת הדרך
l7-sPhFnd2M|U2 בגלסטונברי|2011|101|1080|Glastonbury
lm3fZquneJk|Coldplay באולימפיה, פריז|2002|93|480|A Rush of Blood to the Head
f_nfr6EcGAI|Coldplay בגלסטונברי|2005|87|1080|Glastonbury
1KmXlHtMhuQ|Coldplay: Rockpalast|2000|85|480|קולדפליי בתחילת הדרך
tO7CCP7liwI|Coldplay בירדן: Everyday Life|2019|58|1080|בזריחה ובשקיעה, הערוץ הרשמי
Hb1jaj06UW4|The Verve|1998|92|1080|Pinkpop
KO-yF5bUbfs|Richard Ashcroft באמסטרדם|2006|58|1080|הסולן של The Verve, Paradiso
YkCfBv6c2fE|Travis: At the Palace|2003|94|480|הערוץ הרשמי
EoE24kK07AI|Keane באמסטרדם|2004|59|1080|Paradiso
5HDdOTfLdOo|Snow Patrol|2007|60|1080|Pinkpop
_ll4r3bC-dk|Blur בהייד פארק|2012|121|480|Hyde Park, לונדון
7HhuqGIG-Ok|Pulp: The Park Is Mine|1998|89|1080|Finsbury Park, לונדון
w-SceChvx_0|The Cranberries בפריז|1999|83|720|Beneath the Skin
Brv_dh8Qt5U|Kings of Leon ב-O2|2009|100|1080|לונדון
miv1u-9OKDA|Stereophonics|2018|63|1080|Rock Werchter
wBDZGtUuwiM|Arctic Monkeys בגלסטונברי|2007|81|2160|Glastonbury
# 🎸 נשף רוק ואביב גפן
ZS_1yoc24LM|נשף רוק 14|2026|142|1080|אביב גפן והתעויוט, 17.6.2026
AHAQXML_Uu4|נשף רוק 12|2024|134|360|אביב גפן, יוני 2024. ההופעה המלאה, באיכות נמוכה (אין העתק טוב יותר)
Ny26cSrocv8|ירח כפול|2025|113|1080|אביב גפן והתעויוט, גני יהושע, תל אביב
ZPCaPOnFoWM|20 שנה לעכשיו מעונן|2012|105|480|אביב גפן והתעויוט, נשף רוק בביתן 1, גני התערוכה
H6EE4ufjXqk|מסע השלום|1996|103|480|אביב גפן ויהונתן גפן, בריכת הסולטן, ירושלים
-wQfzyH-JbE|אביב גפן בפסטיבל ערד|1994|64|480|ערד 1994
# 🎸 רוק ישראלי
gvy1bXhavjE|איפה הילד: הופעת האיחוד|2001|99|480|האנגר 11, תל אביב
iVe_MxlVCK0|איפה הילד: 20 שנה לזמן סוכר|2012|109|360|אמפי שוני
PrZbUAmbUWE|מוניקה סקס|2001|89|480|האנגר 11, תל אביב. בסוף מצטרפת איפה הילד
ZO_tdv8tUHA|מופע הארנבות של ד״ר קספר: חוגגים 20 שנה|2013|94|720|מועדון התאטרון, יפו
EbUxxGUdomE|היהודים|2023|72|360|הופעה מצולמת מ-17.10.2023, ששודרה חי בזמן המלחמה
b5_pzWbBCrA|ברי סחרוף בפסטיבל ערד|1993|42|720|ערד 1993
ffXCaPZuY88|רמי פורטיס בבארבי|2011|131|480|2.11.2011
j5b2NpUkCOM|החברים של נטאשה: מופע האיחוד|0|104|720|צוותא, תל אביב
0mI0dHrqW2k|החברים של נטאשה: רדיו בלה בלה|1995|80|480|קיסריה
5CUKHKrZe2s|דני סנדרסון: פסטיבל הפסנתר|2018|76|1080|המופע המלא, הערוץ הרשמי
wRyPgoQyr7c|אהוד בנאי: איש ציפור|1996|51|480|השקת האלבום עוד מעט, הערוץ הרשמי
lYfnEEusKFc|רמי קלינשטיין: צעיר לנצח|2022|85|1080|עם ריטה, שלומי שבן, שירי מימון ומנגו. כאן 11
LbPNO2t3a1I|אברהם טל בקיסריה|2024|95|1080|ההופעה המלאה, הערוץ הרשמי
RLzbLByyfcY|ארקדי דוכין במבצר שוני|2012|68|480|הופעה מלאה
cSQnBMNCOvM|שלום חנוך: 40 שנה למחכים למשיח|2025|73|2160|כל האלבום על הבמה. כאן 11
nlfLHKIbpFw|שלום חנוך ומשה לוי|2020|60|1080|פסטיבל הפסנתר, כאן 11
H4OB2g6gLSM|כנסיית השכל: אוטוביוגרפיה|0|62|1080|30 שנה ללהקה, עם 40 נגנים, קיסריה. כאן 11
NNvrd-Yq0Rs|רוקפור והתזמורת|0|86|2160|עם תזמורת הקאמרטה ירושלים. הערוץ הרשמי של הלהקה
fgtH1258VtM|רוקפור|2020|50|1080|המופע המלא, ישראל מחוברת
Phv6qt0tyCY|דודו טסה בבארבי|2024|87|1080|שירים מדלת אל דלת. כאן 11
DWkFo-Oq9XM|אתניקס|2020|55|1080|המופע המלא, ישראל מחוברת
mq-Uk1Oqbto|יזהר אשדות|2020|56|1080|המופע המלא, ישראל מחוברת
avop7z65O60|דודי לוי|2020|53|1080|המופע המלא, ישראל מחוברת
7Loi1MD_ERY|ארקדי דוכין|2020|41|1080|המופע המלא, ישראל מחוברת
# 🎸 הקלאסיקות הישראליות
ICMYoS1mRMw|משינה בקיסריה|2003|95|480|הופעה מלאה
c5wk_h0LioQ|משינה: מופע הפרידה|1995|62|480|פארק הירקון
vjLpAaPX_FY|משינה בפסטיבל ערד|1994|66|480|ערד 1994
tVUH7-FZ2q8|כוורת בפארק|1998|70|1080|מופע האיחוד הענק בפארק הירקון. הערוץ הרשמי
ZzGF75i7fhc|כוורת: קיץ 1984|1984|118|1080|מופע האיחוד, עם קטעים שלא הופיעו בקלטת
IN_mO--lLDY|תיסלם|1990|46|480|כפי ששודר בערוץ 2
# 🎸 לייב אייד 1985: כל המופע, מהערוץ הרשמי
njXkMndm_RQ|לייב אייד, חלק 1|1985|56|1080|Status Quo, The Style Council, Boomtown Rats, Adam Ant, INXS|aid
DhdyAest3EQ|לייב אייד, חלק 2|1985|45|1080|Ultravox, Spandau Ballet, Joan Baez, Elvis Costello|aid
QVLUjteaPm8|לייב אייד, חלק 3|1985|71|1080|Sting, Phil Collins, Sade, Nik Kershaw, Black Sabbath, Run DMC|aid
2X233KZ4YQ0|לייב אייד, חלק 4|1985|62|720|Bryan Ferry, Paul Young, Judas Priest, REO Speedwagon, Crosby Stills & Nash|aid
6tu7MZGQXns|לייב אייד, חלק 5|1985|57|1080|U2, Dire Straits עם Sting, The Beach Boys|aid
ouqoMVeVsJ0|לייב אייד, חלק 6|1985|59|1080|Queen, David Bowie, Simple Minds|aid
jHg_Bz98Qzc|לייב אייד, חלק 7|1985|59|1080|The Who, Elton John עם George Michael, Pretenders|aid
9A_c6_E0rrk|לייב אייד, חלק 8|1985|70|720|Madonna, Paul McCartney, Tom Petty, The Cars, Kenny Loggins|aid
4XodNkL8qak|לייב אייד, חלק 9|1985|57|1080|Eric Clapton, Neil Young, Phil Collins, Power Station, Thompson Twins|aid
27CXRpGWnUU|לייב אייד, חלק 10|1985|79|720|Duran Duran, Mick Jagger עם Tina Turner, Bob Dylan, Hall & Oates|aid
# 🎸 מופעי ענק עם אורחים
7kpl-d_pwlc|לייב 8 לונדון, חלק 1|2005|59|1080|Paul McCartney עם U2, Coldplay, Elton John, Dido|l8
lqFh373GPM8|לייב 8 לונדון, חלק 2|2005|63|1080|R.E.M., Stereophonics, Keane, Travis|l8
OeKCQSjKRdc|לייב 8 לונדון, חלק 3|2005|58|1080|Annie Lennox, UB40, Snoop Dogg, Razorlight|l8
yg_TxEKcsGw|לייב 8 לונדון, חלק 4|2005|58|1080|Madonna, Snow Patrol, The Killers, Joss Stone|l8
5Yabws9I-nY|לייב 8 לונדון, חלק 5|2005|45|1080|Sting, Velvet Revolver, Mariah Carey|l8
9NSsWpt7R7g|לייב 8 לונדון, חלק 6|2005|52|1080|Robbie Williams, The Who, Paul McCartney עם George Michael|l8
kv0fqsFm9ew|מופע היכל התהילה של הרוק|1995|174|1080|Bruce Springsteen, Chuck Berry, James Brown, John Fogerty, Sheryl Crow ועוד
lN3Jam_sjdg|Bob Dylan: 30 שנה, מופע המחווה|1992|208|1080|מדיסון סקוור גארדן, עם שורה ארוכה של אורחים
DgQi9B0trqI|Billy Joel באצטדיון שיי|2008|141|1080|עם Paul McCartney, Steven Tyler, Roger Daltrey, John Mayer
# 🎸 רוק שנות ה-80
poiwqYcFqYY|Queen בוומבלי|1986|111|480|Live at Wembley Stadium
lV9omVrZAmk|Queen on Fire|1982|104|480|Milton Keynes Bowl
fxwiCiNRRTA|Queen בריו|1985|60|480|Rock in Rio
PqDazac8KMY|Pink Floyd: Delicate Sound of Thunder|1988|131|2160|ניו יורק
ZY1Stj8rQ5I|Pink Floyd בוונציה|1989|90|1080|על המים, מול 200 אלף איש
IfPF4qtJyaw|Dire Straits|1980|55|1080|Rockpop In Concert, גרמניה
F4VjsqR5Vbc|The Police|1980|67|1080|המבורג, Rockpalast
CggFn6oSpX4|Scorpions בריו|1985|71|1080|Rock in Rio
278LvSGkGdM|Scorpions בטוקיו|1984|53|1080|Super Rock
m38cKpOzcKs|Big Country|1986|85|480|Rockpalast
qtqUS_6cJ1k|Paul Young|1985|84|480|Rockpalast
# 🎸 רוק שנות ה-90
ai_gI0Jbr_E|Pink Floyd: Pulse|1994|144|1080|Earls Court, לונדון
XOlrUi3BSVg|Mark Knopfler: A Night in London|1996|95|1080|עם שירים של Dire Straits
DurDZkK58VE|R.E.M. בגלסטונברי|1999|80|1080|השידור המלא של BBC
TD5ITWLEFBc|Bon Jovi בוומבלי|1995|90|720|Live From London
swfe7h3yhd8|Scorpions בגרמניה|1996|82|1080|Bremerhaven
ZoaabCrv03I|INXS|1997|71|480|Loreley, Rockpalast
ISnOCyRbsDo|Pink Floyd בנבוורת׳|1990|57|1080|Knebworth
ucQU1UtU4xg|Lenny Kravitz|1993|87|1080|Pinkpop
lga8yUGT7M4|Alanis Morissette|1996|50|1080|Pinkpop
2_C4DSoXVlA|The Smashing Pumpkins|1998|68|1080|Pinkpop
7VBl29wkCX4|Radiohead|1996|56|1080|Pinkpop
QSb5LVrF-0E|Skunk Anansie|1999|57|1080|Pinkpop
J0p7E1PFKT0|Faith No More|1995|48|1080|Pinkpop
yx7tSFiQdTo|The Cult|1992|54|1080|Pinkpop
P057ZDhv82g|Mad Season|1995|152|1080|Live at the Moore, סיאטל
# 🎸 רוק שנות ה-2000
1USJSz-oJzY|Bruce Springsteen בניו יורק|2000|190|1080|מדיסון סקוור גארדן
7ivNA0DijNw|Bruce Springsteen בברצלונה|2002|177|1080|The Rising Tour
7Mxg4VkkRRI|Linkin Park: Live in Texas|2003|71|1080|הערוץ הרשמי
xATJlGTZwMI|Foo Fighters בוומבלי|2008|119|1080|Live at Wembley Stadium
Q3CtqcOj2tY|Red Hot Chili Peppers|2006|102|1080|Pinkpop
eTbQDEnRF8Q|Depeche Mode במילאנו|2006|117|1080|Touring the Angel
zKRdJifJURM|Muse|2007|78|1080|Pinkpop
30WUfb65-0o|Audioslave בקובה|2005|150|480|Live in Cuba
1hgXZAHonLs|Radiohead: Bonnaroo|2006|139|1080|הערוץ הרשמי
DWuAn6C8Mfc|Radiohead: In Rainbows|2008|63|1080|From the Basement
3qdMSY7q6zA|Radiohead|2001|98|1080|Pinkpop
OxkpTqwlhHI|Evanescence|2003|52|1080|Pinkpop
gye0_8VzSgM|The Offspring|2001|59|1080|Pinkpop
kv-LqVBBdwg|Simple Minds באמסטרדם|2005|79|1080|Paradiso
puSS2KsnQ-k|Cyndi Lauper: Live at Last|2004|105|480|ניו יורק
cjTZF-T1NFY|Jamiroquai בוורונה|2002|111|480|Live in Verona
# 🎸 אגדות הרוק, מופעים חדשים יותר
a_8ciWn4ki0|Bruce Springsteen בהייד פארק|2009|186|1080|London Calling
_6KA9ASuTdQ|Green Day|2010|141|1080|Pinkpop
Xnmzins2Uow|Foo Fighters: Wasting Light|2011|49|1080|האולפן של הלהקה, הערוץ הרשמי
UEc2os_rj6c|The Cure|2012|135|1080|Pinkpop
fPCYy4lLDV4|Queens of the Stone Age|2013|86|1080|Rockpalast
NF5vr0owif8|Placebo בבודפשט|2014|86|1080|Sziget, הערוץ הרשמי
bSDeAdSi31A|Scorpions: Hellfest|2015|92|1080|הערוץ הרשמי
NXy5xdwJaIY|Radiohead בברלין|2016|129|1080|הערוץ הרשמי
3Emzk-YEslg|David Gilmour ברומא|2024|142|2160|Circus Maximus
mJje9Xpp5GE|Metallica במנצ׳סטר|2019|148|1080|הערוץ הרשמי
UXUXi5iGpqo|Skunk Anansie|2019|83|1080|Pol'and'Rock
9A56hO5CrZU|a-ha: True North|2022|64|2160|מעבר לחוג הארקטי, נורווגיה
t9UsFbCuM7I|Sting ברייקסמוזיאום|0|68|1080|אמסטרדם, ARTE Concert
'''
rows, seen = [], set()
for ln in L.strip().split('\n'):
    if ln.startswith('# '): rows.append({'title': ln[2:], 'items': []}); continue
    p = ln.split('|'); assert re.match(r'^[\w-]{11}$', p[0]) and p[0] not in seen and 6 <= len(p) <= 7, ln
    seen.add(p[0]); it = {'id': p[0], 't': p[1], 'y': int(p[2]), 'min': int(p[3]), 'q': int(p[4]), 'd': p[5]}
    assert it['min'] >= 40, 'a whole concert only: ' + ln
    if len(p) > 6: it['s'] = p[6]
    rows[-1]['items'].append(it)
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'www', 'gigs.json')
json.dump({'rows': rows}, open(out, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print(len(seen), 'concerts,', len(rows), 'rows,', sum(i['min'] for r in rows for i in r['items']) // 60, 'hours')
if __name__ == '__main__' and os.environ.get('IDS'): print(' '.join(sorted(seen)))
