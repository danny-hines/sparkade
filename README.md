# Sparkade

A self-hosted arcade cabinet that **generates its own SNES-era games** from an optional photo of
the player (their likeness becomes the hero) and a voice prompt. Runs on a dev PC and on its
production target: a Raspberry Pi 3B+ inside a 3D-printed mini cabinet with a 1024×600 display,
USB webcam + mic, and arcade controls on a Zero Delay USB encoder.

Five **built-in games** ship preinstalled with their painted art and recorded music, so the cabinet
is playable out of the box with no API key: The Connectagon (fighter), The Drawing Board
(adventure), Leave It to Jolly (platformer), The Longest High Five and Training Run (shooters). See
[packages/generation/built-ins](packages/generation/built-ins/README.md). Everything except the AI
API calls works fully offline.

---

## Dev quickstart

```bash
npm install
npm run demo      # ← start here: full end-to-end flow with the MOCK provider
                  #    (no API key, no network; serves http://127.0.0.1:8080)
```

Other commands:

```bash
npm run dev       # Vite dev server (http://127.0.0.1:5173, HMR) + tsx-watch API server
npm run verify    # typecheck + eslint + unit tests + full build — must pass cleanly
npm run test:e2e  # Playwright at 1024×600 against demo mode (dev/CI only, never on the Pi)
npm run build     # web shell → packages/web/dist · server/cli → single Node bundles
npm run analyze:repairs # aggregate repair + incident patterns from the local data directory
npm run incidents -- list # review the local generation incident catalog
```

Keyboard controls (default map): **arrows** = d-pad, **X**=A, **Z**=B, **A**=X, **S**=Y,
**Q**=L, **W**=R, **Enter**=START, **Right-Shift**=SELECT. In dev mode the photo step offers a
file-upload fallback and the voice step offers canned transcripts.

**Asset review (dev only):** `http://localhost:5173/?dev=assets` (during `npm run dev`;
`http://127.0.0.1:8080/dev/assets` redirects there) is a tabbed gallery of the entire built-in
sprite library — heroes/ships, enemies, 12 bosses (four per archetype), NPCs, projectiles/pickups,
and 19 tile families including the default set — plus the bitmap font, all 11 procedural backdrops with live parallax,
the ~two-dozen curated palette moods (each with an in-use scene), and the ambient weather overlays
(each animated over a sample backdrop). Switch between the preview palette and any installed game's
palette, zoom, toggle animation, see 3×3 seamless-tiling previews for every tile family, overlay
hero head-slots, and reroll backdrop/weather seeds. Rendered by the real engine code, so what you
review is what ships (`scripts/check-art.mts` and `scripts/check-palettes.mts` validate the data;
this page is for taste).

**Platformer poses lab (dev only):** `http://localhost:5173/?dev=platformer-poses` runs the paid
player-animation experiment separately from full game generation. Upload a reference image to see
three front-idle foundations arrive in parallel before Muse Spark compares their raw high-resolution
edit seeds and normalized sprites directly with the source photo. Eyewear, face/hair, apparent age,
accessories, costume, proportions, pose and technical quality are explicit fail-closed gates; one
bounded three-candidate retry uses Spark's guidance when no foundation passes. A narrowly detected
symmetric white border around an otherwise valid green panel is recovered locally and recorded.
The selected idle seeds a shared neutral side anchor, three camera-side-leg-forward candidates and
three inverse far-side-leg-forward candidates. The page shows every exact generation prompt, both
labeled review boards and judging prompts sent to Muse Spark, its complete structured scoring
responses, all nine A+B pair comparisons, its selected pair (or reject-all decision), and an `A →
side idle → B → side idle` winner preview. The neutral side anchor acts as the third unique animation
frame so subtle limb-depth changes do not read as a stationary wiggle. Four live timing controls
independently tune A, idle-after-A, B, and idle-after-B, with presets for quick comparison. Clear leg
reversal is a fail-closed pairwise requirement; arm reversal is scored separately. A human verdict
can be saved without overwriting Spark's answer, providing
ground truth for false-accept/false-reject analysis. Every prompt, raw/processed image, event and
verdict is retained under the gitignored
`data/experiments/platformer-poses/` directory for comparison. Use
`SPARKADE_PROVIDER=mock SPARKADE_MOCK_FAST=1 npm run dev` for a zero-cost UI pass.
Dev pages that play an example game (`golden-…`) need `SPARKADE_EXAMPLE_GAMES=1` as well, which
installs the six example games beside the built-in ones.
Completed runs can be reopened after a server restart by adding `&run=<run-id>` to the lab URL.

**Fighter poses lab (dev only):** `http://localhost:5173/?dev=fighter-poses` isolates the production
Fighter avatar path without generating a full game. Upload a photo and describe the costume to generate
three identity foundations; Muse Spark selects the strongest anchor before Muse Image edits two fixed
3×2 boards containing twelve movement, attack, defense, damage, and knockout states. The server splits
the boards at deterministic coordinates, labels connected foreground components across the full sheet,
and assigns each component to the cell containing most of its pixels. An owned pose may reclaim up to
64px across its nominal boundary while neighboring components are excluded. Remaining clipped or distant
islands are removed only when one centered fighter is unambiguous; ambiguous cells still fail closed and
receive up to two isolated recovery attempts. Spark then scores every valid state against the same
anchor, requests two alternatives for at most four semantically weak poses, and chooses the final
combination. A selectable twelve-isolated-call mode remains as the comparison baseline. The page shows
the raw boards and normalized cells, both review boards, structured scores, retry evidence, an animated
state preview, and the packed 4×4 runtime atlas. Runs and human verdicts persist under
`data/experiments/fighter-poses/` and can be reopened with `&run=<run-id>`.

Full Fighter game generation applies that sheet pipeline independently to all five roster members.
The happy path uses fifteen identity-foundation images plus ten pose sheets; only mechanically rejected
cells and up to four Spark-identified weak poses per fighter use isolated generation calls. Spark gets
one bounded retry round, after which the highest-scoring locally valid combination wins even if the set
is still rejected. A state with no mechanically valid result reuses the closest valid pose rather than
failing the game. Each completed fighter atlas is checkpointed independently, so a job retry regenerates
only unfinished roster slots. The design pass also locks one shared character aesthetic and exact
player outfit before any presentation or gameplay art is requested. Runtime walking alternates the
idle and walk cells. One additional image call produces a two-panel ladder/boss arena sheet with
premise-specific scenery and background props; the generated environment is optional and falls back
atomically to the stable procedural stage if it cannot be normalized.

To hit the real models, copy `.env.example` to `.env`, set `META_API_KEY`, and use `npm run dev`.
The same key is used for Muse Wonder 1.0, Muse Spark 1.3 Contributor, Muse Voice Transcribe 1.0,
and Muse Image 1.0 and 2.0.

## Releasing changes

For changes that ship to users, follow the [release guide](docs/releases.md) to
identify the required website deployment, Pi update, and Portal APK release.

## Other kiosk hardware: Meta Portal

The standalone [Portal kiosk](apps/portal/README.md) packages the shared shell and
starter games, stores settings and downloaded games on the device, and connects
directly to production for registration and generation. It fits different display
sizes without stretching and supports gamepads with optional touch controls.

For office deployments, follow the [guided Mac setup](docs/portal-setup.md): one
downloadable installer handles ADB, the signed app, boot startup, and production
pairing. The Mac can be disconnected afterward. Developers can still use
`npm run portal:demo` / `npm run portal:install` for the separate bench app.

## Pi install (production)

Flash **Raspberry Pi OS Lite (Bookworm, 64-bit)**, boot, then:

```bash
curl -fsSL https://raw.githubusercontent.com/danny-hines/sparkade/main/install/install.sh | bash
```

The installer is idempotent. It **asks how the cabinet generates games** (the prompt works even
through `curl | bash`). The default, **Sparkade cloud**, writes `SPARKADE_GENERATION_MODE=cloud`
and needs no API key on the cabinet: after reboot, pair it in **Settings → Registration** (below).
The advanced **local** choices (Meta / Anthropic / OpenAI-compatible) write
`SPARKADE_GENERATION_MODE=local` and prompt for that provider's key plus the Meta key required by
Muse Image. Re-running the installer keeps the mode already in `/etc/sparkade/env`; a
non-interactive install defaults to cloud. It also installs X/openbox/chromium/Node 24, temporarily raises swap to 1024 MB for the
build, clones to `/opt/sparkade`, builds, installs the `sparkade` systemd service and CLI, wires
a chosen local provider into `config.json`, configures console-autologin → `startx` → openbox →
Chromium kiosk (with a relaunch loop that waits for the server, so a crash or slow boot never
strands the cabinet), and scopes a sudoers rule to the exact `nmcli` invocations the WiFi settings
screen uses. Set `SPARKADE_REPO=owner/repo` to install a fork; `--force` allows other Debian ARM
boxes. For local generation, Muse Image and Muse Voice Transcribe always run through Meta, so a
non-Meta text provider still needs `META_API_KEY` for generated art and voice. Without it, the six
preinstalled games and mock demo remain playable, but new real-model games cannot publish.

After reboot the cabinet boots straight to the menu: the machine that asks "What should we make?". Useful commands:

```bash
sparkade status | logs -f | doctor | restart
sparkade debug                                      # secure SSH tunnel instructions for Chromium DevTools
sparkade lan on | off | status                      # temporarily expose the web kiosk to the local network
sparkade config set-key META_API_KEY <key>            # local generation only; /etc/sparkade/env (0600)
sparkade config set-provider anthropic [model]        # local generation only (meta|anthropic|compat)
sparkade provider test                                # one tiny paid call per provider
sparkade update                               # pull latest → install (only if deps changed) → build → restart
sparkade backup [file] / backup restore <file>
```

