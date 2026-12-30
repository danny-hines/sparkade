// Dev-only playtest harness (http://localhost:5173/?dev=playtest&arch=hshooter):
// boots a golden game (installed with SPARKADE_EXAMPLE_GAMES=1) straight into the real GameHost with a keyboard
// InputBroker — no pipeline, no menu. Pass `&game=<id>` to load a saved game,
// or `&auto=1` to skip cards and run the attract AI for a hands-free visual
// check. Audio is on by default (engine defaults); pass `&mute=1` for silent
// automated runs, and `&track=flat` to swap a platformer's first level for an
// empty test floor. `&arch=platformer2` plays the platformer (golden-platformer
// unless `&game=` names another) with its hero drawn from a player-library
// sheet: the built-in mannequin, or `&body=ninja-01&character=head-edit/short-hair`
// (or just `&body=ninja-01`) read from the dev API's body library; `&style=`
// still picks the play style. `&bout=<folder>` plays a painted fight trial from
// a folder on this computer (src/fighter2-lab.ts). A stored platformer2 game (`&game=<id>`) plays its
// own hero through the play screen's loader (src/platformer2-hero.ts), unless
// `&body=` swaps in a library hero. DEV-gated in app.tsx (stripped from prod).
import { useEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { GameHost, InputBroker } from '@sparkade/engine';
import {
  runtimeArchetypes,
  adventureStyleExample,
  shooterStyleExample,
  platformerStyleExample,
  builtinHeroCharacter,
  chooseHeroSheetScale,
  heroLayerPaths,
  heroManifestFromBody,
  loadHeroOrBuiltin,
  loadHeroSheet,
  platformer2Archetype,
  platformer2HeroTargetPixels,
  toPlatformer2Spec,
  type Archetype,
  type HeroCharacter,
} from '@sparkade/archetypes';
import {
  FIGHTER_COMBAT_PROFILES,
  FIGHTER_STYLE_CATALOG,
  FIGHTER_PROJECTILE_KINDS,
  FIGHTER_PROJECTILE_CATALOG,
  type FighterProjectileKind,
  fighterStyleExample,
  type FighterCombatProfile,
  SHOOTER_PLAY_STYLES,
  ADVENTURE_PLAY_STYLES,
  ADVENTURE_STYLE_CATALOG,
  type AdventurePlayStyle,
  SHOOTER_STYLE_CATALOG,
  type ShooterPlayStyle,
  PLATFORMER_PLAY_STYLES,
  PLATFORMER_STYLE_CATALOG,
  type GameSpec,
  type PlatformerPlayStyle,
  type Platformer2Spec,
  type PlatformerSpec,
  type RuntimeGameSpec,
  isPlatformerFamily,
} from '@sparkade/shared';
import { api } from '../api';
import { RacingTouch } from '../racing-touch';
import { loadLikenessAssets } from '../likeness-assets';
import type { RecordedMusic } from '../recorded-music';
import type { ShooterTrial } from '../shooter2-lab';
import goldenHshooter from '../../../generation/golden/golden-hshooter.json';

const GOLDENS: Record<string, unknown> = { hshooter: goldenHshooter };
const SHOOTER2_KEYS =
  'Shooter V2 · arrows steer · tap left or right twice to roll · S fires · A changes weapon · X speed · Z bomb';
const HSHOOTER2_KEYS =
  'H-Shooter V2 · arrows fly · S fires · hold A for a charged shot · X speed · Z bomb';
const FIGHTER2_KEYS =
  'Painted fight · arrows walk, jump, crouch · S high punch · Z low punch · A high kick · X low kick · Q or W block';
const RACING2_KEYS =
  'Racer V2 · left and right steer · hold Z to go · X boost (a runner holds it to sprint) · S brake · Q drift · up jumps (runners and land animals), hold down to dive (sea animals)';
const ADVENTURE2_KEYS = {
  worlds:
    'Two-worlds adventure · arrows walk · Z swings · X crosses over once you can · A sets the room right · right Shift shows the map',
  hook: 'Hook adventure · arrows walk · Z swings · X throws the hook once you have it · A sets the room right · right Shift shows the map',
};

/** `&level=`: a platformer always opens on its first level, so that one is
 * swapped here for the one asked for (3: the boss room). */
function startingAt(archetype: Archetype, at: number | undefined): Archetype {
  if (!at) return archetype;
  return {
    ...archetype,
    create: (engine, spec) => {
      const game = archetype.create(engine, spec);
      const levels = game as unknown as { enterLevel(ix: number): void };
      const enter = levels.enterLevel.bind(game);
      levels.enterLevel = (ix) => {
        levels.enterLevel = enter;
        enter(ix === 0 ? at : ix);
      };
      return game;
    },
  };
}

/** `&track=flat`: the first level becomes an empty floor with one two-tile
 * step, so a run cycle, a jump and an attack can be judged with nothing in
 * the way. */
function flatPlatformerTrack<T extends RuntimeGameSpec>(spec: T): T {
  if (spec.archetype !== 'platformer' && spec.archetype !== 'platformer2') return spec;
  const [first, ...rest] = spec.levels;
  if (!first) return spec;
  const cols = 100;
  const tiles = Array.from({ length: 15 }, (_, row) =>
    row >= 12
      ? '#'.repeat(cols)
      : row >= 10
        ? '.'.repeat(60) + '#'.repeat(5) + '.'.repeat(cols - 65)
        : '.'.repeat(cols),
  );
  return {
    ...spec,
    levels: [
      {
        ...first,
        name: 'Test track',
        tiles,
        entities: [],
        playerSpawn: { x: 4, y: 11 },
        exit: { x: 96, y: 11 },
      },
      ...rest,
    ],
  };
}

/** platformer2's hero: the built-in mannequin, or a library body (and a
 * character made from it) served by the dev API, composited into one sheet
 * and checked against its manifest. Any failure names the file; the caller
 * falls back to the built-in hero. */
async function loadPlaytestHero(
  spec: PlatformerSpec | Platformer2Spec,
  body: string | null,
  character: string | null,
): Promise<HeroCharacter> {
  if (!body) {
    if (character) throw new Error('`character` needs a `body`');
    return builtinHeroCharacter();
  }
  const segment = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;
  const characterPath = character?.split('/') ?? [];
  if (
    !segment.test(body) ||
    (character && (characterPath.length !== 2 || !characterPath.every((s) => segment.test(s))))
  )
    throw new Error('Use body=<id> and character=<pipeline>/<name>');
  const base = `/api/dev/body-library/${body}`;
  const json = async (path: string): Promise<unknown> => {
    const response = await fetch(`${base}/${path}`);
    if (!response.ok)
      throw new Error(`Body library: ${body}/${path} could not be loaded (${response.status})`);
    return response.json().catch(() => {
      throw new Error(`Body library: ${body}/${path} is not valid JSON`);
    });
  };
  const bodyJson = await json('body.json');
  const characterJson = character
    ? await json(`characters/${character}/character.json`)
    : undefined;
  const manifest = heroManifestFromBody(bodyJson, characterJson);
  const scale = chooseHeroSheetScale(manifest, platformer2HeroTargetPixels(spec));
  const layers = heroLayerPaths(
    bodyJson,
    scale,
    character ? { path: character, json: characterJson } : undefined,
  );
  const sheet = await loadHeroSheet(
    layers.map((path) => `${base}/${path}`),
    { manifest, scale },
  );
  return { manifest, sheet, scale };
}

/** Keep a platformer2 boot (and its hero and track) across style links. */
function platformer2Link(): string {
  const current = new URLSearchParams(location.search);
  if (current.get('arch') !== 'platformer2') return '';
  const keep = new URLSearchParams();
  for (const key of ['arch', 'body', 'character', 'track']) {
    const value = current.get(key);
    if (value) keep.set(key, value);
  }
  return `&${keep}`;
}

export function PlaytestScreen(): ComponentChildren {
  const fighterComparison =
    new URLSearchParams(location.search).has('fighterStyle') ||
    new URLSearchParams(location.search).has('fighterProjectile');
  const fighterLink = (style: string, projectile?: string): string => {
    const params = new URLSearchParams({ dev: 'playtest', fighterStyle: style });
    const game = new URLSearchParams(location.search).get('game');
    if (game) params.set('game', game);
    if (projectile) params.set('fighterProjectile', projectile);
    return `/?${params}`;
  };
  const adventureComparison = new URLSearchParams(location.search).has('adventureStyle');
  const shooterComparison = new URLSearchParams(location.search).has('shooterStyle');
  const comparison =
    fighterComparison ||
    adventureComparison ||
    shooterComparison ||
    new URLSearchParams(location.search).has('style');
  const ref = useRef<HTMLCanvasElement>(null);
  const [error, setError] = useState('');
  const [touch, setTouch] = useState<{ input: InputBroker; host: GameHost; spec: GameSpec } | null>(
    null,
  );
  const [artNote, setArtNote] = useState('');
  /** Places a trial can begin at, as links. */
  const [starts, setStarts] = useState<{ to: string; href: string }[]>([]);
  // The mannequins of `&bout=`: the moves each was dealt, and the next deal.
  const [dealt, setDealt] = useState<{ p: string; o: string; next: string } | null>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const params = new URLSearchParams(location.search);
    let disposed = false;
    let host: GameHost | null = null;
    const input = new InputBroker();
    input.attach(window);

    void (async () => {
      try {
        const projectileKind = params.get('fighterProjectile');
        if (
          projectileKind &&
          !FIGHTER_PROJECTILE_KINDS.includes(projectileKind as FighterProjectileKind)
        )
          throw new Error('Unknown Fighter projectile');
        const fighterStyle =
          params.get('fighterStyle') ?? (projectileKind ? 'rangedControl' : null);
        if (fighterStyle && !FIGHTER_COMBAT_PROFILES.includes(fighterStyle as FighterCombatProfile))
          throw new Error('Unknown Fighter style');
        const style = params.get('style');
        const platformer2 = params.get('arch') === 'platformer2';
        const shooterStyle = params.get('shooterStyle');
        const adventureStyle = params.get('adventureStyle');
        if (adventureStyle && !ADVENTURE_PLAY_STYLES.includes(adventureStyle as AdventurePlayStyle))
          throw new Error('Unknown Adventure play style');
        if (shooterStyle && !SHOOTER_PLAY_STYLES.includes(shooterStyle as ShooterPlayStyle))
          throw new Error('Unknown shooter play style');
        if (style && !PLATFORMER_PLAY_STYLES.includes(style as PlatformerPlayStyle))
          throw new Error('Unknown platformer play style');
        // A painted fight's trial folder brings its own game.
        const bout = params.get('bout')
          ? await (
              await import('../fighter2-lab')
            ).loadFightTrial(
              params.get('bout')!,
              Number(params.get('cast') ?? 1),
              params.get('pick') ?? '',
            )
          : null;
        const gameId =
          params.get('game') ??
          (fighterStyle
            ? 'golden-fighter'
            : adventureStyle
              ? 'golden-adventure'
              : shooterStyle
                ? 'golden-shooter'
                : style || platformer2
                  ? 'golden-platformer'
                  : null);
        const detail = gameId ? await api.getGame(gameId) : null;
        const arch = params.get('arch') ?? 'hshooter';
        if (gameId && !detail?.spec) throw new Error('This game is not ready to play yet.');
        let spec = (bout?.spec ?? detail?.spec ?? GOLDENS[arch]) as RuntimeGameSpec | undefined;
        if (!spec) throw new Error(`Unknown playtest game or archetype: ${gameId ?? arch}`);
        if (fighterStyle) {
          if (spec.archetype !== 'fighter') throw new Error('Fighter comparison requires Fighter');
          spec = fighterStyleExample(spec, fighterStyle as FighterCombatProfile);
          if (projectileKind) {
            spec.player.combatProfile = 'rangedControl';
            spec.fighterStyle = 'rangedControl';
            spec.player.projectile = {
              kind: projectileKind as FighterProjectileKind,
              name: FIGHTER_PROJECTILE_CATALOG[projectileKind as FighterProjectileKind].name,
            };
          }
        }
        if (style && spec.archetype === 'platformer')
          spec = platformerStyleExample(spec, style as PlatformerPlayStyle);
        if (params.get('track') === 'flat' && isPlatformerFamily(spec.archetype))
          spec = flatPlatformerTrack(spec);
        let hero: HeroCharacter | null = null;
        let stored: Archetype | null = null;
        if (spec.archetype === 'platformer2' && gameId && !params.get('body')) {
          // A stored platformer2 game: its own hero and painted ground, loaded
          // exactly as the play screen loads them (plain-head mannequin,
          // reported, if the hero fails).
          const { loadStoredPlatformer2 } = await import('../platformer2-hero');
          const loaded = await loadStoredPlatformer2(gameId, spec, undefined, detail?.assets);
          hero = loaded.hero;
          stored = loaded.archetype;
          setArtNote(
            `platformer2 · stored hero ${hero.manifest.id} · sheet scale ${hero.scale}` +
              (loaded.error ? ` · built-in fallback: ${loaded.error.message}` : ''),
          );
        } else if (platformer2 || spec.archetype === 'platformer2') {
          if (spec.archetype !== 'platformer' && spec.archetype !== 'platformer2')
            throw new Error('platformer2 needs a platformer game');
          const platformerSpec = spec;
          // A hero that fails to load is reported (console and page error)
          // and replaced by the built-in hero, never drawn blank.
          const loaded = await loadHeroOrBuiltin(() =>
            loadPlaytestHero(platformerSpec, params.get('body'), params.get('character')),
          );
          hero = loaded.hero;
          if (spec.archetype === 'platformer') spec = toPlatformer2Spec(spec);
          setArtNote(
            `platformer2 · hero ${hero.manifest.id} · sheet scale ${hero.scale}` +
              (loaded.error ? ` · built-in fallback: ${loaded.error.message}` : ''),
          );
        }
        if (shooterStyle) {
          if (spec.archetype !== 'shooter')
            throw new Error('Shooter comparison requires a vertical shooter');
          spec = shooterStyleExample(spec, shooterStyle as ShooterPlayStyle);
        }
        if (adventureStyle) {
          if (spec.archetype !== 'adventure')
            throw new Error('Adventure comparison requires an Adventure game');
          spec = adventureStyleExample(spec, adventureStyle as AdventurePlayStyle);
        }
        const flight = params.get('flight');
        let shooterV2: Archetype | null = null;
        let recordedMusic: RecordedMusic | undefined;
        let trialStory: ShooterTrial['story'] | undefined;
        const level = params.get('level');
        const startAt = level === 'boss' ? spec.levels?.length : Math.max(0, Number(level) - 1);
        const offerStarts = (places = ['1', '2', '3', 'boss']) => {
          const at = (to: string) => {
            const next = new URLSearchParams(location.search);
            next.set('level', to);
            return `/?${next}`;
          };
          setStarts(places.map((to) => ({ to, href: at(to) })));
        };
        if (stored && gameId && detail) {
          const { loadRecordedMusic } = await import('../recorded-music');
          recordedMusic = await loadRecordedMusic(gameId, detail.assets);
          stored = startingAt(stored, startAt);
          offerStarts();
        }
        if (spec.archetype === 'fighter2' && gameId && detail) {
          const { loadRecordedMusic } = await import('../recorded-music');
          shooterV2 = await (
            await import('../stored-fighter2')
          ).storedFighter2Archetype(gameId, undefined, startAt);
          recordedMusic = await loadRecordedMusic(gameId, detail.assets);
          offerStarts();
          setArtNote(FIGHTER2_KEYS);
        }
        if ((spec.archetype === 'shooter2' || spec.archetype === 'hshooter2') && gameId && detail) {
          // A stored painted shooter: its own art and music, as the play screen
          // loads them.
          const { loadRecordedMusic } = await import('../recorded-music');
          shooterV2 =
            spec.archetype === 'shooter2'
              ? await (
                  await import('../stored-shooter2')
                ).storedShooter2Archetype(gameId, undefined, startAt)
              : await (
                  await import('../stored-hshooter2')
                ).storedHShooter2Archetype(gameId, undefined, startAt);
          recordedMusic = await loadRecordedMusic(gameId, detail.assets);
          offerStarts();
          setArtNote(spec.archetype === 'shooter2' ? SHOOTER2_KEYS : HSHOOTER2_KEYS);
        }
        if (spec.archetype === 'racing2' && gameId && detail) {
          const { loadRecordedMusic } = await import('../recorded-music');
          shooterV2 = await (
            await import('../stored-racing2')
          ).storedRacing2Archetype(gameId, undefined, Math.min(2, startAt));
          recordedMusic = await loadRecordedMusic(gameId, detail.assets);
          offerStarts(['1', '2', '3']);
          setArtNote(RACING2_KEYS);
        }
        if (spec.archetype === 'adventure2' && gameId && detail) {
          const { loadRecordedMusic } = await import('../recorded-music');
          shooterV2 = await (
            await import('../stored-adventure2')
          ).storedAdventure2Archetype(
            gameId,
            undefined,
            level === 'boss' ? spec.quest.areas.length : startAt,
          );
          recordedMusic = await loadRecordedMusic(gameId, detail.assets);
          offerStarts();
          setArtNote(ADVENTURE2_KEYS[spec.quest.idea]);
        }
        if (flight) {
          if (spec.archetype !== 'shooter')
            throw new Error('A flight trial needs a vertical shooter');
          const lab = await import('../shooter2-lab');
          // The painting has its own light: no flat tint over it.
          spec.lighting = 'none';
          const trial = await lab.loadShooterTrial(flight, {
            ship: Number(params.get('ship')) || undefined,
            enemies: Number(params.get('enemies')) || undefined,
            startAt,
          });
          shooterV2 = lab.shooterV2Archetype(trial.art);
          recordedMusic = trial.music;
          trialStory = trial.story;
          offerStarts();
          setArtNote(SHOOTER2_KEYS);
        }
        if (bout) {
          recordedMusic = bout.music;
          setArtNote(FIGHTER2_KEYS);
          if (bout.dealt) {
            const next = new URLSearchParams(location.search);
            next.set('cast', String(bout.dealt.number + 1));
            next.delete('pick');
            setDealt({ ...bout.dealt.names, next: `/?${next}` });
          }
        }
        const likeness = bout
          ? { head12: null, head16: null, portrait: bout.portrait }
          : gameId && detail
            ? await loadLikenessAssets(gameId, detail.assets)
            : null;
        if (likeness) Object.assign(likeness, trialStory);
        const actionRun = params.get('actionRun');
        if (actionRun && spec.archetype === 'platformer' && likeness) {
          const response = await fetch(
            `/api/dev/platformer-actions/${encodeURIComponent(actionRun)}`,
          );
          if (!response.ok) throw new Error('Action experiment could not be loaded');
          const experiment = (await response.json()) as {
            style: string;
            mode: string;
            error: string | null;
            poses: Record<string, string>;
          };
          if (experiment.style === spec.playStyle) {
            if (experiment.error) throw new Error(experiment.error);
            const actions = await Promise.all(
              Object.entries(experiment.poses).map(async ([pose, src]) => {
                const image = new Image();
                image.src = src;
                await image.decode();
                return [pose, image] as const;
              }),
            );
            likeness.platformerPoses = {
              ...likeness.platformerPoses,
              ...Object.fromEntries(actions),
            };
            spec.actionPoseVersion = 1;
            setArtNote(
              `${experiment.mode === 'live' ? 'Live generated' : 'Mock'} action poses · ${actionRun}`,
            );
          }
        } else if (comparison && !platformer2)
          setArtNote(
            fighterComparison
              ? 'Shared roster artwork. Confirm hits to chain; counter and pulse kits reuse combat poses.'
              : adventureComparison
                ? 'Authored Adventure comparisons with shared artwork. Arrows move, Z attacks, S uses the tool, X interacts, A resets puzzles, Right Shift opens the map.'
                : shooterComparison
                  ? 'Authored shooter comparisons with shared craft artwork. X selects the signature weapon; Y fires, B bombs, A changes speed.'
                  : 'Controller comparison with shared base artwork. New games generate mechanic-specific action poses.',
          );
        if (disposed) return;
        host = new GameHost({
          canvas,
          spec,
          archetype:
            bout?.archetype ??
            shooterV2 ??
            stored ??
            (hero ? platformer2Archetype(hero) : runtimeArchetypes[spec.archetype]),
          input,
          likeness,
          recordedMusic,
          attract: params.get('auto') === '1',
          volumes:
            params.get('mute') === '1'
              ? { musicVol: 0, sfxVol: 0, uiVol: 0 }
              : { musicVol: 0.7, sfxVol: 0.8, uiVol: 0.4 },
          callbacks: {
            onQuit: () => {},
            onVolumesChanged: () => {},
            initialScores: [],
            submitScore: async () => [],
          },
        });
        if (spec.archetype === 'racing') setTouch({ input, host, spec });
        host.start();
        // Dev-only inspection point for deterministic input replay and canvas diagnostics.
        (window as Window & { sparkadePlaytest?: GameHost }).sparkadePlaytest = host;
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : 'Playtest failed to load.');
      }
    })();

    return () => {
      disposed = true;
      host?.dispose();
      delete (window as Window & { sparkadePlaytest?: GameHost }).sparkadePlaytest;
      input.detach(window);
    };
  }, []);
  return (
    <div
      class="playtest-screen"
      style="display:flex;flex-direction:column;align-items:center;width:100vw;min-height:100dvh;justify-content:center;background:#000"
    >
      {fighterComparison && (
        <nav
          style="display:flex;gap:20px;padding:12px;font:14px monospace"
          aria-label="Fighter play styles"
        >
          {FIGHTER_COMBAT_PROFILES.map((style) => (
            <a key={style} style="color:#aee9f1" href={fighterLink(style)}>
              {FIGHTER_STYLE_CATALOG[style].name}
            </a>
          ))}
        </nav>
      )}
      {fighterComparison && (
        <nav
          aria-label="Fighter projectiles"
          style="display:flex;gap:18px;padding:4px 12px 12px;font:13px monospace"
        >
          {FIGHTER_PROJECTILE_KINDS.map((kind) => (
            <a key={kind} style="color:#ffc77a" href={fighterLink('rangedControl', kind)}>
              {FIGHTER_PROJECTILE_CATALOG[kind].name}
            </a>
          ))}
        </nav>
      )}
      {adventureComparison && (
        <nav
          style="display:flex;gap:20px;padding:12px;font:14px monospace"
          aria-label="Adventure play styles"
        >
          {ADVENTURE_PLAY_STYLES.map((style) => (
            <a key={style} style="color:#aee9f1" href={`/?dev=playtest&adventureStyle=${style}`}>
              {ADVENTURE_STYLE_CATALOG[style].name}
            </a>
          ))}
        </nav>
      )}
      {shooterComparison && (
        <nav
          style="display:flex;gap:20px;padding:12px;font:14px monospace"
          aria-label="Shooter play styles"
        >
          {SHOOTER_PLAY_STYLES.map((style) => (
            <a key={style} style="color:#aee9f1" href={`/?dev=playtest&shooterStyle=${style}`}>
              {SHOOTER_STYLE_CATALOG[style].name}
            </a>
          ))}
        </nav>
      )}
      {comparison && !fighterComparison && !shooterComparison && !adventureComparison && (
        <nav
          style="display:flex;gap:20px;padding:12px;color:white;font:14px monospace"
          aria-label="Platformer play styles"
        >
          {PLATFORMER_PLAY_STYLES.map((style) => (
            <a
              key={style}
              style="color:#aee9f1"
              href={`/?dev=playtest&style=${style}${new URLSearchParams(location.search).has('actionRun') ? `&actionRun=${encodeURIComponent(new URLSearchParams(location.search).get('actionRun')!)}` : ''}${platformer2Link()}`}
            >
              {PLATFORMER_STYLE_CATALOG[style].name}
            </a>
          ))}
        </nav>
      )}
      {starts.length > 0 && (
        <nav
          style="display:flex;gap:18px;padding:4px 12px;font:13px monospace"
          aria-label="Where to begin"
        >
          {starts.map(({ to, href }) => (
            <a key={to} style="color:#ffc77a" href={href}>
              {to === 'boss' ? 'Boss' : `Level ${to}`}
            </a>
          ))}
        </nav>
      )}
      {dealt && (
        <div style="color:#e8e4f4;font:13px/1.7 monospace;padding:8px 12px;text-align:center">
          <div>
            <b style="color:#7fe0e8">You</b> {dealt.p}
          </div>
          <div>
            <b style="color:#ff9f86">Rival</b> {dealt.o}
          </div>
          <a style="color:#ffc77a" href={dealt.next}>
            Deal new moves
          </a>
        </div>
      )}
      {artNote && <div style="color:#aab3d5;font:12px monospace;padding-bottom:6px">{artNote}</div>}
      {error ? (
        <div style="color:#ff6170;font:20px monospace">{error}</div>
      ) : (
        <canvas
          ref={ref}
          style={
            comparison
              ? `image-rendering:pixelated;width:min(1024px,100vw,calc((100vh - ${fighterComparison ? 104 : 64}px) * 1.706667));height:auto;aspect-ratio:1024/600`
              : 'image-rendering:pixelated;width:min(1024px,100vw,calc(100dvh * 1.706667));height:auto;aspect-ratio:1024/600'
          }
          tabIndex={0}
        />
      )}
      {touch?.spec.archetype === 'racing' && (
        <RacingTouch
          input={touch.input}
          host={touch.host}
          traversal={touch.spec.identity?.traversal}
        />
      )}
    </div>
  );
}
