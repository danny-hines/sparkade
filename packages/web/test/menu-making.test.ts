import { describe, expect, it, vi } from 'vitest';
import type { ArchetypeId, LogicalButton } from '@sparkade/shared';
import { Making, START_ROW, newDraft, type Draft, type MakingDeps } from '../src/menu/making';

const photo = { blob: new Blob(['photo']), face: null };

/** A machine with a clock of its own, and a microphone, camera and server
 * that do what the test says. */
function machine(more: Partial<MakingDeps> = {}, draft?: Draft, at?: 'listen' | 'photo' | 'ready') {
  let time = 100;
  const sound = new Blob(['voice']);
  const mocks = {
    now: () => time,
    ears: {
      open: vi.fn(async () => {}),
      close: vi.fn(async (): Promise<Blob | null> => sound),
      drop: vi.fn(),
    },
    eye: {
      exists: true as boolean,
      open: vi.fn(async () => {}),
      snap: vi.fn(async () => photo),
      close: vi.fn(),
    },
    transcribe: vi.fn(async () => 'A snail who delivers the post.'),
    create: vi.fn(async (_draft: Draft, _type: ArchetypeId) => ({ jobId: 'j-1', gameId: 'g-1' })),
    roomOf: vi.fn(async () => 'workshop' as const),
    prepare: vi.fn(),
    surprise: vi.fn((): ArchetypeId => 'fighter'),
    online: vi.fn(() => true),
    sound: vi.fn(),
    changed: vi.fn(),
    leave: vi.fn(),
    openWifi: vi.fn(),
    arrive: vi.fn(),
  } satisfies MakingDeps;
  const deps = { ...mocks, ...more } as typeof mocks;
  const making = new Making(deps, draft, { at });
  const settle = async () => {
    for (let i = 0; i < 8; i++) await Promise.resolve();
  };
  /** Seconds go by, a frame at a time. */
  const wait = async (seconds: number) => {
    await settle();
    for (let left = seconds; left > 1e-9; left -= 0.05) {
      time += Math.min(0.05, left);
      making.tick();
      await settle();
    }
  };
  const press = async (...buttons: LogicalButton[]) => {
    for (const button of buttons) {
      making.press(button);
      await settle();
    }
  };
  return { making, deps, wait, press, photo, state: making.state };
}