No SSH needed to update: **Settings → System info → Check for updates** runs the same `sparkade update` flow from the cabinet (detached so it survives the service restart), then the kiosk hard-reloads itself.

### Register a kiosk for cloud publishing

Cabinets use `https://sparkade.dev` by default and create their own device credential, so a new
installation does not need a shared API key or an SSH configuration step:

1. On the cabinet, open **Settings → Registration**. It shows a short-lived pairing code.
2. Sign in at `https://sparkade.dev/admin`, enter the code, choose the kiosk name, and select its
   default feed visibility.
3. The cabinet updates automatically to show its registered name. Games published by that cabinet
   use the chosen default.

**Listed** games appear in the public, newest-first feed. **Unlisted** games remain playable and
shareable at their direct `sparkade.dev/p/{id}` URL, and remain visible to administrators. The admin
console can override visibility for an individual game, rename a kiosk, change its future default,
or revoke that kiosk without affecting any other cabinet. Revocation disables future publishing;
register the cabinet again to issue a fresh credential.

`SPARKADE_PUBLIC_ORIGIN` is only needed to target a local or staging portal. The older
`SPARKADE_KIOSK_API_KEY` and `SPARKADE_KIOSK_NAME` settings remain as a temporary migration fallback
for already-configured cabinets.

The Vercel portal uses Neon for games, kiosk registrations, and the waitlist; Vercel Blob for game
assets. `/admin` asks for the password in `SPARKADE_ADMIN_PASSWORD` (at least 16 characters; make it
long and random, though `next dev` accepts any length). Changing it signs out every device. Nothing on
the site links to `/admin`. Kiosks and saved API keys are filed under `SPARKADE_ADMIN_USER_ID`, so keep
that ID the same. Keep all of these server-only.

There are no website accounts. Anyone can browse and play. To let someone make games, create a link
for them at `/admin/friends` with a dollar limit and, if you like, a last day. Opening it signs them in
on that device, with their own library. The limit is checked when a game starts and counts what each
finished game really cost, so the last game can run a little over; failed games do not count. A link
can be topped up, replaced (the old one stops working everywhere), or turned off. Links need
`SPARKADE_INVITE_CODE_SECRET`, and the caps at `/admin/money` still apply to everyone together.

## Cloud generation

The cabinet can offload transcription and generation to Vercel Workflows in the existing
website project. Neon stores jobs and usage; a separate private Blob store holds source media
and checkpoints. Completed games download once and play locally, including offline.
See the [cloud rollout guide](docs/roadmaps/cloud-generation.md) for configuration and recovery.
New Pi installs default to `SPARKADE_GENERATION_MODE=cloud`; older cabinets can add that line to
`/etc/sparkade/env` and run `sudo systemctl restart sparkade`. Generation starts once the cabinet
is registered.

Now and then an order for a picture hangs at Meta (about one in a hundred, held up to two minutes).
A painting that has not come after 35 seconds (45 from `muse-image-1.0`, which is slower) is
ordered once more beside itself; the first to arrive is used and the other is cancelled. A cancelled
order may still be charged, so it is counted as paid. A game gets at most five such second copies, so
a slow day at Meta costs it five cents more and no worse. `SPARKADE_IMAGE_SECOND_REQUEST_MS` in the
site's environment sets another wait, and `0` turns this off.

### Per-kiosk Meta billing

Admins can save named Meta API credentials in **Admin → Kiosks → Meta API credentials**, then
assign a credential to one or more kiosks. Unassigned kiosks use the existing shared key.
Overrides cover cloud text, image, and voice requests; an unavailable override blocks requests
without falling back to shared billing. Existing jobs keep their credential assignment through
retries. Replacing a saved key updates all kiosks and unfinished jobs using that credential.
The console shows daily, weekly, monthly, and tracked lifetime spend for each credential and the
shared key, with separate reservations for uncertain charges. Optional daily/weekly budgets and
request concurrency limits apply across all uses of the key. Daily budgets reset at midnight
Pacific; weekly budgets reset Monday at midnight Pacific. Reporting starts when tracking is deployed.

The site needs `SPARKADE_GENERATION_BACKEND=vercel` and a server-only
`SPARKADE_KIOSK_META_SECRET` (32 random bytes encoded as 64 hex characters). Keep this encryption
secret stable across deployments and separate between production and preview. See
[kiosk billing setup and behavior](docs/kiosk-billing.md) before adding credentials.

## Architecture

```
                       ┌────────────────────────────────────────────────┐
                       │  Chromium kiosk (1024×600, no mouse/keyboard)  │
                       │  ┌──────────────────────────────────────────┐  │
   d-pad + A/B ──────▶ │  │ packages/web  — Preact shell             │  │
   (gamepad or         │  │  make a game · library · settings        │  │
    keyboard encoder)  │  │  remap wizard · on-screen keyboard       │  │
                       │  ├──────────────────────────────────────────┤  │
                       │  │ packages/engine — Canvas2D+WebAudio      │  │
                       │  │  substrate: loop·renderer·input·chiptune │  │
                       │  │  synth·SFX·sprite lib·HUD·pause·initials │  │
                       │  ├──────────────────────────────────────────┤  │
                       │  │ packages/archetypes — platformer ·       │  │
                       │  │  shooter · adventure · hshooter · fighter│  │
                       │  │  (schema + lint + hand-written gameplay) │  │
                       │  └──────────────────────────────────────────┘  │
                       └───────────────┬────────────────────────────────┘
                              /api (127.0.0.1:8080, same-origin enforced)
                       ┌───────────────┴────────────────────────────────┐
                       │ packages/server — Fastify                      │
                       │  durable pipeline: design → levels|entities|   │
                       │  music (parallel) → validate → repair →        │
                       │  assets → ATOMIC publish                       │
                       │  text: meta · openai-compat · anthropic · mock │
                       │  images: Muse Image · postprocess: sharp       │
                       │  wifi: nmcli                                   │
                       │  node:sqlite (WAL): games·jobs·scores·         │
                       │  usage ledger  ·  specs live on disk           │
                       └────────────────────────────────────────────────┘
```

**The three-layer game architecture** (the load-bearing decision): the LLM never writes code.

1. **Engine substrate** (hand-written): loop, renderer, input, audio synthesis, physics, pools,
   HUD, pause, scoring, leaderboards — plus game-feel (coyote time, jump buffering, hit-stop,
   screen shake) baked in so every generated game inherits it.
2. **Archetype templates** (hand-written): the platformer, vertical shooter, adventure,
   horizontal shooter and fighter gameplay systems, each with a strict JSON Schema, semantic
   linter, duration estimator and content floors.
3. **Generated game spec** (model-authored, pure data): story, palette, sprites, levels,
   boss, backdrop, weather, music score, SFX params, scoring — validated, auto-repaired (RFC 6902
   patches at temperature 0), and bounded. The model composes each game's look from a broad built-in
   library (multiple hero/ship bodies, enemies, per-archetype bosses, 19 tile families including the default set),
   picks a parallax backdrop scene and an optional ambient weather overlay (rain, snow, embers,
   fog, fireflies, …), or draws its own pure-data sprites. The 16-color palette
   recolors everything, so it is checked for legibility (dark outline, hero popping off the
   background, readable text, distinct hazard, …); a palette that fails snaps to the nearest of
   ~two dozen curated "moods" the model also gets as a cookbook. String fields are scanned;
   markup/URLs/code/paths are rejected.

A "game" is `engine + archetype(spec)`. Specs are validated by the same JSON Schemas that are
embedded verbatim in the prompt templates (`packages/shared/src/schemas/`).

Forward-looking gameplay customization ideas are tracked in the
[archetype roadmaps](docs/roadmaps/README.md), with a separate file for each game type as its
direction develops.

**Generated art:** after the spec passes validation, Muse Image 1.0 authors landscape key art and
four consistent story scenes (intro, boss, victory, defeat). Every platformer also derives three
isolated 192×192 boss candidates from its boss story scene; Muse Spark selects the most faithful
locally valid candidate, which renders as a 48×48 signature finale actor over the stable hand-written
AI and collision body. Each platformer also generates four ordinary enemy roles, five independent
pickups/projectiles, and four panoramic stage backdrops in parallel from its key art. A failed small
prop keeps only that role's stable library fallback. Platformer foreground geometry instead uses curated, density-four Muse Image
packs for all eighteen platformer tile themes, checked into the sprite library. Spark keeps selecting the
same cohesive tile families—including their moving platforms and animated springs—and the platformer runtime transparently upgrades them without an image
call or any change to collision. Custom and unknown families retain the original safe fallback.
Photo games additionally require
neutral and story-aware defeat-expression portraits plus generated 12/16px player-head sprites;
there is no quantized-photo fallback or UI toggle. Detailed platformer photo games additionally
attempt a native 112×128 five-pose player set (front idle, side idle, two chained side-run contacts,
and side jump). Fighter games generate five distinct roster identities—player, three ladder opponents,
and boss—then branch each selected foundation into thirteen 96×96 combat states and publish one
4×4 atlas per fighter. A supplied player photo is the identity truth; key and boss story art guide the
other roster slots. The runtime activates the roster atomically only when all five atlases pass local
validation. Platformer run
contacts must also show substantial lower-body silhouette motion; an arm-only or prop-only change
regenerates just the opposing stride. A rejected optional pose set keeps the stable procedural
player rather than failing an otherwise complete game. Platformer camera scale (`compact`/`heroic`)
and source-art density (`chunky`/`detailed`) are independent; the 1024×600 backing store preserves
density-4 detailed art without changing collision geometry; existing density-2 game assets remain
compatible. Successful binaries carry model/prompt/hash
provenance in `assets/manifest.json` and are reused across job retries.

