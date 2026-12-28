import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const site = join(import.meta.dirname, '..');
const sources = ['app', 'lib', 'workflows'].flatMap((folder) =>
  readdirSync(join(site, folder), { recursive: true, encoding: 'utf8' })
    .filter((name) => /\.tsx?$/.test(name))
    .map((name) => join(folder, name)),
);

it('has no account service and no links to pages that are gone', () => {
  expect(sources.length).toBeGreaterThan(100);
  const offenders = sources.filter((name) =>
    /@clerk|["'`]\/sign-(?:in|up)|\/invite-only|\/admin\/(?:invites|accounts)|credit_(?:accounts|ledger)/.test(
      readFileSync(join(site, name), 'utf8'),
    ),
  );
  expect(offenders).toEqual([]);
  expect(readFileSync(join(site, 'package.json'), 'utf8')).not.toContain('clerk');
});

it('does not point visitors to the admin sign-in', () => {
  const pointers = sources.filter(
    (name) =>
      !name.startsWith(join('app', 'admin')) &&
      readFileSync(join(site, name), 'utf8').includes('/admin/sign-in'),
  );
  expect(pointers).toEqual([]);
});
