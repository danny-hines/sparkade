# platformer2 hero manifest

The `platformer2` archetype draws its hero from one character sheet described by a small
manifest (`HeroManifest`). This page describes the manifest as the code reads and uses it today.
The code is in `packages/archetypes/src/platformer2/`: `manifest.ts` (shape, checks, conversion
from the library files, scale choice, layer list), `load.ts` (loading, size check, compositing,
fallback), `renderer.ts` (drawing, shot origin), `animation.ts` (which animation and frame plays)
and `stride.ts` (run cycle length and run-frame feet, measured from the sheet).

A manifest is either built at load time from a library body's `body.json` (and optionally a
character's `character.json`), or shipped ready-made, as the built-in hero is
(`builtin-hero.generated.ts`, written by `scripts/platformer2-builtin-hero.mts`). The script builds
the manifest with `heroManifestFromBody`, so the built-in hero carries the body's fist points, and
it stops if `shoot`, `run-shoot` or `jump-shoot` lacks a fist on any frame. It then measures
`runCycle` and the `run` and `run-shoot` `feet` from the finished sheet (`stride.ts`, the same
measurement the game makes at load) and writes them into the manifest.
`parseHeroManifest` checks every manifest and throws `Hero manifest: <reason>` on anything off.

## Fields

All lengths are in sheet pixels at scale 1 (the pixels of `sheet.png`). At scale `s` the sheet
is `s` times larger in each direction, and every length is multiplied by `s`.

| Field                  | Type and check                       | Meaning                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ---------------------- | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `version`              | must be `1`                          | Manifest format version.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `id`                   | non-empty string                     | Names the hero in messages and in the playtest page.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `frame.width`          | positive integer, px                 | Width of one sheet cell.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `frame.height`         | positive integer, px                 | Height of one sheet cell.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `frame.anchorX`        | number, `0 <= anchorX < width`, px   | Column of the body's middle, measured from the cell's left edge. It is placed on the hitbox centre, and the hero is mirrored about it when facing left.                                                                                                                                                                                                                                                                                                                                                                                          |
| `frame.baseline`       | number, `0 <= baseline < height`, px | Row of the lowest foot pixel, measured from the cell's top edge. The bottom edge of this row is placed on the ground.                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `standingHeight`       | positive integer, px                 | Head-to-feet height of the standing figure. Used to choose the sheet scale and for the default run cycle.                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `scales`               | non-empty array of positive integers | Sheet scales that exist (1 = `sheet.png`, 2 = `sheet@2x.png`, ...). Sorted ascending when parsed.                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `animations`           | object of animation name to spec     | One spec per animation the sheet has. Names other than the seven below are ignored without error. `idle`, `run` and `jump` are required.                                                                                                                                                                                                                                                                                                                                                                                                         |
| `animations.*.row`     | integer `>= 0`                       | Sheet row of the animation. Rows can be in any order.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `animations.*.frames`  | positive integer                     | Number of frames. Frame `i` is the cell in column `i` of the row, starting at column 0.                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `animations.*.frameMs` | positive integer, milliseconds       | How long each frame shows, for `idle` and `shoot`. Not used by the run cycle, the jump arc or the attack, which have their own clocks (see Which frame shows).                                                                                                                                                                                                                                                                                                                                                                                   |
| `animations.*.loop`    | boolean                              | For the animations timed by `frameMs`: `true` wraps back to frame 0, `false` holds the last frame. The run cycle follows the stride only when `loop` is `true`.                                                                                                                                                                                                                                                                                                                                                                                  |
| `animations.*.fist`    | optional array, one entry per frame  | Where a shot leaves from in each frame: `{ "x", "y" }`, the tip of the aiming fist in the cell's own pixels (from the cell's top-left, `0 <= x <= width`, `0 <= y <= height`), or `null` for a frame without one. See Shots below.                                                                                                                                                                                                                                                                                                               |
| `animations.*.feet`    | optional array, one entry per frame  | Read for `run` and `run-shoot` only, and only by captures, never by play. Per frame `{ "x", "y" }`: `x` the middle of the planted (ground-contact) foot's contact patch, as a position like `anchorX` (`0 <= x <= width`), or `null` when no foot is within 4 px of the baseline; `y` the row of the frame's lowest opaque pixel, like `baseline` (`0 <= y < height`), or `null` for an empty cell. Omitted: measured from the sheet together with `runCycle` when it can be. The game reports them in world units as `heroFootX` / `heroFootY`. |
| `runCycle`             | optional number `> 0`, px            | Ground one run cycle (two strides) covers. Omitted: measured from the sheet when the renderer is created, if the sheet is already loaded and a canvas is available; otherwise `2.25 * standingHeight`.                                                                                                                                                                                                                                                                                                                                           |

