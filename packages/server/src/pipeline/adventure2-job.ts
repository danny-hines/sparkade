// An adventure2 game as the job makes it: see painted-job.ts. The levels and
// the cast an adventure usually gets from a text model are not asked for: its
// rooms are made, and proven to need its idea, by the room maker
// (packages/archetypes/src/adventure2), and the world description names
// everything in them.
import { adventureStyleExample, toAdventure2Spec } from '@sparkade/archetypes';
import { loadGolden } from '@sparkade/generation';
import {
  ADVENTURE2_ART_ROLE,
  ADVENTURE2_FIGURE_ROLES,
  ADVENTURE2_MUSIC_ROLES,
  ADVENTURE2_ROOM_ROLES,
  adventure2GroundRole,
  withAdventure2List,
  type Adventure2Figure,
  type Adventure2Idea,
  type Adventure2PictureList,
  type Adventure2Spec,
  type AdventureSpec,
  type DesignDoc,
} from '@sparkade/shared';
import type { CutFigure } from '../assets/adventure2-figures';
import {
  adventure2Manifest,
  mockAdventure2Painting,
  paintAdventure2,
  waitingRoomList,
  type Adventure2Paintings,
} from './adventure2-paint';
import { ADVENTURE2_ART_VERSION } from './adventure2-prompts';
import { ADVENTURE2_ARCHETYPE } from './adventure2-settings';
import {
  ADVENTURE2_AREA_KEYS,
  ADVENTURE2_WORLD_VERSION,
  adventure2Rooms,
  adventure2WorldPrompt,
  adventure2WorldSchema,
  settledWorld,
  sidesOf,
  worldFromDesign,
  type Adventure2WorldLook,
} from './adventure2-world';
import { storedAsMade, type PaintedGame } from './painted-job';
import { settleAll } from './parallel';

export const adventure2Game = (
  idea: Adventure2Idea,
): PaintedGame<Adventure2WorldLook, Adventure2Paintings> => ({
  archetype: ADVENTURE2_ARCHETYPE,
  musicFor: 'topDown',
  hasShip: false,
  musicRoles: ADVENTURE2_MUSIC_ROLES,
  artVersion: ADVENTURE2_ART_VERSION,
  worldVersion: ADVENTURE2_WORLD_VERSION,
  worldSchema: adventure2WorldSchema(idea),
  worldPrompt: (design, photo) => adventure2WorldPrompt(design, idea, photo),
  settledWorld: (answer, design) => settledWorld(answer, design, idea),
  worldFromDesign: (design) => worldFromDesign(design, idea),
  paint: paintAdventure2,
  mockPainting: mockAdventure2Painting,
  store: async ({ world, figures, props, grounds, waiting }, store) => {
    const stored = storedAsMade(store);
    const listed = (webp: Buffer, list: Adventure2PictureList) =>
      Buffer.from(withAdventure2List(webp, list));
    const names = Object.keys(figures) as Adventure2Figure[];
    const [cut, objects] = await settleAll([
      settleAll(
        names.map((name) =>
          stored(figures[name]!, [ADVENTURE2_FIGURE_ROLES[name]], (made) =>
            made ? [listed(made.webp, { sheet: made.sheet })] : [],
          ),
        ),
      ),
      stored(props, ['adventure2Props'], (made) => [listed(made.webp, { props: made.props })]),
      settleAll(
        waiting.map((room, side) =>
          stored(room, [ADVENTURE2_ROOM_ROLES[side]!], (webp) =>
            webp ? [listed(webp, waitingRoomList(world))] : [],
          ),
        ),
      ),
      settleAll(
        grounds.flatMap((sides, area) =>
          sides.map((ground, world) =>
            stored(ground, [adventure2GroundRole(area, world as 0 | 1)], ({ webp }) => [webp]),
          ),
        ),
      ),
    ] as const);
    const made = Object.fromEntries(
      names.flatMap((name, n) => (cut[n] ? [[name, cut[n]]] : [])),
    ) as Partial<Record<Adventure2Figure, CutFigure>>;
    const manifest = adventure2Manifest(world, made, objects);
    await store([ADVENTURE2_ART_ROLE], [Buffer.from(JSON.stringify(manifest))]);
  },
});

