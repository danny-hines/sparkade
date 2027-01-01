# Releasing changes to Sparkade clients

Sparkade has three delivery paths. Shared source does not mean shared deployment:
a change can be live on the website while an installed kiosk still runs older code.
Assess each target before calling a production change complete.

## Where code runs

| Target                       | What it runs                                                                                               | How it receives changes                                                                                                                           |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Website and cloud generation | `apps/site` plus imported shared packages and traced runtime files                                         | Build/deploy the site; verify the intended commit reached production.                                                                             |
| Pi kiosk                     | Local Node server, built web shell/engine, repository starter games and assets                             | The operator runs **Settings → System info → Check for updates** or `sparkade update`; this fetches source, builds, and restarts the service.     |
| Standalone Portal            | Signed Android APK containing the native host, web shell/engine, starter games/art, and bootstrap defaults | Build/publish a new versioned APK and promote its update channel, then install on the device. A website deployment does not replace APK contents. |

The Portal bench app connected to a Mac development server is a separate workflow.
Seeing a change there does not establish that the standalone production APK has it.

## Decide which targets need a release

These are starting points. Check imports, build inputs, runtime file reads, and API
consumers before deciding; dependencies and generated assets can cross package boundaries.

| Changed behavior or files                                                                                  | Website/cloud                                                                                             | Pi                                                                                                 | Standalone Portal                                                                                                                                                               |
| ---------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Gameplay/rendering/input in `packages/engine`, `packages/archetypes`, or runtime code in `packages/shared` | Deploy if consumed by the web player or cloud validation.                                                 | Update local build.                                                                                | New APK when included in its runtime.                                                                                                                                           |
| Kiosk screens, styles, controls, or assets in `packages/web`                                               | Deploy for site consumers, such as exported photo/creation helpers or shared fonts.                       | Update local build.                                                                                | New APK.                                                                                                                                                                        |
| Built-in games in `packages/generation/built-ins`                                                          | None: the website neither packs nor plays them.                                                           | Update/restart so the built-in games are installed again, and ones no longer there are taken away. | New APK containing the changed spec **and** its art (100 MB at most in all).                                                                                                    |
| Example games in `packages/generation/golden`                                                              | Check traced files and consumers; redeploy if used. Existing published games are separate stored content. | Update when a prompt or the mock provider uses them; they are not installed.                       | None: they are not in the app.                                                                                                                                                  |
| Generation prompts, providers, or pipeline code in `packages/generation` / `packages/server`               | Deploy when imported by cloud generation.                                                                 | Update kiosks using the changed local code.                                                        | No APK solely for compatible cloud-side generation changes; release one if the client contract, validation, packaged defaults, or playback runtime also changes.                |
| `apps/site` UI, admin, or compatible server API behavior                                                   | Deploy the site.                                                                                          | No local update unless client behavior must change.                                                | No APK unless client behavior must change.                                                                                                                                      |
| Native Android code/resources, `scripts/portal-assets.mts`, or Android dependencies                        | Usually none; trace any shared changes.                                                                   | Usually none.                                                                                      | New APK.                                                                                                                                                                        |
| Pi service, CLI, launcher, or OS provisioning                                                              | Usually none.                                                                                             | Update/re-provision as needed; check whether the updater actually applies the changed OS setting.  | None unless shared behavior is involved.                                                                                                                                        |
| Portal Mac installer or release tooling                                                                    | None.                                                                                                     | None.                                                                                              | Follow the versioned installer/release process; determine whether existing devices need configuration or an APK update. Do not replace assets on an existing versioned release. |
| Documentation, tests, or isolated development tooling                                                      | No runtime release unless build/runtime behavior also changes.                                            | Same.                                                                                              | Same; do not bump the APK just for documentation.                                                                                                                               |

For example, replacing Ember Cup with Spark Token Rally changed a built-in game's spec
and artwork. The Pi could receive it through its source updater. Portal needed a
new APK even though the racing change did not edit Android code. That gap was closed
by `portal-v0.4.5`; adding a tag to the old APK would not have updated the game inside it.

### Adding a generated asset role

Builds before the platformer run-rig release reject a game manifest with any role they don't know.
Pi and Portal manifest readers then drop the whole game's art. Builds since then skip well-formed
unknown entries instead (`knownGameAssets`). Until every kiosk runs such a build, ship readers
first and keep anything that writes a new role switched off. The platformer run in-betweens wait
behind `SPARKADE_PLATFORMER_RUN_RIG=1` for this reason.

### Adding a game type

A kiosk refuses a bundle whose game type its engine cannot run ("requires a cabinet update" /
"requires a Sparkade app update"). Each kiosk build since the platformer2 install release sends
`playableArchetypes` with every cloud job: the types in its own engine registry
(`playableArchetypeIds`). The cloud must make a type outside `ARCHETYPE_IDS` only for a job that
names it; a kiosk that sends no list gets the original six. Ship the kiosk release that can
play the type first, then turn the cloud on. That release's manifest readers also skip unknown
JSON and WAV entries, not only PNG, and the Portal's native layer installs those three file
kinds; a new file kind needs a new APK first.

