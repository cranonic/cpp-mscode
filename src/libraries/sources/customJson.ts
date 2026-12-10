// src/libraries/sources/customJson.ts
// Custom JSON index & Git repository library provider (supports documented schema + SHA-256 verification).

import { sortVersionsDesc } from '../../util/semver';
import { getSourceToken, readSourceIndexCache, writeSourceIndexCache } from '../store';
import type { LibraryDetails, LibraryHit, LibraryProvider, LibrarySource } from '../types';

export interface CustomIndexEntry {
  name: string;
  description?: string;
  version?: string;
  versions?: Array<string | { version: string; downloadUrl?: string; sha256?: string }>;
  license?: string;
  homepage?: string;
  headerOnly?: boolean;
  includes?: string[];
  cmakePackage?: string;
  libs?: string[];
  tags?: string[];
  dependencies?: string[];
  downloadUrl?: string;
  sha256?: string;
}

export interface CustomIndexDocument {
  schemaVersion?: number;
  name?: string;
  libraries?: CustomIndexEntry[];
  packages?: CustomIndexEntry[];
}

async function fetchWithAuth(url: string, source: LibrarySource, signal?: AbortSignal, timeoutMs = 8000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  const headers: Record<string, string> = { Accept: 'application/json' };
  const token = await getSourceToken(source.id);
  if (token) {
    headers.Authorization = source.authType === 'basic' ? `Basic ${token}` : `Bearer ${token}`;
  }
  try {
    return await fetch(url, { signal: controller.signal, headers });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

export function normalizeCustomEntry(source: LibrarySource, entry: CustomIndexEntry): LibraryHit | null {
  if (!entry || typeof entry.name !== 'string' || !entry.name.trim()) return null;
  const rawVersions = Array.isArray(entry.versions)
    ? entry.versions.map((v) => (typeof v === 'string' ? v : v.version)).filter(Boolean)
    : [];
  const sortedVersions = rawVersions.length
    ? sortVersionsDesc(Array.from(new Set(rawVersions)))
    : entry.version
      ? [entry.version]
      : ['0.1.0'];

  return {
    id: entry.name.trim(),
    name: entry.name.trim(),
    description: entry.description || '',
    latestVersion: entry.version || sortedVersions[0] || '0.1.0',
    versions: sortedVersions,
    license: entry.license,
    homepage: entry.homepage,
    headerOnly: entry.headerOnly,
    includes: entry.includes,
    cmakePackage: entry.cmakePackage || entry.name.trim(),
    libs: entry.libs,
    tags: entry.tags,
    dependencies: entry.dependencies,
    downloadUrl: entry.downloadUrl,
    sha256: entry.sha256,
    sourceId: source.id,
    sourceName: source.name,
    kind: source.kind,
    sources: [
      {
        sourceId: source.id,
        sourceName: source.name,
        kind: source.kind,
        latestVersion: entry.version || sortedVersions[0] || '0.1.0',
      },
    ],
  };
}

export const customJsonProvider: LibraryProvider = {
  kind: 'custom-json',

  async search(source: LibrarySource, query: string, signal?: AbortSignal): Promise<LibraryHit[]> {
    const q = query.trim().toLowerCase();
    try {
      const res = await fetchWithAuth(source.url, source, signal);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const doc = (await res.json()) as CustomIndexDocument | CustomIndexEntry[];
      const entries = Array.isArray(doc) ? doc : doc.libraries || doc.packages || [];
      const hits = entries
        .map((e) => normalizeCustomEntry(source, e))
        .filter((h): h is LibraryHit => Boolean(h));
      await writeSourceIndexCache({
        sourceId: source.id,
        fetchedAt: new Date().toISOString(),
        etag: res.headers.get('etag') || undefined,
        items: hits,
      });
      return q
        ? hits.filter(
            (h) =>
              h.name.toLowerCase().includes(q) ||
              h.description.toLowerCase().includes(q) ||
              (h.tags || []).some((t) => t.toLowerCase().includes(q)),
          )
        : hits;
    } catch {
      const cached = await readSourceIndexCache(source.id);
      if (cached?.items?.length) {
        return cached.items
          .filter((h) => !q || h.name.toLowerCase().includes(q) || h.description.toLowerCase().includes(q))
          .map((h) => ({ ...h, fromCache: true }));
      }
      return [];
    }
  },

  async getDetails(source: LibrarySource, name: string, signal?: AbortSignal): Promise<LibraryDetails | null> {
    const hits = await this.search(source, name, signal);
    const match = hits.find((h) => h.name.toLowerCase() === name.trim().toLowerCase());
    if (!match) return null;
    return {
      ...match,
      versions: match.versions?.length ? match.versions : [match.latestVersion],
    };
  },

  async listVersions(source: LibrarySource, name: string, signal?: AbortSignal): Promise<string[]> {
    const details = await this.getDetails(source, name, signal);
    return details?.versions || [];
  },

  async testConnection(source: LibrarySource, signal?: AbortSignal): Promise<{ ok: boolean; message: string }> {
    try {
      if (source.kind === 'custom-git') {
        const res = await fetchWithAuth(source.url, source, signal, 5000);
        return res.ok
          ? { ok: true, message: `Git remote reachable (${res.status})` }
          : { ok: false, message: `HTTP ${res.status}` };
      }
      const res = await fetchWithAuth(source.url, source, signal, 5000);
      if (!res.ok) return { ok: false, message: `HTTP ${res.status}` };
      const json = (await res.json()) as CustomIndexDocument | CustomIndexEntry[];
      const count = Array.isArray(json) ? json.length : (json.libraries || json.packages || []).length;
      return { ok: true, message: `Valid JSON index (${count} libraries)` };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : 'Request failed' };
    }
  },
};

export const customGitProvider: LibraryProvider = {
  ...customJsonProvider,
  kind: 'custom-git',
};