/** What the design step is told besides: it knows the older adventure, whose
 * rules a story must not promise here. */
export const adventure2DesignNote = (idea: Adventure2Idea): string =>
  `HOW THIS ADVENTURE IS PLAYED: ${
    idea === 'hook'
      ? 'the hero finds a hook on a long line in the very first room. It pulls the hero across deep drops, and pulls crates, wall rings and the shields of foes to the hero. Let the story turn on that: a high, gaping, dangerous place where someone with a hook can go where nobody else can, and what the hero wants at the top or the bottom of it.'
      : 'every room exists twice, in two versions of one place that the hero crosses between; a wall in one is open floor in the other. Let the story turn on that: why the place has two sides, and what the hero wants there.'
  } The first three entries of levelPlan are its three areas, the fourth is the guardian. There are no keys, locks, captives, bombs or block puzzles, so no line of the story, tagline or plan mentions one, or a button. The game itself arranges the rooms: what a line says of an area is what the place is and what happens there, never which obstacles, foes or devices stand in it.`;

const OLD_RULES =
  /\bX resets\b|\b(press|with|hold) [ABXY]\b|\b(blocks?|plates?) (onto|on|to)\b|\bcaptives?\b|\bextract\b/i;
/** The lines of a story that hold in this game, or `or` when none does. */
const holding = (lines: readonly string[], or: string): string[] => {
  const kept = lines.filter((line) => !OLD_RULES.test(line));
  return kept.length ? kept : [or];
};

/** What stands in an adventure's place for the levels and the cast it is
 * checked by; adventure2 plays none of it. */
export function adventure2Parts(
  design: DesignDoc,
): Pick<AdventureSpec, 'levels' | 'sprites' | 'boss'> {
  const golden = loadGolden('adventure') as AdventureSpec;
  const { levels, sprites, boss } = adventureStyleExample(
    // Its second tool is the design's own, as an adventure's checks want it.
    { ...golden, combatKit: design.combatKit ?? golden.combatKit },
    design.adventureStyle ?? 'dungeonExpedition',
  );
  return { levels, sprites, boss };
}

/** The finished adventure as the game it is stored as. */
export function adventure2SpecOf(spec: AdventureSpec, world: Adventure2WorldLook): Adventure2Spec {
  const { idea, names, tool, shard, weapon, law, temper, areas, guardian } = world;
  const sides = sidesOf(idea);
  const rooms = adventure2Rooms(world);
  const story = {
    ...spec.story,
    intro: holding(
      spec.story.intro,
      idea === 'hook'
        ? `Deep drops cut ${names.here} to pieces. Whoever has the ${tool.name} can cross them.`
        : `Every place here is two places: ${names.here}, and ${names.there}. What is shut in one stands open in the other.`,
    ),
    bossIntro: holding(
      [spec.story.bossIntro],
      `${guardian.name} waits${idea === 'hook' ? '' : ', in both worlds at once'}.`,
    )[0]!,
  };
  return toAdventure2Spec(
    { ...spec, story, boss: { ...spec.boss, name: guardian.name } },
    {
      version: 1,
      idea,
      names: sides.map((side) => names[side]),
      tool: tool.name,
      shard: shard.name,
      weapon: weapon.kind,
      law,
      temper,
      areas: ADVENTURE2_AREA_KEYS.map((key, n) => ({
        name: areas[key].name,
        // The story's own card for this level; its middle is told nowhere else.
        line: holding(spec.story.levelIntros.slice(n, n + 1), areas[key].line)[0]!,
        weather: sides.map((side) => areas[key][side].weather),
        rooms: rooms[n]!,
      })),
    },
  );
}
