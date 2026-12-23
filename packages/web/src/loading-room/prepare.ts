// Gets the loading room ready before it is needed. On a Pi 3 its code, art and
// sounds take over a second, which the player would spend looking at a black
// screen; the wizard asks for them as soon as a platformer is chosen.
let used = false;

/** The room's code, in a chunk of its own. */
export function importRoom(): Promise<typeof import('./view')> {
  used = true;
  return import('./view');
}

/** Best effort: whatever fails here is tried again when the room opens. */
export function prepareLoadingRoom(): void {
  importRoom()
    .then(({ prepareRoom }) => prepareRoom())
    .catch(() => {});
}

/** Let go of what was made ready, once the player is somewhere else. */
export function releaseLoadingRoom(): void {
  if (!used) return;
  used = false;
  import('./view').then(
    ({ releaseRoom }) => releaseRoom(),
    () => {},
  );
}
