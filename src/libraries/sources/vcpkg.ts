// src/libraries/sources/vcpkg.ts
// Official microsoft/vcpkg registry provider with offline cache fallback.

import { sortVersionsDesc } from '../../util/semver';
import { readSourceIndexCache, writeSourceIndexCache } from '../store';
import type { LibraryDetails, LibraryHit, LibraryProvider, LibrarySource } from '../types';

const VCPKG_FALLBACK_CATALOG: Omit<LibraryHit, 'sourceId' | 'sourceName' | 'kind' | 'sources'>[] = [
  {
    id: 'fmt',
    name: 'fmt',
    description: 'A modern formatting library providing a fast and safe alternative to C stdio and C++ iostreams.',
    latestVersion: '11.0.2',
    versions: ['11.0.2', '10.2.1', '9.1.0'],
    license: 'MIT',
    homepage: 'https://fmt.dev',
    headerOnly: false,
    includes: ['fmt/core.h', 'fmt/format.h'],
    cmakePackage: 'fmt',
    libs: ['fmt'],
    tags: ['formatting', 'io', 'c++11'],
    dependencies: [],
  },
  {
    id: 'nlohmann-json',
    name: 'nlohmann-json',
    description: 'JSON for Modern C++ — intuitive syntax, trivial integration, header-only.',
    latestVersion: '3.11.3',
    versions: ['3.11.3', '3.11.2', '3.10.5'],
    license: 'MIT',
    homepage: 'https://json.nlohmann.me',
    headerOnly: true,
    includes: ['nlohmann/json.hpp'],
    cmakePackage: 'nlohmann_json',
    libs: [],
    tags: ['json', 'serialization', 'header-only'],
    dependencies: [],
  },
  {
    id: 'spdlog',
    name: 'spdlog',
    description: 'Very fast, header-only/compiled, C++ logging library.',
    latestVersion: '1.14.1',
    versions: ['1.14.1', '1.13.0', '1.12.0'],
    license: 'MIT',
    homepage: 'https://github.com/gabime/spdlog',
    headerOnly: true,
    includes: ['spdlog/spdlog.h'],
    cmakePackage: 'spdlog',
    libs: ['spdlog'],
    tags: ['logging', 'diagnostics'],
    dependencies: ['fmt'],
  },
  {
    id: 'catch2',
    name: 'catch2',
    description: 'A modern, C++-native, test framework for unit-tests, TDD and BDD.',
    latestVersion: '3.7.0',
    versions: ['3.7.0', '3.6.0', '2.13.10'],
    license: 'BSL-1.0',
    homepage: 'https://github.com/catchorg/Catch2',
    headerOnly: false,
    includes: ['catch2/catch_test_macros.hpp'],
    cmakePackage: 'Catch2',
    libs: ['Catch2Main', 'Catch2'],
    tags: ['testing', 'tdd', 'unit-test'],
    dependencies: [],
  },
  {
    id: 'gtest',
    name: 'gtest',
    description: 'GoogleTest — Google Testing and Mocking Framework.',
    latestVersion: '1.15.2',
    versions: ['1.15.2', '1.14.0'],
    license: 'BSD-3-Clause',
    homepage: 'https://google.github.io/googletest/',
    headerOnly: false,
    includes: ['gtest/gtest.h'],
    cmakePackage: 'GTest',
    libs: ['gtest', 'gtest_main'],
    tags: ['testing', 'mocking'],
    dependencies: [],
  },
  {
    id: 'glm',
    name: 'glm',
    description: 'OpenGL Mathematics (GLM) header-only C++ mathematics library for graphics software.',
    latestVersion: '1.0.1',
    versions: ['1.0.1', '0.9.9.8'],
    license: 'MIT',
    homepage: 'https://glm.g-truc.net',
    headerOnly: true,
    includes: ['glm/glm.hpp'],
    cmakePackage: 'glm',
    libs: [],
    tags: ['math', 'graphics', 'header-only'],
    dependencies: [],
  },
  {
    id: 'sqlite3',
    name: 'sqlite3',
    description: 'SQLite is a C-language library implementing a small, fast, self-contained SQL database engine.',
    latestVersion: '3.46.1',
    versions: ['3.46.1', '3.45.3'],
    license: 'blessing',
    homepage: 'https://sqlite.org',
    headerOnly: false,
    includes: ['sqlite3.h'],
    cmakePackage: 'unofficial-sqlite3',
    libs: ['sqlite3'],
    tags: ['database', 'sql', 'c'],
    dependencies: [],
  },
  {
    id: 'eigen3',
    name: 'eigen3',
    description: 'C++ template library for linear algebra: matrices, vectors, numerical solvers.',
    latestVersion: '3.4.0',
    versions: ['3.4.0'],
    license: 'MPL-2.0',
    homepage: 'https://eigen.tuxfamily.org',
    headerOnly: true,
    includes: ['Eigen/Dense'],
    cmakePackage: 'Eigen3',
    libs: [],
    tags: ['linear-algebra', 'math', 'header-only'],
    dependencies: [],
  },
  {
    id: 'zlib',
    name: 'zlib',
    description: 'A Massively Spiffy Yet Delicately Unobtrusive Compression Library.',
    latestVersion: '1.3.1',
    versions: ['1.3.1', '1.3'],
    license: 'Zlib',
    homepage: 'https://zlib.net',
    headerOnly: false,
    includes: ['zlib.h'],
    cmakePackage: 'ZLIB',
    libs: ['z'],
    tags: ['compression', 'c'],
    dependencies: [],
  },
  {
    id: 'asio',
    name: 'asio',
    description: 'Cross-platform C++ library for network and low-level I/O programming.',
    latestVersion: '1.30.2',
    versions: ['1.30.2', '1.28.2'],
    license: 'BSL-1.0',
    homepage: 'https://think-async.com/Asio/',
    headerOnly: true,
    includes: ['asio.hpp'],
    cmakePackage: 'asio',
    libs: [],
    tags: ['networking', 'async', 'header-only'],
    dependencies: [],
  },
];