The parser also throws if `frame`, `scales` or `animations` is missing, if any animation spec is
not an object, or if a field has the wrong type. For `fist` and `feet` it throws if the value is
not an array, if its length is not the animation's `frames`, or if an entry is out of the ranges
above (a `fist` entry must be `null` or a point; a `feet` entry must be an object whose `x` and
`y` are each `null` or a number in range). A `fist` whose entries are all `null` is dropped, the
same as leaving it out; extra keys on a point or foot are dropped.

## Sheet layout

One row per animation, frames left to right from column 0, every cell `frame.width * s` by
`frame.height * s` pixels at scale `s`. The source rectangle for frame `f` of an animation is
`x = f * width * s`, `y = row * height * s`. Cells past an animation's frame count are unused.

The sheet a manifest needs at scale `s` (`heroSheetSizeNeeded`) is as many columns as the
longest animation has frames, by as many rows as the highest `row + 1`.

## Animations and fallbacks

The seven animation names are `idle`, `run`, `jump`, `attack`, `shoot`, `run-shoot` and
`jump-shoot`. A missing optional animation plays another one in its place (`heroAnimationSpec`):

| Animation    | Required | Plays instead when missing |
| ------------ | -------- | -------------------------- |
| `idle`       | yes      | (manifest is rejected)     |
| `run`        | yes      | (manifest is rejected)     |
| `jump`       | yes      | (manifest is rejected)     |
| `attack`     | no       | `idle`                     |
| `shoot`      | no       | `idle`                     |
| `run-shoot`  | no       | `run`                      |
| `jump-shoot` | no       | `jump`                     |

One exception (`airAttackStandIn`, applied by the renderer): on a body without `attack`, a melee
attack in the air or while a landing shows keeps the jump arc (`jump`) instead of floating the
upright `idle` figure; on the ground it shows `idle`, as the table says (the game holds the hero
still there).

The animation logic is in `animation.ts`; the sheet renderer runs it once per fixed game step
(`step`), from the hero state the shared game reports. Nothing in it changes movement.

## Choosing the animation

`pickHeroAnimation` takes the first that applies:

1. `attack` while a melee attack runs (`meleeT > 0`), in the air or on the ground.
2. While the shot pose shows or a charge is held: `jump-shoot` in the air or while a landing
   shows, `run-shoot` when `moving` or `running` is true, else `shoot`.
3. `jump` in the air or while a landing shows.
4. `run` when any of `moving`, `running` or `fromAttack` is true.
5. `idle`.

`moving` is today's platformer rule for its own run cycle: a direction held and more than a crawl
of speed. Two flags extend it, so that `idle` shows only once the hero has stopped with nothing
held:

- `running` (`keepsRunning`): on the ground, with a direction held and any speed (slowing through
  a reversal); or with a direction held and no speed straight after a run-cycle step that had
  speed (a reversal passing through zero; against a wall this is one step); or with nothing held
  while the speed is above 0 and falling, after a run cycle or the jump arc (coasting to a stop).
  Standing still, or being carried at a steady speed with nothing held, stays `idle`.
- `fromAttack` (`runsFromAttack`): the step a ground attack ends with a direction held. The game
  holds the hero still until the attack is over and applies the direction only from the next
  step, so this shows the run instead of one step of `idle`. If the held direction is the other
  way, the hero is drawn facing it on this step already. Against a wall this is one step.

The shot branch uses the same `moving` or `running`, so firing while the hero slows to a stop or
turns round shows `run-shoot` in step with the run (`running` counts a `run-shoot` step as a run
cycle, so a hero coasting or reversing in it keeps running), and the standing `shoot` shows only
once the speed is 0 with nothing held. It leaves out `fromAttack`: a shot on the step a ground
attack ends shows `shoot`.

