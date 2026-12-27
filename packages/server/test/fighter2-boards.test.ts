// The boards a V2 fighter is painted on, and what is taken off them again.
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import {
  MOVE_SLOTS,
  castMoves,
  movesOf,
  type FighterTemper,
  type MoveMix,
} from '@sparkade/archetypes';
import { BOARD_SIZE, boardPicture, boardsFor } from '../src/assets/fighter2-boards';
import {
  arenaPicture,
  boardFits,
  cutBoard,
  faceFrom,
  missingFrames,
  packFighter,
} from '../src/assets/fighter2-frames';
import { arenaStandIn, boardStandIn, sheetStandIn } from '../src/assets/fighter2-standins';

const TEMPERS: FighterTemper[] = ['quick', 'calm', 'showy', 'rough'];
const key = (mix: MoveMix) => [mix.body, ...MOVE_SLOTS.map((slot) => mix[slot])].join(' ');
const dealt = new Map<string, MoveMix>();
for (let seed = 1; seed <= 400; seed++)
  for (const mix of castMoves(
    seed * 7919,
    { temper: TEMPERS[seed % 4]! },
    TEMPERS.map((temper, n) => ({ temper, heavy: n < seed % 3 })),
  ))
    dealt.set(key(mix), mix);
const one = castMoves(5, { temper: 'quick' }, [{ temper: 'calm', heavy: false }])[0]!;

describe('the boards of a fighter', () => {
  it('holds every frame of every mix once, a move on one board, eight to a board', () => {
    expect(dealt.size).toBeGreaterThan(500);
    for (const [name, mix] of dealt) {
      const boards = boardsFor(mix);
      const ids = boards.flatMap(({ frames }) => frames.map(({ id }) => id));
      expect(new Set(ids).size, name).toBe(ids.length);
      const frames = Object.fromEntries(ids.map((id) => [id, {}])) as never;
      expect(missingFrames(movesOf(mix), frames), name).toEqual([]);
      expect(boards.length, name).toBeLessThanOrEqual(8);
      expect(new Set(boards.map((board) => board.name)).size).toBe(boards.length);
      for (const board of boards) {
        expect(board.frames.length).toBeLessThanOrEqual(8);
        // A winner beside someone who turns away is drawn from behind.
        if (board.turns) expect(board.frames.filter(({ id }) => id.startsWith('win'))).toEqual([]);
      }
    }
  });

  it('gives every figure room in a cell of its own', () => {
    for (const [name, mix] of dealt)
      for (const { frames } of boardsFor(mix))
        for (const { id, box, cell } of frames) {
          expect(box[0], `${name} ${id}`).toBeGreaterThanOrEqual(cell[0]);
          expect(box[1], `${name} ${id}`).toBeGreaterThanOrEqual(cell[1]);
          expect(box[0] + box[2], `${name} ${id}`).toBeLessThanOrEqual(cell[0] + cell[2]);
          expect(box[1] + box[3], `${name} ${id}`).toBeLessThanOrEqual(cell[1] + cell[3]);
          expect(cell[0] + cell[2]).toBeLessThanOrEqual(BOARD_SIZE.width);
        }
  });
});