async function fetchJsonWithTimeout(url: string, signal?: AbortSignal, timeoutMs = 7000): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

function toHit(
  source: LibrarySource,
  item: Omit<LibraryHit, 'sourceId' | 'sourceName' | 'kind' | 'sources'>,
  fromCache = false,
): LibraryHit {
  return {
    ...item,
    sourceId: source.id,
    sourceName: source.name,
    kind: 'vcpkg',
    sources: [
      {
        sourceId: source.id,
        sourceName: source.name,
        kind: 'vcpkg',
        latestVersion: item.latestVersion,
      },
    ],
    fromCache,
  };
}

function filterItems(items: LibraryHit[], query: string): LibraryHit[] {
  const q = query.trim().toLowerCase();
  if (!q) return items;
  return items.filter(
    (it) =>
      it.name.toLowerCase().includes(q) ||
      it.description.toLowerCase().includes(q) ||
      (it.tags || []).some((t) => t.toLowerCase().includes(q)),
  );
}

export const vcpkgProvider: LibraryProvider = {
  kind: 'vcpkg',

  async search(source: LibrarySource, query: string, signal?: AbortSignal): Promise<LibraryHit[]> {
    const trimmed = query.trim();
    const baseUrl = source.url.replace(/\/+$/, '');
    const apiUrl = `${baseUrl}/api/ports?q=${encodeURIComponent(trimmed)}`;

    try {
      const data = (await fetchJsonWithTimeout(apiUrl, signal)) as {
        ports?: Array<{
          name?: string;
          version?: string;
          description?: string;
          homepage?: string;
          license?: string;
          dependencies?: string[];
        }>;
      };
      if (Array.isArray(data?.ports)) {
        const items = data.ports
          .filter((p) => Boolean(p?.name))
          .map((p) =>
            toHit(source, {
              id: p.name!,
              name: p.name!,
              description: Array.isArray(p.description) ? p.description.join(' ') : String(p.description || ''),
              latestVersion: String(p.version || 'latest'),
              license: p.license,
              homepage: p.homepage,
              dependencies: Array.isArray(p.dependencies) ? p.dependencies : [],
              cmakePackage: p.name!,
            }),
          );
        if (!trimmed) {
          await writeSourceIndexCache({
            sourceId: source.id,
            fetchedAt: new Date().toISOString(),
            items: items.slice(0, 200),
          });
        }
        return filterItems(items, trimmed);
      }
    } catch {
      // Fall through to GitHub raw port baseline / cached index when vcpkg.io API is unreachable
    }

    if (trimmed && /^[a-z0-9][a-z0-9-]*$/i.test(trimmed)) {
      try {
        const rawUrl = `https://raw.githubusercontent.com/microsoft/vcpkg/master/ports/${encodeURIComponent(trimmed.toLowerCase())}/vcpkg.json`;
        const port = (await fetchJsonWithTimeout(rawUrl, signal, 5000)) as {
          name?: string;
          version?: string;
          'version-semver'?: string;
          'version-date'?: string;
          'version-string'?: string;
          description?: string | string[];
          homepage?: string;
          license?: string;
          dependencies?: Array<string | { name?: string }>;
        };
        if (port?.name) {
          const ver = port.version || port['version-semver'] || port['version-date'] || port['version-string'] || 'latest';
          return [
            toHit(source, {
              id: port.name,
              name: port.name,
              description: Array.isArray(port.description) ? port.description.join(' ') : String(port.description || ''),
              latestVersion: String(ver),
              license: port.license,
              homepage: port.homepage,
              cmakePackage: port.name,
              dependencies: Array.isArray(port.dependencies)
                ? port.dependencies.map((d) => (typeof d === 'string' ? d : d.name || '')).filter(Boolean)
                : [],
            }),
          ];
        }
      } catch {
        // Fall through to cached/offline index
      }
    }

    const cached = await readSourceIndexCache(source.id);
    if (cached?.items?.length) {
      return filterItems(cached.items.map((x) => ({ ...x, fromCache: true })), trimmed);
    }

    return filterItems(
      VCPKG_FALLBACK_CATALOG.map((item) => toHit(source, item, true)),
      trimmed,
    );
  },

  async getDetails(source: LibrarySource, name: string, signal?: AbortSignal): Promise<LibraryDetails | null> {
    const cleanName = name.trim().toLowerCase();
    try {
      const rawUrl = `https://raw.githubusercontent.com/microsoft/vcpkg/master/ports/${encodeURIComponent(cleanName)}/vcpkg.json`;
      const port = (await fetchJsonWithTimeout(rawUrl, signal, 5000)) as Record<string, unknown>;
      const ver = String(port.version || port['version-semver'] || port['version-date'] || port['version-string'] || 'latest');
      const versions = await this.listVersions(source, cleanName, signal);
      const fallback = VCPKG_FALLBACK_CATALOG.find((c) => c.name.toLowerCase() === cleanName);
      return {
        ...toHit(source, {
          id: String(port.name || cleanName),
          name: String(port.name || cleanName),
          description: Array.isArray(port.description)
            ? port.description.join(' ')
            : String(port.description || fallback?.description || ''),
          latestVersion: ver,
          license: typeof port.license === 'string' ? port.license : fallback?.license,
          homepage: typeof port.homepage === 'string' ? port.homepage : fallback?.homepage,
          includes: fallback?.includes,
          headerOnly: fallback?.headerOnly,
          cmakePackage: fallback?.cmakePackage || String(port.name || cleanName),
          libs: fallback?.libs,
          dependencies: Array.isArray(port.dependencies)
            ? (port.dependencies as Array<string | { name?: string }>)
                .map((d) => (typeof d === 'string' ? d : d.name || ''))
                .filter(Boolean)
            : fallback?.dependencies || [],
        }),
        versions: versions.length ? versions : [ver],
        portUrl: `https://github.com/microsoft/vcpkg/tree/master/ports/${encodeURIComponent(cleanName)}`,
      };
    } catch {
      const hits = await this.search(source, cleanName, signal);
      const exact = hits.find((h) => h.name.toLowerCase() === cleanName) || hits[0];
      if (!exact) return null;
      return {
        ...exact,
        versions: exact.versions?.length ? exact.versions : [exact.latestVersion],
        portUrl: `https://github.com/microsoft/vcpkg/tree/master/ports/${encodeURIComponent(cleanName)}`,
      };
    }
  },

  async listVersions(_source: LibrarySource, name: string, signal?: AbortSignal): Promise<string[]> {
    const cleanName = name.trim().toLowerCase();
    const prefix = cleanName[0] ? `${cleanName[0]}-` : '';
    try {
      const url = `https://raw.githubusercontent.com/microsoft/vcpkg/master/versions/${prefix}/${encodeURIComponent(cleanName)}.json`;
      const data = (await fetchJsonWithTimeout(url, signal, 5000)) as {
        versions?: Array<{ version?: string; 'version-semver'?: string; 'version-date'?: string; 'version-string'?: string }>;
      };
      if (Array.isArray(data?.versions)) {
        const list = data.versions
          .map((v) => v.version || v['version-semver'] || v['version-date'] || v['version-string'] || '')
          .filter(Boolean);
        return sortVersionsDesc(Array.from(new Set(list)));
      }
    } catch {
      /* fallback */
    }
    const local = VCPKG_FALLBACK_CATALOG.find((x) => x.name.toLowerCase() === cleanName);
    return local?.versions ? sortVersionsDesc(local.versions) : [];
  },

  async testConnection(source: LibrarySource, signal?: AbortSignal): Promise<{ ok: boolean; message: string }> {
    try {
      await fetchJsonWithTimeout(
        'https://raw.githubusercontent.com/microsoft/vcpkg/master/ports/fmt/vcpkg.json',
        signal,
        5000,
      );
      return { ok: true, message: `Connected to ${source.name}` };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : 'Connection failed (offline cache active)' };
    }
  },
};
