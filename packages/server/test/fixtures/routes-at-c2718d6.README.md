# routes-at-c2718d6.json

The server's responses at commit `c2718d6`, before the platformer2 setting
existed. `platformer2-switch-routes.test.ts` compares the current server with
this file.

Captured 2026-12-04:

1. `git worktree add --detach <tmp>/sparkade-c2718d6 c2718d6`. Its
   `node_modules` was a real folder that held one symlink per entry of the
   repo's `node_modules`, with one exception: `@sparkade/*` linked to the
   worktree's own `packages/<name>` and `apps/site`. `packages/server` and
   `packages/web` `node_modules` were symlinked. Nothing was installed.
2. A check confirmed that the old code was the code running:
   - From the worktree, `@sparkade/shared` resolved to the worktree's
     `packages/shared/src/index.ts`.
   - `GENERATED_GAME_ASSET_FILES` there had no `platformer2*` roles.
   - With `SPARKADE_PLATFORMER2_GENERATION=1` set, that server refused
     `POST /api/games` with `requestedArchetype: "platformer2"` with a 400.
3. The fixture server was started from the worktree with a clean environment
   (`env -i`, and no `.env` exists in a worktree):
   `SPARKADE_PROVIDER=mock SPARKADE_MOCK_FAST=1 SPARKADE_DATA=<fresh tmp>
   SPARKADE_PORT=<free> SPARKADE_PUBLIC_ORIGIN= SPARKADE_KIOSK_API_KEY=
   SPARKADE_GENERATION_MODE= tsx packages/server/src/index.ts`.
4. The request list and normaliser in `../helpers/route-replay.ts` were
   replayed over HTTP with `fetch`. The capture then waited for the accepted
   mock job to finish, stopped the server and removed the worktree.

The file holds only mock and golden data: built-in game specs and default
settings. It has no keys and no paths, because the data folder is normalised
to `<dataDir>`. The normaliser's rules are documented on `normalise()` in
`route-replay.ts`.

## One difference that is not platformer2's

On 2026-12-20 the default text model became `muse-ember-1.1`, because Meta's API stopped serving
the Spark Contributor models the fixture's server named. The settings response names the new
model on five stages and lists two Ember price rows, and each of the eighteen estimates moves by
a fraction of a cent. The test lists exactly those differences (`textModelChange`) and still
fails on any other; the fixture itself was not recaptured.
