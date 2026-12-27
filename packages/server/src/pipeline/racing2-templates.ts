// What is on every template a racing2 game is painted over, in words: for the
// text model that decides what each becomes in this game (racing2-world.ts) and
// for the painter (racing2-prompts.ts). `like` is how it was painted in the
// game each kind of place was worked out with (2026-12-26): an example of how
// much to say, and what is painted when a game's own words are missing.
import type { Racing2Place, Racing2Ride } from '@sparkade/shared';
import type { RacerBody } from '../assets/racing2-boards';
import type { PlacePicture, PropCell, SkyTones, Tones } from '../assets/racing2-places';

// -------------------------------------------------------------------- rides

export interface RideTemplate {
  /** What one is called, and what a player might dream up that is one. */
  called: string;
  suits: string;
  /** The vehicle and driver each model has. A runner has no vehicle. */
  bodies: Record<RacerBody, { vehicle: string; driver: string }>;
}
const SLIM = 'an ordinary, athletic adult, bare-headed';
const TRIM = 'a trim adult in a full-face helmet';
const HUGE = 'a huge, broad-shouldered adult with a bare or close-cropped head';
const WIRY = 'a wiry adult with short hair, no helmet';

export const RIDES: Record<Racing2Ride, RideTemplate> = {
  hover: {
    called: 'hover racer',
    suits:
      'anything that floats or glides just above the ground: hover craft, sleds, bobsleds, flying carpets, little spaceships',
    bodies: {
      player: {
        vehicle:
          'a slim open craft: a narrow body with a padded seat and handlebars, one round engine on each side held on a strut, a small wing outside each engine, one upright tail fin',
        driver: `${SLIM}, leaning forward over the handlebars`,
      },
      wing: {
        vehicle:
          'a low, wide, closed craft: side pods and two fins that carry a wide rear wing, a small dark bubble canopy, two round engines close together in the tail',
        driver: 'hidden under the canopy',
      },
      barrel: {
        vehicle:
          'a fat, round barrel of a body with two bands round it, side tanks, a pair of short upright stacks, a tall padded seat back, two round engines low in the tail',
        driver: HUGE,
      },
      shell: {
        vehicle:
          'a high domed shell split by one seam down the middle, stub fins, a small round glass head at the front, a dark tail plate with two round engines',
        driver: 'not seen: the craft is closed',
      },
      fin: {
        vehicle:
          'a needle-thin body with slim pods, one tall swept tail fin, thin swept wings, two round engines close to the body',
        driver: TRIM,
      },
    },
  },
  kart: {
    called: 'kart',
    suits:
      'anything that sits flat on four wheels with its driver in the open: go-karts, cars, buggies, soapboxes, bathtubs, wheelchairs, shopping carts',
    bodies: {
      player: {
        vehicle:
          'a slim open kart: low side pods, a rear bumper bar, a small engine behind the seat, two short round pipes at the back, a low seat back, four fat tyres',
        driver: `${SLIM}, seen from the waist up, both hands on a small steering wheel`,
      },
      wing: {
        vehicle:
          'a low kart with a wide flat rear wing with end plates on two struts, long side pods, an engine cover with slats, two round pipes, four tyres',
        driver: TRIM,
      },
      barrel: {
        vehicle:
          'a heavy kart with a fat barrel lying across its back, two short upright stacks, side tanks, a rear bumper, two round pipes low in the barrel, four very fat tyres',
        driver: HUGE,
      },
      shell: {
        vehicle:
          'a kart with one smooth rounded shell over its back, split by one seam down the middle, mudguards over the rear wheels, a rear bumper, one round pipe at each lower side of the shell',
        driver: WIRY,
      },
      fin: {
        vehicle:
          'a needle-nosed kart with slim side pods, two tall thin swept-back fins behind the seat, thin mudguards, a rear bumper bar, two round pipes, narrow tyres',
        driver: TRIM,
      },
    },
  },
  moto: {
    called: 'motorcycle',
    suits:
      'anything narrow that is sat astride and leans into bends: motorcycles, speeder bikes, scooters, bicycles, mechanical horses',
    bodies: {
      player: {
        vehicle:
          'a slim motorcycle: a narrow tank and tail, a small tail light, a fat rear tyre, one round pipe low on each side, handlebars',
        driver: `${SLIM}, astride`,
      },
      wing: {
        vehicle:
          'a sharp sport motorcycle: side fairings, a wide flat wing on two short struts behind the seat, a rear mudguard, a very wide rear tyre, one round pipe low on each side',
        driver: TRIM,
      },
      barrel: {
        vehicle:
          'a huge heavy cruiser: a wide rear mudguard, two barrel-shaped side cases with bands, very high handlebars, a broad saddle, a very fat rear tyre, one round pipe low on each side',
        driver: HUGE,
      },
      shell: {
        vehicle:
          'a rounded scooter: a smooth shell over the rear wheel with one broad stripe down its middle, a small luggage rack on top, footboards, a front leg shield, a small tyre, one round pipe low on each side',
        driver: WIRY,
      },
      fin: {
        vehicle:
          'a needle-thin racing motorcycle: a narrow pointed tail, a flat V-shaped tail fin of two thin blades, a thin rear mudguard, a narrow tyre, one thin round pipe on each side',
        driver: TRIM,
      },
    },
  },
  jetski: {
    called: 'jet ski',
    suits:
      'anything that races on a liquid with its rider on top: jet skis, small boats, surfboards with a motor, sea creatures that are ridden',
    bodies: {
      player: {
        vehicle:
          'a sporty jet ski: a hull with a deck, a footwell on each side, a rubber bumper across the stern, a narrow seat, a float along each side, handlebars, one round nozzle low in the middle of the stern',
        driver: `${SLIM}, astride`,
      },
      wing: {
        vehicle:
          'a sharp jet ski: a hull with side floats, a wide flat wing on two struts across the stern, one round nozzle low in the middle of the stern',
        driver: TRIM,
      },
      barrel: {
        vehicle:
          'a heavy jet ski: a broad hull, a barrel with bands lying across the stern, two short upright stacks, one at each side, a broad saddle, a bumper across the stern, one round nozzle low in the middle of the stern',
        driver: HUGE,
      },
      shell: {
        vehicle:
          'a rounded jet ski: a smooth domed cover on the stern with one broad stripe down its middle, a small rack on top of it, side floats, one round nozzle low in the middle of the stern',
        driver: WIRY,
      },
      fin: {
        vehicle:
          'a needle-nosed jet ski: a narrow hull, two slim outrigger floats on short arms, a flat V-shaped tail fin of two thin blades, one round nozzle low in the middle of the stern',
        driver: TRIM,
      },
    },
  },
  runner: {
    called: 'runner',
    suits:
      'anyone who races on two legs of their own: runners, skaters, robots, animal people, upright dinosaurs',
    bodies: {
      player: { vehicle: 'none', driver: 'an ordinary, athletic adult, bare-headed' },
      wing: { vehicle: 'none', driver: 'a trim sprinter in a close-fitting cap' },
      barrel: { vehicle: 'none', driver: HUGE },
      shell: { vehicle: 'none', driver: 'a wiry adult with short hair' },
      fin: { vehicle: 'none', driver: 'a slim sprinter in a close-fitting hood' },
    },
  },
};