## Which frame shows

Switching to a different animation starts it from frame 0, except where noted.

- **Run cycle** (`run`, `run-shoot`, when `loop` is true): advanced by distance, not time. Each
  step adds the ground covered over the ground of one cycle (`runCycle` sheet pixels at the drawn
  scale), and the frame is `floor(phase * frames)`, so every frame covers an equal share of the
  ground, the legs slow with the hero and stop when it stops. Switching between `run` and
  `run-shoot` keeps the phase. A run cycle that follows `jump` or `jump-shoot` starts at phase
  0.125 (`RUN_FROM_LANDING_PHASE`, the library run's contact pose); one that follows `attack`
  starts at 0.375 (`RUN_FROM_ATTACK_PHASE`, the wide planted stride that matches the strike); in
  those two cases the step's own ground is added on top. From anything else it starts at phase 0
  and that step's ground is not counted.
- **Jump arc** (`jump`, `jump-shoot`): the frame comes from where the hero is in the arc, never a
  timer. Heights here are in the hero's game height (hitbox height plus the 2 world-unit ground
  overlap), not the sheet's. The six library poses are push-off, rise, top, fall, landing and standing up (frames 0
  to 5; a jump with another frame count spreads the six over its frames). In the air: landing
  when falling and the next step reaches the ground below; push-off while going up, not yet come
  down, and the feet less than half the hero's height above where they left the ground; rise
  while going up more than 0.08 s (by vertical speed over gravity) from the top; top within
  0.08 s of the top, after going up (a fall from a ledge shows the fall pose from the start);
  fall otherwise.
- **Landing**: a touchdown after at least 4 steps in the air keeps the jump arc on the ground for
  a while: the landing crouch, then standing up. The length scales with how hard the hero landed,
  from a fall height (at the last falling speed) of 0.4 hero heights or less, one step each,
  to 1.4 or more, the full length: 6 steps of crouch and 5 of standing up when standing still, 6
  steps of crouch and no standing up when running (`moving`). The length follows `moving` on
  every step, so starting or stopping part way through changes it. An attack, a new shot or a
  charge starting on the ground ends the landing at once; a jump ends it by leaving the ground.
- **Attack**: the frame comes from the game's attack timer (`meleeT`, 0.48 s counting down; the
  attack can hit while `0.2 < meleeT <= 0.36`), not from `frameMs`. Before the hit window the
  frames before the last play in order, each for an equal share (two steps each for five frames);
  from the first step that can hit to the end of the attack the last frame, the strike, holds.
  It is the same on the ground and in the air. When the attack ends the hero goes straight to
  `idle`, `run` or the jump arc.
- **Everything else** (`idle`, `shoot`, and a fallback that plays `idle`): frame
  `floor(elapsed / frameMs)`, wrapping when `loop` is true and holding the last frame when it is
  false.

## Drawing

Each draw is one `drawImage` of one cell (plus a mirror transform when facing left); no pixels
are read during play. The invulnerability flicker skips the draw on the same steps as today's
hero. The hero's feet point (the hitbox's bottom centre, moved down by the 2 world-unit overlap
today's hero art has with the ground cap) is snapped to a whole canvas pixel first. Then, at sheet scale `s` and `p` canvas pixels per world unit:

- the cell's left edge is `anchorX * s / p` world units left of the feet, so the anchor column
  sits on the feet;
- the cell's top edge is `(baseline + 1) * s / p` above the feet, so the bottom of the baseline
  row sits on the ground and anything below it hangs below the ground line;
- the cell is drawn `width * s / p` by `height * s / p` world units.

The facing is the one the game reports (the attack's or shot's facing while one shows), except
on the step a ground attack ends with the other direction held (see Choosing the animation).
Facing left, the same cell is mirrored about the vertical line through the feet. The anchor
column stays on the same x, and the `width - anchorX` pixels that were right of it are drawn to
its left.

## Shots

