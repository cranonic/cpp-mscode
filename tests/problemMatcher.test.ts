import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseBuildProblems } from '../src/builder/problemMatcher.ts';

describe('problemMatcher', () => {
  it('parses gcc, clang, ld, and cmake multi-line diagnostics', () => {
    const sampleOutput = [
      'src/main.cpp:12:5: error: use of undeclared identifier \'foo\' [-Werror]',
      '/ws/include/util.h:8:10: warning: unused parameter \'x\' [-Wunused-parameter]',
      'src/link.cpp:44: undefined reference to `bar(int)\'',
      'CMake Error at CMakeLists.txt:15 (find_package):',
      '  Could not find a package configuration file provided by "Foo".',
    ].join('\n');

    const problems = parseBuildProblems(sampleOutput, '/ws');
    assert.equal(problems.length, 4);

    assert.equal(problems[0].filePath, '/ws/src/main.cpp');
    assert.equal(problems[0].line, 12);
    assert.equal(problems[0].column, 5);
    assert.equal(problems[0].severity, 'error');
    assert.equal(problems[0].code, '-Werror');

    assert.equal(problems[1].filePath, '/ws/include/util.h');
    assert.equal(problems[1].severity, 'warning');

    assert.equal(problems[2].source, 'ld');
    assert.equal(problems[2].severity, 'error');

    assert.equal(problems[3].source, 'cmake');
    assert.equal(problems[3].filePath, '/ws/CMakeLists.txt');
    assert.equal(problems[3].line, 15);
    assert.ok(problems[3].message.includes('find_package'));
  });
});