For platformer2 the cloud side is `SPARKADE_PLATFORMER2_KIOSKS` (with
`SPARKADE_PLATFORMER2_GENERATION`) in the site's environment, off by default: a Platformer job
is made as platformer2 only when the job's list names it (`apps/site/lib/kiosk-platformer2.ts`).
Deploying the site with the switch off changes nothing for any kiosk. Check both halves on real
devices before calling it live: a kiosk on an older build still gets and plays a platformer,
and an updated kiosk gets, installs and plays a platformer2 game.

For shooter2 it is `SPARKADE_SHOOTER2_KIOSKS` (with `SPARKADE_SHOOTER2_GENERATION`), by the same
rule (`apps/site/lib/hosted-shooters.ts`). Its pictures are WebP, a file kind the Portal's native
layer first installs in the release whose shell names `shooter2`, so the two always arrive together.

For hshooter2 it is `SPARKADE_HSHOOTER2_KIOSKS` (with `SPARKADE_HSHOOTER2_GENERATION`), read in the
same place. It needs no file kind that shooter2 does not, but a kiosk build of its own: one that
plays shooter2 does not play hshooter2 until it names it.

For fighter2 it is `SPARKADE_FIGHTER2_KIOSKS` (with `SPARKADE_FIGHTER2_GENERATION`), read in the
same place and by the same rule: no new file kind, but a kiosk build that names `fighter2`.

For racing2 it is `SPARKADE_RACING2_KIOSKS` (with `SPARKADE_RACING2_GENERATION`), read in the same
place and by the same rule: no new file kind, but a kiosk build that names `racing2`. It is the
first type drawn in 3D (WebGL): check it on a real device of each kind before turning it on there.
Planes came to racing2 later. A kiosk build that can fly them also lists `racing2planes`
(`RACING2_PLANES`); for one that lists only `racing2` the site writes `racing2.planes: false` into
the job's settings, and such a job never gets the `plane` ride. No switch is needed, and the site
can be deployed before any kiosk. `racing2tailored` (`RACING2_TAILORED`) works the same way for
cities, liquids and the large sheet of things a game makes its own (`racing2.tailored: false`):
an older build could play such a game, but would show less than was painted for it.
`racing2creatures` (`RACING2_CREATURES`) does it for races on the backs of animals
(`racing2.creatures: false`): without it a job never gets the `mount` or `swimmer` ride. Anything else
added to a type that older builds cannot play needs an entry of its own in the same way.

For adventure2 it is `SPARKADE_ADVENTURE2_KIOSKS` (with `SPARKADE_ADVENTURE2_GENERATION`), read in
the same place and by the same rule: no new file kind, but a kiosk build that names `adventure2`.

`SPARKADE_PLATFORMER2_OPEN_EARLY` in the site's environment (off by default) lets a kiosk play a
platformer2 game once level 1 is made. The job then carries `early` in its snapshot, and the same
bundle and asset addresses serve the unfinished game. No capability is declared for it: a kiosk
build that does not know the field installs the finished game as before, so the order of the
releases does not matter. The switch is read when a job is admitted; turning it off changes only
new jobs. Unlike the types below, a platformer2 game is offered early to every build that knows the
field, installed Portals among them. What is painted first, and the first versions of the hero and
the enemies it opens with, are the site's alone. The bonus run for a player who is ahead of the
painting comes with a kiosk build; one from before it shows a waiting screen for 45 seconds at most.

`SPARKADE_RACING2_OPEN_EARLY` in the site's environment (off by default) does the same for racing2,
once race 1 can be raced. Here the kiosk build matters: every build that knows `early` opens whatever
type it is offered, but only one that names `racing2` in the `opensEarly` list of its jobs can take
the later races while the first is run. The site offers racing2 early to those alone
(`apps/site/lib/hosted-shooters.ts`), and an older build gets the finished game as before, so again
the order of the releases does not matter. It starts for a Pi with its update and for a Portal with
its next APK. `SPARKADE_SHOOTER2_OPEN_EARLY` and `SPARKADE_HSHOOTER2_OPEN_EARLY` (off by default) are
the same for the two shooters, once level 1 can be flown, for a build that names `shooter2` or
`hshooter2` there, and so is `SPARKADE_ADVENTURE2_OPEN_EARLY` for adventure2, once area 1 can be
played. Until an adventure2 game is opened, the site works on the pictures area 1 needs before the
others (`turn` in `packages/server/src/pipeline/adventure2-job.ts`): that is the site's alone, needs
no kiosk build, and changes neither the pictures nor what is paid for. Any further type that opens
early needs both: its place in `earlyArchetypeIds`
(`packages/archetypes/src/index.ts`) and the same check on the site.