// ------------------------------------------------------------------- places

export interface SurfaceTemplate {
  /** What the template shows, without its colours. */
  is: string;
  /** What must stay as it is. */
  keep: string;
  like: string;
  tones: Tones;
}
export interface PlaceTemplate {
  /** What kind of place it is, for choosing one. */
  suits: string;
  sky: { is: string; keep: string; like: string; tones: readonly [SkyTones, SkyTones, SkyTones] };
  surfaces: Partial<Record<Exclude<PlacePicture, 'props' | 'water'>, SurfaceTemplate>>;
  objects: Partial<Record<PropCell, { is: string; like: string }>>;
}

export const EVEN =
  'It is repeated over a large area, so nothing may stand out: every part of the picture is about equally busy, equally light and equally colourful, with no single large or special feature.';
const ALONG =
  'Keep every line, joint and block exactly where the template has it and exactly as wide: everything along the track runs perfectly straight from the top edge to the bottom edge, and everything across it stays perfectly level. The track has the same tone all the way down.';
const RAIL =
  'Keep every shape exactly where the template has it and as large as it is: the bands stay perfectly level and straight.';

export const PLACES: Record<Racing2Place, PlaceTemplate> = {
  land: {
    suits:
      'open country under a wide sky, with banks and cliffs beside the track: deserts, forests, beaches, ice, volcanoes, candy lands, the sea bed',
    sky: {
      is: 'a very wide panorama: open sky, and along the lower third three layers of distant hills, table mountains and thin needles of rock',
      keep: 'Keep the hills at the same height as in the template all the way across, level from the left edge to the right edge. The needles and table mountains only mark where tall far things stand: each becomes what the words name, plainly known by its outline, in about the same place and as tall, and stays bare rock only where the words say rock. Below them the land melts into haze, down to the bottom edge. No near things, no buildings, no road.',
      like: 'The sky goes from burnt amber over honey gold to a pale glowing cream band just above the hills, with long, layered, softly lit evening clouds. The land is very far away: rows of hazy table mountains, rock needles and worn natural arches in dusty apricot, rose and mauve, each layer paler than the one before it, with thin threads of waterfall and mist between them.',
      tones: [
        { top: '#7fa6c4', glow: '#fbe6c0', low: '#a8909a' },
        { top: '#c8783c', glow: '#ffe9bd', low: '#b0725f' },
        { top: '#33305c', glow: '#f2a07a', low: '#6a4a66' },
      ],
    },
    surfaces: {
      road: {
        is: 'an old paved road seen from exactly above, a long strip: rows of large stone slabs, a thin bright line near each side, and a border of blocks in two alternating colours down each edge',
        keep: `All slabs are about equally dark. ${ALONG}`,
        like: 'The slabs are ancient dark violet-grey basalt, worn smooth by traffic, each a little different, with fine grain, small chips, hairline cracks, lighter wheel-worn tracks running along the road, and dark sandy joints. The border is painted stone kerb blocks, cream and burnt orange, chipped at the corners. The bright line is glowing turquoise crystal inlaid in the stone.',
        tones: { dark: '#2e2a3c', light: '#d8b48c' },
      },
      trail: {
        is: 'a trodden trail seen from exactly above, a long strip: bare earth with small stones, and low growth along both edges',
        keep: 'The trail runs perfectly straight from the top edge to the bottom edge with the same tone and the same width all the way down. No large stones, no footprints, no puddles.',
        like: 'Packed warm brown earth with fine grain, two faint lighter worn tracks running along the trail, scattered pebbles, small ruts, a few dry leaves, and tufts of dry golden grass growing over the left edge and the right edge with loose, uneven outlines.',
        tones: { dark: '#5c3a22', light: '#dcb06a' },
      },
      ground: {
        is: 'wild open ground seen from exactly above: bare earth with patches of low growth and small stones',
        keep: EVEN,
        like: 'Dry plum and dusty rose earth with fine cracks and gravel, low cushions of golden moss and short dry grass, small angular violet stones lying half sunk in the ground, and here and there a tiny blue crystal splinter.',
        tones: { dark: '#5a3548', light: '#d0a070' },
      },
      rock: {
        is: 'a steep cliff wall seen exactly from the front: broken faces with a few crystals growing out of it',
        keep: `It is one solid, broken wall with large flat faces and few deep cracks: no cobblestones, no rounded stones, no masonry. ${EVEN}`,
        like: 'Rugged violet and dusty plum cliff rock with natural broken faces, ledges, deep cracks, chips and gravel, warm golden light on the upper edges, a little golden moss on the ledges, and clear, glowing blue crystals growing out of the cracks in small clusters.',
        tones: { dark: '#3a2540', light: '#b08098' },
      },
    },
    objects: {
      first: {
        is: 'a tall, narrow needle with a few smaller points at its foot',
        like: 'a rugged violet rock needle with natural broken faces, golden moss and clear blue crystals at its foot',
      },
      second: {
        is: 'a wide cluster of tall pointed shapes',
        like: 'a cluster of tall, clear, glowing blue crystals with sharp facets and paler edges, natural and uneven',
      },
      third: {
        is: 'a thick trunk with a wide, full, round crown',
        like: 'a gnarled tree with a twisted brown trunk, bare forked branches and a ragged crown of hundreds of small golden and amber leaves in loose sprays',
      },
      fourth: {
        is: 'a natural arch with an opening right through it',
        like: 'a worn natural arch of violet rock with ledges, cracks and a little golden moss',
      },
      wide: {
        is: 'a wide island floating in the air, flat on top with small things standing on it, narrowing to points below',
        like: 'a floating island of violet rock with dry golden grass hanging over its edge, rock needles, crystals and a golden tree on it, and trailing roots below',
      },
    },
  },
  city: {
    suits:
      'streets with square corners between tall building fronts: cities, towns, markets, harbours, shopping streets, giant bookshelves',
    sky: {
      is: 'a very wide panorama: open sky, and along the lower third three layers of tiny, very distant rooftops',
      keep: 'Keep the skyline at the same height as in the template all the way across, level from the left edge to the right edge. Below the rooftops the far city melts into haze, down to the bottom edge. No near buildings, no ground, no road.',
      like: 'The sky goes from deep blue over violet and rose to a glowing orange-gold band just above the rooftops, with long, layered, softly lit evening clouds with golden undersides and a few first stars high up. The city is very far away and tiny: hundreds of small hazy buildings in three layers, soft mauve and rose silhouettes with varied roofs, domes, spires, chimneys and water tanks. Their lit windows are only pinpricks of warm light, much smaller than a roof, scattered unevenly.',
      tones: [
        { top: '#5a8cc0', glow: '#fdeccb', low: '#a89ab0' },
        { top: '#2e3a74', glow: '#ffb45e', low: '#8a4f74' },
        { top: '#141a3c', glow: '#8a6aa8', low: '#3a3060' },
      ],
    },
    surfaces: {
      road: {
        is: 'a city street seen from exactly above, a long strip: smooth dark road, a pale kerb down each side, a thin line beside each kerb, dashes down the middle, and one round cover',
        keep: `Between the lines the road has the same tone everywhere. No square or rectangular patches. ${ALONG}`,
        like: 'The road is deep violet-grey asphalt with visible fine grain, faint tyre-worn lighter tracks running along the street, a few thin wandering cracks sealed with dark tar. The lines are yellow and white paint, slightly worn at their edges. The kerbs are pale granite blocks with chipped corners and dark joints. The round cover is cast iron with a simple raised pattern.',
        tones: { dark: '#38303f', light: '#e8dccb' },
      },
      ground: {
        is: 'a pavement seen from exactly above: square slabs in a straight grid with narrow dark joints',
        keep: `Keep the grid exactly: every joint stays where it is, perfectly straight, and every slab keeps its size. All slabs are about equally light. ${EVEN}`,
        like: 'Warm grey-mauve sandstone slabs, each with its own slight tone and fine stone grain, softly worn edges, a few tiny chips and hairline cracks, and darker sandy joints with a hint of moss in a few places.',
        tones: { dark: '#6c5f62', light: '#c4b0ac' },
      },
      rock: {
        is: "four buildings standing side by side, seen exactly from the front like an architect's elevation drawing. Each has six equal floors of windows, a ledge under them, and a shop with an awning on the ground floor",
        keep: 'Keep the layout exactly: every window, floor band, ledge, awning, door and shop window stays where the template has it and as large as it is; the four buildings keep their equal widths, with straight vertical edges between them; all floors keep the same height and stay perfectly level. The top edge of the picture cuts through the wall just above a row of windows, as in the template: no roofs and no sky.',
        like: 'First building: old red brick with cream arched window frames and flower boxes; its shop is a bakery with a teal front, a red and white striped awning, and loaves and cakes in the lit window. Second: slate-blue rendered walls with wide white windows; its shop is a cafe with a violet front, an orange and cream awning, and cups and cake stands in the lit window. Third: warm ochre plaster with green wooden shutters; its shop is a florist with a dark red front, a green and white awning, and buckets of flowers in the lit window. Fourth: dusky violet stone with tall narrow windows; its shop is an arcade with a navy front, a pink and white awning, and glowing game cabinets in the lit window. Some windows glow warmly, the others reflect the dusk.',
        tones: { dark: '#4a3340', light: '#e8b888' },
      },
      inner: {
        is: 'the wall of a road tunnel seen exactly from the front: courses of large tiles laid like bricks, with one course in another colour',
        keep: `Keep every tile and joint exactly where it is: the courses stay perfectly level and straight, and every tile keeps its size. All tiles but those of the one course are about equally light. ${EVEN}`,
        like: 'Thick hand-made glazed tiles in warm cream and pale stone tones, each slightly different, with soft uneven glaze, fine crackle, a few chipped corners and dark grout; the one other course is a deep glossy orange-red.',
        tones: { dark: '#7a5a50', light: '#ead8bc' },
      },
    },
    objects: {
      first: {
        is: 'a street lamp on a post, with a small hanging banner',
        like: 'a street lamp of dark wrought iron with a warm glowing glass lantern and a small red cloth banner',
      },
      second: {
        is: 'a round, full crown on a slim trunk',
        like: 'a natural street tree with a ragged crown of hundreds of small painted leaves, sunlit yellow-green on top and deep green underneath, and a brown bark trunk',
      },
      third: {
        is: 'a market stall with a striped awning and heaps of round goods',
        like: 'a worn wooden fruit stall with a red and cream canvas awning, two small lanterns, and crates heaped with oranges, apples and pears',
      },
      fourth: {
        is: 'a round table with two stools under a wide parasol',
        like: 'a wooden cafe table with two stools under a green and cream canvas parasol',
      },
      wide: {
        is: 'a long airship seen from the side, with tail fins and a small cabin below',
        like: 'an airship with a stitched copper-orange cloth hull with darker ribs, red tail fins and a small dark cabin with lit windows',
      },
      last: {
        is: 'a tall panel with a frame on a post',
        like: 'a dark metal street sign on a post with a glowing amber frame, a yellow sun disc and three turquoise bars',
      },
    },
  },
  ship: {
    suits:
      'the inside of something large, with walls, a roof and pipes, and windows through which the outside is seen: spaceships, factories, castles, haunted houses, mines, submarines, a whale',
    sky: {
      is: 'a dark, wide open view with small lights scattered over it, drifting mist, and one large round body',
      keep: 'Keep the large round body where it is and as large as it is. No other large bodies, no sun, no star with long rays.',
      like: 'Outer space: deep layered veils, filaments and dark dust lanes in midnight blue, petrol and turquoise, glowing softly from within, and fading into near-black blue towards the top edge and the bottom edge. Thousands of stars of very different sizes are scattered unevenly, most of them tiny. The round body is a planet with turbulent bands and storms in amber, rust and cream, a thin glowing rim of air on its lit upper left side, and falls into deep shadow on its lower right.',
      tones: [
        { top: '#0a1c34', glow: '#4aa8b8', low: '#0c2438' },
        { top: '#1c1238', glow: '#c0689a', low: '#24163c' },
        { top: '#240c14', glow: '#e08048', low: '#30121a' },
      ],
    },
    surfaces: {
      road: {
        is: 'the floor of a corridor used as a race track, seen from exactly above, a long strip: large plates with rivets, arrows down the middle, and along each side a thin light line and an edge striped in two colours',
        keep: `Every plate keeps its size, and all plates are about equally dark. ${ALONG}`,
        like: 'The plates are heavy blue-grey painted steel, worn by years of traffic: fine scratches and dark tyre marks running along the track, chipped paint on the edges, a little oil and dust around the rivets. The arrows are thick amber road paint and the striped edge is yellow and black, both slightly scuffed. The light line is a glowing turquoise strip behind glass.',
        tones: { dark: '#2c3440', light: '#c8c8b0' },
      },
      ground: {
        is: 'the floor beside the track seen from exactly above: square grates in a straight grid, each with seven rounded slots and four bolts',
        keep: `Keep the grid exactly: every frame, slot and bolt stays where it is, perfectly straight and as large as it is. ${EVEN}`,
        like: 'Heavy blue-grey steel grates with bevelled frames, worn bright along the edges, fine scratches, a little rust and dust in the corners, and dark depth with a faint hint of pipes inside the slots.',
        tones: { dark: '#181e2c', light: '#7c8cae' },
      },
      rock: {
        is: 'the wall of a corridor seen exactly from the front. From top to bottom: dark ceiling plates, a pale light strip, a row of upper panels, a row of tall panels (among them lockers with a bar as a handle, dark screens over round buttons, one round window, slotted vents and a door with a small window), a second light strip, and three thick pipes running along the wall behind dark brackets',
        keep: 'Keep the layout exactly: every panel, screen, window, door, strip, pipe and bracket stays where the template has it and as large as it is; all rows stay perfectly level and straight, and the wall is equally bright from the left edge to the right edge.',
        like: 'A grand old starship, lived in and cared for. The panels are enamelled steel in blue-grey with bevelled edges, rivets, worn paint and small stencilled stripes. The lockers have a leather-wrapped orange handle. The dark screens glow, one with a turquoise wave, one with a ringed planet, over round brass buttons. The round window is a brass porthole into a green water tank with swaying plants. The slotted panels are air vents. The door has a warm lit window. The second light strip is turquoise. The pipes are copper, silver and blue, with joints, valves and scratches.',
        tones: { dark: '#1c2432', light: '#a8b8c8' },
      },
      inner: {
        is: 'the outside of the same place seen exactly from the front: plates laid in rows like bricks, some with an inset panel, a few with slots or a small mark',
        keep: `Keep every plate and joint exactly where it is: the rows stay perfectly level and straight. All plates are about equally light. ${EVEN}`,
        like: 'Thick pale ivory-grey enamelled steel plates, each slightly different, with rivets along the edges, fine scratches, faint streaks of soot, tiny dents from stardust, and dark joints. The insets are service hatches with small handles.',
        tones: { dark: '#5c6478', light: '#c4ccdc' },
      },
    },
    objects: {
      first: {
        is: 'a stack of three square boxes, one on two',
        like: 'three battered cargo crates of painted metal and wood in ochre, blue and rust red, with corner fittings and straps',
      },
      second: {
        is: 'a jointed arm with a claw, on a base',
        like: 'a robot arm with worn orange enamel, steel joints, cables and a claw, on a base',
      },
      third: {
        is: 'three upright rounded bottles standing together, the middle one tallest',
        like: 'three scuffed gas bottles in green, silver and rust-red steel with brass valves and straps',
      },
      fourth: {
        is: 'a tall, thin open lattice mast with a small light on top',
        like: 'a steel lattice radio mast with small dishes and a red lamp',
      },
      wide: {
        is: 'a wide round body with a flat ring round it, seen far away outside',
        like: 'a planet with soft swirling storm bands in turquoise and cream and rings of many fine golden and dusty bands, falling into shadow at the lower right',
      },
      last: {
        is: 'a round dish tilted upwards on a stand',
        like: 'a dented radar dish of pale steel on a stand, with struts, panel lines and an amber lamp',
      },
    },
  },
  clouds: {
    suits:
      'a track floating high in the open air, with something soft far below and things drifting past: cloud kingdoms, sky castles, dreams, rooftops of mist, rainbow roads',
    sky: {
      is: 'an open sky at the top, a band of light in the middle, and heaped banks of cloud from the middle down to the bottom',
      keep: 'Keep the band of light level across the middle of the picture. No buildings, no islands, no near things.',
      like: 'A joyful bright morning. The sky goes from clear deep blue at the top to pale turquoise, with a few high wispy clouds. Along the middle stand rows of distant, towering cumulus clouds in many sizes, heaped up like cauliflowers with flat hazy feet, cream and white where the light touches them, with soft lavender, peach and pale rose shadows, and a warm golden glow between them. Below, a soft sea of the same heaped cloud tops goes on and on, seen from above, paler and hazier, melting into lilac at the bottom edge. The clouds are natural: torn, billowing, layered shapes with loose painted edges; no round balls, no repeated puffs.',
      tones: [
        { top: '#3c78c4', glow: '#fff0d8', low: '#c8bce0' },
        { top: '#3a5aa8', glow: '#ffd09a', low: '#c090b4' },
        { top: '#1e2458', glow: '#d08ab8', low: '#54488c' },
      ],
    },
    surfaces: {
      road: {
        is: 'a floating road seen from exactly above, a long strip: six columns of tiles, each column another colour, thin lines across at even distances, and a pale border with round studs down each side',
        keep: `Every tile keeps its size. ${ALONG}`,
        like: 'The tiles are thick, polished, slightly translucent glass; from left to right the columns are soft coral, apricot, honey yellow, mint, sky blue and lilac, each tile a little different, with faint swirls and tiny bubbles inside, softly bevelled edges and a gentle painted sheen. The lines across are inlaid white marble. The border is cream marble with fine veins, and each stud is a small golden sun medallion.',
        tones: { dark: '#8a6a90', light: '#fbecd0' },
      },
      ground: {
        is: 'the inside of a cloud seen close by: hundreds of soft overlapping folds and curls',
        keep: `Loose, soft brushwork with natural torn shapes; its shadows are soft and only a little darker than its lights, never dark holes. No perfectly round balls, no lines. ${EVEN}`,
        like: 'Dense, billowing cumulus seen from close by and from exactly above, with creamy white tops, pale lavender-blue hollows and a breath of warm peach here and there. It is thick, dry, white cloud.',
        tones: { dark: '#b8b0d8', light: '#fff8f0' },
      },
      rock: {
        is: 'the side of a floating bridge seen exactly from the front: along the top a plain band in two colours, one above the other; under it a row of hanging scallops between two mouldings; below, tall wall panels, each with a round boss',
        keep: `The colour change in the top band stays exactly where it is. ${RAIL}`,
        like: 'The balustrade of a palace in the clouds. The top band is smooth polished stone, cream above and rose pink below. The scallops are heavy silk swags in rose and white with soft folds and a thin gold fringe. The mouldings are carved, gilded wood. The panels are pale lilac plaster in carved white frames, and each boss is a golden sun.',
        tones: { dark: '#a87898', light: '#fff0dc' },
      },
    },
    objects: {
      first: {
        is: 'a heaped cloud, wider than it is tall',
        like: 'a natural heaped cumulus cloud with billowing, torn edges, creamy white on top and soft lavender and peach underneath',
      },
      second: {
        is: 'another heaped cloud, of another shape',
        like: 'a second heaped cumulus cloud of another shape, in the same colours',
      },
      third: {
        is: 'a striped hot-air balloon with a basket',
        like: 'a hot-air balloon of patched silk in red, orange and golden yellow with ropes, a wicker basket and small pennants',
      },
      fourth: {
        is: 'a small floating island with a tree and a little house',
        like: 'a small floating island with lush green turf hanging over the edge, wild flowers, a tree in pale salmon blossom, a cottage with a crooked tiled roof and a warm lit window, and crumbling brown rock below that narrows to a point',
      },
      wide: {
        is: 'a wide floating island with a many-towered castle on it',
        like: 'a wide floating island of green turf and brown rock with a weathered cream stone castle with coral and golden tiled roofs, tall lit windows, ivy and small flags',
      },
      last: {
        is: 'a tall tower standing on a cloud',
        like: 'a tall cream stone tower with a golden tiled roof and lit windows, standing on a cloud',
      },
    },
  },
  space: {
    suits:
      'a glowing track through dark emptiness, with a few huge things drifting far apart: outer space, the deep sea, the inside of a computer, a night of giant lanterns',
    sky: {
      is: 'dark emptiness with small lights scattered over it, a long veil of mist across the middle, one large round body and a small one beside it',
      keep: 'Keep the large body and the small one where they are and as large as they are. No other large bodies, no sun, no star with long rays.',
      like: 'Deep layered veils, filaments and dark dust lanes in violet, magenta and rose with a few touches of teal, glowing softly from within, and fading into near-black indigo towards the top edge and the bottom edge. Thousands of stars of very different sizes are scattered unevenly, most of them tiny. The large body is a planet with swirling blue and white storm bands and a thin glowing blue rim of air on its lit upper left side, falling into deep shadow on its lower right. The small one is a cratered tan moon.',
      tones: [
        { top: '#140c34', glow: '#a05ac8', low: '#1a1040' },
        { top: '#06202e', glow: '#48b0b8', low: '#082838' },
        { top: '#240a20', glow: '#e0705c', low: '#30102a' },
      ],
    },
    surfaces: {
      road: {
        is: 'a glowing road seen from exactly above, a long strip: dark square panels with thin bright seams, a thin line down the middle with arrows, and a row of small round lights down each side',
        keep: `Every panel keeps its size, and all panels are about equally dark. ${ALONG}`,
        like: 'The panels are thick, dark, smoky violet glass set in a slim metal frame, each a little different, with faint star dust and fine scratches inside and softly bevelled edges. The seams glow violet from below. The middle line and the arrows are bright turquoise light under glass. The edge is dark brushed metal with bolts, and each round light is a softly glowing pink lamp in a metal rim.',
        tones: { dark: '#1c1438', light: '#b088e8' },
      },
      inner: {
        is: 'the rock of a huge drifting boulder seen close by: broken stone with dark cracks and small crystals',
        keep: EVEN,
        like: 'Rugged, ancient violet-grey stone, chipped and pitted, with natural broken edges, fine cracks, small worn craters, gravel and dust lying in the hollows, and small clusters of clear glowing turquoise crystal growing out of the cracks here and there.',
        tones: { dark: '#30264c', light: '#9c88c0' },
      },
      rock: {
        is: 'the side of a floating road seen exactly from the front: along the top a plain band in two colours, one above the other; under it a row of plates, each with a small light; below, large dark plates, each with a tall glowing strip and four bolts',
        keep: `The colour change in the top band stays exactly where it is. ${RAIL}`,
        like: 'The top band is smooth enamelled metal, white above and bright turquoise below. The plates are painted violet steel with bevelled edges, rivets, fine scratches and worn paint at the corners. The small lights are pink and the strips violet: glowing lamps behind thick glass.',
        tones: { dark: '#241a48', light: '#d0d8f4' },
      },
    },
    objects: {
      first: {
        is: 'a large, round, uneven boulder',
        like: 'a rugged, irregular asteroid of ancient grey-violet stone with craters, chips, cracks and dust',
      },
      second: {
        is: 'a large boulder with crystals growing out of it',
        like: 'a violet asteroid with clear, glowing turquoise crystals growing out of it',
      },
      third: {
        is: 'a small body with two flat wings and a dish',
        like: 'a satellite wrapped in crinkled gold foil, with two deep blue solar wings in a fine grid, struts and a white dish',
      },
      fourth: {
        is: 'a wide ring round a tall tower',
        like: 'a space station of ivory and lilac enamelled metal, a wide ring round a tall tower, with panel lines, struts, rows of warm lit windows and a red beacon',
      },
      wide: {
        is: 'a huge round body with a flat ring round it',
        like: 'a planet with soft swirling storm bands in blue and white, and rings of many fine dusty rose and cream bands, falling into shadow at the lower right',
      },
      last: {
        is: 'a huge round body',
        like: 'a planet with turbulent bands and storms in amber, rust and cream, falling into shadow at the lower right',
      },
    },
  },
};

/** The liquid racers race on, and that lies beside the streets of a city. */
export const WATER: SurfaceTemplate = {
  is: 'the surface of clear water seen from exactly above, with a loose net of light on it',
  keep: `No foam, no splashes, no bed, no fish, no shore. ${EVEN}`,
  like: 'Clear blue-green water, deep and rich in colour, with soft painted ripples and a loose, broken net of pale light in lines of very different thickness, some sharp, some melting away, and small glints.',
  tones: { dark: '#0c6f8a', light: '#8fe6e0' },
};
