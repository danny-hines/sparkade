# platformer2 hero manifest

The `platformer2` archetype draws its hero from one character sheet described by a small
manifest (`HeroManifest`). This page describes the manifest as the code reads and uses it today.
The code is in `packages/archetypes/src/platformer2/`: `manifest.ts` (shape, checks, conversion
from the library files, scale choice, layer list), `load.ts` (loading, size check, compositing,
fallback), `renderer.ts` (drawing) and `animation.ts` (which animation and frame plays).

A manifest is either built at load time from a library body's `body.json` (and optionally a
character's `character.json`), or shipped ready-made, as the built-in hero is
(`builtin-hero.generated.ts`, written by `scripts/platformer2-builtin-hero.mts`). The script builds
the manifest with `heroManifestFromBody`, so the built-in hero carries the body's fist points, and
it stops if `shoot`, `run-shoot` or `jump-shoot` lacks a fist on any frame.
`parseHeroManifest` checks every manifest and throws `Hero manifest: <reason>` on anything off.

## Fields

All lengths are in sheet pixels at scale 1 (the pixels of `sheet.png`). At scale `s` the sheet
is `s` times larger in each direction, and every length is multiplied by `s`.

| Field                  | Type and check                       | Meaning                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ---------------------- | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `version`              | must be `1`                          | Manifest format version.                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `id`                   | non-empty string                     | Names the hero in messages and in the playtest page.                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `frame.width`          | positive integer, px                 | Width of one sheet cell.                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `frame.height`         | positive integer, px                 | Height of one sheet cell.                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `frame.anchorX`        | number, `0 <= anchorX <= width`, px  | Column of the body's middle, measured from the cell's left edge. It is placed on the hitbox centre, and the hero is mirrored about it when facing left.                                                                                                                                                                                                                                                                                                                                     |
| `frame.baseline`       | number, `0 <= baseline < height`, px | Row of the lowest foot pixel, measured from the cell's top edge. The bottom edge of this row is placed on the ground.                                                                                                                                                                                                                                                                                                                                                                       |
| `standingHeight`       | positive integer, px                 | Head-to-feet height of the standing figure. Used to choose the sheet scale and for the default run cycle.                                                                                                                                                                                                                                                                                                                                                                                   |
| `scales`               | non-empty array of positive integers | Sheet scales that exist (1 = `sheet.png`, 2 = `sheet@2x.png`, ...). Sorted ascending when parsed.                                                                                                                                                                                                                                                                                                                                                                                           |
| `animations`           | object of animation name to spec     | One spec per animation the sheet has. Names other than the seven below are ignored without error. `idle`, `run` and `jump` are required.                                                                                                                                                                                                                                                                                                                                                    |
| `animations.*.row`     | integer `>= 0`                       | Sheet row of the animation. Rows can be in any order.                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `animations.*.frames`  | positive integer                     | Number of frames. Frame `i` is the cell in column `i` of the row, starting at column 0.                                                                                                                                                                                                                                                                                                                                                                                                     |
| `animations.*.frameMs` | positive integer, milliseconds       | How long each frame shows. Not used by `run` and `run-shoot`, which advance by ground covered (see below).                                                                                                                                                                                                                                                                                                                                                                                  |
| `animations.*.loop`    | boolean                              | `true`: wraps back to frame 0. `false`: holds its last frame.                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `animations.*.fist`    | optional array, one entry per frame  | Where a shot leaves from in each frame: `{ "x", "y" }`, the tip of the aiming fist in the cell's own pixels (from the cell's top-left, `0 <= x <= width`, `0 <= y <= height`), or `null` for a frame without one. See Shots below.                                                                                                                                                                                                                                                          |
| `animations.*.feet`    | optional array, one entry per frame  | `run` and `run-shoot` only; read by captures, never by play. Per frame `{ "x", "y" }`: `x` the middle of the planted (ground-contact) foot's contact patch, as a position like `anchorX`, or `null` when no foot is within 4 px of the baseline; `y` the row of the frame's lowest opaque pixel, like `baseline`, or `null` for an empty cell. Omitted: measured from the sheet together with `runCycle` when it can be. The game reports them in world units as `heroFootX` / `heroFootY`. |
| `runCycle`             | optional number `> 0`, px            | Ground one run cycle (two strides) covers. Omitted: measured from the sheet when the renderer is created, if the sheet is already loaded and a canvas is available; otherwise `2.25 * standingHeight`.                                                                                                                                                                                                                                                                                      |

