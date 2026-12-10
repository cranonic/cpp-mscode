// src/util/semver.ts
// Semver and date-based version parsing/comparison (supports vcpkg/conan version forms).

export interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
  prerelease: string[];
  raw: string;
}

const SEMVER_RE = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?(?:\+.*)?$/;

export function parseVersion(raw: string): ParsedSemver | null {
  const cleaned = (raw || '').trim();
  if (!cleaned) return null;
  // Normalize calver dates like 2024.05.12 or 2024-05-12
  const normalized = /^\d{4}-\d{2}-\d{2}/.test(cleaned)
    ? cleaned.replace(/-/g, '.')
    : cleaned;
  const match = SEMVER_RE.exec(normalized);
  if (!match) return null;
  return {
    major: Number(match[1] || 0),
    minor: Number(match[2] || 0),
    patch: Number(match[3] || 0),
    prerelease: match[4] ? match[4].split('.') : [],
    raw: cleaned,
  };
}

function comparePreIdentifiers(a: string, b: string): number {
  const aNum = /^\d+$/.test(a);
  const bNum = /^\d+$/.test(b);
  if (aNum && bNum) return Number(a) - Number(b);
  if (aNum) return -1;
  if (bNum) return 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

export function compareVersions(a: string, b: string): number {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (!pa || !pb) {
    return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
  }
  if (pa.major !== pb.major) return pa.major - pb.major;
  if (pa.minor !== pb.minor) return pa.minor - pb.minor;
  if (pa.patch !== pb.patch) return pa.patch - pb.patch;
  if (pa.prerelease.length === 0 && pb.prerelease.length === 0) return 0;
  if (pa.prerelease.length === 0) return 1;
  if (pb.prerelease.length === 0) return -1;
  const len = Math.max(pa.prerelease.length, pb.prerelease.length);
  for (let i = 0; i < len; i++) {
    const ai = pa.prerelease[i];
    const bi = pb.prerelease[i];
    if (ai === undefined) return -1;
    if (bi === undefined) return 1;
    const cmp = comparePreIdentifiers(ai, bi);
    if (cmp !== 0) return cmp;
  }
  return 0;
}

export function isUpdateAvailable(installed: string, latest: string): boolean {
  if (!installed || !latest) return false;
  return compareVersions(installed, latest) < 0;
}

export function isMajorUpgrade(installed: string, latest: string): boolean {
  const pi = parseVersion(installed);
  const pl = parseVersion(latest);
  if (!pi || !pl) return false;
  return pl.major > pi.major;
}

export function sortVersionsDesc(versions: string[]): string[] {
  return [...versions].sort((a, b) => compareVersions(b, a));
}
