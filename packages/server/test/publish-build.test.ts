import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
// @ts-expect-error a plain JavaScript build script, without types
import { publishBuild } from '../../../scripts/publish-build.mjs';

let dir: string;
const write = (path: string, text: string) => {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), text);
};
const live = () =>
  (readdirSync(join(dir, 'dist'), { recursive: true, withFileTypes: true }) as any[])
    .filter((item) => item.isFile())
    .map((item) => item.name)
    .sort();

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'sparkade-publish-'));
  write('dist/index.html', 'old page');
  write('dist/assets/index-old.js', 'old code');
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('putting a finished build in place', () => {
  it('replaces the old build and leaves nothing of it behind', () => {
    write('dist-next/index.html', 'new page');
    write('dist-next/assets/index-new.js', 'new code');
    write('dist-next/fonts/a/b.woff2', 'font');
    publishBuild(dir, 'index.html');
    expect(live()).toEqual(['b.woff2', 'index-new.js', 'index.html']);
    expect(readFileSync(join(dir, 'dist/index.html'), 'utf8')).toBe('new page');
    expect(existsSync(join(dir, 'dist-next'))).toBe(false);
  });

  it('works for a first build, with no old one', () => {
    rmSync(join(dir, 'dist'), { recursive: true });
    write('dist-next/index.js', 'server');
    publishBuild(dir, 'index.js');
    expect(live()).toEqual(['index.js']);
  });

  it.each([
    ['is missing', () => write('dist-next/assets/index-new.js', 'new code')],
    ['is empty', () => write('dist-next/index.html', '')],
  ])('keeps the old build when the entry file %s', (_case, prepare) => {
    prepare();
    expect(() => publishBuild(dir, 'index.html')).toThrow('the old one was kept');
    expect(live()).toEqual(['index-old.js', 'index.html']);
    expect(readFileSync(join(dir, 'dist/index.html'), 'utf8')).toBe('old page');
  });
});