The parser also throws if `frame`, `scales` or `animations` is missing, if any animation spec is
not an object, or if a field has the wrong type. For `fist` it throws if it is not an array, if
its length is not the animation's `frames`, or if an entry is neither `null` nor a point inside
the cell. A `fist` whose entries are all `null` is dropped, the same as leaving it out; a point's
other keys are dropped.

## Sheet layout

One row per animation, frames left to right from column 0, every cell `frame.width * s` by
`frame.height * s` pixels at scale `s`. The source rectangle for frame `f` of an animation is
`x = f * width * s`, `y = row * height * s`. Cells past an animation's frame count are unused.

The sheet a manifest needs at scale `s` (`heroSheetSizeNeeded`) is as many columns as the
longest animation has frames, by as many rows as the highest `row + 1`.

## Animations and fallbacks

The seven animation names are `idle`, `run`, `jump`, `attack`, `shoot`, `run-shoot` and
`jump-shoot`. `pickHeroAnimation` (in `animation.ts`) chooses one from the game state each fixed
step: `attack` while a melee attack is active; while the shot pose shows or a charge is held,
`jump-shoot` in the air, `run-shoot` when running, else `shoot`; otherwise `jump` in the air,
`run` when running, else `idle`.

A missing optional animation plays another one in its place (`heroAnimationSpec`):

| Animation    | Required | Plays instead when missing |
| ------------ | -------- | -------------------------- |
| `idle`       | yes      | (manifest is rejected)     |
| `run`        | yes      | (manifest is rejected)     |
| `jump`       | yes      | (manifest is rejected)     |
| `attack`     | no       | `idle`                     |
| `shoot`      | no       | `idle`                     |
| `run-shoot`  | no       | `run`                      |
| `jump-shoot` | no       | `jump`                     |

Switching to a different animation starts it from frame 0. Animations other than the run show
frame `floor(elapsed / frameMs)`, wrapping when `loop` is true and holding the last frame when it
is false. `run` and `run-shoot` (when looping) do not use `frameMs`: they advance by distance,
one full cycle of frames per `runCycle` sheet pixels of ground at the drawn scale, so the legs
keep pace with the ground and stop when the hero stops. Switching between `run` and `run-shoot`
keeps the stride phase.

## Drawing

Each draw is one `drawImage` of one cell (plus a mirror transform when facing left); no pixels
are read during play. The hero's feet point (the hitbox's bottom centre) is snapped to a whole
canvas pixel first. Then, at sheet scale `s` and `p` canvas pixels per world unit:

- the cell's left edge is `anchorX * s / p` world units left of the feet, so the anchor column
  sits on the feet;
- the cell's top edge is `(baseline + 1) * s / p` above the feet, so the bottom of the baseline
  row sits on the ground and anything below it hangs below the ground line;
- the cell is drawn `width * s / p` by `height * s / p` world units.

Facing left, the same cell is mirrored about the vertical line through the feet. The anchor
column stays on the same x, and the `width - anchorX` pixels that were right of it are drawn to
its left.

## Shots

In `platformer2` a shot (blaster or thrown) starts at the fist of the frame drawn on the step it
is fired. The shared game asks the hero renderer through the hero seam's optional
`muzzle(state, dt)` method (`PlatformerHeroRenderer` in `platformer/game.ts`), with the hero state
as it will be once the shot has fired (`shotPoseT` set, the shot's facing). The sheet renderer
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
PNG embedded in the bundle. Its sheet is size-checked too. `loadHeroOrBuiltin` throws only if the
built-in hero also fails. The game never plays a blank hero because of a bad sheet.

In the dev playtest page, `&arch=platformer2` plays the built-in hero; adding `&body=<id>` and
optionally `&character=<pipeline>/<name>` loads that body or character from
`/api/dev/body-library/<id>/`.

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
