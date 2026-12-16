"""Generates the game's sound effects (original, royalty-free) into public/sfx.
Run: python3 tools/make_sfx.py   (needs numpy; ffmpeg optional for mp3)"""
import numpy as np, wave, os, subprocess, shutil
SR = 44100
OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'sfx')
rng = np.random.default_rng(7)
t = lambda d: np.arange(int(SR * d)) / SR
def env(n, a=0.005, r=None):
    e = np.ones(n); na = max(1, int(SR * a)); e[:na] = np.linspace(0, 1, na)
    r = r or n / SR; nr = min(n, int(SR * r)); e[-nr:] *= np.linspace(1, 0, nr) ** 2
    return e
def sine(f, d, a=0.005): 
    x = t(d); f = f * np.ones_like(x) if np.isscalar(f) else f
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * env(len(x), a)
def sweep(f0, f1, d): return np.linspace(f0, f1, int(SR * d))
def noise(d): return rng.uniform(-1, 1, int(SR * d))
def lowpass(x, k):  # moving-average style smoothing
    c = np.cumsum(np.insert(x, 0, 0)); return (c[k:] - c[:-k]) / k if k > 1 else x
def bandish(x, lo, hi): return lowpass(x, lo) - lowpass(x, hi)[: len(lowpass(x, lo))] if False else lowpass(x, lo)[:len(x)-hi] - lowpass(x, hi)[:len(x)-hi]
def decay_tone(f, d, harm=(1, .4, .2)):
    x = t(d); y = sum(h * np.sin(2 * np.pi * f * (i + 1) * x) for i, h in enumerate(harm))
    return y * np.exp(-x * 5 / d) * env(len(x), 0.003)
def mix(*parts, at=None):
    at = at or [0] * len(parts); n = max(int(SR * a) + len(p) for p, a in zip(parts, at))
    o = np.zeros(n)
    for p, a in zip(parts, at): s = int(SR * a); o[s:s + len(p)] += p
    return o
def save(name, x, gain=0.8):
    x = x / (np.max(np.abs(x)) or 1) * gain
    path = os.path.join(OUT, name + '.wav')
    with wave.open(path, 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes((x * 32767).astype('<i2').tobytes())
    if shutil.which('ffmpeg'):
        subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', path, '-b:a', '64k', path[:-4] + '.mp3'])
        os.remove(path)

os.makedirs(OUT, exist_ok=True)
# UI click
save('click', decay_tone(1800, .05, (1, .3)) )
# card played: papery thwip + soft thud
n = noise(.12); n = n - lowpass(n, 40)[:len(n)] if False else n
w = lowpass(noise(.14), 6)[:int(SR*.13)] * np.linspace(1, 0, int(SR*.13)) ** 1.5
save('card_play', mix(w * .9, sine(sweep(160, 70, .09), .09) * .8, at=[0, 0.02]))
# draw: swishy noise slide
d = noise(.22); sw = lowpass(d, 4)[:len(d)-10] * np.sin(np.linspace(0, np.pi, len(d)-10)) ** 1.2
save('card_draw', mix(sw, decay_tone(420, .05, (1,)) * .3, at=[0, .12]))
# your turn: two-note ding
save('turn', mix(decay_tone(880, .35), decay_tone(1320, .5), at=[0, .11]))
# skip: quick descending bleeps
save('skip', mix(sine(sweep(900, 400, .12), .12), sine(sweep(700, 250, .16), .16), at=[0, .12]))
# reverse: up then down swoosh
save('reverse', mix(sine(sweep(300, 1100, .18), .18) * .6, sine(sweep(1100, 300, .18), .18) * .6, at=[0, .17]))
# wild: sparkle arpeggio
save('wild', mix(*[decay_tone(f, .3, (1, .5, .25)) for f in (523, 659, 784, 1047, 1319)], at=[0, .06, .12, .18, .24]))
# penalty (+2/+4/+6/+10): buzzy low saw
x = t(.5); f = np.linspace(180, 70, len(x)); saw = 2 * ((np.cumsum(f) / SR) % 1) - 1
save('penalty', (saw * .7 + sine(f * .5, .5) * .5) * env(len(x), .01, .35))
# swap hands: two whooshes
sh = lowpass(noise(.25), 5); sh = sh[:int(SR*.2)] * np.sin(np.linspace(0, np.pi, int(SR*.2)))
save('swap', mix(sh, sine(sweep(400, 900, .2), .2) * .3, sh, sine(sweep(900, 400, .2), .2) * .3, at=[0, 0, .22, .22]))
# roulette: ticks speeding up
ticks = [decay_tone(1500 - i * 30, .04, (1, .4)) for i in range(9)]
save('roulette', mix(*ticks, at=[0, .12, .23, .33, .42, .5, .57, .63, .68]))
# eliminated: sad descending
save('out', mix(decay_tone(392, .35), decay_tone(330, .35), decay_tone(262, .6), at=[0, .22, .44]))
# win fanfare
save('win', mix(*[decay_tone(f, .45, (1, .5, .3, .15)) for f in (523, 659, 784, 1047)], decay_tone(1047, .9, (1, .5, .3)), at=[0, .14, .28, .42, .6]))
# lose
save('lose', mix(*[decay_tone(f, .5) for f in (440, 392, 349, 294)], at=[0, .25, .5, .75]))
# join / pop
save('join', mix(decay_tone(600, .08, (1,)), decay_tone(900, .12, (1,)), at=[0, .07]))
# UNO call: two bright rising chirps
save('uno', mix(sine(sweep(500, 1000, .1), .1), sine(sweep(700, 1500, .16), .16), decay_tone(1500, .2, (1, .4)) * .5, at=[0, .11, .27]))
# catch: short alarm beeps
sq = lambda f, d: np.sign(sine(f, d)) * .5 * env(int(SR * d), .003, .05)
save('catch', mix(sq(900, .09), sq(600, .09), sq(900, .09), sq(600, .12), at=[0, .1, .2, .3]))
print(sorted(os.listdir(OUT)))
