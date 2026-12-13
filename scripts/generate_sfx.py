"""用实录单音制作桌面交互音效。仅离线构建需要 NumPy、SciPy 和 soundfile。

python scripts/generate_sfx.py --preview    # 在 build/audio 下另出试听带与 Audacity 标签
python scripts/generate_sfx.py --preview-only  # 不改运行包
"""
import argparse
import hashlib
import json
from math import gcd
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy import signal

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / 'assets-src/audio/vsco'
PACK = ROOT / 'assets/audio'
SR = 44100

# 名称、时长、峰值上限、最响 80ms 的均方根目标（dBFS），然后是各声部。
# 每个声部依次为采样、起点 ms、移调半音、相对音量 dB、低通 Hz、淡入 ms、衰减时间 ms。
# 录音中的八度命名不统一，按实际音高选音。动作的轻重由触弦和收音决定。
CUES = {
    'save': ('手动保存', 570, -12, -20, [
        ('harp_d', 0, 0, 0, 3300, 7, 290),
        ('harp_a', 93, 0, -8, 2700, 10, 190)]),
    'confirm': ('新建', 475, -13, -21, [
        ('harp_g', 0, 2, -3, 2900, 10, 195),
        ('harp_d', 74, 0, 0, 3500, 6, 210)]),
    'bell': ('保存模板', 510, -15, -23, [
        ('marimba', 0, -3, -4, 2500, 4, 180),
        ('harp_d', 20, 0, 0, 2900, 8, 260)]),
    'error': ('保存失败', 410, -14, -22, [
        ('cello', 0, 0, 0, 2100, 6, 250),
        ('harp_e', 86, 0, -6, 1600, 12, 160)]),
    'page': ('切换文档', 205, -19, -28, [
        ('harp_g', 0, 0, 0, 1900, 8, 90),
        ('marimba', 2, -10, -12, 1800, 3, 65)]),
    'toggle': ('开启音效', 260, -17, -25, [
        ('marimba', 0, -5, 0, 2600, 4, 130)]),
    # 继续向现有资产包接口提供这两种音色，不绑定全局点击和开窗。
    'click': ('轻点', 100, -21, -31, [('marimba', 0, -10, 0, 1600, 3, 38)]),
    'open': ('展开', 310, -17, -25, [('harp_e', 0, 0, 0, 2700, 6, 145)]),
}


def samples():
    index = json.loads((SOURCE / 'sources.json').read_text(encoding='utf-8'))
    for name, row in index['samples'].items():
        path = SOURCE / (name + '.flac')
        if hashlib.sha256(path.read_bytes()).hexdigest() != row['excerptSha256']:
            raise ValueError(f'采样来源校验未通过 {name}')
        stereo, rate = sf.read(path, always_2d=True)
        if rate != SR or len(stereo) != row['frames']:
            raise ValueError(f'采样规格不符 {name}')
        mono = stereo.mean(axis=1)
        # 去掉录音前静音，保留触弦前 4ms，防止按键后有明显迟滞。
        onset = np.flatnonzero(np.abs(mono) > np.max(np.abs(mono)) * .03)[0]
        yield name, mono[max(0, onset - SR * 4 // 1000):]


def render(recipe, pool):
    label, duration, peak, rms, notes = recipe
    y = np.zeros(round(SR * duration / 1000))
    for name, start, pitch, db, cutoff, attack, decay in notes:
        offset = round(SR * start / 1000)
        x = pool[name]
        if pitch:
            down = round(1000 * 2 ** (pitch / 12))
            factor = gcd(down, 1000)
            x = signal.resample_poly(x, 1000 // factor, down // factor)
        # 滤去低频振动与过亮的敲击声，保留真实演奏中音色的变化。
        sos = signal.butter(2, [85, cutoff], fs=SR, btype='bandpass', output='sos')
        x = signal.sosfilt(sos, x[:len(y)-offset])
        ms = np.arange(len(x)) * (1000 / SR)
        shape = np.sin(np.minimum(ms / attack, 1) * np.pi / 2) ** 2 * np.exp(-ms / decay)
        x *= shape
        y[offset:offset+len(x)] += x * 10 ** (db/20) / np.max(np.abs(x))
    tail = round(SR * min(duration * .48, 180) / 1000)
    y[-tail:] *= np.cos(np.linspace(0, np.pi/2, tail)) ** 2
    power = np.cumsum(np.r_[0., y*y])
    width = round(.08 * SR)
    loudest = np.sqrt((power[width:] - power[:-width]).max() / width)
    return y * min(10 ** (peak/20) / np.max(np.abs(y)), 10 ** (rms/20) / loudest)


def build(preview=False, preview_only=False):
    pool = dict(samples())
    output = ROOT / 'build/audio'
    folder = output / 'ogg' if preview_only else PACK
    folder.mkdir(exist_ok=True, parents=True)
    clips, labels, records = [], [], {}
    pos = 0
    for key, cue in CUES.items():
        path = folder / (key + '.ogg')
        sf.write(path, render(cue, pool), SR, subtype='VORBIS')
        clip, rate = sf.read(path)
        if rate != SR or not .01 < np.max(np.abs(clip)) < .4:
            raise ValueError(f'音效无法正常解码或电平异常 {key}')
        records[key] = dict(ms=cue[1], samples=[note[0] for note in cue[4]],
                            sha256=hashlib.sha256(path.read_bytes()).hexdigest())
        if key not in ('click', 'open'):
            labels.append(f'{pos/SR:.5f}\t{(pos+len(clip))/SR:.5f}\t{cue[0]}')
            clips.extend((clip, np.zeros(round(SR*.46))))
            pos += len(clip) + len(clips[-1])
    if not preview_only:
        (ROOT / 'assets-src/audio/exports.json').write_text(
            json.dumps(records, indent=2) + '\n', encoding='utf-8', newline='\n')
    if preview or preview_only:
        output.mkdir(exist_ok=True, parents=True)
        sf.write(output / 'MIDEN.wav', np.concatenate(clips), SR, subtype='PCM_24')
        (output / 'MIDEN.txt').write_text('\n'.join(labels) + '\n', encoding='utf-8')
    print(f'已导出 {len(records)} 个音效')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--preview', action='store_true')
    parser.add_argument('--preview-only', action='store_true')
    build(**vars(parser.parse_args()))