describe('making a game', () => {
  it('takes five presses with words and a photo, counting the one that opened it', async () => {
    const { deps, wait, press, state, photo } = machine();
    await wait(1);
    await press('A'); // done talking
    await wait(6);
    expect(state.step).toBe('photo');
    await press('A'); // open the camera
    await wait(1);
    await press('A'); // 3, 2, 1
    await wait(2.5);
    expect(state.step).toBe('ready');
    expect(state.row).toBe(START_ROW);
    await press('A'); // start
    await wait(5);
    expect(deps.create).toHaveBeenCalledTimes(1);
    const [draft, type] = deps.create.mock.calls[0]!;
    expect(draft).toMatchObject({ idea: 'A snail who delivers the post.', photo, type: null });
    expect(type).toBe('fighter');
    expect(deps.arrive).toHaveBeenCalledExactlyOnceWith(
      { jobId: 'j-1', gameId: 'g-1' },
      'workshop',
    );
    expect(deps.eye.close).toHaveBeenCalled();
  });

  it('shows what it heard before it moves on, and X says it again', async () => {
    const { deps, wait, press, state } = machine();
    await wait(1);
    await press('A');
    await wait(1.5);
    expect(state).toMatchObject({ step: 'hear', heard: 'A snail who delivers the post.' });
    await press('X');
    expect(state.step).toBe('listen');
    expect(deps.ears.open).toHaveBeenCalledTimes(2);
    expect(state.draft.idea).toBe('');
  });

  it('takes a kind of game out of the words, and gets its waiting room ready', async () => {
    const { deps, wait, press, state } = machine({
      transcribe: async () => 'A racing game with snails.',
    });
    await wait(1);
    await press('A');
    await wait(6);
    await press('X'); // no photo
    expect(state.draft.type).toBe('racing');
    expect(deps.prepare).toHaveBeenLastCalledWith('racing');
    expect(deps.surprise).not.toHaveBeenCalled();
  });

  it('stops by itself when the recording is as long as it may be', async () => {
    const { deps, wait, state } = machine();
    await wait(44);
    expect(state.step).toBe('listen');
    await wait(1.2);
    expect(state.step).toBe('hear');
    expect(deps.ears.close).toHaveBeenCalledTimes(1);
  });

  it('never opens the camera until the player presses for it', async () => {
    const { deps, wait, press, state } = machine();
    await wait(1);
    await press('X'); // surprise me
    await wait(3);
    expect(state.step).toBe('photo');
    expect(deps.eye.open).not.toHaveBeenCalled();
    await press('X'); // no photo
    expect(deps.eye.open).not.toHaveBeenCalled();
    expect(state.step).toBe('ready');
  });

  it('does not ask about a photo without a camera', async () => {
    const { deps, wait, press, state } = machine();
    deps.eye.exists = false;
    await wait(1);
    await press('X');
    expect(state.step).toBe('ready');
    await press('UP'); // the photo row
    await press('A');
    expect(state.step).toBe('ready');
    await press('DOWN', 'B');
    expect(state.step).toBe('listen');
  });

  it('goes back a step at a time and out, and lets the microphone go', async () => {
    const { deps, wait, press, state } = machine();
    await wait(1);
    await press('X', 'X');
    expect(state.step).toBe('ready');
    await press('B');
    expect(state.step).toBe('photo');
    await press('B');
    expect(state.step).toBe('listen');
    deps.ears.drop.mockClear();
    await press('B');
    expect(deps.leave).toHaveBeenCalledTimes(1);
    expect(deps.ears.drop).toHaveBeenCalled();
  });

  it('comes back to the ticket from a row of it', async () => {
    const { wait, press, state } = machine({ transcribe: async () => 'Bartholomew' });
    await wait(1);
    await press('X', 'X');
    await press('UP', 'UP', 'UP', 'UP', 'UP');
    expect(state.row).toBe(0);
    await press('A');
    expect(state).toMatchObject({ step: 'listen', field: 'name' });
    await wait(1);
    await press('A');
    await wait(6);
    expect(state).toMatchObject({ step: 'ready', row: START_ROW });
    expect(state.draft.heroName).toBe('Bartholomew');
    await press('UP', 'A'); // a new photo
    expect(state.step).toBe('camera');
    await press('B');
    expect(state.step).toBe('ready');
  });

  it('steps through the kinds of game and back to a surprise', async () => {
    const { deps, press, state } = machine({}, undefined, 'ready');
    await press('UP', 'UP', 'UP');
    await press('RIGHT');
    expect(state.draft.type).toBe('platformer');
    expect(deps.prepare).toHaveBeenLastCalledWith('platformer');
    await press('LEFT', 'LEFT');
    expect(state.draft.type).toBe('racing');
    await press('X');
    expect(state.draft.type).toBeNull();
  });

  it.each([
    [
      'mic',
      {
        ears: {
          open: async () => Promise.reject(new Error('no')),
          close: async () => null,
          drop() {},
        },
      },
    ],
    ['quiet', { ears: { open: async () => {}, close: async () => null, drop() {} } }],
    ['quiet', { transcribe: async () => '  ' }],
    ['lost', { transcribe: async () => Promise.reject(new Error('HTTP 500')) }],
  ] as [string, Partial<MakingDeps>][])(
    'says so when it cannot hear: %s',
    async (trouble, more) => {
      const { deps, wait, press, state } = machine(more);
      await wait(1);
      if (trouble !== 'mic') await press('A');
      await wait(1);
      expect(state).toMatchObject({ step: 'oops', trouble });
      // The other button goes on without the words.
      await press(trouble === 'mic' ? 'A' : 'X');
      expect(state.step).toBe('photo');
      expect(deps.leave).not.toHaveBeenCalled();
    },
  );

  it('goes on without a photo when the camera fails', async () => {
    const { deps, wait, press, state } = machine();
    deps.eye.open.mockRejectedValueOnce(new Error('NotFoundError'));
    await wait(1);
    await press('X', 'A');
    expect(state).toMatchObject({ step: 'oops', trouble: 'camera' });
    await press('X'); // try again
    expect(state.step).toBe('camera');
    deps.eye.snap.mockResolvedValueOnce(null as never);
    await wait(1);
    await press('A');
    await wait(3);
    expect(state).toMatchObject({ step: 'oops', trouble: 'camera' });
    await press('A');
    expect(state).toMatchObject({ step: 'ready' });
    expect(state.draft.photo).toBeNull();
  });

  it('keeps everything when the game does not start, and asks for the same one again', async () => {
    const { deps, wait, press, state } = machine();
    deps.create.mockRejectedValueOnce(new Error('Mock outage'));
    await wait(1);
    await press('A');
    await wait(6);
    await press('X', 'A');
    await wait(1);
    expect(state).toMatchObject({ step: 'ready', error: 'Mock outage', row: START_ROW });
    deps.surprise.mockReturnValue('racing');
    await press('A');
    expect(state.error).toBe('');
    await wait(5);
    const [first, second] = deps.create.mock.calls;
    expect(second![0].key).toBe(first![0].key);
    expect(second![0].idea).toBe('A snail who delivers the post.');
    expect([first![1], second![1]]).toEqual(['fighter', 'fighter']);
    expect(deps.arrive).toHaveBeenCalledTimes(1);
  });

  it('does not start without the internet, and X goes to the WiFi settings', async () => {
    const { deps, press, state } = machine({ online: () => false }, undefined, 'ready');
    await press('A', 'START');
    expect(state.step).toBe('ready');
    expect(deps.create).not.toHaveBeenCalled();
    await press('X');
    expect(deps.openWifi).toHaveBeenCalledTimes(1);
  });

  it('works for as long as the server takes, and ignores buttons meanwhile', async () => {
    let answer = (_made: { jobId: string; gameId: string }) => {};
    const { deps, wait, press, state } = machine(
      { create: () => new Promise((resolve) => (answer = resolve)) },
      newDraft({ type: 'platformer' }),
      'ready',
    );
    await press('A');
    await wait(9);
    await press('A', 'B', 'X', 'START');
    expect(state).toMatchObject({ step: 'start', doneAt: null });
    answer({ jobId: 'j-2', gameId: 'g-2' });
    await wait(2.2);
    expect(deps.arrive).toHaveBeenCalledTimes(1);
  });

  it('answers nothing any more once it is put away', async () => {
    let heard = (_words: string) => {};
    const { making, deps, wait, press, state } = machine({
      transcribe: () => new Promise((resolve) => (heard = resolve)),
    });
    await wait(1);
    await press('A');
    making.dispose();
    deps.changed.mockClear();
    heard('Too late');
    await wait(3);
    expect(state.heard).toBeNull();
    expect(deps.changed).not.toHaveBeenCalled();
  });

  it('starts at the photo with the words of another game', async () => {
    const { deps, press, state } = machine(
      {},
      newDraft({ idea: 'Snail mail', type: 'racing' }),
      'photo',
    );
    expect(state.step).toBe('photo');
    expect(deps.ears.open).not.toHaveBeenCalled();
    await press('X');
    expect(state).toMatchObject({ step: 'ready', draft: { idea: 'Snail mail', type: 'racing' } });
  });

  it('keeps the words it has when the player goes back and says nothing new', async () => {
    const { wait, press, state } = machine();
    await wait(1);
    await press('A');
    await wait(6);
    await press('B'); // from the photo, back to the idea
    expect(state.step).toBe('listen');
    await wait(1);
    await press('X');
    expect(state.step).toBe('photo');
    expect(state.draft.idea).toBe('A snail who delivers the post.');
    await press('X', 'UP', 'UP', 'X'); // on the ticket it can still be dropped
    expect(state.draft.idea).toBe('');
  });

  it('keeps the photo when the player goes back and takes no other', async () => {
    const { wait, press, state } = machine({}, newDraft({ idea: 'A snail', photo }), 'ready');
    await press('B', 'X');
    expect(state.step).toBe('ready');
    expect(state.draft.photo).toBe(photo);
    await press('B', 'A');
    await wait(1);
    await press('X'); // out of the camera, too
    expect(state.draft.photo).toBe(photo);
    await press('UP', 'X');
    expect(state.draft.photo).toBeNull();
  });

  it('takes words typed on a keyboard instead', async () => {
    const { making, state, wait } = machine();
    await wait(1);
    making.typed('   ');
    expect(state.step).toBe('listen');
    making.typed(' A dungeon crawler about soup ');
    expect(state.step).toBe('photo');
    expect(state.draft).toMatchObject({ idea: 'A dungeon crawler about soup', type: 'adventure' });
  });
});
