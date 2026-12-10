import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mergeSearchResults } from '../src/libraries/sources/registry.ts';
import { customJsonProvider } from '../src/libraries/sources/customJson.ts';
import type { LibraryHit, LibrarySource } from '../src/libraries/types.ts';

const vcpkgSource: LibrarySource = {
  id: 'vcpkg',
  name: 'vcpkg',
  kind: 'vcpkg',
  url: 'https://vcpkg.io',
  enabled: true,
  builtin: true,
  priority: 1,
  includeInUpdateCheck: true,
  hideFromResults: false,
};

const conanSource: LibrarySource = {
  id: 'conancenter',
  name: 'ConanCenter',
  kind: 'conan',
  url: 'https://center2.conan.io',
  enabled: true,
  builtin: true,
  priority: 2,
  includeInUpdateCheck: true,
  hideFromResults: false,
};

const hiddenCustomSource: LibrarySource = {
  id: 'internal',
  name: 'Internal Feed',
  kind: 'custom-json',
  url: 'https://internal.example/libs.json',
  enabled: true,
  builtin: false,
  priority: 3,
  includeInUpdateCheck: false,
  hideFromResults: true,
};

describe('libraries sources & merger', () => {
  it('merges duplicate packages across sources into one result carrying source tags', () => {
    const vHit: LibraryHit = {
      id: 'nlohmann-json',
      name: 'nlohmann-json',
      description: 'JSON for Modern C++',
      latestVersion: '3.11.2',
      sourceId: vcpkgSource.id,
      sourceName: vcpkgSource.name,
      kind: 'vcpkg',
      sources: [{ sourceId: 'vcpkg', sourceName: 'vcpkg', kind: 'vcpkg', latestVersion: '3.11.2' }],
    };

    const cHit: LibraryHit = {
      id: 'nlohmann_json',
      name: 'nlohmann_json',
      description: '',
      latestVersion: '3.11.3',
      sourceId: conanSource.id,
      sourceName: conanSource.name,
      kind: 'conan',
      sources: [{ sourceId: 'conancenter', sourceName: 'ConanCenter', kind: 'conan', latestVersion: '3.11.3' }],
    };

    const hiddenHit: LibraryHit = {
      id: 'secret-pkg',
      name: 'secret-pkg',
      description: 'Hidden feed only',
      latestVersion: '1.0.0',
      sourceId: hiddenCustomSource.id,
      sourceName: hiddenCustomSource.name,
      kind: 'custom-json',
      sources: [{ sourceId: 'internal', sourceName: 'Internal Feed', kind: 'custom-json', latestVersion: '1.0.0' }],
    };

    const merged = mergeSearchResults([
      { source: vcpkgSource, hits: [vHit] },
      { source: conanSource, hits: [cHit] },
      { source: hiddenCustomSource, hits: [hiddenHit] },
    ]);

    assert.equal(merged.length, 1);
    assert.equal(merged[0].latestVersion, '3.11.3');
    assert.deepEqual(
      merged[0].sources.map((s) => s.sourceName),
      ['vcpkg', 'ConanCenter'],
    );
  });

  it('fetches and normalizes custom JSON index entries via fetch mock', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          libraries: [
            {
              name: 'fast-vec',
              version: '2.1.0',
              description: 'Tiny SIMD vector math',
              headerOnly: true,
              includes: ['fast_vec/vec.hpp'],
              sha256: 'abc123',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )) as typeof fetch;

    try {
      const results = await customJsonProvider.search(
        { ...hiddenCustomSource, hideFromResults: false },
        'fast',
      );
      assert.equal(results.length, 1);
      assert.equal(results[0].name, 'fast-vec');
      assert.equal(results[0].latestVersion, '2.1.0');
      assert.equal(results[0].headerOnly, true);
      assert.equal(results[0].sha256, 'abc123');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
