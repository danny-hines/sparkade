// Puts a finished build in the place of the one that is running.
//
// A Pi builds its own update, and can lose power or freeze at any moment of it.
// So a build is written to `dist-next`, beside the `dist` the cabinet starts from,
// and only moved across once it is complete. Each file is renamed over the old one
// (atomic on the same disk) with the entry file last, and files the new build no
// longer has go after that: wherever this stops, `dist` still holds a build that starts.
import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
} from 'node:fs';
import { dirname, join, relative } from 'node:path';

export const NEXT_DIR = 'dist-next';

function filesUnder(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((item) => !item.isDirectory())
    .map((item) => relative(dir, join(item.parentPath, item.name)));
}

/** Without this a power cut soon after the rename can leave an empty file under the new name. */
function flush(path) {
  let fd;
  try {
    fd = openSync(path, 'r');
    fsyncSync(fd);
  } catch {
    /* not every system can flush a folder */
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/** Throws, leaving `dist` as it was, when the new build has no usable entry file. */
export function publishBuild(packageDir, entry) {
  const next = join(packageDir, NEXT_DIR);
  const live = join(packageDir, 'dist');
  const nextEntry = join(next, entry);
  if (!existsSync(nextEntry) || statSync(nextEntry).size === 0) {
    throw new Error(`the build of ${packageDir} has no ${entry}; the old one was kept`);
  }

  const files = filesUnder(next).filter((file) => file !== entry);
  for (const file of [...files, entry]) flush(join(next, file));
  const folders = new Set([live]);
  for (const file of files) {
    const target = join(live, file);
    folders.add(dirname(target));
    mkdirSync(dirname(target), { recursive: true });
    renameSync(join(next, file), target);
  }
  mkdirSync(live, { recursive: true });
  for (const folder of folders) flush(folder);
  renameSync(nextEntry, join(live, entry));
  flush(live);

  const kept = new Set([...files, entry]);
  for (const file of filesUnder(live)) {
    if (!kept.has(file)) rmSync(join(live, file), { force: true });
  }
  rmSync(next, { recursive: true, force: true });
}
