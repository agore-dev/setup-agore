import { describe, expect, it } from 'vitest';
import {
  ChecksumError,
  computeSha256,
  findChecksum,
  parseChecksums,
  verifySha256,
} from '../src/checksum';

const HELLO_SHA256 = '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824';
const ARCHIVE = 'agore-skill_0.4.2_linux_amd64.tar.gz';

const CHECKSUMS = [
  `${HELLO_SHA256}  ${ARCHIVE}`,
  `${HELLO_SHA256} *agore-eval_0.2.1_Linux_x86_64.tar.gz`,
  `SHA256 (agore-skill_0.4.2_Windows_x86_64.zip) = ${HELLO_SHA256.toUpperCase()}`,
  '',
  'not a checksum line',
].join('\n');

describe('parseChecksums', () => {
  it('parses GoReleaser GNU, binary-mode and BSD checksum lines', () => {
    const parsed = parseChecksums(CHECKSUMS);
    expect(parsed.get(ARCHIVE)).toBe(HELLO_SHA256);
    expect(parsed.get('agore-eval_0.2.1_Linux_x86_64.tar.gz')).toBe(HELLO_SHA256);
    expect(parsed.get('agore-skill_0.4.2_Windows_x86_64.zip')).toBe(HELLO_SHA256);
  });

  it('strips a leading ./ from filenames', () => {
    const parsed = parseChecksums(`${HELLO_SHA256}  ./${ARCHIVE}`);
    expect(parsed.get(ARCHIVE)).toBe(HELLO_SHA256);
  });
});

describe('findChecksum', () => {
  it('returns the matching checksum', () => {
    expect(findChecksum(CHECKSUMS, ARCHIVE)).toBe(HELLO_SHA256);
  });

  it('matches by basename when a checksum path includes a directory', () => {
    expect(findChecksum(`${HELLO_SHA256}  dist/${ARCHIVE}`, ARCHIVE)).toBe(HELLO_SHA256);
  });

  it('fails closed when the asset entry is missing', () => {
    expect(() => findChecksum(CHECKSUMS, 'agore-skill_9.9.9_linux_amd64.tar.gz')).toThrow(ChecksumError);
    expect(() => findChecksum(CHECKSUMS, 'agore-skill_9.9.9_linux_amd64.tar.gz')).toThrow(
      /No SHA-256 checksum entry found/,
    );
  });

  it('fails when duplicate basenames have conflicting checksums', () => {
    const other = 'a'.repeat(64);
    const conflicting = `${HELLO_SHA256}  a/${ARCHIVE}\n${other}  b/${ARCHIVE}`;
    expect(() => findChecksum(conflicting, ARCHIVE)).toThrow(/conflicting/);
  });
});

describe('computeSha256 / verifySha256', () => {
  it('computes the known SHA-256 of a payload', () => {
    expect(computeSha256('hello')).toBe(HELLO_SHA256);
  });

  it('accepts a matching checksum', () => {
    expect(() => verifySha256(HELLO_SHA256, computeSha256('hello'), ARCHIVE)).not.toThrow();
    expect(() => verifySha256(HELLO_SHA256.toUpperCase(), HELLO_SHA256, ARCHIVE)).not.toThrow();
  });

  it('throws on mismatch', () => {
    expect(() => verifySha256('0'.repeat(64), HELLO_SHA256, ARCHIVE)).toThrow(ChecksumError);
    expect(() => verifySha256('0'.repeat(64), HELLO_SHA256, ARCHIVE)).toThrow(/SHA-256 mismatch/);
  });

  it('throws on malformed expected checksums', () => {
    expect(() => verifySha256('not-a-hash', HELLO_SHA256, ARCHIVE)).toThrow(/Invalid expected SHA-256/);
  });
});
