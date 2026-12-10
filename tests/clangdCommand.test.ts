import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildClangdArgs,
  buildClangdCommand,
  resolveClangdOptions,
} from '../src/lsp/clangdCommand.ts';

describe('clangdCommand', () => {
  it('builds default clangd args including utf-16 and enable-config', () => {
    const args = buildClangdArgs({}, '/ws/app');
    assert.ok(args.includes('--offset-encoding=utf-16'));
    assert.ok(args.includes('--background-index=true'));
    assert.ok(args.includes('--clang-tidy=false'));
    assert.ok(args.includes('--enable-config'));
  });

  it('honors cpp.clangd.* settings and ${workspaceFolder} expansion', () => {
    const cmd = buildClangdCommand(
      {
        'cpp.clangd.path': '/opt/llvm/bin/clangd',
        'cpp.clangd.clangTidy': true,
        'cpp.clangd.clangTidyChecks': 'bugprone-*,modernize-*',
        'cpp.clangd.headerInsertion': 'never',
        'cpp.clangd.compileCommandsDir': '${workspaceFolder}/build',
        'cpp.clangd.jobs': 4,
      },
      '/repo/demo',
    );
    assert.ok(cmd.startsWith('/opt/llvm/bin/clangd '));
    assert.ok(cmd.includes('--clang-tidy=true'));
    assert.ok(cmd.includes('--clang-tidy-checks=bugprone-*,modernize-*'));
    assert.ok(cmd.includes('--header-insertion=never'));
    assert.ok(cmd.includes('--compile-commands-dir=/repo/demo/build'));
    assert.ok(cmd.includes('-j=4'));
  });

  it('preserves backward-compatible lsp.cpp.* legacy aliases', () => {
    const opts = resolveClangdOptions(
      {
        'lsp.cpp.signatureHelp': false,
        'lsp.cpp.clangdBackgroundIndex': false,
        'lsp.cpp.clangdCompileCommands': '${workspaceFolder}/out',
      },
      '/proj',
    );
    assert.equal(opts.signatureHelp, false);
    assert.equal(opts.backgroundIndex, false);
    assert.equal(opts.compileCommandsPath, '/proj/out');
  });
});
