// An adventure2 game as the job makes it: see painted-job.ts. The levels and
// the cast an adventure usually gets from a text model are not asked for: its
// rooms are made, and proven to need its idea, by the room maker
// (packages/archetypes/src/adventure2), and the world description names
// everything in them.
import { adventureStyleExample, toAdventure2Spec } from '@sparkade/archetypes';
import { loadGolden } from '@sparkade/generation';
import {
  ADVENTURE2_AREAS,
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
  type Adventure2World,
  type AdventureSpec,
  type DesignDoc,
  type GeneratedGameAssetRole,
} from '@sparkade/shared';
import type { CutFigure } from '../assets/adventure2-figures';
import type { CutProps } from '../assets/adventure2-props';
import {
  adventure2Manifest,
  mockAdventure2Painting,
  paintAdventure2,
  waitingRoomList,
  type Adventure2Paintings,
  type FirstLook,
  type Ground,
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
import { handedOver, keptParts } from './early-parts';
import type { PaintedGame } from './painted-job';

/** The area (from 0) that waits for a figure which area 1 is opened without. The
 * foes are in area 1 as well, and the hook is thrown there, but its first rooms
 * have no foe, and a hero without a throw of its own throws as it stands. */
const WAITED_FOR_IN: Partial<Record<Adventure2Figure, number>> = {
  foe1: 1,
  foe2: 1,
  heroHook: 1,
  guardian: 2,
  charge: 2,
};

/** What area 1 is opened with, then who else is met there and the rooms that are
 * waited in, then what other pictures are painted after. */
const TURNS = [
  /^(level1$|adventure2-(props|ground1|hero-(?!hook)))/,
  /^adventure2-(foe|hero-hook|room)/,
  /^adventure2-(guardian-sheet|ground\d-here)/,
];
const turn = (role: string): number => {
  const at = TURNS.findIndex((which) => which.test(role));
  return at < 0 ? TURNS.length : at;
};

/** The pictures a game of that idea is played with. */
export const adventure2PictureRoles = (idea: Adventure2Idea): GeneratedGameAssetRole[] => [
  ...(Object.keys(ADVENTURE2_FIGURE_ROLES) as Adventure2Figure[])
    .filter((name) => idea === 'hook' || (name !== 'heroHook' && name !== 'charge'))
    .map((name) => ADVENTURE2_FIGURE_ROLES[name]),
  'adventure2Props',
  ...Array.from({ length: ADVENTURE2_AREAS }, (_, area) =>
    sidesOf(idea).map((_, world) => adventure2GroundRole(area, world as Adventure2World)),
  ).flat(),
];

/** `openEarly`: the game is played before all of it is painted
 * (`adventure2.openEarly`): the file it is read by is there as soon as the hero,
 * the objects and area 1's ground are, some of them perhaps in a first version. */
export const adventure2Game = (
  idea: Adventure2Idea,
  openEarly = false,
): PaintedGame<Adventure2WorldLook, Adventure2Paintings> => {
  const looks = handedOver<FirstLook>();
  return {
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
    paint: (kit) => paintAdventure2(kit, openEarly ? looks.show : undefined),
    turn,
    mockPainting: mockAdventure2Painting,
    store: async (paintings, store, _has, inPasses = false) => {
      const { world } = paintings;
      const names = Object.keys(paintings.figures) as Adventure2Figure[];
      /** Those that are settled: null for one the game does without. */
      const figures: Partial<Record<Adventure2Figure, CutFigure | null>> = {};
      let props: CutProps | null = null;
      const grounds = paintings.grounds.map((sides) => sides.map(() => false));
      const { keep, all } = keptParts(
        store,
        ADVENTURE2_ART_ROLE,
        () => {
          const comes = (area: number) =>
            grounds[area]!.includes(false) ||
            names.some((name) => figures[name] === undefined && (WAITED_FOR_IN[name] ?? 0) <= area);
          const coming = grounds.flatMap((_, area) => (comes(area) ? [area] : []));
          if (!props || (openEarly ? coming.includes(0) : coming.length)) return null;
          const painted = Object.fromEntries(
            names.flatMap((name) => (figures[name] ? [[name, figures[name]]] : [])),
          ) as Partial<Record<Adventure2Figure, CutFigure>>;
          return adventure2Manifest(world, painted, props, grounds, coming);
        },
        inPasses,
      );
      const listed = (webp: Buffer, list: Adventure2PictureList) =>
        Buffer.from(withAdventure2List(webp, list));
      const keepFigure = (
        name: Adventure2Figure,
        made: CutFigure | null,
        how?: { early: boolean },
      ) =>
        keep(
          [ADVENTURE2_FIGURE_ROLES[name]],
          made ? [listed(made.webp, { sheet: made.sheet })] : [],
          () => (figures[name] = made),
          how,
        );
      const keepGround = (
        area: number,
        side: Adventure2World,
        { webp }: Ground,
        how?: { early: boolean },
      ) =>
        keep([adventure2GroundRole(area, side)], [webp], () => (grounds[area]![side] = true), how);
      looks.to((look) =>
        'figure' in look
          ? keepFigure(look.figure, look.made, { early: true })
          : keepGround(0, look.world, look.made, { early: true }),
      );
      await all([
        ...names.map((name) => paintings.figures[name]!.then((made) => keepFigure(name, made))),
        paintings.props.then((made) =>
          keep(['adventure2Props'], [listed(made.webp, { props: made.props })], () => {
            props = made;
          }),
        ),
        ...paintings.waiting.map((room, side) =>
          room.then((webp) =>
            keep(
              [ADVENTURE2_ROOM_ROLES[side]!],
              webp ? [listed(webp, waitingRoomList(world))] : [],
              () => {},
            ),
          ),
        ),
        ...paintings.grounds.flatMap((sides, area) =>
          sides.map((ground, side) =>
            ground.then((made) => keepGround(area, side as Adventure2World, made)),
          ),
        ),
      ]);
    },
  };
};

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
