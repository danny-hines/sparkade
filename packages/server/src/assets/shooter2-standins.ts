// Plain drawn stand-ins for a V2 vertical shooter's paintings: every sheet the
// painter is asked for, laid out the same way, drawn here from simple shapes.
// The mock provider answers with them, so a whole game can be made without a
// paid call; and an effect the real painter could not paint (a mine, a blast)
// is taken from here, so one bad picture never costs the game.
import sharp from 'sharp';
import { CARD_BAR, CARD_SHEET } from './shooter2-cards';
import { SHEET_SIZES } from './shooter2-cast';
import { LOOP_HEIGHT, STRIP_HEIGHT, STRIP_WIDTH } from './shooter2-ground';

type Size = { width: number; height: number };

const svg = async ({ width, height }: Size, background: string, body: string): Promise<Buffer> =>
  sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="${background}"/>${body}</svg>`,
    ),
  )
    .removeAlpha()
    .png()
    .toBuffer();

const GREEN = '#00ff00';
const at = (x: number, y: number, body: string, scale = 1) =>
  `<g transform="translate(${x} ${y}) scale(${scale})">${body}</g>`;
/** Shapes with the thin dark outline everything painted has. */
const inked = (body: string) =>
  `<g stroke="#241820" stroke-width="8" stroke-linejoin="round">${body}</g>`;
const grid = (size: Size, cols: number, rows: number, bodies: readonly string[]) =>
  bodies
    .map((body, n) =>
      at(
        ((n % cols) + 0.5) * (size.width / cols),
        (Math.floor(n / cols) + 0.5) * (size.height / rows),
        body,
      ),
    )
    .join('');
const lamp = (y = 0, r = 26) => `<circle cx="0" cy="${y}" r="${r}" fill="#ff3d9a"/>`;

export const SHIP_SIZE = { width: 1024, height: 1536 } as const;
const ship = () =>
  svg(
    SHIP_SIZE,
    GREEN,
    at(
      512,
      768,
      inked(
        `<path d="M0 -140 L380 210 L380 300 L60 240 L-60 240 L-380 300 L-380 210Z" fill="#e58a2c"/>
