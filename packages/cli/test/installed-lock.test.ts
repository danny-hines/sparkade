import { afterEach, beforeEach, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { installedLock, recordInstalledLock } from '../src/installed-lock';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'sparkade-lock-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

it('remembers which lockfile the installed packages came from', () => {
  mkdirSync(join(dir, 'node_modules'));
  expect(installedLock(dir)).toBeNull();
  recordInstalledLock(dir, 'abc123');
  expect(installedLock(dir)).toBe('abc123');
});

it('notes nothing while nothing is installed', () => {
  recordInstalledLock(dir, 'abc123');
  expect(installedLock(dir)).toBeNull();
});
