// Which package-lock.json the installed node_modules came from. Comparing the
// lockfile before and after the pull is not enough: when an update stops between
// the pull and the end of the install, the next one sees no change and skips it.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const noteIn = (dir: string): string => join(dir, 'node_modules', '.sparkade-lock');

/** Null when nothing is installed, or it was installed before this note existed. */
export function installedLock(dir: string): string | null {
  return existsSync(noteIn(dir)) ? readFileSync(noteIn(dir), 'utf8').trim() : null;
}

export function recordInstalledLock(dir: string, lock: string): void {
  if (existsSync(join(dir, 'node_modules'))) writeFileSync(noteIn(dir), `${lock}\n`);
}
