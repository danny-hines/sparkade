# Player body library: clip prompts and intake

Bodies for the player library are generated once, outside game generation. A body is one still
image plus a few short clips animated from that still. `scripts/body-library-lab.mts` turns the
clips into sprite sheets with a head anchor on every frame.

Three conventions make the clips machine-readable. Keep them in every prompt:

| Convention     | Value                                                       | Why                                                        |
| -------------- | ----------------------------------------------------------- | ---------------------------------------------------------- |
| Background     | flat pure green `#00FF00`                                   | keyed out; green is avoided everywhere on the figure       |
| Head           | smooth featureless magenta `#FF00FF` ball                   | tracked per frame for head position and size, then removed |
| Outfit colours | blue main garments, yellow trim, otherwise black/white/gray | each colour band is recoloured independently at runtime    |

Headwear (helmets, hoods, hats) is left off on purpose. It would hide the marker, and it belongs
in a separate layer drawn over the player's head.

## 1. Still

Replace `{THEME}`. Ask for 16:9 landscape at the highest resolution offered.

```text
Full-body character design for a side-scrolling video game, strict side view in profile, facing right. A {THEME}, caught mid-run: the front leg reaches forward with the heel just touching down, the back leg is stretched behind, the arms swing opposite the legs, and the torso leans slightly forward.

The head is replaced by a smooth, featureless, matte, bright magenta (#FF00FF) ball, like a blank mannequin head. No face, no hair, no helmet, no hat, no raised hood, and nothing overlapping the ball. A short neck is visible below it.

Stylized proportions, about three and a half heads tall: a large head ball, sturdy limbs, big hands and feet.

The outfit uses a limited colour scheme so it can be recoloured later. The main garments are saturated pure blue. Trim, belts and accessories are saturated yellow. Everything else is black, white or gray. No green, magenta, pink or purple anywhere on the figure. The hands are gloved and no bare skin shows.

Art style: clean 2D game sprite, flat cel shading with two or three tones per colour, a bold dark outline and crisp edges. No gradients, no texture, no glow, no motion blur.

Background: one flat, solid, pure green (#00FF00) fill, like a green screen. No floor, no shadow, no scenery, no text. The whole figure is in frame, centred, about 50 percent of the frame height, with its feet about four fifths of the way down the frame and empty margin on every side.
```

Image models tend to fill the frame whatever the prompt says. If the figure is larger than that,
place the unchanged image, scaled down uniformly, on a larger flat `#00FF00` canvas so it matches
the framing above. The run needs room below the feet and the jump needs room above the head.

Themes for the first round:

- `plain light-gray crash-test dummy with yellow joint markers` (the waiting-room character)
- `space ranger in a sleek armoured flight suit`
- `ninja in a wrapped gi with a sash and arm wraps`
- `street brawler in a sleeveless vest and cargo trousers`: replace the last sentence of the
  colour paragraph with `The arms are bare, painted in one flat mid-tan skin tone.` This one tests
  skin handling.

### Template body

The `full-edit` pipeline in section 6 redraws the whole figure, so its body should carry no
costume for the model to copy. For the theme `mannequin`, use this phrase exactly, without
expanding it:

```text
plain artist's mannequin with a smooth, featureless body
```

