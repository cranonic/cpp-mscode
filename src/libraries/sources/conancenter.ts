// src/libraries/sources/conancenter.ts
// ConanCenter v2 remote API provider (https://center2.conan.io).

import { sortVersionsDesc } from '../../util/semver';
import { getSourceToken, readSourceIndexCache, writeSourceIndexCache } from '../store';
import type { LibraryDetails, LibraryHit, LibraryProvider, LibrarySource } from '../types';

const CONAN_FALLBACK_CATALOG: Omit<LibraryHit, 'sourceId' | 'sourceName' | 'kind' | 'sources'>[] = [
  {
    id: 'fmt',
    name: 'fmt',
    description: 'A modern formatting library.',
    latestVersion: '11.0.2',
    versions: ['11.0.2', '10.2.1', '9.1.0'],
    license: 'MIT',
    homepage: 'https://fmt.dev',
    headerOnly: false,
    includes: ['fmt/core.h'],
    cmakePackage: 'fmt',
    libs: ['fmt'],
    tags: ['formatting', 'io'],
  },
  {
    id: 'nlohmann_json',
    name: 'nlohmann_json',
    description: 'JSON for Modern C++.',
    latestVersion: '3.11.3',
    versions: ['3.11.3', '3.11.2'],
    license: 'MIT',
    homepage: 'https://json.nlohmann.me',
    headerOnly: true,
    includes: ['nlohmann/json.hpp'],
    cmakePackage: 'nlohmann_json',
    libs: [],
    tags: ['json', 'header-only'],
  },
  {
    id: 'boost',
    name: 'boost',
    description: 'Boost provides free peer-reviewed portable C++ source libraries.',
    latestVersion: '1.86.0',
    versions: ['1.86.0', '1.85.0'],
    license: 'BSL-1.0',
    homepage: 'https://www.boost.org',
    headerOnly: false,
    includes: ['boost/asio.hpp'],
    cmakePackage: 'Boost',
    libs: ['boost_system'],
    tags: ['utilities', 'async', 'containers'],
  },
  {
    id: 'openssl',
    name: 'openssl',
    description: 'A toolkit for the Transport Layer Security (TLS) and Secure Sockets Layer (SSL) protocols.',
    latestVersion: '3.3.2',
    versions: ['3.3.2', '3.2.2'],
    license: 'Apache-2.0',
    homepage: 'https://openssl.org',
    headerOnly: false,
    includes: ['openssl/ssl.h'],
    cmakePackage: 'OpenSSL',
    libs: ['ssl', 'crypto'],
    tags: ['crypto', 'tls', 'security'],
  },
  {
    id: 'libcurl',
    name: 'libcurl',
    description: 'Free and easy-to-use client-side URL transfer library.',
    latestVersion: '8.9.1',
    versions: ['8.9.1', '8.8.0'],
    license: 'curl',
    homepage: 'https://curl.se/libcurl/',
    headerOnly: false,
    includes: ['curl/curl.h'],
    cmakePackage: 'CURL',
    libs: ['curl'],
    tags: ['http', 'networking'],
  },
];

async function buildAuthHeaders(source: LibrarySource): Promise<Record<string, string>> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  const token = await getSourceToken(source.id);
  if (token) {
    headers.Authorization = source.authType === 'basic' ? `Basic ${token}` : `Bearer ${token}`;
  }
  return headers;
}

async function fetchConanJson(url: string, source: LibrarySource, signal?: AbortSignal, timeoutMs = 7000): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: await buildAuthHeaders(source),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

function parseConanRef(ref: string): { name: string; version: string } | null {
  const clean = ref.split('#')[0] || '';
  const atIdx = clean.indexOf('@');
  const pkgPart = atIdx >= 0 ? clean.slice(0, atIdx) : clean;
  const slashIdx = pkgPart.indexOf('/');
  if (slashIdx <= 0) return null;
  return {
    name: pkgPart.slice(0, slashIdx),
    version: pkgPart.slice(slashIdx + 1),
  };
}

function toConanHit(
  source: LibrarySource,
  item: Omit<LibraryHit, 'sourceId' | 'sourceName' | 'kind' | 'sources'>,
  fromCache = false,
): LibraryHit {
  return {
    ...item,
    sourceId: source.id,
    sourceName: source.name,
    kind: 'conan',
    sources: [
      {
        sourceId: source.id,
        sourceName: source.name,
        kind: 'conan',
        latestVersion: item.latestVersion,
      },
    ],
    fromCache,
  };
}

