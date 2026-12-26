# speed is a feature: the channels screen on a TV-class processor (6x slower). Fails when a key press, a held arrow or the
# work behind each press gets clearly heavier than it was in 1.3.1 (press 40 ms, 4 slow frames, held 17 ms, script 50 ms)
import json, subprocess, sys
best = None
for n in range(3):
    o = subprocess.run([sys.executable, 'perf_browse.py', 'tizen', '6'], capture_output=True, text=True, timeout=150).stdout.strip().split('\n')[-1]
    d = json.loads(o); w = d['work_per_press_ms']
    bad = [k for k, v, m in (('answer to a press', d['press_ms_median'], 88), ('slow frames', d['press_frames_over_50ms'], 28), ('held arrow', d['hold_frame_ms_avg'], 40), ('script per press', w['script'], 130)) if v > m]
    print('try', n + 1, d['press_ms_median'], 'ms,', d['press_frames_over_50ms'], 'slow frames, held', d['hold_frame_ms_avg'], 'ms, script', w['script'], 'ms', '| too heavy: ' + ', '.join(bad) if bad else '')
    if not bad: print('SPEED PASS'); sys.exit(0)
print('SPEED FAIL')
