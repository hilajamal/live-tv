#!/bin/bash
# Runs every test on every platform. ENGINE=chromium (TV, Samsung, Android, computer) or ENGINE=webkit (iPhone/iPad Safari engine).
cd "$(dirname "$0")"
ENGINE=${ENGINE:-chromium}; export ENGINE
build(){ (cd .. && python3 tools/build_bundle.py "$1" >/dev/null); }
build 9999999999
python3 server.py 2>/dev/null & SRV=$!; trap "kill $SRV 2>/dev/null; rm -f ../www/bundle.html ../www/version.json" EXIT; sleep 1
fail=0
# SHARD=2/6: run only every 6th test starting at the 3rd (the machines in GitHub split the work)
# ONLY=regex: run only tests whose name matches (quick check of what changed)
SH_I=${SHARD%/*}; SH_N=${SHARD#*/}; [ -z "$SHARD" ] && { SH_I=0; SH_N=1; }; N=0
run(){ name="$1"; must="$2"; shift 2
  N=$((N+1)); [ $(( (N-1) % SH_N )) -ne "$SH_I" ] && return
  [ -n "$ONLY" ] && ! echo "$name" | grep -qiE "$ONLY" && return
  out=$(timeout 300 "$@" 2>&1)
  if echo "$out" | grep -qE "FAIL|Traceback|errors: \[['\"]|Error:" || ! echo "$out" | grep -qE "$must"; then
    echo "✗ $name"; echo "$out" | grep -E "^ *(XX|✗)" | head -12; echo "$out" | tail -8; fail=1; else echo "✓ $name"; fi; }