The Portal's native layer has its own allow-list of cloud requests (`CloudPolicy.cloudRequest`),
checked on the exact text of each path. A new query field or file kind the web shell sends
must be added there too, in the same APK; the shell's tests do not run that Java check.

## Check what is actually available

Use live repository/release/device state, not a version remembered from a prior task.

- Compare the intended source revision with the website deployment's commit, the
  Pi's installed commit and selected update target, and the Portal release's
  `release.json` → `sourceCommit` plus `versionCode`.
- For Portal, inspect the selected channel's `release.json` as well as the immutable
  versioned release. GitHub's generic “latest release” is not the Portal update source.
- Check the installed device version independently. A successful build, upload,
  channel promotion, or download is not proof of installation or gameplay acceptance.
- Batch compatible source changes into a release when appropriate; not every commit
  needs its own APK. Ensure the chosen release includes all intended changes.

## Deliver and verify each affected target

### Website and cloud

Run checks for the affected consumers, deploy through the project's configured
workflow, and verify the production deployment's commit and changed behavior.
Cloud APIs must keep working with older installed kiosks during rollout. If a change
requires new client capabilities, plan the compatible server/client order before
enabling it. New generation behavior does not automatically regenerate saved games
or replace their published assets.

### Pi

The [update checker](../packages/server/src/system/update.ts) and
[CLI](../packages/cli/src/index.ts) use `git describe --tags --abbrev=0
--exclude=portal-* origin/main`, falling back to `origin/main` when no eligible tag
exists. Check this selection before claiming a push is available: an eligible older
tag can keep a kiosk on older source. Portal version/channel tags must remain excluded
from **both** paths. Account for other platforms' tag namespaces if adding one.

The build is written to `dist-next` folders and put in place only when all of it is
done ([publish-build.mjs](../scripts/publish-build.mjs)), so a build that fails or is
cut off leaves the old one running and the update is offered again. Never make a build
step empty or write into a `dist` folder directly: on 2026-12-31 a Pi that went down in
the middle of its build came back with no server to start.

Updating requires an operator/device action; a source push alone does not rebuild a
running Pi. Verify the installed commit, service restart, and the changed game or UI.
The updater refreshes the kiosk launcher, but a new launcher may need a reboot; OS
dependencies such as Node upgrades may require rerunning the installer. Preserve
device data and registration.

### Portal

Follow [the maintainer release procedure](../apps/portal/README.md#prepare-an-office-release-maintainers)
and [channel promotion procedure](../apps/portal/README.md#wi-fi-updates-and-fleet-version-reports).
The essential steps are:

1. Select a clean, committed source revision containing the intended shared changes.
   Increase Android `versionCode` and `versionName`, update the Mac installer's release
   pin and office guide, and commit those edits. Build with the existing fleet
   signing key using `npm run portal:release`.
2. Verify `release.json` has the intended source commit, `sourceDirty: false`, new
   version, APK checksum, and expected signing certificate. For a starter-game change,
   inspect the packaged `portal-games` spec and every required artwork file, then
   exercise the packaged shell/game. Preserve registration and stored user games.
3. Publish all five prepared release assets together under a new `portal-vX.Y.Z` tag.
   Versioned APKs, tags, and assets stay immutable; corrections use a new version.
   Never generate a replacement signing key to update existing kiosks.
4. Promote the intended channel with `npm run portal:promote -- --release
portal-vX.Y.Z --channel pilot --publish`. Publication and promotion are distinct.
   Pilot availability does not imply stable availability; promote the same validated
   binary to stable when the rollout calls for it and hardware acceptance is complete.
5. On a target device, use **Android Back → Sparkade updates** from Press Start,
   the library, or Settings. Check the correct channel, install, and confirm Android's
   prompt. Verify the installed version, retained registration/controller settings,
   and changed behavior. The [Mac installer](portal-setup.md) is also an update/recovery path.

Keep signing credentials and device secrets outside Git. Rollback requires packaging
the previous good code with a **higher** version code; Android rejects a downgrade.

## Record the handoff

For a production change, include a short release-impact note in the final response or
PR. For each affected target, give its status and any remaining step. For example:

| Target        | Status                                                                                    |
| ------------- | ----------------------------------------------------------------------------------------- |
| Website/cloud | Deployed commit `<sha>`; changed behavior verified.                                       |
| Pi            | Update required; selected source target contains `<sha>`; device installation pending.    |
| Portal        | `portal-vX.Y.Z` published and promoted to pilot; download verified; installation pending. |

Say “not required” for unaffected targets when that distinction matters. Continue any
release work already in the user's requested scope; if a rollout is deferred, state
exactly what remains instead of describing all clients as updated. A new kiosk type
must document its build inputs, update mechanism, and verification here.
