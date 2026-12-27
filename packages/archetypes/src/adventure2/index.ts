// adventure2: an adventure built around one idea, with painted areas and
// figures. The idea is either two worlds in one place that the hero crosses
// between, or a hook that pulls the hero to what stands fast and the rest to
// the hero. Never offered (see
// DEV_ARCHETYPE_IDS); generated only with the adventure2 generation setting on,
// as an adventure, and stored as adventure2. A stored one plays its own art
// (packages/web/src/stored-adventure2.ts); whatever of it is missing is drawn
// plainly, and the game is the same.
import type {
  Adventure2Spec,
  AdventureSpec,
  LintError,
  RuntimeGameSpec,
  Adventure2Quest,
} from '@sparkade/shared';
import { worldsOf } from '@sparkade/shared';
import { adventure } from '../adventure/index';
import type { Archetype } from '../types';
import { checkRoom, dungeonSeconds, hasToolIn } from './dungeon';
import { Adventure2Game } from './game';
import type { Adventure2Art } from './look';

export type { Adventure2Art } from './look';
export { checkRoom, dungeonSeconds, hasToolIn, makeDungeon } from './dungeon';

/** An adventure's spec as an adventure2's: its fields, plus its quest. The
 * paintings have their own light, so no tint is laid over them. */
export function toAdventure2Spec(spec: AdventureSpec, quest: Adventure2Quest): Adventure2Spec {
  return { ...spec, archetype: 'adventure2', lighting: 'none', quest };
}
export function asAdventureSpec(spec: RuntimeGameSpec): AdventureSpec {
  const { quest: _quest, ...shared } = spec as Adventure2Spec;
  return { ...shared, archetype: 'adventure' };
}

/** Every room must need the game's idea, and must be possible. */
function lintRooms({ areas, law, idea, names }: Adventure2Quest): LintError[] {
  const worlds = worldsOf(idea);
  const no = (path: string, message: string) => [{ code: 'ADVENTURE2_ROOM', path, message }];
  if (names.length !== worlds) return no('/quest/names', `${worlds} names are wanted`);
  return areas.flatMap((area, a) =>
    area.rooms.flatMap((room, r) => {
      const path = `/quest/areas/${a}/rooms/${r}`;
      if (room.worlds.length !== worlds) return no(path, `${worlds} worlds are wanted`);
      const { ok, why } = checkRoom(room, hasToolIn(idea, a, r), law);
      return ok ? [] : no(path, why ?? 'the room does not work');
    }),
  );
}

export function adventure2Archetype(art?: Adventure2Art & { startAt?: number }): Archetype {
  const estimate = (spec: RuntimeGameSpec) =>
    dungeonSeconds((spec as Adventure2Spec).quest.areas.map((area) => area.rooms));
  return {
    ...adventure,
    id: 'adventure2',
    painted: true,
    create: (engine, spec) =>
      new Adventure2Game(engine, spec as Adventure2Spec, art, estimate(spec), art?.startAt),
    lint: (spec) => [
      ...adventure.lint(asAdventureSpec(spec)),
      ...lintRooms((spec as Adventure2Spec).quest),
    ],
    estimateDurationS: estimate,
    controlHelpFor: (spec) => {
      const { combatKit, quest } = spec as Adventure2Spec;
      return [
        { button: 'UP', label: 'Move' },
        { button: 'DOWN', label: 'Move' },
        { button: 'LEFT', label: 'Move' },
        { button: 'RIGHT', label: 'Move' },
        { button: 'B', label: combatKit.primary.name },
        {
          button: 'A',
          label:
            quest.idea === 'hook'
              ? `Throw ${quest.tool} (once you have it)`
              : `Cross to ${quest.names[1]} (once you can)`,
        },
        { button: 'X', label: 'Set the room right' },
        { button: 'SELECT', label: 'Map' },
      ];
    },
  };
}

export const adventure2: Archetype = /* @__PURE__ */ adventure2Archetype();
