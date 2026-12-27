// The part of a shooter2 or hshooter2 game's spec its first version does not
// have: how large its craft are drawn and how each level plays. Checked by
// every reader (the pipeline, a kiosk installing a bundle) next to the schema of
// the type it was designed as.
import { WEATHER_KINDS } from './constants';

const number = (minimum: number, maximum: number) => ({ type: 'number', minimum, maximum });
const object = (properties: Record<string, object>, optional: readonly string[] = []) => ({
  type: 'object',
  properties,
  required: Object.keys(properties).filter((name) => !optional.includes(name)),
  additionalProperties: false,
});

const stageFields = {
  durationS: number(30, 180),
  waves: {
    type: 'array',
    minItems: 1,
    maxItems: 40,
    items: object(
      {
        t: number(0, 180),
        enemyType: {
          enum: ['popcorn', 'weaver', 'tank', 'turret', 'kamikaze', 'minelayer', 'lancer'],
        },
        count: { type: 'integer', minimum: 1, maximum: 12 },
        formation: { enum: ['line', 'vee', 'column', 'arc'] },
        path: { enum: ['dive', 'sweep', 'sine', 'hold'] },
        hp: number(1, 90),
        fireRate: number(0, 3),
        centerX: number(0, 512),
      },
      ['centerX'],
    ),
  },
  pickups: {
    type: 'array',
    maxItems: 12,
    items: object(
      {
        t: number(0, 180),
        type: { enum: ['spread', 'rapid', 'shield', 'bomb'] },
        x: number(0, 512),
      },
      ['x'],
    ),
  },
  pace: number(0.5, 2),
  volley: { type: 'integer', minimum: 1, maximum: 5 },
  strikes: object({
    fromS: number(0, 180),
    everyS: { type: 'array', minItems: 2, maxItems: 2, items: number(1, 60) },
  }),
  cloud: number(0, 1),
  weather: { enum: [...WEATHER_KINDS] },
};
const OPTIONAL = ['strikes', 'cloud', 'weather'] as const;
const flight = (stage: object) =>
  object({
    sizes: object({ ship: number(0.5, 1.5), enemies: number(0.5, 1.5) }),
    stages: object({ level1: stage, level2: stage, level3: stage }),
    bossWeather: { enum: [...WEATHER_KINDS] },
  });

/** JSON Schema of `Shooter2Spec.flight`. */
export const SHOOTER2_FLIGHT_SCHEMA: Record<string, unknown> = flight(
  object(stageFields, OPTIONAL),
);

/** JSON Schema of `HShooter2Spec.flight`: the same stages, and how fast each
 * one's cave moves past. */
export const HSHOOTER2_FLIGHT_SCHEMA: Record<string, unknown> = flight(
  object({ ...stageFields, scroll: number(20, 120) }, OPTIONAL),
);