export const conanCenterProvider: LibraryProvider = {
  kind: 'conan',

  async search(source: LibrarySource, query: string, signal?: AbortSignal): Promise<LibraryHit[]> {
    const trimmed = query.trim();
    const baseUrl = source.url.replace(/\/+$/, '');
    const pattern = trimmed ? `*${trimmed}*` : '*';
    const url = `${baseUrl}/v2/conans/search?q=${encodeURIComponent(pattern)}`;

    try {
      const data = (await fetchConanJson(url, source, signal)) as { results?: string[] };
      if (Array.isArray(data?.results)) {
        const byName = new Map<string, string[]>();
        for (const ref of data.results) {
          const parsed = parseConanRef(ref);
          if (!parsed) continue;
          const list = byName.get(parsed.name) || [];
          list.push(parsed.version);
          byName.set(parsed.name, list);
        }

        const hits: LibraryHit[] = [];
        for (const [name, versions] of byName.entries()) {
          const sorted = sortVersionsDesc(Array.from(new Set(versions)));
          hits.push(
            toConanHit(source, {
              id: name,
              name,
              description: `ConanCenter recipe (${sorted.length} versions available)`,
              latestVersion: sorted[0] || 'latest',
              versions: sorted,
              cmakePackage: name,
              includes: [`${name}/${name}.h`],
            }),
          );
        }
        if (!trimmed && hits.length > 0) {
          await writeSourceIndexCache({
            sourceId: source.id,
            fetchedAt: new Date().toISOString(),
            items: hits.slice(0, 200),
          });
        }
        return hits.slice(0, 120);
      }
    } catch {
      /* offline or CORS fallback */
    }

    const cached = await readSourceIndexCache(source.id);
    if (cached?.items?.length) {
      const q = trimmed.toLowerCase();
      return cached.items
        .filter((x) => !q || x.name.toLowerCase().includes(q) || x.description.toLowerCase().includes(q))
        .map((x) => ({ ...x, fromCache: true }));
    }

    const q = trimmed.toLowerCase();
    return CONAN_FALLBACK_CATALOG.filter(
      (x) => !q || x.name.toLowerCase().includes(q) || x.description.toLowerCase().includes(q),
    ).map((x) => toConanHit(source, x, true));
  },

  async getDetails(source: LibrarySource, name: string, signal?: AbortSignal): Promise<LibraryDetails | null> {
    const cleanName = name.trim();
    const versions = await this.listVersions(source, cleanName, signal);
    const hits = await this.search(source, cleanName, signal);
    const match = hits.find((h) => h.name.toLowerCase() === cleanName.toLowerCase()) || hits[0];
    if (!match && versions.length === 0) return null;
    const base = match || toConanHit(source, {
      id: cleanName,
      name: cleanName,
      description: `Conan package ${cleanName}`,
      latestVersion: versions[0] || 'latest',
      versions,
      cmakePackage: cleanName,
    });
    return {
      ...base,
      versions: versions.length ? versions : base.versions || [base.latestVersion],
      recipeUrl: `https://conan.io/center/recipes/${encodeURIComponent(cleanName)}`,
    };
  },

  async listVersions(source: LibrarySource, name: string, signal?: AbortSignal): Promise<string[]> {
    const cleanName = name.trim();
    const baseUrl = source.url.replace(/\/+$/, '');
    try {
      const data = (await fetchConanJson(
        `${baseUrl}/v2/conans/search?q=${encodeURIComponent(`${cleanName}/*`)}`,
        source,
        signal,
      )) as { results?: string[] };
      if (Array.isArray(data?.results)) {
        const versions = data.results
          .map(parseConanRef)
          .filter((p): p is { name: string; version: string } => Boolean(p && p.name.toLowerCase() === cleanName.toLowerCase()))
          .map((p) => p.version);
        return sortVersionsDesc(Array.from(new Set(versions)));
      }
    } catch {
      /* fallback */
    }
    const local = CONAN_FALLBACK_CATALOG.find((x) => x.name.toLowerCase() === cleanName.toLowerCase());
    return local?.versions ? sortVersionsDesc(local.versions) : [];
  },

  async testConnection(source: LibrarySource, signal?: AbortSignal): Promise<{ ok: boolean; message: string }> {
    const baseUrl = source.url.replace(/\/+$/, '');
    try {
      await fetchConanJson(`${baseUrl}/v2/ping`, source, signal, 5000);
      return { ok: true, message: `Connected to ${source.name}` };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : 'Ping failed' };
    }
  },
};
