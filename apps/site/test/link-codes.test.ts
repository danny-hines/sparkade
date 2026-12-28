import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  decryptLinkCode,
  encryptLinkCode,
  generateLinkCode,
  linkPath,
  linkSecretConfigured,
  LinkSecretError,
  parseLinkCode,
} from '../lib/link-codes';

beforeEach(() => vi.stubEnv('SPARKADE_INVITE_CODE_SECRET', 's'.repeat(32)));
afterEach(() => vi.unstubAllEnvs());

it('makes unguessable codes that survive being retyped or pasted as a whole link', () => {
  const codes = Array.from({ length: 200 }, generateLinkCode);
  expect(new Set(codes).size).toBe(200);
  for (const code of codes) expect(code).toMatch(/^([A-HJKMNP-Z2-9]{4}-){3}[A-HJKMNP-Z2-9]{4}$/);
  const code = codes[0];
  for (const input of [
    code,
    ` ${code.toLowerCase()} `,
    code.replaceAll('-', ''),
    code.replaceAll('-', ' '),
    `https://sparkade.dev${linkPath(code)}`,
    `https://sparkade.dev/join?next=/play#${code}`,
  ])
    expect(parseLinkCode(input)).toBe(code);
});

it('refuses anything that is not a code', () => {
  for (const input of [null, 7, '', 'ABCD', 'O'.repeat(16), 'A'.repeat(17), 'A'.repeat(501)])
    expect(parseLinkCode(input)).toBeNull();
  expect(parseLinkCode('https://sparkade.dev/join')).toBeNull();
});

it('stores codes encrypted, readable only with the same secret', () => {
  const code = generateLinkCode(),
    stored = encryptLinkCode(code);
  expect(Buffer.from(stored, 'base64').toString('latin1')).not.toContain(code);
  expect(encryptLinkCode(code)).not.toBe(stored);
  expect(decryptLinkCode(stored)).toBe(code);
  vi.stubEnv('SPARKADE_INVITE_CODE_SECRET', 'x'.repeat(32));
  expect(decryptLinkCode(stored)).toBeNull();
  vi.stubEnv('SPARKADE_INVITE_CODE_SECRET', 'short');
  expect(linkSecretConfigured()).toBe(false);
  expect(() => encryptLinkCode(code)).toThrow(LinkSecretError);
});