<path d="M300 140 L380 210 L380 300 L290 280Z" fill="#2a8f8c"/><path d="M-300 140 L-380 210 L-380 300 L-290 280Z" fill="#2a8f8c"/>
<rect x="90" y="250" width="70" height="200" rx="34" fill="#b98a4a"/><rect x="-160" y="250" width="70" height="200" rx="34" fill="#b98a4a"/>
<path d="M0 -560 C60 -400 62 -100 58 460 L-58 460 C-62 -100 -60 -400 0 -560Z" fill="#c99a55"/>
<ellipse cx="0" cy="-120" rx="30" ry="130" fill="#20344a"/><circle cx="0" cy="-410" r="26" fill="#fff1c8"/>`,
      ),
    ),
  );

const FLEET_COLOURS = [
  ['#c22f3a', '#f0e6d4'],
  ['#6a3b9a', '#f2e8cf'],
  ['#9fc6dd', '#f2efe8'],
] as const;

/** Seen from above they fly down the picture; `aside` lays them on their side,
 * facing left, all but the gun, which stands on its foot. */
function fleet(
  [a, b]: readonly [string, string],
  sixth: 'pod' | 'minelayer' | 'lancer',
  aside = false,
) {
  const turned = (body: string) => (aside ? `<g transform="rotate(90)">${body}</g>` : body);
  const last = {
    pod: `<circle r="120" fill="${a}"/><path d="M-120 -20 L-150 130 L-70 90Z" fill="${b}"/><path d="M120 -20 L150 130 L70 90Z" fill="${b}"/>${lamp(0, 52)}`,
    minelayer: `<path d="M-300 -60 L300 -60 L260 90 L-260 90Z" fill="${a}"/>${[-170, 0, 170].map((x) => `<circle cx="${x}" cy="-40" r="48" fill="#33333c"/>`).join('')}${lamp(50, 20)}`,
    lancer: `<rect x="-90" y="-60" width="56" height="280" rx="20" fill="${b}"/><rect x="34" y="-60" width="56" height="280" rx="20" fill="${b}"/><path d="M-90 -200 L90 -200 L90 -20 L-90 -20Z" fill="${a}"/>${lamp(-30, 58)}`,
  }[sixth];
  return svg(
    SHEET_SIZES.fleet,
    GREEN,
    inked(
      grid(SHEET_SIZES.fleet, 3, 2, [
        ...[
          `<path d="M-150 -70 L0 -20 L150 -70 L130 30 L-130 30Z" fill="${b}"/><ellipse rx="44" ry="120" fill="${a}"/>${lamp()}`,
          `<path d="M-300 -60 Q0 -150 300 -60 Q160 100 0 130 Q-160 100 -300 -60Z" fill="${a}"/><ellipse rx="40" ry="110" fill="${b}"/>${lamp()}`,
          `<rect x="-200" y="-210" width="400" height="400" rx="50" fill="${b}"/><rect x="-130" y="-140" width="260" height="260" rx="30" fill="${a}"/><rect x="-120" y="170" width="50" height="90" fill="#3b3640"/><rect x="70" y="170" width="50" height="90" fill="#3b3640"/>${lamp()}`,
        ].map(turned),
        aside
          ? `<g transform="rotate(-50) translate(-60 40)"><rect x="-190" y="-34" width="240" height="68" rx="20" fill="#3b3640"/></g><path d="M-150 150 Q-150 -90 0 -90 Q150 -90 150 150Z" fill="${a}"/><rect x="-210" y="140" width="420" height="60" rx="10" fill="${b}"/>${lamp(20)}`
          : `<circle r="190" fill="${b}"/><circle r="140" fill="${a}"/><rect x="-32" y="0" width="64" height="240" rx="20" fill="#3b3640"/>${lamp()}`,
        ...[
          `<path d="M-130 -230 L0 -120 L130 -230 L70 40 L0 280 L-70 40Z" fill="${b}"/><ellipse rx="38" ry="150" cy="-40" fill="${a}"/>${lamp(-40)}`,
          last,
        ].map(turned),
      ]),
    ),
  );
}

const pickups = () => {
  const medal = (colour: string, emblem: string) =>
    `<circle r="170" fill="#b98a4a"/><circle r="135" fill="${colour}"/><g fill="#fffbe8">${emblem}</g>`;
  return svg(
    SHEET_SIZES.pickups,
    GREEN,
    inked(
      grid(SHEET_SIZES.pickups, 3, 2, [
        medal(
          '#2f6fe0',
          '<path d="M0 80 L-90 -70 L-50 -80 L0 20 L-16 -90 L16 -90 L0 20 L50 -80 L90 -70Z"/>',
        ),
        medal('#e8c22e', '<path d="M0 -90 L80 -10 L-80 -10Z"/><path d="M0 0 L80 80 L-80 80Z"/>'),
        medal('#2fc3d8', '<path d="M-75 -80 L75 -80 L75 10 Q60 80 0 100 Q-60 80 -75 10Z"/>'),
        medal('#d8372f', '<circle cy="15" r="66"/><rect x="-10" y="-90" width="20" height="50"/>'),
        '<path d="M0 -180 Q46 -90 40 110 L90 170 L-90 170 L-40 110 Q-46 -90 0 -180Z" fill="#b98a4a"/>',
      ]),
    ),
  );
};

/** Soft light on black: a coloured blur with a white middle. */
const glow = (id: string, colour: string, body: string, core: string) =>
  `<g fill="${colour}" filter="url(#soft)">${body}</g><g fill="${colour}">${core}</g><g fill="#ffffff" transform="scale(.62)" id="${id}">${core}</g>`;
const SOFT =
  '<defs><filter id="soft" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="16"/></filter></defs>';

const glows = () => {
  const mint = '#6df2dc';
  const pink = '#ff2f8f';
  const bolt = '<ellipse rx="30" ry="130"/>';
  const drop = '<ellipse rx="44" ry="84"/>';
  const wave = '<path d="M-190 60 Q0 -190 190 60 Q0 -60 -190 60Z"/>';
  const shot = '<circle r="80"/>';
  const heavy = '<circle r="120"/>';
  const flame = '<path d="M-60 -130 Q0 -170 60 -130 Q40 40 0 160 Q-40 40 -60 -130Z"/>';
  return svg(
    SHEET_SIZES.glows,
    '#000000',
    SOFT +
      grid(SHEET_SIZES.glows, 3, 2, [
        glow('a', mint, bolt, bolt),
        glow('b', mint, drop, drop),
        glow('c', mint, wave, wave),
        glow('d', pink, shot, shot),
        glow('e', pink, heavy, heavy),
        glow('f', '#ff9a2e', flame, flame),
      ]),
  );
};

const blast = () => {
  const frames: [radius: number, colour: string, hole: number, solid: number][] = [
    [70, '#fff8d8', 0, 1],
    [130, '#ffe884', 0, 1],
    [185, '#ffb13c', 0, 1],
    [205, '#f2702a', 0, 0.95],
    [205, '#d8501f', 110, 0.8],
    [210, '#a83a1c', 160, 0.55],
    [200, '#7a2a18', 175, 0.35],
    [180, '#5a2014', 172, 0.3],
  ];
  return svg(
    SHEET_SIZES.blast,
    '#000000',
    SOFT +
      grid(
        SHEET_SIZES.blast,
        4,
        2,
        frames.map(
          ([r, colour, hole, solid]) =>
            `<g filter="url(#soft)" opacity="${solid}">${
              hole
                ? `<circle r="${(r + hole) / 2}" fill="none" stroke="${colour}" stroke-width="${r - hole}"/>`
                : `<circle r="${r}" fill="${colour}"/><circle r="${r * 0.5}" fill="#fff6d0"/>`
            }</g>`,
        ),
      ),
  );
};

const mine = () =>
  svg(
    SHEET_SIZES.mine,
    GREEN,
    at(
      512,
      512,
      inked(
        `${Array.from({ length: 8 }, (_, n) => `<rect x="-34" y="-330" width="68" height="120" rx="16" fill="#3b3b46" transform="rotate(${n * 45})"/>`).join('')}<circle r="240" fill="#3b3b46"/><circle r="170" fill="#ece4d2"/>${lamp(0, 100)}`,
      ),
    ),
  );

const lightning = () => {
  const { width, height } = SHEET_SIZES.lightning;
  const bolt = (column: number) => {
    const points = Array.from({ length: 13 }, (_, n) => {
      const side = ((n * 7 + column * 5) % 5) - 2;
      return `${(column + 0.5) * (width / 3) + side * 26},${(n * height) / 12}`;
    }).join(' ');
    return `<polyline points="${points}" fill="none" stroke="#9fd2ff" stroke-width="46"/><polyline points="${points}" fill="none" stroke="#ffffff" stroke-width="24"/>`;
  };
  return svg(SHEET_SIZES.lightning, '#000000', [0, 1, 2].map(bolt).join(''));
};

const wisps = () => {
  const { width, height } = SHEET_SIZES.wisps;
  const puff = (x: number, y: number, rx: number, ry: number) =>
    `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="#8f979f" opacity=".5"/>`;
  const bank = (top: number, lean: number) =>
    [-520, -260, 0, 260, 520]
      .map((dx, n) => puff(width / 2 + dx, top + lean * (n - 2) * 30, 300, 90 + (n % 2) * 50))
      .join('');
  return svg(
    SHEET_SIZES.wisps,
    '#000000',
    `<defs><filter id="mist" x="-30%" y="-60%" width="160%" height="220%"><feGaussianBlur stdDeviation="60"/></filter></defs><g filter="url(#mist)">${bank(height / 4, 1)}${bank((height * 3) / 4, -1)}</g>`,
  );
};

const boss = (aside = false) =>
  svg(
    SHEET_SIZES.boss,
    GREEN,
    at(
      1024,
      640,
      `<g transform="${aside ? 'rotate(90) scale(.62 1.6)' : ''}">${inked(
        `<path d="M-900 -200 L-120 -330 L120 -330 L900 -200 L760 60 L220 200 L-220 200 L-760 60Z" fill="#c22f3a"/>
<path d="M-900 -200 L-560 -256 L-520 20 L-760 60Z" fill="#f0e6d4"/><path d="M900 -200 L560 -256 L520 20 L760 60Z" fill="#f0e6d4"/>
<rect x="-420" y="-440" width="170" height="220" rx="70" fill="#4a4450"/><rect x="250" y="-440" width="170" height="220" rx="70" fill="#4a4450"/>
<path d="M-170 -420 L170 -420 L200 200 L0 460 L-200 200Z" fill="#f0e6d4"/><circle cy="${aside ? 180 : 0}" r="110" fill="#ff5fae"/><circle cy="${aside ? 180 : 0}" r="64" fill="#ffffff"/>`,
      )}</g>`,
    ),
  );

/** The boss as it was given, with holes burnt into it. */
async function wreck(image: Buffer): Promise<Buffer> {
  const { width, height } = SHEET_SIZES.boss;
  const holes = [-560, -330, 330, 560]
    .map((dx, n) => `<circle cx="${1024 + dx}" cy="${580 + (n % 2) * 60}" r="62" fill="#2a1512"/>`)
    .join('');
  return sharp(image)
    .resize(width, height, { fit: 'fill' })
    .composite([
      {
        input: Buffer.from(
          `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${holes}</svg>`,
        ),
      },
    ])
    .png()
    .toBuffer();
}

/** A quiet striped ground; over an input, only where that is still blank. */
async function ground(size: Size, image?: Buffer): Promise<Buffer> {
  const bands = Array.from({ length: Math.ceil(size.height / 256) }, (_, n) => {
    const left = n % 2 ? 0 : size.width - 260;
    return `<rect y="${n * 256}" width="${size.width}" height="256" fill="${n % 2 ? '#24384a' : '#22344a'}"/><ellipse cx="${left + 130}" cy="${n * 256 + 128}" rx="150" ry="90" fill="#3d3a52"/>`;
  }).join('');
  const painted = await svg(size, '#22344a', bands);
  if (!image) return painted;
  const [given, over] = await Promise.all(
    [image, painted].map((picture) =>
      sharp(picture)
        .resize(size.width, size.height, { fit: 'fill' })
        .removeAlpha()
        .raw()
        .toBuffer(),
    ) as [Promise<Buffer>, Promise<Buffer>],
  );
  for (let p = 0; p < given.length; p += 3)
    if (given[p] === 128 && given[p + 1] === 128 && given[p + 2] === 128)
      over.copy(given, p, p, p + 3);
  return sharp(given, { raw: { ...size, channels: 3 } })
    .png()
    .toBuffer();
}

const scene = (sun = '#e8b45a') =>
  `<circle cx="1300" cy="300" r="130" fill="${sun}"/><path d="M0 600 Q900 470 1792 600 V768 H0Z" fill="#2c2438"/>${at(1100, 480, inked('<path d="M0 -110 L170 90 L0 40 L-170 90Z" fill="#e58a2c"/>'), 1.4)}`;

/** Three scenes as one picture, each with a sun of its own, and black bars
 * between them. */
const cards = async (): Promise<Buffer> => {
  const { width, height } = CARD_SHEET;
  const tall = (height - 2 * CARD_BAR) / 3;
  const scenes = await Promise.all(
    ['#e8b45a', '#f4e3a0', '#8fa6c4'].map(async (sun) =>
      sharp(await svg({ width: 1792, height: 768 }, '#1c2c40', scene(sun)))
        .resize(width, tall, { fit: 'fill' })
        .png()
        .toBuffer(),
    ),
  );
  return sharp({ create: { width, height, channels: 3, background: '#000000' } })
    .composite(scenes.map((input, n) => ({ input, left: 0, top: n * (tall + CARD_BAR) })))
    .png()
    .toBuffer();
};

/** Somebody's head and shoulders on the plain ground a portrait has. */
const portrait = () =>
  svg(
    { width: 1024, height: 1024 },
    '#0d1d31',
    inked(
      '<path d="M150 1024 Q180 760 512 740 Q844 760 874 1024Z" fill="#2a8f8c"/><rect x="430" y="640" width="164" height="150" fill="#c98f63"/><ellipse cx="512" cy="440" rx="230" ry="290" fill="#d9a072"/><path d="M282 400 Q300 130 512 130 Q724 130 742 400 Q620 300 512 300 Q404 300 282 400Z" fill="#4a2f22"/><circle cx="425" cy="450" r="22" fill="#241820"/><circle cx="599" cy="450" r="22" fill="#241820"/><path d="M430 600 Q512 640 594 600" fill="none"/>',
    ),
  );

/** The part of a role's name before its number of tries: `fleet-level2-1`. */
export type StandIn =
  | 'ship'
  | 'roll'
  | 'fleet-level1'
  | 'fleet-minelayer'
  | 'fleet-lancer'
  | 'pickups'
  | 'glows'
  | 'blast'
  | 'mine'
  | 'lightning'
  | 'wisps'
  | 'boss'
  | 'wreck'
  | 'ground'
  | 'loop'
  | 'card'
  | 'cards'
  | 'portrait';

/** The stand-in for a painting; `image` is what the painter was given to paint
 * over, for those that have one. */
export async function standInPainting(name: StandIn, image?: Buffer): Promise<Buffer> {
  switch (name) {
    case 'ship':
      return ship();
    case 'roll':
      // The guide board is a rough painting of the roll already.
      return image!;
    case 'fleet-level1':
      return fleet(FLEET_COLOURS[0], 'pod');
    case 'fleet-minelayer':
      return fleet(FLEET_COLOURS[1], 'minelayer');
    case 'fleet-lancer':
      return fleet(FLEET_COLOURS[2], 'lancer');
    case 'pickups':
      return pickups();
    case 'glows':
      return glows();
    case 'blast':
      return blast();
    case 'mine':
      return mine();
    case 'lightning':
      return lightning();
    case 'wisps':
      return wisps();
    case 'boss':
      return boss();
    case 'wreck':
      return wreck(image!);
    case 'ground':
      return ground({ width: STRIP_WIDTH, height: STRIP_HEIGHT }, image);
    case 'loop':
      return ground({ width: STRIP_WIDTH, height: LOOP_HEIGHT }, image);
    case 'card':
      return svg({ width: 1792, height: 768 }, '#1c2c40', scene());
    case 'cards':
      return cards();
    case 'portrait':
      return portrait();
  }
}

/** The same for a horizontal shooter's, whose craft are seen from the side. */
export function standInFromTheSide(name: StandIn, image?: Buffer): Promise<Buffer> {
  switch (name) {
    case 'ship':
      return sideShip();
    case 'fleet-level1':
      return fleet(FLEET_COLOURS[0], 'pod', true);
    case 'fleet-minelayer':
      return fleet(FLEET_COLOURS[1], 'minelayer', true);
    case 'fleet-lancer':
      return fleet(FLEET_COLOURS[2], 'lancer', true);
    case 'boss':
      return boss(true);
    default:
      return standInPainting(name, image);
  }
}

export const SIDE_SHIP_SHEET = { width: 1536, height: 1024 } as const;
const sideShip = () =>
  svg(
    SIDE_SHIP_SHEET,
    GREEN,
    at(
      768,
      512,
      inked(
        `<path d="M-430 -40 L-560 -230 L-440 -230 L-200 -60Z" fill="#2a8f8c"/><rect x="-620" y="-40" width="120" height="110" rx="26" fill="#b98a4a"/>
<path d="M-540 -70 C-200 -130 300 -110 640 40 C300 130 -200 140 -540 100Z" fill="#e58a2c"/><path d="M-540 60 C-200 90 300 80 560 58 C300 130 -200 140 -540 100Z" fill="#2a8f8c"/>
<path d="M-60 -96 Q60 -190 230 -76Z" fill="#20344a"/><circle cx="470" cy="20" r="24" fill="#fff1c8"/>`,
      ),
    ),
  );

const FAR = { width: 4096, height: 1024 } as const;
/** Pale hills behind pale hills. */
export const farStandIn = (): Promise<Buffer> =>
  svg(
    FAR,
    '#48626e',
    [
      ['#42596a', 330, 90],
      ['#394e5f', 210, 70],
      ['#304354', 120, 40],
    ]
      .map(([colour, tall, swing]) => {
        const points = Array.from({ length: 33 }, (_, n) => {
          const y = 1024 - Number(tall) - Number(swing) * Math.sin(n * 1.7 + Number(tall));
          return `L${n * 128} ${y.toFixed(0)}`;
        }).join(' ');
        return `<path d="M0 1024 ${points} L4096 1024Z" fill="${colour}"/>`;
      })
      .join(''),
  );
