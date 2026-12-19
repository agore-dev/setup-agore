import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';

export class ChecksumError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ChecksumError';
  }
}

function normalizeFilename(name: string): string {
  return name.trim().replace(/^\.\//, '');
}

function baseName(name: string): string {
  const normalized = normalizeFilename(name);
  const index = Math.max(normalized.lastIndexOf('/'), normalized.lastIndexOf('\\'));
  return index >= 0 ? normalized.slice(index + 1) : normalized;
}

/**
 * Parse a GoReleaser-style `checksums.txt` file.
 *
 * Accepts both `<sha256>  <file>` and `<sha256> *<file>` lines, as well as the
 * BSD form `SHA256 (<file>) = <sha256>`. Unknown lines are ignored.
 */
export function parseChecksums(content: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const gnu = /^([a-fA-F0-9]{64})\s+\*?(.+?)\s*$/.exec(line);
    if (gnu) {
      map.set(normalizeFilename(gnu[2] ?? ''), (gnu[1] ?? '').toLowerCase());
      continue;
    }
    const bsd = /^SHA256\s*\((.+)\)\s*=\s*([a-fA-F0-9]{64})$/i.exec(line);
    if (bsd) {
      map.set(normalizeFilename(bsd[1] ?? ''), (bsd[2] ?? '').toLowerCase());
    }
  }
  return map;
}

/**
 * Look up the expected SHA-256 for an asset. Fails closed when no entry matches.
 */
export function findChecksum(checksumContent: string, assetName: string): string {
  const checksums = parseChecksums(checksumContent);
  const exact = checksums.get(normalizeFilename(assetName));
  if (exact) return exact;

  const wantedBase = baseName(assetName);
  const basenameMatches = new Set<string>();
  for (const [name, hash] of checksums) {
    if (baseName(name) === wantedBase) basenameMatches.add(hash);
  }
  if (basenameMatches.size === 1) {
    return [...basenameMatches][0] as string;
  }
  if (basenameMatches.size > 1) {
    throw new ChecksumError(`Checksums file contains conflicting entries for ${assetName}.`);
  }
  throw new ChecksumError(`No SHA-256 checksum entry found for ${assetName} in checksums.txt.`);
}

export function computeSha256(data: Buffer | string): string {
  return createHash('sha256').update(data).digest('hex');
}

export function computeFileSha256(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    const stream = createReadStream(filePath);
    stream.on('error', reject);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

export function verifySha256(expected: string, actual: string, assetName: string): void {
  const expectedNorm = expected.trim().toLowerCase();
  const actualNorm = actual.trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(expectedNorm)) {
    throw new ChecksumError(`Invalid expected SHA-256 checksum for ${assetName}: "${expected}".`);
  }
  if (expectedNorm !== actualNorm) {
    throw new ChecksumError(
      `SHA-256 mismatch for ${assetName}: expected ${expectedNorm}, got ${actualNorm}. Refusing to extract the archive.`,
    );
  }
}