describe('taking the figures off a painted board', () => {
  const board = boardsFor(one).find(({ name }) => name === 'moves1')!;
  const painting = async () => {
    const over = await boardPicture(board);
    return { over, painted: await boardStandIn('player', over) };
  };
  const cover = async (picture: Buffer, n: number, fill: string, part = 1) => {
    const [x, y, w, h] = board.frames[n]!.cell;
    return sharp(picture)
      .composite([
        {
          input: {
            create: { width: Math.round(w * part), height: h, channels: 3, background: fill },
          },
          left: x,
          top: y,
        },
      ])
      .png()
      .toBuffer();
  };

  it('finds nothing wrong with one that kept its poses', async () => {
    const { over, painted } = await painting();
    const frames = await cutBoard(painted, board, over);
    expect(frames.map(({ id }) => id)).toEqual(board.frames.map(({ id }) => id));
    for (const { fault, overlap } of frames) {
      expect(fault).toBeNull();
      expect(overlap).toBeGreaterThan(0.95);
    }
  });

  it('names the figure whose pose was changed, and refuses a missing one', async () => {
    const { over, painted } = await painting();
    const half = await cutBoard(await cover(painted, 2, '#00ff00', 0.5), board, over);
    expect(half.map(({ fault }) => !!fault)).toEqual(board.frames.map((_, n) => n === 2));
    expect(half[2]!.fault).toContain(board.frames[2]!.words);
    await expect(cutBoard(await cover(painted, 2, '#00ff00'), board, over)).rejects.toThrow(
      /a figure is missing/,
    );
  });

  it('sees a head ball that was never painted over', async () => {
    const { over, painted } = await painting();
    const [x, y, w] = board.frames[0]!.box;
    const ball = Buffer.from(
      '<svg width="60" height="60"><circle cx="30" cy="30" r="30" fill="#ff00ff"/></svg>',
    );
    const left = await sharp(painted)
      .composite([{ input: ball, left: Math.round(x + w / 2 - 30), top: y + 60 }])
      .png()
      .toBuffer();
    expect((await cutBoard(left, board, over))[0]!.fault).toMatch(/magenta/);
  });

  it('brings a board that was painted too large back to the size of the others', () => {
    const at = (size: number) => Array.from({ length: 6 }, () => ({ size }));
    expect(boardFits([at(1.04), at(1.05), at(1.31), at(1.03)])).toEqual([1, 1, 1.05 / 1.31, 1]);
    expect(boardFits([at(1.02), at(1.04), at(1.05)])).toEqual([1, 1, 1]);
  });

  it('packs a fighter on one sheet, standing on the ground', async () => {
    const boards = await Promise.all(
      boardsFor(one).map(async (each) => {
        const over = await boardPicture(each);
        const frames = await cutBoard(await boardStandIn('player', over), each, over);
        return { board: each, over, frames };
      }),
    );
    const { webp, frames, face } = await packFighter(
      boards,
      await faceFrom(await sheetStandIn('player')),
    );
    const { width, height, hasAlpha } = await sharp(webp).metadata();
    expect(hasAlpha).toBe(true);
    expect([width, height! <= 2048]).toEqual([2048, true]);
    expect(missingFrames(movesOf(one), frames)).toEqual([]);
    const boxes = [
      ...Object.values(frames).map(({ sx, sy, w, h }) => [sx, sy, w, h] as const),
      [face.x, face.y, face.size, face.size] as const,
    ];
    boxes.forEach(([ax, ay, aw, ah], n) => {
      for (const [bx, by, bw, bh] of boxes.slice(n + 1))
        expect(ax < bx + bw && bx < ax + aw && ay < by + bh && by < ay + ah).toBe(false);
    });
    expect(Math.abs(frames['idle0']!.y + frames['idle0']!.h)).toBeLessThan(12);
  });
});

describe('the other pictures', () => {
  it('takes a face from three whole figures of one size, and from nothing else', async () => {
    const sheet = await sheetStandIn('boss');
    const { width, height } = await sharp(await faceFrom(sheet)).metadata();
    expect(width).toBe(height);
    const two = await sharp(sheet)
      .composite([
        {
          input: { create: { width: 512, height: 1024, channels: 3, background: '#00ff00' } },
          left: 1024,
          top: 0,
        },
      ])
      .png()
      .toBuffer();
    await expect(faceFrom(two)).rejects.toThrow(/2 figures, not three/);
  });

  it('finds where the floor of an arena begins', async () => {
    const { webp, floorTop, feet } = await arenaPicture(await arenaStandIn('level1'));
    expect(floorTop).toBeGreaterThan(508);
    expect(floorTop).toBeLessThan(528);
    expect(feet).toBeGreaterThan(floorTop + 20);
    expect(await sharp(webp).metadata()).toMatchObject({ width: 2048, height: 640 });
  });
});
