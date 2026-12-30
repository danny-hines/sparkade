// The cover of both V2 shooters: painted from the ship and the flagship the
// game really flies, and from the player's photo, with the pilot outside a
// closed ship. No painter is called.
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import type { DesignDoc } from '@sparkade/shared';
import { NECK_UP } from '../src/assets/character-pipelines/prompts';
import { CARD_VIEWS } from '../src/pipeline/hshooter2-prompts';
import {
  hshooter2WorldPrompt,
  worldFromDesign as worldFromTheSide,
} from '../src/pipeline/hshooter2-world';
import type { PaintAsk, PaintKit } from '../src/pipeline/painting';
import { mockShooter2Painting, paintCover, type Flown } from '../src/pipeline/shooter2-paint';
import { cardPrompt, coverPrompt, type SceneWorld } from '../src/pipeline/shooter2-prompts';
import { shooter2WorldPrompt, worldFromDesign } from '../src/pipeline/shooter2-world';

const design = {
  title: 'Mist Run',
  tagline: 'A sky of paper islands',
  heroConcept: 'a courier in a teal flight coat',
  vehicleConcept: 'a small red delivery plane',
  levelPlan: [
    { name: 'Paper Bay', summary: 'folded cliffs' },
    { name: 'Ink Falls', summary: 'black water' },
    { name: 'Kite Field', summary: 'strings and wind' },
    { name: 'The Press', summary: 'a giant machine' },
  ],
  musicBrief: { bpm: 120, key: 'A minor', themeMood: 'bright flutes', bossMood: 'storm drums' },
} as unknown as DesignDoc;
const worlds = [
  { name: 'from above', world: worldFromDesign(design), seen: undefined },
  { name: 'from the side', world: worldFromTheSide(design), seen: CARD_VIEWS },
];
const ROLES = ['intro', 'boss', 'victory', 'defeat'] as const;

describe('the cover of a V2 shooter', () => {
  it.each(worlds)('shows the pilot outside the closed ship ($name)', ({ world, seen }) => {
    for (const photo of [false, true]) {
      const prompt = coverPrompt(world, photo, seen);
      expect(prompt).toContain('stands OUTSIDE the ship');
      expect(prompt).toMatch(/cockpit is shut.*nobody is seen in it/);
      expect(prompt).toContain('Not pixel art');
      expect(prompt).toContain('teal flight coat');
      expect(prompt).not.toMatch(/undefined|\[object|\$\{|\{pilot\}/);
      expect(prompt.includes('@Image3')).toBe(photo);
      expect(prompt.includes(NECK_UP)).toBe(photo);
    }
  });

  it.each(worlds)('keeps the ship closed in every scene too ($name)', ({ world, seen }) => {
    for (const role of ROLES) {
      const prompt = cardPrompt(world, role, role === 'boss' ? null : 'cover', seen);
      expect(prompt).toMatch(/cockpit is shut/);
      expect(prompt).not.toMatch(/open canopy|undefined|\$\{|\{pilot\}/);
      expect(prompt).toContain(seen ? seen.view : 'their straight-from-above view');
    }
  });

  it('asks for no head of a pilot who is painted after a photo', () => {
    for (const ask of [shooter2WorldPrompt, hshooter2WorldPrompt]) {
      expect(ask(design, true).system).toMatch(/PILOT: .*name no hair, no face/);
      expect(ask(design).system).toMatch(/PILOT: who they are, with their hair/);
      for (const photo of [false, true])
        expect(ask(design, photo).system).toMatch(/nobody is ever seen in it/);
    }
  });

  it('is painted from the ship, the flagship and the photo, in that order', async () => {
    const plain = (background: string) =>
      sharp({ create: { width: 64, height: 64, channels: 3, background } })
        .png()
        .toBuffer();
    const [ship, flagship, photo] = await Promise.all(['#c22', '#22c', '#a86'].map(plain));
    const asked: PaintAsk[] = [];
    const kit = (face?: Buffer): PaintKit<SceneWorld> => ({
      world: worldFromDesign(design),
      version: 'test',
      model: 'mock',
      paint: async (ask) => {
        asked.push(ask);
        return (await mockShooter2Painting(ask.role))!;
      },
      cache: { getOrCompute: (_key, make) => make() },
      ...(face ? { photo: face } : {}),
      rethrow: () => {},
      note: () => {},
    });
    const flown: Flown = {
      ship: Promise.resolve({ painting: ship!, picture: ship! }),
      flagship: Promise.resolve(flagship!),
      from: 'above',
    };
    const cover = await paintCover(kit(photo), 'shooter2-', flown);
    await expect(sharp(cover!.keyArt).metadata()).resolves.toMatchObject({
      width: 480,
      height: 270,
    });
    await paintCover(kit(), 'shooter2-', flown);
    const [withPhoto, without] = asked;
    expect(withPhoto).toMatchObject({ role: 'shooter2-cover', width: 1792, height: 1024 });
    expect(withPhoto!.image).toBe(ship);
    expect(withPhoto!.references).toHaveLength(2);
    expect(withPhoto!.references![0]).toBe(flagship);
    expect(withPhoto!.prompt).toContain('@Image3');
    expect(without!.references).toEqual([flagship]);
    expect(without!.prompt).not.toContain('@Image3');
  });
});
