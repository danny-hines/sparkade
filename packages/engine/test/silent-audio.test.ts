// A game that plays itself with no one listening (`silent`): whatever it asks
// for, no sound device is opened. The attract mode builds and drops one of
// these every half minute, all night.
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AudioSys, ChiptunePlayer, SfxSynth } from '@sparkade/engine';
import type { MusicBlock } from '@sparkade/shared';

const golden = new URL('../../generation/golden/golden-platformer.json', import.meta.url);
const { music: songs } = JSON.parse(readFileSync(golden, 'utf8')) as { music: MusicBlock };

const opened = vi.fn();
beforeEach(() => {
  opened.mockClear();
  vi.stubGlobal(
    'AudioContext',
    class {
      constructor() {
        opened();
        throw new Error('a sound device was opened');
      }
    },
  );
});
afterEach(() => vi.unstubAllGlobals());

it('opens no sound device, from its first song to its end', () => {
  const audio = new AudioSys(true);
  const music = new ChiptunePlayer(audio, songs);
  const sfx = new SfxSynth(audio, {});
  audio.setVolumes({ musicVol: 1, sfxVol: 1, uiVol: 1 });
  sfx.bake();
  sfx.play('jump');
  music.playSong('theme');
  const done = vi.fn();
  music.playJingle('victory', done);
  expect(done).toHaveBeenCalledOnce();
  expect(music.isJinglePlaying()).toBe(false);
  music.setRecordedTrack('level', {} as AudioBuffer);
  music.stopSong();
  audio.resume();
  music.dispose();
  audio.dispose();
  expect(opened).not.toHaveBeenCalled();
});