and replace the whole outfit paragraph (the one that starts "The outfit uses a limited colour
scheme") with:

```text
The body is one plain matte light gray all over, like an unpainted mannequin. No clothing of any kind: no belt, no gloves, no boots, no wraps, no seams, no markings, no logos. The hands are simple bare mannequin hands and the feet are simple bare mannequin feet, in the same gray. The arm and the leg farther from the camera are a clearly darker gray than the near ones, so the two sides can be told apart. No green, magenta, pink or purple anywhere on the figure.
```

Everything else in the still prompt stays, and every clip prompt is used as written.

Reject a still and regenerate if any of these fail:

- strict side view, facing right, both feet and both hands visible
- the head is a plain magenta ball with nothing on it
- no green or magenta on the body, and the background is one flat green
- the figure has clear margin on all four sides

## 2. Clips

Each clip starts from the approved still as its first frame. Settings: 16:9, 720p or higher,
5 to 8 seconds, no audio. A tool that only makes longer clips is fine: the action may repeat, and
the processor uses the first jump and the first punch. If the tool offers a seamless-loop option or an end frame, use the loop
option (or set the end frame to the still) for the run clip only.

Append this to every clip prompt:

```text
Strict side view, facing right, for the whole clip. The magenta ball head stays a smooth featureless ball: no face ever appears. The outfit, colours, proportions and flat cel-shaded style stay exactly as in the image. The background stays one flat solid green. No floor, no shadow, no dust, no scenery, no text, no cuts.
```

**run.mp4**

```text
The character from the image runs in place, like a side-scrolling game hero on a treadmill. A steady, even running cycle that repeats: clear alternating strides, knees driving forward, arms pumping opposite the legs. The camera is locked, so the figure stays centred at exactly the same size from the first frame to the last.
```

**idle.mp4**

A three-quarter view is wanted here: the figure turns partly toward the camera as it stops. The
processor keeps one still frame from this clip, so the figure only has to stop and hold the pose.

```text
The character from the image slows to a stop within the first second and settles into a relaxed standing pose in three-quarter view, turned partly toward the camera: feet planted, knees soft, arms loose at the sides, hands open. It then holds that pose, standing still, for the rest of the clip. The camera is locked and the figure stays the same size.
```

For this clip, replace the first sentence of the shared ending with: `Three-quarter view once
the figure has stopped.`

Idle is a single frame on purpose. Video models do not hold a steady, subtle breath (asking for
"subtle" freezes the figure and "clearly visible" inflates the chest), and every extra frame is
one more for a character pipeline to redraw consistently. The same goes for every held stance,
`shoot` included. `--hold-frames 6` brings the loop back, and `--idle-travel` then sets how far
the head moves in it.

**jump.mp4**

```text
The character from the image makes one jump in place: it crouches briefly, springs straight up with the knees tucked and the arms swinging back and down, hangs at the top, falls with the legs extending, lands on both feet with the knees bending to absorb the landing, and stands. One jump only. The hands stay below the shoulders the whole time and never touch or pass in front of the head ball. The camera stays level and keeps the whole figure in frame at the same size.
```

**attack.mp4** (optional)

```text
The character from the image plants its feet and throws one fast straight punch with the front arm, fully extended forward, then pulls the arm back and returns to a ready stance. One punch only. The camera is locked and the figure stays the same size.
```

If the tool takes a negative prompt:

```text
face, eyes, hair, helmet, camera movement, zoom, pan, floor, ground, shadow, scenery, extra people, text, motion blur, painterly, 3D render, morphing, extra limbs, turning toward the camera, changing outfit
```

## 3. Intake

Save each body in its own folder under `data/experiments/body-library/inbox/`:

```text
data/experiments/body-library/inbox/
  ninja-01/
    still.png
    run.mp4
    idle.mp4
    jump.mp4
    attack.mp4      (optional)
    meta.json       (only for a body with bare skin: {"skin": true})
```

Dark amber trim and deep skin shadow are the same colour, so the processor only looks for skin on
a body whose `meta.json` says it has some.

Then build the sheets and the review page:

```bash
npx tsx scripts/body-library-lab.mts
```

Keep the raw clips. Sheets are rebuilt from them whenever the processing changes.

### Near arm over the head

The runtime draws the player's head on top of the body, but the arm nearest the camera passes in
front of the chin, face and hair. To keep that, the processor can cut that arm into a second
sheet, `sheet-front.png` (and `@2x`), with the same layout as `sheet.png`. The draw order is
sheet, head, front sheet. The main sheet keeps the arm as well, so a runtime that ignores the
front sheet still draws a whole body.

The arm is found with Meta SAM ("arm" and "hand" masks on each chosen source frame), which is a
paid call: two per frame, about $0.25 for a body with the core and run-and-gun packs. Responses
are stored in `data/experiments/body-library/sam-cache/` and reused on every later run, so only
new or re-picked frames cost anything. Fetch them with:

```bash
npx tsx scripts/body-library-lab.mts --body ninja-01 --sam
```

Without `--sam` the processor only uses stored responses, and a body with none gets no front
sheet. With two arms in view, the near one is the arm with the fist tip in an aiming clip, and
otherwise the arm drawn over the torso. Check the choice in the review page with "Near arm over
head" ticked and the head size turned up.

## 4. Brief for a local agent

For an agent running on this machine that can generate images and video from a start image and
can read and write this repository. Point it here with a theme, for example:
`Follow section 4 of docs/library/player-bodies.md for the theme "ninja".`

**Boundaries**

- Write only inside `data/experiments/body-library/`: your clips under `inbox/<id>/`, and what
  the processor writes under `bodies/<id>/`. That folder is not tracked by git.
- Do not create, edit or delete any other file in the repository, and do not run git commands.
- Run `scripts/body-library-lab.mts` exactly as it is in this checkout. If you work in a copy
  of the repository, copy the script and this document from here before each run. Do not patch
  the script: write what you would change, and why, in `inbox/<id>/notes.md`.
- Do not pass `--sam`. The front layer in section 3 is added afterwards on the owner's machine.
- Do not edit, crop, upscale or re-encode a clip after generating it. The only change allowed to
  a still is the re-framing described in section 1.

**Steps**

1. Expand the theme into one costume phrase of at most twelve words. Body and clothing only:
   never headwear, hair or a face.
2. Pick the body id: the theme as a lowercase slug plus the next unused two-digit number, for
   example `ninja-01`. Create `data/experiments/body-library/inbox/<id>/`.
3. Generate the still with the prompt in section 1, replacing `{THEME}` with the costume phrase.
   Check it against the reject list in section 1. Regenerate on any failure, at most three
   times. Save the approved image as `still.png`.
4. Generate `run.mp4`, `idle.mp4` and `jump.mp4` with the prompts in section 2, each with the
   shared sentence appended and `still.png` as the first frame. 16:9, at least 720p, 5 to 8
   seconds, no audio. Use a seamless loop for the run clip if available.
5. Save `prompts.txt` in the same folder with the exact prompts and settings used. If the body
   shows bare skin, also save `meta.json` containing `{"skin": true}`.
6. Run the processor for this body from the repository root:

   ```bash
   npx tsx scripts/body-library-lab.mts --body <id>
   ```

7. Read `data/experiments/body-library/bodies/<id>/body.json`.
   - If `ok` is `true`, the body is done.
   - Otherwise `redo` maps a clip name to the faults found in it. Regenerate only those clips,
     replace the files, and run step 6 again. At most two rounds.
   - If `redo` contains `still`, the outfit broke the colour convention. Start again from
     step 3 under a new id and leave the old folder in place.
8. Report the id, whether it passed, any faults left in `redo`, and how many generations were
   used. Do not delete failed attempts.

If shell commands are not available, stop after step 5 and say so.

**Adding a pack to an existing body** (section 5), for example
`Follow section 4 of docs/library/player-bodies.md to add the run-and-gun pack to ninja-01.`
Skip steps 1 to 3. Use that body's existing `still.png` as the first frame, generate only the
pack's clips into the same `inbox/<id>/` folder, append their prompts to `prompts.txt`, then
continue from step 6. Leave the body's existing clips untouched unless `redo` names them.

Entries in `warnings` that are not also in `redo` are informational and need no action.

## 5. Packs

Section 2 is the core pack every body has. A pack adds the states one kind of game needs, and a
game can only use a body that has the packs its mechanics call for.

The processor decides how to cut a clip from its file name:

| File name starts with                                   | Treated as                                                |
| ------------------------------------------------------- | --------------------------------------------------------- |
| `run`, `walk`                                           | a looping cycle; variants are stride-matched to `run.mp4` |
| `jump`                                                  | one jump, cut by the height of the feet                   |
| `idle`, `shoot`, `aim`, `crouch`, `block`, `wall-slide` | a held stance: one still frame                            |
| anything else                                           | a one-shot action                                         |

### Run-and-gun pack

For games where the player fires a projectile while moving. Every clip starts from `still.png`
and takes the shared ending from section 2.

| File             | Game states it feeds     |
| ---------------- | ------------------------ |
| `run-shoot.mp4`  | `runShoot1`, `runShoot2` |
| `shoot.mp4`      | `shoot`, and a side idle |
| `jump-shoot.mp4` | `jumpShoot`              |

The aiming arm must lock in place early and stay there. The processor lines the run-shoot strides
up with the plain run so the game can switch between them mid-stride, and records the fist tip
on every frame as the point a shot leaves from. Charging a shot is an effect drawn at that point,
not a separate clip.

**run-shoot.mp4**

```text
The character from the image runs in place, like a side-scrolling game hero on a treadmill, while aiming straight ahead. Within the first half second the arm nearest the camera swings up and locks straight out in front of the chest, level with the shoulder, fist pointing to the right. That same arm then stays locked there, perfectly steady and horizontal, for the rest of the clip: the arms never swap. The other arm stays tucked, bent at the waist, and never swings forward. The legs keep a steady, even running cycle that repeats: clear alternating strides, knees driving forward. The camera is locked, so the figure stays centred at exactly the same size from the first frame to the last.
```

**shoot.mp4**

```text
The character from the image slows to a stop within the first second and stands in strict side view, feet planted shoulder-width apart, knees soft. It raises the arm nearest the camera straight out in front of the chest, level with the shoulder, fist pointing to the right, and holds it there, steady and horizontal, for the rest of the clip. The other arm stays bent at its side. It keeps breathing gently the whole time and never freezes into a still image. It never turns toward the camera: the chest and feet keep pointing to the right of the frame. The camera is locked and the figure stays the same size.
```

**jump-shoot.mp4**

```text
The character from the image makes one jump in place while aiming straight ahead. Before it leaves the ground, the arm nearest the camera locks straight out in front of the chest, level with the shoulder, fist pointing to the right, and it stays locked there through the whole jump and the landing. The character crouches briefly, springs straight up with the knees tucked, hangs at the top, falls with the legs extending, lands on both feet with the knees bending to absorb the landing, and stands. One jump only. The other hand stays below the shoulder, and neither hand ever touches or passes in front of the head ball. The camera stays level and keeps the whole figure in frame at the same size.
```

## 6. Character pipelines

A library body has a magenta ball where the head goes. `scripts/character-lab.mts` turns a body
and a player's photo into the player's animated sprite, through one of several pipelines. Every
pipeline takes the same inputs and writes the same outputs, so they can be compared in the
review page and, later, chosen by id from server settings.

```bash
npx tsx scripts/character-lab.mts --body ninja-01 --player sam=path/to/photo.jpg
```

```bash
npx tsx scripts/character-lab.mts --body ninja-01 --player sam=path/to/photo.jpg --pipeline full-edit --character "a pirate captain in a long dark red coat"
```

| Pipeline    | What the model draws                    | What is kept                                       |
| ----------- | --------------------------------------- | -------------------------------------------------- |
| `head-edit` | only the head, on the body's own frames | the head, layered over the untouched library body  |
| `full-edit` | the whole character: head and outfit    | the whole figure; the body is only a pose template |

Both work the same way up to the last step:

1. The body's chosen source frames are laid out eight to a board, one animation per board where
   it fits, with the photo in the corner, and the image-edit model redraws the board.
2. The run cycle goes first. A crop of its result (the head, or the whole figure for
   `full-edit`) is added to every other board as a second reference.
3. Each result is checked and the board is tried again, up to three times, when a frame has no
   head, has magenta left, has a head facing backwards, or draws its heads far too large or
   small. SAM's "face" mask gives the facing and the size. `full-edit` also checks that the
   outline below the head still matches the template, that no colours appear that the first
   board does not have, and that the template's own body was not left showing (all of it, or
   only the darker far arm and leg). `--tries N` changes the number of attempts.