if [ "$ENGINE" = chromium ]; then
[ -d node_modules/acorn ] || npm i -s --no-save acorn >/dev/null 2>&1
run "Older Samsung/LG browsers: no CSS/JS they lack (inset, flex gap, ?.)"   "COMPAT PASS" node compat_test.js
run "Samsung: play + switch channel"                     "zap: .* -> .* \| playing: True" python3 tizen.py
run "LG webOS: remote keys (CH+/CH-, back), play"           "WEBOS PASS" python3 webos_test.py
run "Phone + tablet: swipe zapping (full screen)"        "tablet after swipe OSD shows: .* next number: True" python3 mobile.py
build 1000
run "All: self-update while watching"                    "boot 2: UPDATED-2000 2000 \| player resumed: True \| update moment: v1" python3 update2.py
run "All: news at the end of the main row, no foreign news" "ROWS_NEWS PASS" python3 rows_news_test.py
run "TV + Samsung: fast main screen — instant picture, focus frame, no lag when holding" "BROWSE_FAST PASS" python3 browse_fast_test.py tv
run "TV: back after hours → live from now, not from where it was left" "AWAY PASS" python3 away_test.py tv
run "Samsung: back after hours → live from now"           "AWAY PASS" python3 away_test.py tizen
run "TV: VOD = own Jellyfin server — sign in (code+QR / password), library, resume, time bar, series, search, 4K fallback" "JF PASS" python3 jf_test.py
run "TV: a channel down for a moment comes back by itself"  "RETRY PASS" python3 retry_test.py
run "TV: 4K channel with sound but no picture → a version the TV shows"   "NOPIC PASS" python3 nopic_test.py
run "Android TV: full screen → the TV's own player under a see-through page, time bar → back"   "NATIVE PASS" python3 native_test.py
run "Samsung: full screen → the TV's own player (AVPlay) under a see-through page, time bar → back"   "NATIVE PASS" python3 native_test.py tizen
run "Samsung (AVPlay): films straight to the TV's own player — resume, time bar, subtitles, fall-back"   "NATFILM PASS" python3 native_film_test.py tizen
run "Android TV (ExoPlayer): films straight to the TV's own player — resume, time bar, subtitles, fall-back"   "NATFILM PASS" python3 native_film_test.py android
run "LG: films straight to the TV's own media pipeline, page player as fall-back"   "LGFILM PASS" python3 lg_film_test.py
run "TV: after an update, back on the channel and playing"  "UPDATE_PLAY PASS" python3 update_play_test.py tv 2
run "Samsung: after an update, back on the channel and playing" "UPDATE_PLAY PASS" python3 update_play_test.py tizen 2
run "Samsung: fast main screen"                          "BROWSE_FAST PASS" python3 browse_fast_test.py tizen
run "All: surf channels without switching (▲▼ ◀▶ OK)"     "ZS PASS" python3 zs_test.py
run "Samsung-class processor: the channels screen stays fast" "SPEED PASS" python3 speed_guard.py
run "All TVs: home screen, sport today, reminders, one search, report" "HOME PASS" python3 home_test.py
run "Samsung: switching channels at once, without picture-logo-video steps" "ZAPFAST PASS" python3 zap_fast_test.py
run "Samsung: films — pictures on the bar, skip intro, subtitles to taste" "EXTRAS PASS" python3 film_extras_test.py tizen
run "Android TV: films — pictures on the bar, skip intro, subtitles to taste" "EXTRAS PASS" python3 film_extras_test.py android
run "Samsung: 300 quick random presses — no error, no hang, always a way home" "MONKEY PASS" python3 monkey_test.py tizen 11 300
run "Android TV: 300 quick random presses" "MONKEY PASS" python3 monkey_test.py android 12 300
run "LG: 300 quick random presses" "MONKEY PASS" python3 monkey_test.py webos 13 300
run "Samsung: subtitles stay with the picture after jumps and carry on" "SUBSYNC PASS" python3 sub_sync_test.py
run "Samsung (Tizen 5.5 way): a jump lands where it was asked, subtitles with it" "SUBSYNC PASS" python3 sub_sync_test.py next
run "Signing in to the films from the phone: code on the TV, form on the phone, nothing readable on the way" "LINK PASS" python3 link_test.py
run "Samsung: catching up with live, trailers, a film's own title, search by actor" "NEXT PASS" python3 next_test.py tizen
run "Android TV: the same, and voice search" "NEXT PASS" python3 next_test.py android
run "LG: the same" "NEXT PASS" python3 next_test.py webos
run "Old Android package: install the new one by OK, favourites move, old one removed" "APKNOTE PASS" python3 apk_note_test.py
run "Samsung: moving inside a film — quick, picture not covered, nothing lost; brackets in titles" "SEEK PASS" python3 seek_test.py tizen
run "Android TV: moving inside a film — quick, picture not covered, nothing lost; brackets in titles" "SEEK PASS" python3 seek_test.py android
run "LG: moving inside a film — quick, picture not covered, nothing lost; brackets in titles" "SEEK PASS" python3 seek_test.py lg
run "LG: 4K channel → the TV's own pipeline" "LIVE4K PASS" python3 live4k_test.py ok lg
run "LG: 4K channel nothing can show → one message" "LIVE4K PASS" python3 live4k_test.py none lg
run "Samsung: 4K channel → the TV's own player" "LIVE4K PASS" python3 live4k_test.py ok
run "Samsung: 4K channel nothing can show → one message, no sound over an empty screen" "LIVE4K PASS" python3 live4k_test.py none
run "TV: Kan library — kinds, summary, whole posters" "KANLOOK PASS" python3 kan_look_test.py
run "All: many versions meanwhile -> one switch to newest" "UPDATE4 final=V-3000 reloads=1" python3 update4.py
run "All: what's new lists every version, waits for OK/back" "NOTES PASS" python3 notes_test.py
run "All: the new-version ring turns without a stop" "RING PASS" python3 update_ring_test.py
run "Samsung: a stuck jump in a film → opened again at that moment" "JUMPSTUCK PASS" python3 jump_stuck_test.py reopen
run "Samsung: a stuck jump in a film → repacked stream" "JUMPSTUCK PASS" python3 jump_stuck_test.py repack
run "Samsung: a stuck jump, nothing helps → back to the film" "JUMPSTUCK PASS" python3 jump_stuck_test.py file
run "All: Sport 5 4K wrongly marked stream → a TV with HEVC gets a proper one" "HEVCMARK PASS" python3 hevc_mark_test.py has
run "All: Sport 5 4K on a TV without HEVC → the 1080p link by itself" "HEVCMARK PASS" python3 hevc_mark_test.py no
run "All: one start is enough to update"                  "fresh start with an update online: UPDATED-2000 2000" python3 update2.py
run "All: update while open never cuts the channel"       "watching 15s after update: version 1000, player True, video moving True" python3 update3.py
run "All: update applied back on the list, same spot"       "back to list: version 2000, same channel focused True" python3 update3.py
build 9999999999
run "TV: yes channel numbers, typing 55, up = higher number, instant radio switch" "NUMBERS PASS" python3 numbers_test.py
run "TV: catch-up — start over, rewind, live, pause live, replay from guide" "CATCHUP PASS" python3 catchup_test.py
run "TV: OK time bar (Sting-style) — OK pause, ◀▶ move, hold = faster, buttons" "REMOTE_BAR PASS" python3 remote_bar_test.py
run "TV + phone: concerts & plays from the Kan archive — browse, play, seek, back" "VOD PASS" python3 vod_test.py
run "TV: FreeTV special/missing channels added automatically" "FREETV_EXTRA PASS" python3 freetv_extra_test.py
run "TV + phone: TV guide screen"                        "phone errors: \[\]" python3 guide_test.py
run "TV: radio list, guide, play, switch, opens on TV"   "after reload opens in: טלוויזיה" python3 radio_test.py
run "Samsung: radio list, guide, play, switch"           "after zap: גלי צה״ל \| playing: True" python3 radio_test.py tizen
run "TV/Samsung/Android/computer/iPhone-size: TV↔radio by remote, tap, click" "iphone .* PASS" python3 switch_test.py tv tizen phone desktop iphone
run "Phones+tablets 320–1024px: buttons uncovered, no cut text" "^PASS" python3 tap_layout_test.py
run "Android/iPhone/tablet/iPad: scrolling, pinned player, radio panel" "ALL PASS" python3 touch_scroll_test.py
run "Showing it on a television: Chromecast (Android), AirPlay (iPhone)" "MIRROR PASS" python3 mirror_test.py
run "A channel on an iPhone: pause, back and forward, the bar, start over, past programmes, small picture" "PHONELIVE PASS" python3 phone_live_test.py iphone
run "A channel on Android: the same" "PHONELIVE PASS" python3 phone_live_test.py android
run "A channel on a small iPhone: the same" "PHONELIVE PASS" python3 phone_live_test.py "iphone small"
run "A channel on an iPhone on its side: the same" "PHONELIVE PASS" python3 phone_live_test.py "iphone on its side"
run "Play it on the television: from the phone to Samsung and Android TV" "TVREMOTE PASS" python3 tv_remote_test.py
run "A 4K film on a phone: as it is, a slow server is waited for" "PHONEFILM PASS" python3 phone_film_test.py
run "Radio: the Friday charts — row, play, jump, carry on, next part" "CHARTS PASS" python3 charts_test.py
run "Radio without jumps: Samsung" "RADIO PASS" python3 radio_smooth_test.py "samsung"
run "Radio without jumps: Samsung that refuses" "RADIO PASS" python3 radio_smooth_test.py "samsung that refuses"
run "Radio without jumps: Android TV" "RADIO PASS" python3 radio_smooth_test.py "tv"
run "Radio without jumps: Android phone" "RADIO PASS" python3 radio_smooth_test.py "android phone"
run "Radio without jumps: iPhone" "RADIO PASS" python3 radio_smooth_test.py "iphone"
run "Concerts: remote and touch, tabs, carry on, next part, search" "GIGS PASS" python3 gigs_test.py
run "VOD: Home leaves a search and leads to the home page, by touch and remote" "VODHOME PASS" python3 vod_home_test.py
run "Phones and tablets: a way back from every VOD screen, by touch" "PHONEBACK PASS" python3 phone_back_test.py
else
run "Safari engine — iPhone/phone/computer: TV↔radio by tap and click" "iphone .* PASS" python3 switch_test.py phone desktop iphone
run "Safari engine — iPhone and iPad: a way back from every VOD screen, by touch" "PHONEBACK PASS" python3 phone_back_test.py
run "Safari engine — phones+tablets 320–1024px: buttons uncovered, no cut text" "^PASS" python3 tap_layout_test.py
fi
[ $fail = 0 ] && echo "=== ALL TESTS PASS ($ENGINE) ===" || { echo "=== SOME TESTS FAILED ($ENGINE) ==="; exit 1; }