**Durability:** jobs persist to SQLite before work starts; all output goes to
`staging/<jobId>/` and is atomically renamed into `games/<gameId>/` only after every gate
passes. Yank the plug mid-generation and the boot reconciliation marks the job failed-retryable —
no half-written game is ever visible as playable, and existing games/scores can't corrupt (WAL).

### The menu

`packages/web/src/menu` is the kiosk's opening screen, its library and the way a game is made, one
screen for the shell's `attract`, `home` and `wizard`. The machine shows games of this kiosk being
made from the words they came from; A makes a new one, down goes to the games, SELECT opens the
settings (they are also at the end of the row under the games).

- `making.ts` is the whole way from an idea to a start, without a browser: the microphone, the
  camera, the server and the clock are given to it, so its tests need none. Nothing has to be
  told: an idea, a name, a kind of game and a photo are each optional.
- `scene.ts` draws the machine on one canvas (keep it to tens of calls a frame: a Pi 3 draws it);
  `making-words.tsx` and `library.tsx` are ordinary elements around it.
- A kind of game with a waiting room is entered through the machine's screen. The others go to the
  build list. `types.ts` says which is which.
- With nobody there for 30 seconds the opening becomes the attract mode (`reel.ts`): the machine
  makes one of the kiosk's games, its screen opens into it, and a bot plays it for half a minute,
  without sound; then the next one, of another kind. Any input ends it and does nothing else. The
  shell still counts this as `attract`, so a Portal may install an update meanwhile. A game that
  cannot be loaded or played is left out until the shell restarts.
- `/api/games` sends each game's `idea`: the player's own words, taken out of the stored prompt by
  `packages/shared/src/player-idea.ts`. They are shown on the opening screen, to everyone.

## Privacy

- The player's photo is kept only while a job is retryable and deleted the moment a game publishes.
  Photos and audio never appear in logs.
- An accepted photo is sent to Meta's Model API (Muse Image) to create the hero. For detailed
  platformers, the source photo is also included in two locally assembled review boards sent to the
  configured review-stage provider so it can select the safest identity foundation and run pair.
  Separately, `likeness.describeInStory` controls whether the design pass itself sees the photo so
  story text may reference visible traits; it ships **off**. There is no production face-taxonomy
  analysis step. Recorded ideas go to the configured transcription provider.
- The default design model is Muse Wonder 1.0 (standard tier). Every other text stage defaults to
  the Muse Spark 1.3 Contributor tier. Inputs and responses sent through that tier may be used by
  Meta for model training; choose another configured model/provider if that is unsuitable for your
  use case.
- API keys live in an env file (0600), never in config.json, the API, or the browser.
- The server binds 127.0.0.1 by default and rejects cross-origin mutations.

## Data layout

```
~/.sparkade (Pi)  ·  ./data (dev)
├── config.json        # text/image models, pricing, presets, volumes, key mappings
├── sparkade.db        # games index, jobs, scores, settings, immutable cost ledger
├── checkpoints/       # versioned raw model stages; retained across retries and successful publish
├── incidents/         # structured failures/recoveries + editable lifecycle notes (gitignored)
├── experiments/       # dev-lab prompts, generated assets, model verdicts and manifests (gitignored)
├── staging/<jobId>/   # in-flight generation (atomically renamed on success)
└── games/<gameId>/    # game.json · meta.json · assets/ (manifest, key/story art, player sprites)
```

### Generation incident workflow

Every terminal pipeline failure is recorded under `incidents/<timestamp>--<jobId>--attempt-N/`.
Sparkade also records a `recovered` incident when a game publishes only after a substantive model
repair, level regeneration, compile retry, collision redraft, or content fallback. Routine
deterministic normalization remains in aggregate repair telemetry without
creating a noisy incident for every harmless cleanup.

Each incident has an `incident.json` machine-readable snapshot and a `notes.md` file with lifecycle
frontmatter. Prompts, photos, audio, and credentials are never copied into incidents; the record
links to the durable SQLite repair rows and raw checkpoints instead. A successful retry updates the
prior incident's retry outcome but does not automatically resolve it.

```bash
npm run incidents -- list
npm run incidents -- list --status open
npm run incidents -- set <id> candidate-fixed --fixed-by <commit> --note "Added a fallback"
npm run incidents -- set <id> resolved --verified-by <job-or-test>
npm run incidents -- set <id> obsolete --superseded-by <incident-or-change>
npm run incidents -- backfill # import currently recoverable historical evidence
npm run analyze:repairs       # include status/fingerprint/retry aggregates
```

Lifecycle states are `open`, `candidate-fixed`, `resolved`, `obsolete`, and `accepted`. Keep an
incident `candidate-fixed` until a regression test or fresh generation is recorded in
`verifiedBy`; a one-off successful retry is evidence of nondeterminism, not proof of a fix.

## Pointing at a different model / provider

Per-stage config in `config.json` (`sparkade config edit`, or `sparkade config set
stages.music.model <id>`): stages are `design · levels · entities · music · repair · review · stt`,
each with `{provider, model}`. `design` writes the game design document (title, story, cast, art
direction) and defaults to `muse-wonder-1.0`; `review` makes the vision judgements that pick among
generated art candidates, plus the website's content checks. A blind 12-brief A/B (2026-10-12)
preferred Wonder's designs, while Wonder everywhere cost about 2.9× per game with no reliability,
speed or repair gain, so only the design pass uses it. Providers: `meta` (Meta Model API, default
`muse-ember-1.1` for every other text stage since 2026-12-20, when Meta stopped serving the Spark
Contributor models; a saved config still naming one is moved to the default),
`compat` (any OpenAI-compatible server — set `baseUrl`), `anthropic`, `mock`. Capability flags
(`structuredOutput`, `audioIn`, `imageIn`) control what the pipeline sends. Add pricing rows under
`pricing` or the UI shows "cost unavailable" (never $0.00). The Meta `stt` stage defaults to
`muse-voice-transcribe-1.0` at $0.18 per processed audio hour; transient preview failures fall back
to Muse Spark audio input. Default Wonder design calls fail over to 1.3 Contributor, and default
1.3 Contributor calls fail over to 1.2 Contributor, when the selected model is temporarily missing,
times out, or returns a 5xx serving error. Image-bearing
calls use 1.1 as their compatibility fallback because 1.2 Contributor rejects that modality;
chat-audio can use it as a final fallback. Authentication failures, invalid requests, ordinary
404s, and shared rate limits never switch models. Muse Image is configured separately at
`imageGeneration` and defaults to `muse-image-1.0` at $0.01 per returned image. The V2 game types
name their own painter, below, and every picture of theirs comes from it, also one that is made the
older way because its painting could not be used (`v2ArtConfig` in `pipeline/v2-archetypes.ts`). Meta wire formats
live in `packages/server/src/providers/meta.ts` (text/audio) and
`packages/server/src/providers/meta-image.ts` (generation/edits), both with configurable base URLs.

## platformer2 generation (experimental, off by default)

`platformer2` is today's platformer with a hero built from a player body library. It is never in
`ARCHETYPE_IDS`, so the kiosk's menu, "surprise me" and the website never offer it. Five server
settings control it; all are read only through
`packages/server/src/pipeline/platformer2-settings.ts`, a non-empty environment variable wins over
`config.json` (as `SPARKADE_PROVIDER` does), and a malformed value stops the server at start:

| `config.json` path              | Environment                                | Default                            | Meaning                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------------- | ------------------------------------------ | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `platformer2.generation`        | `SPARKADE_PLATFORMER2_GENERATION`          | `false`                            | `true` (env `1`/`true`) lets `POST /api/games` accept `requestedArchetype=platformer2`; off, it is an unknown id like any other (HTTP 400). `GET /api/generation/estimate` never accepts it: on or off, `archetype=platformer2` gets the same response as any unknown id. Local generation only: in cloud generation mode the request is refused with a 400 either way.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `platformer2.replacePlatformer` | `SPARKADE_PLATFORMER2_REPLACE_PLATFORMER`  | `false`                            | With `generation` on too, a local `POST /api/games` asking for `platformer` (the menu's Platformer type, or "surprise me" landing on it) is made as a platformer2 game, and `GET /api/generation/estimate?archetype=platformer` prices it as one. No client changes and nothing new is offered; the other game types are untouched. Does nothing while `generation` is off or in cloud generation mode.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `platformer2.openEarly`         | `SPARKADE_PLATFORMER2_OPEN_EARLY`          | `false`                            | A platformer2 game is marked ready as soon as its hero and level 1 art exist (level 1 art that is late by more than 75 s opens with stand-in art). The later levels, boss, ending pictures and anything still missing are finished in the background and copied into the stored game as they land; the game picks new art up at each level start, and gives a player who is ahead of it a bonus run. A restart during the background work leaves the game playable with the art it has.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `platformer2.music`             | `SPARKADE_PLATFORMER2_MUSIC`               | `generated`                        | `generated` (the default since a live game on 2026-12-12) asks a music model (Stable Audio 3 Medium on fal.ai, `FAL_KEY`, 3.8 cents a track) for a recorded level theme and boss theme from the design's music brief, beside the rest of the job. Each clip is cut where its rhythm lines up with its start (`packages/server/src/assets/music-loop.ts`) and stored with the game as a looping 16-bit mono WAV (`platformer2-music-level.wav`, `platformer2-music-boss.wav`, about 2 MB each). The player uses the boss track for the boss song and the level track for every other song; jingles and any song without a track still play from the spec's notes, which are composed as before. `composed` plays the spec's notes only. A track that cannot be made (no key, a failed call, or two clips that will not loop) is left out and the game plays its composed music. With `openEarly`, a game whose two tracks are stored opens without waiting for the composed music. Only the text of the music brief (mood, tempo, key) is sent.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `platformer2.textModel`         | `SPARKADE_PLATFORMER2_TEXT_MODEL`          | none                               | A model id, such as `muse-ember-1.1`, that writes a platformer2 game's levels, entities and composed music in place of those stages' models, on the same provider. The design, repair and review stages keep `stages.*`, and no other game is affected. On four saved games Muse Ember 1.1 answered those three stages in about 4, 11 and 18 seconds against 6, 13 and 61 for the default model, and Muse Ember 1.0 in about 2, 5 and 9, each with the same number of first-time passes (`scripts/text-model-lab.mts`). Prices for both Ember models are built in for such a job; any other model needs a `pricing` row.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `platformer2.heroImageModel`    | `SPARKADE_PLATFORMER2_HERO_IMAGE_MODEL`    | `google:gemini-nano-banana-3`      | The image model that draws the hero, written `<provider>:<model id>`, or `server` to keep the hero on the server's own image model. Nano Banana 3 is the default since a live game on 2026-12-12, where its frames held the hero's outfit and face on every first try. `google:gemini-nano-banana-3` calls Google's Gemini API directly (`GEMINI_API_KEY`, about 5 cents an image, so about 35 cents a hero against about 9 with the server's own model) and asks Google not to store the request; `openrouter:<model id>` reaches any image model OpenRouter hosts (`OPENROUTER_API_KEY`); `meta:<model id>` calls Meta's Model API (`META_API_KEY`), where `meta:muse-image-2.0` costs a cent a picture (about 6 cents a hero) and takes several pictures an edit, so every pose picture is sent together with the hero's whole model sheet and the player's photo (without them its faces came out generic in the 2026-12-16 trials; with them they kept the photo's likeness, with more frames flagged for pose than Nano Banana 3). The player's photo is sent to that provider. Only the hero's image edits change; every other picture, and the face check, stay on the server's image model. Without the key, or if the model cannot answer, the server's image model draws the hero and the feed says so. This is the model; `platformer2.headPipeline` is the approach, and each takes new entries on its own (`packages/server/src/providers/image-edit.ts`, `packages/server/src/assets/character-pipelines/index.ts`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `platformer2.heroStyle`         | `SPARKADE_PLATFORMER2_HERO_STYLE`          | the hero model's                   | How a `sheet-repaint` hero is rendered: `pixel` (16-bit pixel art) or `painted` (a hand-painted illustration, to go with painted ground and backdrops). Left unset, the profile of the model that draws the hero decides (`pixel` for Nano Banana 3 and Muse Image 1.0, `painted` for Muse Image 2.0); set it to overrule the profile. Only the style sentence of the hero's two prompts changes. The pixel-art wording makes a model spend the picture's pixels on large fake ones: Muse Image 2.0 drew blocky figures with it and clean, finely detailed ones with `painted`. The game still draws the hero as a pixel sprite (not smoothed).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `platformer2.headPipeline`      | `SPARKADE_PLATFORMER2_HEAD_PIPELINE`       | `sheet-repaint`                    | Character pipeline that makes the hero (`sheet-repaint`, or `head-edit` for the player's head on a costumed library body); must be an id from `packages/server/src/assets/character-pipelines/index.ts`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `platformer2.bodyLibrary`       | `SPARKADE_BODY_LIBRARY`                    | none                               | Player body library folder. None means the built-in mannequin. (`SPARKADE_BODY_LIBRARY` also serves the dev body-library routes, as before.)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `platformer2.shapedGround`      | `SPARKADE_PLATFORMER2_SHAPED_GROUND`       | off                                | With it on, each section of a horizontal level stands at its own height (0 to 5 tiles up, neighbours at most 3 apart, a change of two or three tiles climbed a tile at a time) instead of on one flat floor, and the level gets two more rows of solid ground beneath it (`floor` in the route), so the camera always has ground to show under the hero. The level writer still only picks encounters; the heights are chosen from the job's seed and compiled with the route (`relief` in `compilePlatformerEncounterRoute`), so the stored level still matches its route. A level whose shaped form fails a check its flat form passed stays flat. A level a repair rewrites comes back flat and is shaped again afterwards. Towers and levels written tile by tile are unchanged. No model call, no cost.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `platformer2.terrain`           | `SPARKADE_PLATFORMER2_TERRAIN`             | `tiles`                            | `painted` has an image model paint each horizontal level's ground, platforms and hazards as ONE picture, which the game draws in place of the tile art (collision stays the level's grid; checkpoints, springs, moving platforms, ice and conveyor marks are still drawn by the game). Hazards go to the painter as blocks in yellow and black warning stripes, one tile high on the floor of their pit, and come back as a low row of spikes, shards or flames that suits the world, in a colour the ground lacks; a painting that leaves one unpainted, widens its pit, or carries the hazard on over the ground beside it (or paints it in the ground's own colours) is refused, and of several that held the one whose hazard keeps most to its pit is used. They still hurt by their own cells, and they no longer animate. The boss arena's room (its floor, walls and ledges) is painted the same way as a fourth picture, `platformer2-terrain-boss.png`, with its own look line from the design when it wrote one, else the last level's; without that picture the boss room keeps its tiles. The painter is shown the room cut into a solid mass (three more tiles of ground outside each wall and under the floor, the walls carried two rows above the room) because a thin frame of walls and floor comes back thickened into a basin; only the room itself is kept. A level's moving platforms are painted with it too: the first one with clear air around it (where it starts, else where its travel ends) is drawn into the blockout as one more ledge two tiles wide, then lifted out of the kept painting into a band three tiles tall under the level in the same PNG. The game draws that picture on every moving platform of the level, scaled to the platform's body, in place of the platform sprite; a level with no such place keeps the sprite. `platformer2.spriteStyle: painted` (env `SPARKADE_PLATFORMER2_SPRITE_STYLE`, default `pixel`) makes the enemies, pickups, projectiles and boss hand-painted art: the same calls and price with painted wording in place of the pixel-art sentence, stored smooth and in full colour at twice the pixel-art size (enemies 192, pickups 96, projectiles 64, boss 384 pixels) and drawn smoothed by the game, which tells them apart by size. With painted sprites one more image call paints the exit gate, the checkpoint and the spring side by side on one sheet (`platformerPropExitGate` 192x256, `platformerPropCheckpoint` 128x192, `platformerPropSpring` 128x128); the three are found by the green gaps between them rather than by fixed cells, and one that fails its checks keeps the curated library piece. The game draws each a quarter larger than the library piece on the same spot, standing on its underside rather than its lowest pixel (a painted base tapers to a point; the underside is the lowest row at least half as wide as the base, read from the picture, and it sits 2 units into the ground like the hero's feet), gives the gate and a reached checkpoint a soft halo in place of the pixel outline rings, and stretches the spring when it fires. In a painted game (a painted level or painted sprites) the effects are soft too: particles are round fading dots, the charge orb and melee sweep are drawn with smooth shapes, a painted boss warns with a soft halo, painted shots are drawn at 12 units rather than 8, and a painted coin turns right round (edge-on, then back mirrored) with a rim stacked from its own darkened picture so it has a body rather than thinning to a card. A painting made before hazards were part of it (prompt before v5) keeps the game's own hazard tiles over it, and a client older than this change draws those tiles over a new painting too. The level is sent as plain blocks on flat magenta, cut into two strips so it fills a 16:9 picture, with the game's title and tagline and the level's `look` (one sentence the design writes for each level in `levelPlan`: what its ground and platforms are made of). The level's name and gameplay summary are not sent: a name leaves the painter guessing, and a summary names things that must not be painted. Nothing of the player's photo is sent. The answer is cut back into one transparent PNG of the whole level (`platformer2-terrain-level-N.png`) and kept only if it held to the blocks (`TERRAIN_LIMITS` in `packages/server/src/pipeline/platformer2-terrain.ts`); a failed painting is asked for once more, then the level keeps its tiles (a model whose profile says so is asked for several paintings at once and the closest to the blocks is kept; on a local server the nearest refused painting of each round is left in the job's checkpoints under `platformer2-terrain-refused/`). Tower levels and the boss arena always keep their tiles, and without the model's key every level does. Best with `shapedGround`: a flat floor paints as a thin strip. |
| `platformer2.terrainImageModel` | `SPARKADE_PLATFORMER2_TERRAIN_IMAGE_MODEL` | `google:gemini-nano-banana-3`      | The image model that paints the levels, written `<provider>:<model id>` as for the hero. Nano Banana 3 (`GEMINI_API_KEY`) kept to the blocks in every trial on 2026-12-13; the server's own image model painted over the air and is not offered.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `platformer2.terrainImageSize`  | `SPARKADE_PLATFORMER2_TERRAIN_IMAGE_SIZE`  | `2K`                               | The picture asked for: `2K` (2720 by 1530, 36 pixels a tile on a 144-tile level, about 7 cents and 18 seconds a level) or `4K` (5440 by 3060, 72 pixels a tile, about 13 cents and 27 seconds).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `platformer2.backdrops`         | `SPARKADE_PLATFORMER2_BACKDROPS`           | `pixel`                            | `painted` makes the four background plates hazy painted panoramas (not pixel art) of far scenery only, from the server's image model at the price of the pixel plates (about 1 cent each). Each is asked for at 4:1 and stored at 1360 by 340, about the density the painted ground is drawn at, so the two layers look alike. The game stretches a plate that is shorter than its canvas to the screen's height, draws it smoothed, does not darken it, and in every platformer2 game scrolls a plate's whole width over the whole level (the pixel plates used to stop moving partway).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `platformer2.artImageModel`     | `SPARKADE_PLATFORMER2_ART_IMAGE_MODEL`     | `meta:muse-image-2.0` when painted | The image model that makes every picture that is neither the hero nor the ground: the cover, story cards, backdrops, enemies, boss, pickups and fixtures. Written `meta:<model id>`, or `server` for `imageGeneration`'s. Left unset, it is Muse Image 2.0 (`META_API_KEY`, the same cent a picture) for a game whose `backdrops` and `spriteStyle` are both `painted`, and the server's own model for any other, because 2.0 takes "pixel art" at its word and draws large blocks. On 2026-12-28 it repainted the 23 pictures of one game in 8 seconds each against 29, as good or better in every group. Its profile (below) brings three changes of wording, the sizes it is asked for, and sheets. A cloud job keeps the model it was admitted with.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |

**Model profiles.** What has been tuned for an image model lives in one place, `packages/server/src/pipeline/image-model-profiles.ts`, and choosing the model in `heroImageModel`, `terrainImageModel` or `artImageModel` brings it along: the style its hero prompts ask for, whether each pose picture is sent with the hero's model sheet and the photo, how tall over the walking line its painted ground may stand, and how many paintings of a level it is asked for at once. Nano Banana 3 keeps the values every model had before profiles. Muse Image 2.0 gets a painted hero with reference pictures, and ground whose grass may stand up to 40 sixty-fourths of a tile over the tops (Nano Banana 3 paints 4 to 9 and is held to 16), painted two at a time at 1 cent each because about one of its paintings in ten still fails a check, three at a time for the boss arena, where about two in three hold, and five at a time on a level with hazards, where only one or two in four do. Ground that held in none of them is asked for once more, five at a time. Ground that sits below the walking line, which leaves the hero floating, is refused at 16 for every model. For the rest of the art it is told outright that the hero is large on the cover, that a story card keeps the cover's animals and props, and that a backdrop is light behind the characters, and it is asked for the larger sizes Muse Image 1.0 answers with. It also paints several things on one picture, which is then cut apart (`art.sheets`): the four story cards, the four enemies (twice over, to choose from), three stances of the boss, and all the pickups, shots and fixtures. That is 5 pictures in place of 17. Whatever a sheet does not have is painted on its own. A model with no entry gets the defaults.

```bash
sparkade config set platformer2.generation true   # then: sparkade restart
```

A platformer2 job is designed, levelled and painted as a platformer, with these differences
(`packages/server/src/pipeline/runner.ts`, `platformer2-hero.ts`): right after the design a
library body is chosen for the hero (one cheap text call only when the keyword scorer cannot
settle the choice itself); the key art, portrait and story scenes show the hero in that body's
outfit, and the key art is painted as soon as the entities answer; the player's head is drawn
on the body from the photo, or without one from the key art (`head-edit`: at most 10 paid calls
for the hero, no new retries after 70 s, given up after 6 minutes); when the head step fails the
body gets a plain head, and when that fails too the built-in mannequin. With the default
`sheet-repaint` pipeline the body is instead the library's plain mannequin, used only as a pose
template (it needs one in the library, ideally with its `frames/` folder): one image call draws
the hero's model sheet (front, side, back) from the photo or the key art in the design's outfit,
and each board of the mannequin's frames is redrawn as that hero with the sheet beside it. A
board with empty cells repeats its frames to fill them, and each frame keeps its better copy. At
most 8 image calls and 12 paid calls; a board is tried again only for a frame that cannot be
used (missing, facing backwards, re-posed or cut off), a frame still missing shows its
neighbour's figure, and no new retries start after 150 s. With a photo, the player's avatar is cut
from that model sheet too, before the hero is finished, and its sad version is a repaint of the cut by
the hero's painter (`own-portraits.ts`); when the sheet does not show three figures, both are painted
from the photo by `artImageModel`, as in a platformer. A levels answer whose
encounter routes fail only because neighbouring sections share a pattern is repaired without a
model call (`platformer2-level-repair.ts`). The hero is stored as the game's own sheets, how it
was made is recorded in `meta.json` (`platformer2Hero`), and a game a local server made is never
published to the website or cloud. See [docs/platformer2-hero-manifest.md](docs/platformer2-hero-manifest.md).

The website can make one too. With `SPARKADE_PLATFORMER2_GENERATION` and
`SPARKADE_PLATFORMER2_REPLACE_PLATFORMER` both on in the site's environment, a Platformer game
created at the website is made as a platformer2 game by cloud generation
(`apps/site/lib/website-platformer2.ts`): the hero's image edits and the recorded music are cloud
steps of their own, counted by the website's spend caps, the hero is drawn over the plain
mannequin in `packages/generation/body-library`, open early does not apply, and the site's
player plays the result. It needs `GEMINI_API_KEY` and `FAL_KEY` in the site's environment (without
one, that part falls back to the host's image model or composed music).

Kiosks have their own switch. A kiosk build that sends `playableArchetypes` with each job can
install and play a platformer2 bundle; older builds refuse one. With
`SPARKADE_PLATFORMER2_GENERATION` and `SPARKADE_PLATFORMER2_KIOSKS` both on in the site's
environment, a Platformer job from a kiosk whose list names `platformer2` is made as a
platformer2 game (`apps/site/lib/kiosk-platformer2.ts`), with the same settings and fallbacks as
a website game; its estimate is priced the same way. With `SPARKADE_PLATFORMER2_OPEN_EARLY` also
on there (off by default), a kiosk can play the game as soon as all of level 1 is made: it
installs that much, and each later piece as it lands. A kiosk build that does not know the offer
waits for the finished game as before. If the rest cannot be made, the job is tried again as
usual and then ends with the game as it was opened. A kiosk that sends no list, or a list
without `platformer2`, gets a platformer as before, and no other game type changes. Off (the
default), every kiosk job is made as the type it asks for. A kiosk game's Google and fal calls
are not counted by the kiosk Meta budgets, which cover Meta's API only.

In the cloud, `openEarly` has a game wait for less, not for other pictures: it is made with the same
steps and ends up the same. Until it is opened, a pass takes in what level 1 needs before anything
else (`packages/server/src/pipeline/platformer2-turns.ts`). It opens with the hero drawn from the
tries there are, once only further tries are waited for, and with the first painting that will do of
each enemy level 1 has; the finished hero and the paintings the review chooses take their places, and
are drawn from the next level on. Level 1 never opens on stand-in art there. In eight free replays of
one real job such a game could be played after 137 seconds on average (122 to 171), against 159
before that, when three of the eight were opened only once they were finished; the finished game
came after 176 seconds instead of 170.

A player who is through with a level before the next one is painted gets a bonus run
(`packages/archetypes/src/platformer/bonus-run.ts`): the same level once more with pickups all along
the way they went, no enemies, and nothing that hurts, scores or counts as play time. It ends when the
next level is ready, or after two minutes, when that is drawn with stand-ins. Kiosk builds from
before the bonus run show a waiting screen instead, for 45 seconds at most.

Mock mode only: `SPARKADE_MOCK_HERO_FAIL=head|all` forces the plain-head (`head`) or built-in
mannequin (`all`) fallback, and `SPARKADE_MOCK_IMAGE_DUMP=<dir>` writes each image call's prompt
and reference to `<dir>` (any archetype).

Lab scripts (each documents its flags at the top):

- `scripts/platformer2-hero-lab.mts`: runs only the hero step for one case and writes a playable
  platformer2 game with that hero.
- `scripts/platformer2-art-lab.mts`: makes only the key art for a body, through the game's prompt
  and reference code (one image call with `--live`).
- `scripts/platformer2-body-choice-lab.mts`: runs the body choice brief by brief after the real
  design step, and writes a table.

## shooter2 generation (experimental, off by default)

`shooter2` is today's vertical shooter painted by an image model: a ship that leans into its turns
and barrel-rolls on a double tap, a fleet, a flagship that shows its damage, ground flown over
from the start of each level to its end, and three levels that each play their own way (mines and
beam ships join in, one level may bring lightning). Like `platformer2` it is never in
`ARCHETYPE_IDS`, so nothing offers it. Its settings are read by
`packages/server/src/pipeline/shooter2-settings.ts`; a non-empty environment variable wins over
`data/config.json`, and a malformed value stops the server at start.

| Setting (`config.json`)   | Environment                         | Default               | What it does                                                                                                                                                   |
| ------------------------- | ----------------------------------- | --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `shooter2.generation`     | `SPARKADE_SHOOTER2_GENERATION`      | `false`               | Lets `POST /api/games` accept `requestedArchetype: "shooter2"`. Counts as off while the painter's key is missing: there is no such game without its paintings. |
| `shooter2.replaceShooter` | `SPARKADE_SHOOTER2_REPLACE_SHOOTER` | `false`               | With `generation` on too, a request for `shooter` (local, or at the website) is made as one.                                                                   |
| none                      | `SPARKADE_SHOOTER2_KIOSKS`          | off                   | In the site's environment, with `generation` on too: a Shooter job from a kiosk that says it can play `shooter2` is made as one.                               |
| `shooter2.imageModel`     | `SPARKADE_SHOOTER2_IMAGE_MODEL`     | `meta:muse-image-2.0` | The painter, written `<provider>:<model id>`. It must take several pictures at once.                                                                           |
| `shooter2.music`          | `SPARKADE_SHOOTER2_MUSIC`           | `generated`           | `generated` asks a music model for a track a level and one for the boss (needs `FAL_KEY`); `composed`, or no key, plays the composed music.                    |
| `shooter2.openEarly`      | `SPARKADE_SHOOTER2_OPEN_EARLY`      | `false`               | Marks the game ready once level 1 can be flown, and makes the rest while it is played.                                                                         |

A shooter2 job is designed as a shooter. Right after the design a text model describes the world
to paint (`shooter2-world.ts`: the ship, three fleets, four places, the flagship, the weather, how
large the craft are, the music); what it leaves out is filled from the design. Then, side by side:
the usual level, entity and music stages; the paintings (`shooter2-paint.ts`, about thirty, each
checked and cut by `assets/shooter2-*.ts`); and the recorded tracks (`shooter2-music.ts`). Code,
not a model, plans when mines, beam ships and lightning come (`shooter2-stages.ts`). The ship, the
first fleet and the flagship are asked for up to three times and the job fails without them;
everything else is asked for twice and then done without: a level's ground becomes a drawn
backdrop, a roll that does not fit its guide is turned by the computer, a fleet borrows the first
one's look, a track plays from its notes.

The cover and the story cards are painted from the ship that is flown. The three cards that show the
pilot are one tall painting, cut apart at the dark bars between them (`assets/shooter2-cards.ts`),
so that the pilot is the same person drawn the same way on all three. Its painter gets a plain
layout that holds the sizes (a grey figure for the pilot, and beside it a plain shape as long as the
ship is to be, or in `hshooter2` the ship itself), the ship, the cover, and the player's photo when
there is one. A ship painted from straight above has no side view to put into the layout, so its
painter sees the whole cover, which shows how it stands on the ground. If the sheet is refused twice,
or no bars are found, each card is painted alone from the same pictures. The flagship's card shows no
pilot and is always painted alone.

With a photo, the player's portrait beside the story is painted from the pilot on the cover and the
photo, on a plain dark ground, and the one after a defeat is a repaint of it, as in the other V2
types (`pipeline/own-portraits.ts`).

The game is stored as `shooter2` with its pictures as WebP and `shooter2-art.json`, which says
what is where in them; `packages/web/src/stored-shooter2.ts` loads it, and plays the game with a
shooter's own drawings if it cannot. A game made on a local server is never published.

Cloud generation makes one the same way, as steps of their own
(`apps/site/lib/hosted-shooters.ts` holds both switches), counted by the website's spend caps. It
needs `META_API_KEY` and, for recorded music, `FAL_KEY` in the site's environment.

With `openEarly` on, a game is playable once these are stored: the ship and its roll, the enemies,
the flagship, the first two strips of level 1's ground and level 1's song. A roll that is the last
thing missing is turned by the computer until the painted one is there, and the flagship does not
break up yet. `shooter2-art.json` is then written with the places that are still `coming` and, for
level 1's ground, how much of it is `painted`: that much never changes, the rest is its mirror image
at the length it will have, so the game takes the longer painting while it flies over the shorter
one, ahead of the player. A better ship or flagship is flown or fought from the next level on.
Everything else comes while the game is played (`packages/web/src/late-art.ts`). A player who wins a
level before the next one's ground is there flies over the same ground again and shoots at waves that
do not shoot back (`packages/archetypes/src/shooter/bonus.ts`): nothing can be lost, nothing is
scored, and it ends when the next level is ready. After two minutes the next level is flown over
level 1's ground instead. In the cloud only a kiosk that names `shooter2` in its job's `opensEarly`
is offered one early; website games are always finished first.

`?dev=playtest&game=<id>&level=2` (or `level=boss`) opens a stored game at a later level.
While one is made, the building screen is a hangar (`packages/archetypes/src/hangar`, run by
`packages/web/src/hangar`): a practice flight on one monitor, what is finished on the other, and
robot arms on a bare frame until the ship is painted. It opens when the job's first event says
`makes: "shooter2"`. `/?dev=loading-room&game=<id>` on a dev server plays it with a finished game's
own build events; `scripts/hangar-art.mts` made its art.

`scripts/shooter2-lab.mts` and `scripts/shooter2-paint.mts` are the trial the recipe comes from.

## hshooter2 generation (experimental, off by default)

`hshooter2` is the horizontal shooter painted the way `shooter2` paints the vertical one: a ship in
profile (one picture; it does not roll), the same kinds of fleet, flagship and level plans seen
from the side, and three painted caves whose rock the ship can hit, with a boss chamber at the end.
It is never in `ARCHETYPE_IDS`, and its settings work as shooter2's do
(`packages/server/src/pipeline/hshooter2-settings.ts`).

| Setting (`config.json`)     | Environment                           | Default               | What it does                                                                                                                         |
| --------------------------- | ------------------------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `hshooter2.generation`      | `SPARKADE_HSHOOTER2_GENERATION`       | `false`               | Lets `POST /api/games` accept `requestedArchetype: "hshooter2"`. Counts as off while the painter's key is missing.                   |
| `hshooter2.replaceHshooter` | `SPARKADE_HSHOOTER2_REPLACE_HSHOOTER` | `false`               | With `generation` on too, a request for `hshooter` (local, or at the website) is made as one.                                        |
| none                        | `SPARKADE_HSHOOTER2_KIOSKS`           | off                   | In the site's environment, with `generation` on too: an H-Shooter job from a kiosk that says it can play `hshooter2` is made as one. |
| `hshooter2.imageModel`      | `SPARKADE_HSHOOTER2_IMAGE_MODEL`      | `meta:muse-image-2.0` | The painter, written `<provider>:<model id>`.                                                                                        |
| `hshooter2.music`           | `SPARKADE_HSHOOTER2_MUSIC`            | `generated`           | As `shooter2.music`.                                                                                                                 |
| `hshooter2.openEarly`       | `SPARKADE_HSHOOTER2_OPEN_EARLY`       | `false`               | As `shooter2.openEarly`.                                                                                                             |

It is designed as an hshooter and made as a shooter2 game is (`painted-job.ts` runs both). What
differs is the caves. Code draws each one's outline first and checks that it can be flown
(`packages/archetypes/src/hshooter2/cave.ts`), in one of four forms (`hshooter2/wall-forms.ts`) that
the world step names for each level from what its walls are made of: `rock`, `built` (flat runs and
square steps), `jagged` (slanted facets) or `grown` (round bulges). The painter then paints that
material over the outline, strip after strip (`assets/hshooter2-walls.ts`). The game collides with the rock as it was painted,
stored in `hshooter2-art.json`. A strip whose walls came back too thick is slid back to its outline;
one that still strays from it is painted again, up to four times in all, and then drawn plainly from
it; a missing far view leaves the dark, and the ship,
the first fleet and the flagship are asked for up to three times and the job fails without them.
The tile walls the hshooter design comes with are neither checked nor kept: each level gets a plain
corridor (`hshooter2/plain-walls.ts`), seen only when the paintings cannot be loaded.
About forty paintings a game; the story cards are made as shooter2's are.
`packages/web/src/stored-hshooter2.ts` loads it.

`openEarly` works as shooter2's does. Level 1 opens on the first two strips of its cave and what lies
behind it; the boss's chamber has to be there too, since nothing can stand in for it. The rock the
ship runs into is swapped together with its picture.

Its building screen is the same hangar with the ship lying on its side (`view: 'side'`), opened by
`makes: "hshooter2"`. `npx tsx scripts/hangar-art.mts pack-side` packs that view's art from the
hangar's own paintings and asks for none.

## fighter2 generation (experimental, off by default)

`fighter2` is the fighter with painted people. The rules, timing and controls are the fighter's own
(`packages/archetypes/src/fighter/game.ts`); `packages/archetypes/src/fighter2/` is only how it
looks. It is never in `ARCHETYPE_IDS`, and its settings work as shooter2's do
(`packages/server/src/pipeline/fighter2-settings.ts`).

| Setting (`config.json`)   | Environment                         | Default               | What it does                                                                                                                     |
| ------------------------- | ----------------------------------- | --------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `fighter2.generation`     | `SPARKADE_FIGHTER2_GENERATION`      | `false`               | Lets `POST /api/games` accept `requestedArchetype: "fighter2"`. Counts as off while the painter's key is missing.                |
| `fighter2.replaceFighter` | `SPARKADE_FIGHTER2_REPLACE_FIGHTER` | `false`               | With `generation` on too, a request for `fighter` (local, or at the website) is made as one.                                     |
| none                      | `SPARKADE_FIGHTER2_KIOSKS`          | off                   | In the site's environment, with `generation` on too: a Fighter job from a kiosk that says it can play `fighter2` is made as one. |
| `fighter2.imageModel`     | `SPARKADE_FIGHTER2_IMAGE_MODEL`     | `meta:muse-image-2.0` | The painter, written `<provider>:<model id>`.                                                                                    |
| `fighter2.music`          | `SPARKADE_FIGHTER2_MUSIC`           | `generated`           | As `shooter2.music`.                                                                                                             |

It is designed as a fighter, then one more text step names the rivals, dresses everyone and picks
the game's look (`fighter2-world.ts`, `fighter2-looks.ts`; only the looks marked `offered` are ever
picked). Each fighter is dealt a stance and a version of every move from the mannequin clips in
`packages/generation/fighter-mannequins` (`fighter2/versions.ts`). Versions change the look of a
move, never its timing or reach. Two rules hold there: the player never gets the heavy body, nor the
capoeira guard, which hides the face.

The painter paints each fighter over boards of mannequin poses. Code cuts the figures out and
compares each with its pose, a text model looks for mistakes an outline cannot show (two left
arms, a figure seen from behind), and a board that fails is painted again. The best try is used, and
the job fails if a fighter has no usable picture of a needed pose. A missing arena, story card or
cover has a plainer stand-in.

The avatar, the four story cards and the cover are made from those same fighters, so that they look
like the game. The avatar is cut from the player's model sheet (`assets/sheet-avatar.ts`), and its
sad version is a repaint of that cut (`pipeline/own-portraits.ts`, shared with racing2, adventure2 and
platformer2). For the cover and the cards, code sets the finished figures in a
rough scene (`assets/fighter2-pasteups.ts`) and the painter paints over it; heads stay below the top
42% of a card, where the words go. They use each board's first try and wait for no other. When a
figure is missing, or its scene cannot be painted over, the picture is painted from the model sheets
alone, under a role that ends in `-plain`.

About sixty-three paintings and fifty looks at them a game, an estimated
$0.90 with recorded music (the first real one cost $1.03, two of its tracks being made twice). A bout
without a recording of its own plays another bout's. `packages/web/src/stored-fighter2.ts` loads it; there is no plainer form
of the game to play when its art cannot be loaded.

Its waiting room is the gym (`packages/archetypes/src/gym/`, `packages/web/src/gym/`): the player spars
as a robot against weak robots, by the fight's own rules, until their fighter is painted and takes the
robot's place. A monitor shows the tournament's card filling up, and a gate opens on the first arena
when the game can be played. `/?dev=loading-room&game=<id>` on a dev server plays it with a finished
game's events. The player's sheet is stored twice under one name: first as the first tries at its
boards left it, faulty frames replaced by their neighbours, then finished. Every sheet carries its list
of frames in the WebP file (`packages/shared/src/fighter2-sheet.ts`), so neither meets the list of the
other. `npx tsx scripts/gym-art.mts` paints the gym's own art, which ships with the shell.

A painted fight and the gym sound with recordings instead of the synthesizer: blows, and six voices
(`FIGHTER_VOICES`), of which the world step gives each fighter one, kept in the game's art list. They
ship with the shell (`packages/web/src/fight-sounds`, about 1 MB) and cost a game nothing;
`packages/archetypes/src/fighter2/sounds.ts` plays them. A game without voices has silent fighters, and
a shell that cannot load the blows falls back to the synthesizer. `npx tsx scripts/fight-sounds.mts`
cuts them again from the original ElevenLabs takes, which are not in the repository.

## racing2 generation (experimental, off by default)

`racing2` is the racer as a painted race in real 3D: five racers seen from behind, three courses in
one place, each under a sky of its own. The rules of a race (laps, places, points, rivals) are the
racer's own (`packages/archetypes/src/racing/logic.ts`); `packages/archetypes/src/racing2/` draws and
drives it. It is never in `ARCHETYPE_IDS`, and its settings work as shooter2's do
(`packages/server/src/pipeline/racing2-settings.ts`).

| Setting (`config.json`) | Environment                       | Default               | What it does                                                                                                                   |
| ----------------------- | --------------------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `racing2.generation`    | `SPARKADE_RACING2_GENERATION`     | `false`               | Lets `POST /api/games` accept `requestedArchetype: "racing2"`. Counts as off while the painter's key is missing.               |
| `racing2.replaceRacing` | `SPARKADE_RACING2_REPLACE_RACING` | `false`               | With `generation` on too, a request for `racing` (local, or at the website) is made as one.                                    |
| none                    | `SPARKADE_RACING2_KIOSKS`         | off                   | In the site's environment, with `generation` on too: a Racing job from a kiosk that says it can play `racing2` is made as one. |
| `racing2.imageModel`    | `SPARKADE_RACING2_IMAGE_MODEL`    | `meta:muse-image-2.0` | The painter, written `<provider>:<model id>`.                                                                                  |
| `racing2.music`         | `SPARKADE_RACING2_MUSIC`          | `generated`           | As `shooter2.music`.                                                                                                           |
| `racing2.openEarly`     | `SPARKADE_RACING2_OPEN_EARLY`     | `false`               | Marks the game ready once race 1 can be raced, and makes the rest while it is played.                                          |

It is designed as a racing game, then one more text step says how they race (`hover`, `kart`,
`moto`, `jetski`, `runner` or `plane`) and where (`land`, `city`, `skycity`, `ship`, `clouds` or
`space`), and describes the racers, the place and its three skies (`racing2-world.ts`). Any way of
moving goes with any place. The player never gets the heavy body. A place the player named in so
many words, or planes if they asked for them, is not left to that step (`racing2-asked.ts`).
`skycity` is a city in the air: the game is stored as `clouds`, whose track it has.

That step also makes the place the game's own (`pipeline/racing2-tailored.ts`), and the art manifest
(`racing2Art`) carries what it said:

- `city`: which kinds of building there are and how many of each, how high they stand, how wide the
  streets are, how many signs hang on them and what crosses overhead. The 3D buildings come from it,
  in the streets of a `city` (`racing2/city.ts`) and as skyscrapers round the track of a `skycity`
  (`racing2/towers.ts`), wearing walls painted for them (`racing2Rock`, `racing2Towers`).
- `things`: fourteen to eighteen things to pass, painted as one large sheet and cut apart
  (`racing2Things`, `assets/racing2-things.ts`). `racing2/variety.ts` spaces them so that the same
  one is not passed twice in a row.
- `liquid`: what a river is made of (lava, slime, milk): its foam, its glow and how thick it is. Its
  picture takes the place of the water's.

A game that has them still stores every older picture, the sheet of six cut from the large one
included, so a kiosk from before them plays it with a plainer place. Such a kiosk does not ask for
them either, and nor does a job with `racing2.tailored: false` (`docs/releases.md`).

A `plane` is the one way of moving with a height of its own (`racing2/flight.ts`): up climbs, down
dives and gains speed, tunnels and bridges have a ceiling, and rings in the air push whoever flies
through them. Kiosks before it say that they cannot fly one, and are never sent one
(`docs/releases.md`).

Almost everything is painted over the templates in `packages/generation/racing-guides`, recoloured to
the game's own colours first: they hold the shapes, sizes and angles the 3D needs, so the painter only
decides what things look like. The exceptions are the objects that stand or float beside the track,
which a game invents, shapes and all, and the skies, whose template gives only light and colours. The
text model is told what each spot is for (`job` in `pipeline/racing2-templates.ts`), the painter gets
an empty sheet, and code finds the objects by their order and keeps each to the room its spot has, so
that nothing reaches onto the road. Without the large sheet a game asks for the older one of six
(`propsPicture`), and its template is the last resort. Code then cuts the racers out and compares each with its template
(`assets/racing2-racers.ts`), takes the painted tread off the tyres of karts and motorcycles so that
the game can draw one that rolls (`assets/racing2-wheels.ts`), and evens out the pictures that tile (`assets/racing2-places.ts`). The
player is asked for up to three times and the job fails without them. Everything else is asked for
twice, and is its own recoloured template when neither can be used. The light in the race is taken
from the painted sky. With a photo, the player's avatar is cut from their model sheet and its sad
version repainted from the cut, as a fighter's is. About twenty paintings a game. The courses come from seeds, one for each race. `packages/web/src/stored-racing2.ts` loads it; when its art cannot be loaded, or
there is no WebGL, the cup is played as the racer it was designed as.

While one is made, the building screen is a test track (`packages/archetypes/src/test-track`, run by
`packages/web/src/test-track`): a robot in a kart on a toy track across the workshop's floor. As the
game's own track, land and racers are painted they spread out over the toys, and the robot becomes
the player; what is finished stands along a little road at the top. The doors to race 1 open when
the game can be played. It opens when the job's first event says `makes: "racing2"`, and is told in
three more what to lay its land with before the art is described. `/?dev=loading-room&game=<id>` on
a dev server plays it with a finished game's own build events; `scripts/track-art.mts` made its art.

With `openEarly` on, a game is playable once its racers, its place, the first sky and the first
song are stored (`racing2Art` is then written without the later skies, and again with each). The
other skies and songs, the cover, the story cards and the portraits come while it is played
(`packages/web/src/late-art.ts`). A player who is through with a race before the next one has its sky
gets a lap to themselves on the course they just raced, with sparks to take that fill the boost
(`packages/archetypes/src/racing2/bonus-lap.ts`): it cannot be lost, gives no points, and ends when
the next race is ready. A sky that never comes is raced under race 1's. In the cloud only a kiosk that
names `racing2` in its job's `opensEarly` is offered one early; website games are always finished first.

The world is on a canvas of its own under the game's (`packages/engine/src/world-canvas.ts`), at
1024x600 even on a Pi 3, and needs WebGL. `/?dev=racing2` tries any way of moving in any place.

## adventure2 generation (experimental, off by default)

`adventure2` is an adventure built around one idea, which opens the way in every room and beats the
guardian. There are two: `worlds`, where every place exists twice and what is a wall in one world is
open floor in the other, and `hook`, a thrown hook that pulls the hero to posts across the drops and
pulls crates, rings, shields and foes to the hero. A game has one of them for good. It shares only
its design with the adventure; the rules, rooms and controls are its own
(`packages/archetypes/src/adventure2/`). It is never in `ARCHETYPE_IDS`, and
its settings work as shooter2's do (`packages/server/src/pipeline/adventure2-settings.ts`).

| Setting (`config.json`)       | Environment                             | Default               | What it does                                                                                                                                  |
| ----------------------------- | --------------------------------------- | --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `adventure2.generation`       | `SPARKADE_ADVENTURE2_GENERATION`        | `false`               | Lets `POST /api/games` accept `requestedArchetype: "adventure2"`. Counts as off while the painter's key is missing.                           |
| `adventure2.replaceAdventure` | `SPARKADE_ADVENTURE2_REPLACE_ADVENTURE` | `false`               | With `generation` on too, a request for `adventure` (local, or at the website) is made as one.                                                |
| none                          | `SPARKADE_ADVENTURE2_KIOSKS`            | off                   | In the site's environment, with `generation` on too: an Adventure job from a kiosk that says it can play `adventure2` is made as one.         |
| `adventure2.imageModel`       | `SPARKADE_ADVENTURE2_IMAGE_MODEL`       | `meta:muse-image-2.0` | The painter, written `<provider>:<model id>`.                                                                                                 |
| `adventure2.music`            | `SPARKADE_ADVENTURE2_MUSIC`             | `generated`           | As `shooter2.music`.                                                                                                                          |
| `adventure2.idea`             | `SPARKADE_ADVENTURE2_IDEA`              | `auto`                | `worlds`, `hook`, or `auto`: what the player's own words ask for (a grappling hook, a parallel world), else one or the other by the job's id. |
| `adventure2.openEarly`        | `SPARKADE_ADVENTURE2_OPEN_EARLY`        | `false`               | Marks the game ready once area 1 can be played, and makes the rest while it is played.                                                        |

It is designed as an adventure, then one more text step describes its world or two, its people and
its three areas (`adventure2-world.ts`). No model draws a room: code makes them from the design's own
seed (`adventure2/dungeon.ts`), and a solver walks each one (`solve.ts`), so every room can be
finished and no puzzle can be done without the idea: without crossing between the worlds, or without
the hook (`hook-rooms.ts`, `hook-solve.ts`). The text steps for levels and cast are not asked for.

The painter paints each area as one picture over the plan of its rooms, once for each world there is. Code
holds every ground against its plan, since walls that slid would be walked through: each is painted
twice, a third time if neither is close, and the closest is kept, or the ground is drawn plainly. A
world painted too dark to play in is brightened first, and walls whose fronts were painted too tall,
the commonest fault, are pulled back to their line (`adventure2-straighten.ts`). Where the two worlds of a room differ, the
game lets the other one's painting show through faintly
(`packages/archetypes/src/adventure2/look.ts`), so that a crossing can be planned.

The hero (with the player's face when there is a photo), the two kinds of foe and the guardian are
painted standing first, then move by move over filmed mannequins, one picture for each move and way
to face (`packages/generation/adventure-mannequins`, `adventure2-boards.ts`). The hero's mannequin
holds a rod on which the head of the game's own weapon is drawn, in one of four shapes, so it is
painted in the hand. Every frame is held against its mannequin (`adventure2-figures.ts`): one that
lost its pose, its weapon or its step has the board painted again, up to three times, and each frame
is then taken from the try that has it best. Foes, guardian, objects and story cards have plainer
stand-ins; the job fails without its hero. With a photo, the player's avatar is cut from the first
figure of the hero's standing sheet (`heroBust`), and its sad version repainted from the cut, as a
fighter's is. About forty-one paintings a game, with the two of its
waiting room, and three fewer with the hook.

A recorded track that never comes back to its start is asked for once more, then faded out after
half a minute and begun again (`fadedTrackFromWav`), so an area is not left without music.

`packages/web/src/stored-adventure2.ts` loads it.

With `openEarly` on, a game is playable once its hero, its objects, area 1's ground (both worlds of
it) and the first song are stored; `adventure2Art` is then written, and again with everything that
comes after that. A picture of the hero, of the foes or of the ground that has to be painted again is
stored in its best version so far and replaced when the better one is there, so that no second try
holds the start up. The foes, the other areas and songs, the guardian, the cover, the story cards
and the portraits come while it is played (`packages/web/src/late-art.ts`), and are worn from the
next room on; a foe whose picture is not there yet is drawn plainly. A player who is through with an
area before the next one is painted is kept in its last room for that long: its doors are barred,
nothing hurts, and there are gems to gather, some of them only by the game's own idea
(`packages/archetypes/src/adventure2/treasure.ts`). They give no points. The bars lift when the next
area is ready, or after two minutes, when it is drawn plainly until its painting comes. In the cloud
only a kiosk that names `adventure2` in its job's `opensEarly` is offered one early; website games are
always finished first.

While one is made, the building screen is the test dungeon (`packages/archetypes/src/test-dungeon`, run
by `packages/web/src/test-dungeon`): four rooms of the workshop that a robot walks by the game's own
rules, with the hook or with a second world, as the job's first event says (`idea`). Nobody is worn
down in it, and nothing done there can shut the way to the gate. Each thing that is painted takes the
workshop's place as it comes, one at a time: the objects, the foes, the rooms themselves (painted for
the waiting room alone, in the look of the first area), the hero in place of the robot, and the guardian,
which stands under a cloth until the player is there to see it. The strip above is a map with a room for
every piece, and the gate at its end opens when the game can be played. Two worlds are shown only once
both are painted; rooms that could not be painted stay the workshop's.