4. What is kept is carried onto the sprite canvas through the frame mapping in `body.json` and
   written to `bodies/<id>/characters/<pipeline>/<name>/sheet.png` (and `@2x`), with
   `character.json` holding per-frame measurements and warnings.

`head-edit` keeps only the patch of new pixels that grows from where the ball was, so the
library body, its recolouring and its animation are untouched, and anything else the model
changed is discarded. It also evens out head size between boards. `full-edit` has no untouched
body to fall back on: what the model draws is the sprite.

The review page lists each result under Head as "made: name (pipeline)". A body with the core
and run-and-gun packs is 7 boards: about a minute and $0.10 with no retries (one image call at
a cent and one SAM call per board). Model results are stored in the character's `work/` folder
and reused while the board sent is unchanged; `--redo` ignores them.

Known limits:

- A pose that shows the body's back can get the back of the head.
- `full-edit` on a costumed body picks up that costume: the ninja's wraps and sash leak into
  some boards. On `mannequin-01` nothing leaks.
- `full-edit` can re-pose a figure or drop a frame, most often on the run-and-shoot board,
  where it lowers the aiming arm. The checks flag it; retries do not always fix it.
- An outfit close to the mannequin's own grays (a white suit with gray boots) is the hard case
  for `full-edit`: the model leaves some boards bare or half dressed. A coloured outfit on the
  same body came out clean.
- Nothing checks for a part of the outfit going missing or for an accessory changing shape,
  only for colours being added and for the template showing through.