In `platformer2` a shot (blaster or thrown) starts at the fist of the frame drawn on the step it
is fired. The shared game asks the hero renderer through the hero seam's optional
`muzzle(state, dt)` method (`PlatformerHeroRenderer` in `platformer/game.ts`), with the hero state
as it will be once the shot has fired (`shotPoseT` set, the shot's facing, and the direction held,
which decides whether a slowing or turning hero is still running). The sheet renderer
runs that state through the same step it uses for drawing without keeping the result, so the
frame is the one this step will draw (the shot pose starts on this very step), not the frame
still on screen from the last step. It returns, with feet `(fx, fy)`, sheet scale `s` and `p`
canvas pixels per world unit:

- `x = fx + (fist.x - anchorX) * s / p`, or `fx - (fist.x - anchorX) * s / p` facing left;
- `y = fy - (baseline + 1 - fist.y) * s / p`;

which is where the fist is drawn (before the feet's pixel snap). It returns `null` when the
frame's entry is `null` or the animation showing has no `fist` (including an animation played as
a fallback, such as `idle` for a missing `shoot`). The game then uses its own point, exactly as
without a hero renderer. It also uses its own point when the line from the hero's centre to the
fist crosses a solid tile; a shot whose own point is blocked is not fired, as before. Only the
start moves: direction, speed, damage and rate of fire are unchanged. Shots aimed up start at the
fist too (the library has no aim-up pose). The charge glow is still drawn at the game's own point.

## From `body.json` and `character.json`

`heroManifestFromBody(body, character?)` builds a manifest from the library files (format in
`docs/library/player-bodies.md`) and then runs it through `parseHeroManifest`:

| Manifest field      | From                                                                                                                                                                                                          |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `version`           | always `1`                                                                                                                                                                                                    |
| `id`                | `body.id`; with a character, `<body.id>/<character.pipeline>/<character.name>`                                                                                                                                |
| `frame`             | `body.canvas.width`, `.height`, `.anchorX`, `.baseline`                                                                                                                                                       |
| `standingHeight`    | `body.standingHeight`                                                                                                                                                                                         |
| `scales`            | the positive integer values of `body.scales` (a map of file name to scale); with a character, only those also in `character.scales`                                                                           |
| `animations.<name>` | `row` and `loop` copied; `frames` is the length of the body's `frames` array; `frameMs` rounded to an integer; `fist` from each frame's `tip` (`null` where a frame has none), left out when no frame has one |
| `runCycle`          | never set, so it is measured from the sheet or defaulted                                                                                                                                                      |
| `animations.*.feet` | never set, so it is measured from the sheet or unknown                                                                                                                                                        |

It throws if `body.json` is not an object or has no `canvas` or `animations`, or if
`character.json` is given and is not an object. Of the per-frame data in `body.json`, only `tip`
is used (as `fist`); source columns, head positions and `lift` are not.

## Choosing the sheet scale

`chooseHeroSheetScale(manifest, targetPixels)` picks the scale whose standing figure,
`standingHeight * scale` canvas pixels, is closest to `targetPixels` by ratio (smallest
`|log(standingHeight * scale / targetPixels)|`). On a tie the smaller scale wins. The sheet is
drawn at that scale without resampling: one sheet pixel is one canvas pixel.

The playtest page passes `platformer2HeroTargetPixels(spec)`: today's hero height for the spec
(hitbox height plus the 2 world-unit overlap with the ground cap) in canvas pixels.

## Layers and compositing

`heroLayerPaths(body, scale, character?)` lists the sheet files, bottom first, as paths relative
to the body folder. The file name for a scale is `sheet.png` at 1 and `sheet@<s>x.png` otherwise;
the near-arm layer is `sheet-front.png` / `sheet-front@<s>x.png` and is included only when the
body's `front` map lists that scale.

| Hero                                          | Layers, bottom first                                                         |
| --------------------------------------------- | ---------------------------------------------------------------------------- |
| body alone                                    | body sheet, near-arm sheet                                                   |
| character with `"over": "body"` (`head-edit`) | body sheet, `characters/<pipeline>/<name>/` sheet (the head), near-arm sheet |
| character with `"over": "none"` (`full-edit`) | `characters/<pipeline>/<name>/` sheet only                                   |