Each picture carries what is where in it (`packages/shared/src/adventure2-list.ts`), so it can be shown
before the list of all the art, which is stored last. The workshop's own art is made by
`scripts/test-dungeon-art.mts`. `/?dev=loading-room&game=<id>` plays a finished game's build again.

## Adding another archetype

1. `packages/shared/src/schemas/<id>.schema.json` — full game schema (copy the shared `$defs`
   block verbatim; a unit test enforces parity) + types in `shared/src/types.ts`.
2. `packages/archetypes/src/<id>/{lint.ts, game.ts, index.ts}` implementing the `Archetype`
   interface (schema, lint, estimateDurationS, create, controlHelp, contentFloors); register it in
   `archetypes/src/index.ts`.
3. `packages/generation/prompts/levels-<id>.md` + a golden game `golden/golden-<id>.json` that
   passes `npx tsx scripts/check-golden.mts <id>` with zero repairs.
4. Add the archetype to the design prompt's menu (`prompts/design.md`).

Supported archetypes now include the **racing** hover cup: 3 template circuits × 3 laps
against 4 AI rivals, with generated worlds, track materials, five vehicle identities,
and a cup-wide choice of boost pads, banked energy pickups, or reserve-only boost
(see `docs/EXTENDING.md`). Deferred archetypes (documented, not built):
see [docs/EXTENDING.md](docs/EXTENDING.md).

