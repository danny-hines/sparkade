// DEV-only first look at the V2 racer: /?dev=racing2. `&seed=` picks the
// course, `&ride=kart|moto|jetski|runner|plane|hover|mount|swimmer` the way of
// moving (keys 1 to 8 switch), `&beast=` which animal the player rides in the last
// two, `&place=land|city|ship|clouds|space` where it runs,
// `&race=1|2|3` how hard it is, `&auto=1` lets it drive itself, `&w=640`
// the width the 3D is drawn at, `&cup=1` the whole game (the built-in racing
// game's story, from `&level=` on), `&look=` another look of that place: `standin` as it
// was before it was painted, `skycity` the clouds as a city in the sky.
// Its art is read from `public/racing2-look` (a link into the git-ignored experiments
// folder) or `&art=<url>`; stand-ins until real paintings are made.
// Stripped from production builds via the DEV gate in app.tsx.
import { useEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { AudioSys, GameHost, GameLoop, InputBroker, Renderer, WorldCanvas } from '@sparkade/engine';
import type { RacingSpec } from '@sparkade/shared';
import {
  CreatureSound,
  HOVER_SHEET,
  Race,
  racing2Archetype,
  SETTING_IDS,
  toRacing2Spec,
  WAY_IDS,
  WAYS,
  type CraftSheet,
  type SceneArt,
  type SettingId,
  type WayId,
} from '@sparkade/archetypes';
import { RACING2_BEASTS, RACING2_WHEELED, isRacing2Creatures } from '@sparkade/shared';

const ART = '/racing2-look';

const RIDES = [...WAY_IDS.filter((id) => !isRacing2Creatures(id)), 'hover', 'mount', 'swimmer'] as (
  WayId | 'hover'
)[];
const NAMES: Partial<Record<string, string>> = { mount: 'animal', swimmer: 'sea animal' };
const HELP: Record<(typeof RIDES)[number], string> = {
  kart: 'KART: hold Q while turning to slide, let go for a push · X boost',
  moto: 'MOTORCYCLE: lean early, brake with S for tight bends · Q knee down · X boost',
  jetski: 'JET SKI: it only turns while you hold Z · Q digs in · jumps fill the boost · X boost',
  runner: 'RUNNER: up jumps · hold X to sprint while your breath lasts',
  plane: 'PLANE: up climbs, down dives (that gains speed) · rings push · Q banks hard · X boost',
  hover: 'HOVER: Q slides · X boost',
  mount: 'ANIMAL: up leaps · hold X to gallop flat out, but it tires',
  swimmer: 'SEA ANIMAL: hold down to dive, let go to leap · leap through the hoops · X burst',
};

async function loadArt(
  base: string,
  ride: WayId | null,
  place: SettingId,
  look: string,
  beast: string,
): Promise<SceneArt> {
  const picture = async (name: string) => {
    const response = await fetch(`${base}/${name}`);
    if (!response.ok) throw new Error(`${name}: ${response.status}`);
    const image = new Image();
    image.src = URL.createObjectURL(await response.blob());
    await image.decode();
    return image;
  };
  // Every place has its own folder, and one picture for whatever is raced on,
  // unless that is water; open land also has a trail to run on.
  const surface = ride ? WAYS[ride].surface : 'road';
  const at = `${place}${look}/`;
  const waterLook = look === '-standin' ? look : '';
  const { things, ...info } = (await (await fetch(`${base}/${at}art.json`)).json()) as Pick<
    SceneArt,
    | 'haze'
    | 'horizon'
    | 'skyTall'
    | 'bodies'
    | 'wraps'
    | 'wide'
    | 'light'
    | 'city'
    | 'liquid'
    | 'ownWater'
  > & { things?: Omit<NonNullable<SceneArt['things']>, 'picture'> };
  const track =
    surface === 'water'
      ? `${info.ownWater ? at : ''}water${waterLook}.jpg`
      : `${at}${place === 'land' ? surface : 'road'}.jpg`;
  // Those with wheels have a picture of where they are beside their own.
  const animal = !!ride && isRacing2Creatures(ride);
  const wheeled = !!ride && RACING2_WHEELED.includes(ride);
  const own = animal ? `beast-${beast}` : `${wheeled ? 'rolling' : 'ride'}-${ride}`;
  const racers = ride ? `${own}.${wheeled || animal ? 'webp' : 'png'}` : 'rear.png';
  const [sky, road, ground, rock, inner, props, craft, pad, bits, water] = await Promise.all(
    [
      `${at}sky.jpg`,
      track,
      `${at}ground.jpg`,
      `${at}rock.jpg`,
      `${at}${place === 'land' ? 'rock' : 'inner'}.jpg`,
      `${at}props.png`,
      racers,
      'pad.png',
      'bits.png',
      ...(place === 'city' && surface !== 'water' ? [`water${waterLook}.jpg`] : []),
    ].map(picture),
  );
  const sheet = ride
    ? ((await (await fetch(`${base}/${own}.json`)).json()) as CraftSheet)
    : HOVER_SHEET;
  const wheels = wheeled ? await picture(`${own}-wheels.webp`) : null;
  const depths = ride === 'swimmer' ? await picture(`${own}-map.webp`) : null;
  // A place with a city of its own has more pictures: its towers and its things.
  const towers = info.city && place === 'clouds' ? await picture(`${at}towers.jpg`) : null;
  return {
    ...(towers ? { towers } : {}),
    ...(things ? { things: { ...things, picture: await picture(`${at}things.png`) } } : {}),
    sky: sky!,
    road: road!,
    ground: ground!,
    rock: rock!,
    inner: inner!,
    props: props!,
    craft: craft!,
    pad: pad!,
    bits: bits!,
    ...(water ? { water } : {}),
    ...(wheels ? { wheels } : {}),
    ...(depths ? { depths } : {}),
    sheet,
    ...info,
  };
}

export function Racing2LabScreen(): ComponentChildren {
  const ref = useRef<HTMLCanvasElement>(null);
  const [error, setError] = useState('');
  const asked = new URLSearchParams(location.search).get('ride') as (typeof RIDES)[number];
  const ride = RIDES.includes(asked) ? asked : 'hover';
  const wanted = new URLSearchParams(location.search).get('place') as SettingId;
  const place = SETTING_IDS.includes(wanted) ? wanted : 'land';
  // Driving itself, for filming and timing, it has the whole screen.
  const bare = new URLSearchParams(location.search).get('auto') === '1';
  const beasts = isRacing2Creatures(ride) ? RACING2_BEASTS[ride] : [];
  const named = new URLSearchParams(location.search).get('beast') ?? '';
  const beast = beasts.find((id) => id === named) ?? beasts[0];
  const go = (what: 'ride' | 'place' | 'beast', to: string) => {
    const query = new URLSearchParams(location.search);
    query.set(what, to);
    location.search = query.toString();
  };
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const query = new URLSearchParams(location.search);
    const input = new InputBroker();
    input.attach(window);
    let loop: GameLoop | null = null;
    let trial: Race | null = null;
    let host: GameHost | null = null;
    // In a cup the game sounds by itself; a race alone only has its animal's feet.
    const audio = new AudioSys();
    const sound = beast && query.get('cup') !== '1' ? new CreatureSound(beast) : null;
    sound?.attach(audio);
    const under = new WorldCanvas(canvas);
    let gone = false;
    const pick = (e: KeyboardEvent) => {
      audio.resume();
      const n = '1234567890'.indexOf(e.key);
      if (RIDES[n]) go('ride', RIDES[n]);
      if (e.key === 'Enter') location.reload();
    };
    window.addEventListener('keydown', pick);
    loadArt(
      query.get('art') ?? ART,
      ride === 'hover' ? null : ride,
      place,
      query.get('look') ? `-${query.get('look')}` : '',
      beast ?? '',
    )
      .then(async (art) => {
        if (query.get('cup') === '1') {
          const { spec } = (await (await fetch('/api/games/golden-racing')).json()) as {
            spec: RacingSpec;
          };
          if (gone) return;
          const race = (seed: number) => ({ ...art, skyTall: art.skyTall ?? 0.25, seed });
          const seed = Number(query.get('seed') ?? 7);
          host = new GameHost({
            canvas,
            spec: toRacing2Spec(spec),
            archetype: racing2Archetype({
              ...art,
              ride,
              place,
              ...(beast ? { beasts: [beast] } : {}),
              races: { level1: race(seed), level2: race(seed + 1), level3: race(seed + 2) },
              startAt: Number(query.get('level') ?? 1) - 1,
            }),
            input,
            likeness: null,
            volumes: { musicVol: 0.5, sfxVol: 0.5, uiVol: 0.5 },
            ...(bare ? { attract: true } : {}),
            callbacks: {
              onQuit: () => location.reload(),
              onVolumesChanged: () => {},
              initialScores: [],
              submitScore: async () => [],
            },
          });
          (window as unknown as { __host: unknown }).__host = host;
          host.start();
          return;
        }
        if (gone) return;
        const renderer = new Renderer(canvas, true);
        const width = Number(query.get('w') ?? 1024);
        const game = new Race(art, {
          seed: Number(query.get('seed') ?? 7),
          level: (Number(query.get('race') ?? 2) - 1) as 0,
          autopilot: query.get('auto') === '1',
          ride,
          place,
          width,
          height: Math.round((width * 600) / 1024),
        });
        under.show(game.scene.canvas);
        const render = () => {
          game.render();
          renderer.clearThrough();
          game.drawHud(renderer.ctx);
        };
        trial = game;
        (window as unknown as { __racer: unknown }).__racer = game;
        loop = new GameLoop({
          update: (dt: number) => {
            game.update(dt, input.poll());
            sound?.update(game);
          },
          render,
        });
        if (query.get('stop') !== '1') {
          // Building the land keeps the page busy: draw once, then start.
          render();
          requestAnimationFrame(() => requestAnimationFrame(() => !gone && loop?.start()));
        }
      })
      .catch((e: Error) => setError(e.message));
    // The cabinet's graphics memory is small, and a page left behind keeps its
    // share until told to let go: a few reloads in a row used it all up.
    const leave = () => {
      gone = true;
      loop?.stop();
      host?.dispose();
      under.show(null);
      trial?.scene.dispose();
      sound?.stop();
    };
    window.addEventListener('pagehide', leave);
    return () => {
      leave();
      window.removeEventListener('pagehide', leave);
      window.removeEventListener('keydown', pick);
      input.detach(window);
    };
  }, []);
  return (
    <div style="position:fixed;inset:0;z-index:50;display:flex;flex-direction:column;align-items:center;justify-content:center;background:#000;overflow:hidden">
      <div
        style={`position:relative;width:min(100vw, (100vh - ${bare ? 0 : 56}px) * 1024 / 600);aspect-ratio:1024/600`}
      >
        <canvas
          ref={ref}
          style="position:absolute;inset:0;width:100%;height:100%;image-rendering:pixelated"
        />
      </div>
      <div
        style={
          `display:${bare && !error ? 'none' : 'flex'};color:#aee9f1;font:12px monospace;padding:4px;gap:4px 10px;` +
          'align-items:center;flex-wrap:wrap;justify-content:center'
        }
      >
        {RIDES.map((id, i) => (
          <button
            key={id}
            onClick={() => go('ride', id)}
            style={`font:12px monospace;padding:2px 8px;cursor:pointer;border:1px solid #aee9f1;color:${id === ride ? '#000' : '#aee9f1'};background:${id === ride ? '#aee9f1' : 'none'}`}
          >
            {i + 1} {NAMES[id] ?? id}
          </button>
        ))}
        {beasts.length ? <span>·</span> : null}
        {beasts.map((id) => (
          <button
            key={id}
            onClick={() => go('beast', id)}
            style={`font:12px monospace;padding:2px 8px;cursor:pointer;border:1px solid #9dff9a;color:${id === beast ? '#000' : '#9dff9a'};background:${id === beast ? '#9dff9a' : 'none'}`}
          >
            {id}
          </button>
        ))}
        <span>·</span>
        {SETTING_IDS.map((id) => (
          <button
            key={id}
            onClick={() => go('place', id)}
            style={`font:12px monospace;padding:2px 8px;cursor:pointer;border:1px solid #ffd27a;color:${id === place ? '#000' : '#ffd27a'};background:${id === place ? '#ffd27a' : 'none'}`}
          >
            {id}
          </button>
        ))}
        <span>{error || `${HELP[ride]} · arrows steer · Z go · Enter starts over`}</span>
      </div>
    </div>
  );
}