Any other value of `over` throws. So a head drawn over the body goes under the near arm, and a
whole-figure character replaces the body. `loadHeroSheet` loads every layer and draws them in
that order, each at the origin, into one canvas the size of the first layer. Play then draws only
that one image. A single layer is used as it is.

## Size check and fallback

Every layer is checked against the manifest before compositing, and the composite after
(`checkHeroSheetSize`). The check reads only the image's width and height, never its pixels: each
must be at least the size the manifest needs at the chosen scale (see Sheet layout). A short
layer fails with a message naming it, for example
`Hero sheet <path> is 400x300 but hero ninja-01 at scale 1 needs at least 1248x994`. A file that
cannot be fetched or decoded also fails with its name.

`loadHeroOrBuiltin` wraps the whole load. If anything throws (a missing or malformed
`body.json` or `character.json`, a manifest the parser rejects, a sheet that cannot be loaded, a
size check), the error is reported with ` (playing the built-in hero instead)` added, through the
page's `reportError` (or `console.error` where there is none), and the built-in hero is loaded
instead: the `mannequin-01` body with its magenta ball head and near-arm layer, at scale 1, from a
PNG embedded in the bundle (a stored game passes the plain-head variant as `fallback` instead; see
Stored platformer2 games). Its sheet is size-checked too. `loadHeroOrBuiltin` throws only if the
built-in hero also fails. The game never plays a blank hero because of a bad sheet.

In the dev playtest page, `&arch=platformer2` plays the built-in hero; adding `&body=<id>` and
optionally `&character=<pipeline>/<name>` loads that body or character from
`/api/dev/body-library/<id>/`.

## Stored platformer2 games

A stored game with `archetype: "platformer2"` keeps the platformer's `game.json` fields
unchanged; only the archetype differs. Its hero is the game's own assets, in `assets/`
beside the other generated art and listed in `assets/manifest.json`:

| Role                      | File                            | Content                                                      |
| ------------------------- | ------------------------------- | ------------------------------------------------------------ |
| `platformer2HeroManifest` | `platformer2-hero.json`         | the `HeroManifest`, as parsed (`mimeType: application/json`) |
| `platformer2HeroSheet1x`  | `platformer2-hero-sheet-1x.png` | the flat sheet at scale 1                                    |
| `platformer2HeroSheet2x`  | `platformer2-hero-sheet-2x.png` | the flat sheet at scale 2                                    |

