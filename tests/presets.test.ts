import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseCMakePresetsJson } from '../src/builder/presets.ts';

describe('CMakePresets parser', () => {
  it('filters hidden presets and extracts buildType, generator, binaryDir, and env', () => {
    const parsed = parseCMakePresetsJson({
      configurePresets: [
        {
          name: 'base-hidden',
          hidden: true,
          generator: 'Ninja',
        },
        {
          name: 'linux-release',
          displayName: 'Linux Release',
          description: 'Optimized Ninja build',
          generator: 'Ninja',
          binaryDir: '${sourceDir}/build/release',
          cacheVariables: {
            CMAKE_BUILD_TYPE: 'Release',
          },
          environment: {
            CC: 'clang',
            IGNORED_NULL: null,
          },
        },
      ],
    });

    assert.equal(parsed.length, 1);
    assert.equal(parsed[0].name, 'linux-release');
    assert.equal(parsed[0].displayName, 'Linux Release');
    assert.equal(parsed[0].tool, 'cmake');
    assert.equal(parsed[0].buildType, 'Release');
    assert.equal(parsed[0].generator, 'Ninja');
    assert.deepEqual(parsed[0].env, { CC: 'clang' });
  });
});
