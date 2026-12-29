# Built-in games

The games every kiosk ships with, playable with no network. Each is `<id>.json` with its art and
music beside it in `<id>.assets/`; the art's `manifest.json` holds every file's checksum.

| Game                  | Kind      | Stars    |
| --------------------- | --------- | -------- |
| The Connectagon       | Fighter   | Mark     |
| The Drawing Board     | Adventure | Chris    |
| Leave It to Jolly     | Platformer | Jolly   |
| The Longest High Five | H-shooter | Boz      |
| Training Run          | V-shooter | Alexandr |

`seedBuiltInGames` (`packages/server/src/storage/files.ts`) installs them at every server start, puts
back one that no longer matches its source, and takes away a built-in game that is no longer here,
with its scores. It never touches a game a player made. A Portal carries them inside its app
(`scripts/portal-assets.mts`), so a change here needs a new Portal app as well as a Pi update
([docs/releases.md](../../../docs/releases.md)). The website does not use them.

The app updater on a Portal takes an app of 100 MB at most, so keep all of this near 70 MB.

`packages/generation/golden` is something else: one example game of each kind, which the prompts, the
mock provider, the tests and the dev pages use. No kiosk installs those. To have them in a local
library too, start the server with `SPARKADE_EXAMPLE_GAMES=1`.
