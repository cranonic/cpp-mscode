import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  detectProjectKindFromFiles,
  resolveBuildDirectory,
} from '../src/builder/projectModel.ts';
import { parseCMakeListsTargets } from '../src/builder/cmakeBackend.ts';
import { parseMakefileTargets } from '../src/builder/makeBackend.ts';

describe('projectModel & build target discovery', () => {
  it('prefers CMakeLists.txt, then Makefile, then quick project', () => {
    assert.deepEqual(detectProjectKindFromFiles(['CMakeLists.txt', 'Makefile']), {
      kind: 'cmake',
      manifestFile: 'CMakeLists.txt',
    });
    assert.deepEqual(detectProjectKindFromFiles(['GNUmakefile', 'main.cpp']), {
      kind: 'make',
      manifestFile: 'GNUmakefile',
    });
    assert.deepEqual(detectProjectKindFromFiles(['main.cpp'], true), {
      kind: 'quick',
    });
  });

  it('expands ${workspaceFolder} inside buildDirectory', () => {
    assert.equal(resolveBuildDirectory('/workspace/demo', '${workspaceFolder}/out/debug'), '/workspace/demo/out/debug');
    assert.equal(resolveBuildDirectory('/workspace/demo'), '/workspace/demo/build');
  });

  it('parses executable and library targets from CMakeLists.txt', () => {
    const targets = parseCMakeListsTargets(`
      cmake_minimum_required(VERSION 3.20)
      add_library(mathcore STATIC src/math.cpp)
      add_executable(demo_app src/main.cpp)
      add_executable(\${DYNAMIC_NAME} src/x.cpp)
    `);
    assert.deepEqual(
      targets.map((t) => [t.name, t.kind]),
      [
        ['all', 'utility'],
        ['demo_app', 'executable'],
        ['mathcore', 'library'],
      ],
    );
  });

  it('parses Makefile targets while ignoring variables and dot rules', () => {
    const makefile = [
      'CXX := g++',
      'CXXFLAGS ?= -O2 -Wall',
      '.PHONY: all clean test',
      'all: app',
      'app: main.cpp',
      '\tg++ main.cpp -o app',
      'clean:',
      '\trm -f app',
    ].join('\n');
    const targets = parseMakefileTargets(makefile);
    assert.deepEqual(
      targets.map((t) => [t.name, t.kind]),
      [
        ['all', 'utility'],
        ['app', 'executable'],
        ['clean', 'utility'],
      ],
    );
  });
});