## On-device smoke checklist (hardware-only — cannot be tested in CI)

- [ ] Fresh flash → one curl command → reboot → **the menu appears** with no keyboard/mouse
      ever attached, even if Chromium starts before the server is ready.
- [ ] First boot with an unmapped encoder walks through **raw-input mapping** before any menu
      needs mapped buttons ("DragonRise Inc. Generic USB Joystick" and keyboard-mode clones both).
- [ ] **Camera + mic capture**: photo step shows a mirrored preview with oval guide and countdown;
      voice step meters and transcribes. If the wrong input is used, pick the USB camera/mic in
      **Settings → Camera & Mic** (live preview + mic level meter); the choice persists in config.
- [ ] A **real remote generation** completes in under 5 minutes with honest stage progress and a
      cost ticker; the final cost matches the meta.json breakdown.
- [ ] A ready game **launches offline** (WiFi off) with music, SFX, story cards, boss, checkpoints.
- [ ] **15-minute frame-rate soak** on each built-in game holds ~60 fps (SELECT+START debug overlay);
      particle budget degrades before stutter.
- [ ] **Leaderboard persists across reboot** (enter initials, pull the plug, verify).
- [ ] **WiFi switch and recovery** via Settings → WiFi (on-screen keyboard, wrong-password vs
      timeout errors distinguished, B/X cancel paths, retry preserves the entered key, long AP
      lists scroll, and Home reports the new SSID) — mutates NetworkManager, so hardware-only.
- [ ] **Power-loss safety**: yank power mid-generation; on reboot the job shows failed-retryable,
      library intact.
- [ ] `sparkade update` completes and the kiosk **hard-reloads itself** via the version poll.
- [ ] Audio autoplays on the menu without any input (kiosk flag).

## Hardening later (deliberately out of MVP scope)

Manual `sparkade update` on the login user is fine for a hobbyist cabinet. A hardened install
would add: a dedicated service user, checksummed release archives with atomic-symlink updates and
rollback, CI-built artifacts, and a read-only root. Also out of scope: kart items, racing
multiplayer, public player accounts, localization, touch, analytics.

## License notes

Code: MIT. The vendored [Press Start 2P](packages/web/public/fonts/press-start-2p/) font is
SIL OFL 1.1 (license file alongside). Sprite art, golden games and prompts are original.
