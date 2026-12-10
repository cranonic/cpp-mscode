import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  compareVersions,
  isMajorUpgrade,
  isUpdateAvailable,
  parseVersion,
  sortVersionsDesc,
} from '../src/util/semver.ts';

describe('semver', () => {
  it('parses semver, v-prefix, prerelease, and calver formats', () => {
    assert.deepEqual(parseVersion('v1.2.3-rc.1'), {
      major: 1,
      minor: 2,
      patch: 3,
      prerelease: ['rc', '1'],
      raw: 'v1.2.3-rc.1',
    });
    assert.equal(parseVersion('2024-05-12')?.major, 2024);
    assert.equal(parseVersion('2024-05-12')?.minor, 5);
    assert.equal(parseVersion('2024-05-12')?.patch, 12);
  });

  it('compares prereleases below final releases and sorts descending', () => {
    assert.ok(compareVersions('1.2.3-beta.1', '1.2.3') < 0);
    assert.ok(compareVersions('1.10.0', '1.2.9') > 0);
    assert.deepEqual(sortVersionsDesc(['1.0.0', '2.0.0-alpha.1', '2.0.0', '1.9.5']), [
      '2.0.0',
      '2.0.0-alpha.1',
      '1.9.5',
      '1.0.0',
    ]);
  });

  it('detects available updates and flags major bumps', () => {
    assert.equal(isUpdateAvailable('10.2.1', '11.0.2'), true);
    assert.equal(isMajorUpgrade('10.2.1', '11.0.2'), true);
    assert.equal(isMajorUpgrade('11.0.0', '11.0.2'), false);
    assert.equal(isUpdateAvailable('11.0.2', '11.0.2'), false);
  });
});
