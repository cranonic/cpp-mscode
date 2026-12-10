// src/libraries/sources/registry.ts
// Aggregates enabled sources in priority order into a single merged search list with source tags.

import { compareVersions } from '../../util/semver';
import { getRuntimeApi, hasRuntimeApi } from '../../util/api';
import { loadSources, saveSources } from '../store';
import type {
  LibraryDetails,
  LibraryHit,
  LibraryProvider,
  LibrarySource,
  LibrarySourceKind,
} from '../types';
import { conanCenterProvider } from './conancenter';
import { customGitProvider, customJsonProvider } from './customJson';
import { vcpkgProvider } from './vcpkg';

const PROVIDERS: Record<LibrarySourceKind, LibraryProvider> = {
  vcpkg: vcpkgProvider,
  conan: conanCenterProvider,
  'custom-json': customJsonProvider,
  'custom-git': customGitProvider,
};

export function getProviderForKind(kind: LibrarySourceKind): LibraryProvider {
  return PROVIDERS[kind];
}

export function canonicalLibraryKey(name: string): string {
  return name.trim().toLowerCase().replace(/[-_]/g, '');
}

export function mergeSearchResults(
  perSourceResults: Array<{ source: LibrarySource; hits: LibraryHit[] }>,
  options?: { includeHidden?: boolean },
): LibraryHit[] {
  const byKey = new Map<string, LibraryHit>();
  const ordered = [...perSourceResults].sort((a, b) => a.source.priority - b.source.priority);

  for (const { source, hits } of ordered) {
    if (!options?.includeHidden && source.hideFromResults) {
      continue;
    }
    for (const hit of hits) {
      const key = canonicalLibraryKey(hit.name);
      const tag = {
        sourceId: source.id,
        sourceName: source.name,
        kind: source.kind,
        latestVersion: hit.latestVersion,
      };
      const existing = byKey.get(key);
      if (!existing) {
        byKey.set(key, {
          ...hit,
          sources: hit.sources?.length ? [...hit.sources] : [tag],
        });
      } else {
        if (!existing.sources.some((s) => s.sourceId === source.id)) {
          existing.sources.push(tag);
        }
        if (!existing.description && hit.description) existing.description = hit.description;
        if (!existing.homepage && hit.homepage) existing.homepage = hit.homepage;
        if (!existing.license && hit.license) existing.license = hit.license;
        if ((!existing.includes || existing.includes.length === 0) && hit.includes?.length) {
          existing.includes = hit.includes;
        }
        if (hit.latestVersion && compareVersions(existing.latestVersion, hit.latestVersion) < 0) {
          existing.latestVersion = hit.latestVersion;
        }
      }
    }
  }

  return Array.from(byKey.values());
}

export async function searchAllSources(
  query: string,
  options?: { sourceFilterIds?: string[]; signal?: AbortSignal },
): Promise<{ items: LibraryHit[]; fromCacheAny: boolean }> {
  const sources = loadSources().filter(
    (s) =>
      s.enabled &&
      !s.hideFromResults &&
      (!options?.sourceFilterIds?.length || options.sourceFilterIds.includes(s.id)),
  );

  const perSource = await Promise.all(
    sources.map(async (source) => {
      try {
        const hits = await getProviderForKind(source.kind).search(source, query, options?.signal);
        return { source, hits };
      } catch {
        return { source, hits: [] as LibraryHit[] };
      }
    }),
  );

  const items = mergeSearchResults(perSource);
  const fromCacheAny = items.some((i) => i.fromCache);
  return { items, fromCacheAny };
}

export async function getLibraryDetailsAcrossSources(
  name: string,
  preferredSourceId?: string,
  signal?: AbortSignal,
): Promise<LibraryDetails | null> {
  const sources = loadSources().filter((s) => s.enabled);
  const ordered = preferredSourceId
    ? [...sources].sort((a, b) => (a.id === preferredSourceId ? -1 : b.id === preferredSourceId ? 1 : a.priority - b.priority))
    : sources;

  const matchedTags: LibraryDetails['sources'] = [];
  let primary: LibraryDetails | null = null;

  for (const source of ordered) {
    try {
      const details = await getProviderForKind(source.kind).getDetails(source, name, signal);
      if (details) {
        matchedTags.push({
          sourceId: source.id,
          sourceName: source.name,
          kind: source.kind,
          latestVersion: details.latestVersion,
        });
        if (!primary) {
          primary = details;
        }
      }
    } catch {
      /* ignore individual source failure */
    }
  }

  if (!primary) return null;
  return {
    ...primary,
    sources: matchedTags.length > 0 ? matchedTags : primary.sources,
  };
}

export async function testSourceConnection(source: LibrarySource): Promise<{ ok: boolean; message: string }> {
  return getProviderForKind(source.kind).testConnection(source);
}

export async function refreshSourceIndex(sourceId: string): Promise<LibrarySource[]> {
  const sources = loadSources();
  const target = sources.find((s) => s.id === sourceId);
  if (!target) return sources;
  try {
    await getProviderForKind(target.kind).search(target, '');
    target.lastSyncedAt = new Date().toISOString();
    target.lastError = undefined;
    target.lastStatus = 'ok';
  } catch (err) {
    target.lastStatus = 'error';
    target.lastError = err instanceof Error ? err.message : 'Refresh failed';
  }
  await saveSources(sources);
  return sources;
}

export function startAutoRefreshScheduler(): { dispose: () => void } {
  let hours = 24;
  if (hasRuntimeApi()) {
    const val = getRuntimeApi().workspace?.getConfiguration?.('cpp')?.get?.('libraries.autoRefreshHours');
    if (typeof val === 'number' && val >= 0) hours = val;
  }
  if (hours <= 0) {
    return { dispose: () => {} };
  }
  const intervalMs = Math.max(1, hours) * 60 * 60 * 1000;
  const timer = setInterval(() => {
    const enabled = loadSources().filter((s) => s.enabled);
    for (const s of enabled) {
      void refreshSourceIndex(s.id);
    }
  }, intervalMs);

  return { dispose: () => clearInterval(timer) };
}