There is one sheet per scale in the manifest's `scales`, and only scales 1 and 2 have a
role (`PLATFORMER2_HERO_SHEET_ROLES` in `packages/shared/src/constants.ts`). A sheet is
one flat image: no separate layers. The JSON entry is the only non-PNG role
(`generatedGameAssetMimeType`); its `width` and `height` are the scale-1 sheet size the
manifest needs. All three entries share a `promptSha256` (the hash of the manifest JSON).
They are served only by the game's asset route (`/api/games/<id>/assets/<file>`), through
the allowlist `GENERATED_GAME_ASSET_FILES` and the usual integrity check: a file whose
bytes do not match its entry's `sha256` is not served.
The game detail (`GET /api/games/<id>`, and the Portal's own `portal-runtime.ts`) lists
these three roles in its asset flags only for a platformer2 game; every other game's detail
is exactly as before the roles existed.

How the hero was made (body choice, head reference and its crop, boards, retries, borrowed
heads, fallback, paid calls) is recorded in the game's `meta.json` as `platformer2Hero`
(`Platformer2HeroRecord` in `packages/shared/src/types.ts`).

**Writing.** Only `writePlatformer2Hero(assetsDir, archetype, { manifest, sheets,
promptVersion? }, model?)` in `packages/server/src/assets/manifest.ts` (or the same
`storePlatformer2Hero` on a job's open `GameAssetWorkspace`) writes these roles;
`GameAssetWorkspace.store` refuses them. It runs the manifest through `parseHeroManifest`,
requires `sheets` (a `Map` of scale to PNG bytes) to hold exactly the manifest's scales, and
checks each sheet is a PNG at least `heroSheetSizeNeeded` for its scale, before writing
anything. It then writes the sheets and the JSON, and replaces any earlier hero entries in
`manifest.json` atomically.

**The roles are platformer2-only.** Kiosk builds older than these roles drop a game's whole
art when its asset manifest lists a role they do not know, so the roles must never appear
in a game of any other archetype. `platformer2HeroRoleProblem` (in
`packages/shared/src/asset-manifest.ts`) is checked by `writePlatformer2Hero` (the
`archetype` argument), by `GameFiles.publish` (the staged `game.json` against the staged
asset manifest, before the atomic rename), and by the cloud bundle check
(`validateBundle`).

**Validation.** `validateGameSchema('platformer2', spec)` checks the spec against the
platformer's schema with its archetype set aside, and `diagnosticsForSpec` lints it as the
platformer it plays as. Platformer2 stays out of `ARCHETYPE_IDS`: nothing offers it, a kiosk
cannot ask the cloud for one, and the cabinet does not publish one to the cloud
(`publishExisting`; the library hides the publish action). In menus it shows as a Platformer.

**Cloud bundles.** The cabinet's and the Portal's bundle checks (`validateBundle`,
`validatePortalBundle`) accept any type in `runtimeArchetypes`, so both install a platformer2
bundle with its hero data (JSON) and recorded music (WAV); the Portal's native layer downloads
and serves those two file kinds beside PNG (`CloudPolicy.asset`). Both name the same list to
the cloud with each job (`CloudGenerationInput.playableArchetypes`, from
`playableArchetypeIds`), and with each estimate request (`playable=`). The cloud makes a
Platformer job as platformer2 only when the job's list names it and
`SPARKADE_PLATFORMER2_KIOSKS` is on in the site's environment
(`apps/site/lib/kiosk-platformer2.ts`); off by default. Kiosk builds before this refuse a
platformer2 bundle ("requires a cabinet update" / "requires a Sparkade app update"), which is
why the cloud makes one only for a kiosk that named the type. The Portal's native layer fetches
a game's files through `CloudPolicy.cloudRequest`, which allows the same three file kinds.

**Playing.** The play screen, the library demo and the dev playtest page (`&game=<id>`) load
the hero with `loadStoredPlatformer2` (`packages/web/src/platformer2-hero.ts`, imported on
demand through `packages/web/src/stored-platformer2.ts`, so games of other archetypes never
fetch the platformer2 code): it reads `platformer2-hero.json`, parses it, picks the scale
with `chooseHeroSheetScale(manifest, platformer2HeroTargetPixels(spec))`, loads that scale's
sheet and checks it with `checkHeroSheetSize`, then boots `platformer2Archetype(hero)`.

**Fallback.** Any failure (a missing, truncated or undecodable file, a rejected manifest, a
sheet too small) goes through `loadHeroOrBuiltin`: the error is reported with the file's
name and ` (playing the built-in hero instead)`, and the game plays the plain-head built-in
mannequin (`loadBuiltinPlainHero`, `builtin-hero-plain.generated.ts`): the same body and
manifest as the dev built-in, with the head ball shaded in the mannequin's own greys instead
of magenta. A stored game never shows the magenta head or a blank hero.

`scripts/platformer2-handmade-game.mts --data <dir>` writes such a game with no model calls
(the golden platformer with the plain-head mannequin as its hero) and prints its id.

## Example

A manifest for a body with only the three required animations and the attack, shipped at two
scales:

```json
{
  "version": 1,
  "id": "example-01",
  "frame": { "width": 156, "height": 142, "anchorX": 78, "baseline": 141 },
  "standingHeight": 116,
  "scales": [1, 2],
  "animations": {
    "idle": { "row": 0, "frames": 1, "frameMs": 1000, "loop": true },
    "run": { "row": 1, "frames": 8, "frameMs": 83, "loop": true },
    "jump": { "row": 2, "frames": 6, "frameMs": 219, "loop": false },
    "attack": { "row": 3, "frames": 5, "frameMs": 208, "loop": false }
  },
  "runCycle": 264
}
```

Its sheet at scale 1 must be at least 8 columns by 4 rows of cells: 1248 by 568 pixels, and
2496 by 1136 at scale 2. Shooting plays `idle`, shooting while running plays `run`, and shooting
in the air plays `jump`. With a target of 240 canvas pixels it uses scale 2 (232 px tall); with a
target of 150 it uses scale 1 (116 px).
