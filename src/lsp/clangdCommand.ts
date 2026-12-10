// src/lsp/clangdCommand.ts
// Pure clangd command-line & initializationOptions builder with backward-compatible lsp.cpp.* aliases.

import { quoteShellArg } from '../util/exec';
import { expandPathVars } from '../util/fs';

export const CPP_LANGS = ['c', 'cpp'] as const;

export const CLANGD_CHECK_CMD =
  '(test -x "$PREFIX/bin/clangd" || command -v clangd >/dev/null 2>&1) && ' +
  '(test -d "$PREFIX/include" || test -d /usr/include)';

export function asBool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

export function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value.trim() : fallback;
}

export function asStringArray(value: unknown, fallback: string[] = []): string[] {
  if (!Array.isArray(value)) return fallback;
  return value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
}

export function buildClangdArgs(
  settings: Record<string, unknown>,
  workspaceRoot?: string,
): string[] {
  const args: string[] = ['--offset-encoding=utf-16'];

  const backgroundIndex = asBool(
    settings['cpp.clangd.backgroundIndex'] ?? settings['lsp.cpp.clangdBackgroundIndex'],
    true,
  );
  args.push(`--background-index=${backgroundIndex ? 'true' : 'false'}`);

  const clangTidy = asBool(settings['cpp.clangd.clangTidy'], false);
  args.push(`--clang-tidy=${clangTidy ? 'true' : 'false'}`);

  const tidyChecks = asString(settings['cpp.clangd.clangTidyChecks']);
  if (clangTidy && tidyChecks) {
    args.push(`--clang-tidy-checks=${tidyChecks}`);
  }

  const headerInsertion = asString(settings['cpp.clangd.headerInsertion'], 'iwyu');
  args.push(`--header-insertion=${headerInsertion === 'never' ? 'never' : 'iwyu'}`);

  const completionStyle = asString(settings['cpp.clangd.completionStyle'], 'detailed');
  args.push(`--completion-style=${completionStyle === 'bundled' ? 'bundled' : 'detailed'}`);

  const limitResults = Number(settings['cpp.clangd.limitResults'] ?? 500);
  if (Number.isFinite(limitResults) && limitResults > 0) {
    args.push(`--limit-results=${Math.round(limitResults)}`);
  }

  const pchStorage = asString(settings['cpp.clangd.pchStorage'], 'memory');
  args.push(`--pch-storage=${pchStorage === 'disk' ? 'disk' : 'memory'}`);

  const compileCommandsRaw =
    asString(settings['cpp.clangd.compileCommandsDir']) ||
    asString(settings['lsp.cpp.clangdCompileCommands']);
  if (compileCommandsRaw) {
    const resolvedDir = expandPathVars(compileCommandsRaw, workspaceRoot);
    args.push(`--compile-commands-dir=${resolvedDir}`);
  }

  const queryDriver = asString(settings['cpp.clangd.queryDriver'], '**/clang*,**/g++*,**/gcc*');
  if (queryDriver) {
    args.push(`--query-driver=${queryDriver}`);
  }

  const jobs = Number(settings['cpp.clangd.jobs'] ?? 0);
  if (Number.isFinite(jobs) && jobs > 0) {
    args.push(`-j=${Math.round(jobs)}`);
  }

  const logLevel = asString(settings['cpp.clangd.log'], 'error');
  if (logLevel === 'info' || logLevel === 'verbose' || logLevel === 'error') {
    args.push(`--log=${logLevel}`);
  }

  args.push('--enable-config');

  for (const extra of asStringArray(settings['cpp.clangd.args'])) {
    args.push(extra);
  }

  return args;
}

export function buildClangdCommand(
  settings: Record<string, unknown>,
  workspaceRoot?: string,
): string {
  const binaryRaw = asString(settings['cpp.clangd.path'], 'clangd') || 'clangd';
  const binary = expandPathVars(binaryRaw, workspaceRoot);
  const args = buildClangdArgs(settings, workspaceRoot);
  return [quoteShellArg(binary), ...args.map(quoteShellArg)].join(' ');
}

export function resolveClangdOptions(
  settings: Record<string, unknown>,
  workspaceRoot?: string,
): Record<string, unknown> {
  const compileCommandsRaw =
    asString(settings['cpp.clangd.compileCommandsDir']) ||
    asString(settings['lsp.cpp.clangdCompileCommands']);
  const fallbackFlags = asStringArray(settings['cpp.clangd.fallbackFlags'], ['-fPIE', '-I.']);
  const formatStyle = asString(settings['cpp.format.style'], 'file') || 'file';
  const fallbackStyle = asString(settings['cpp.format.fallbackStyle'], 'LLVM') || 'LLVM';

  return {
    signatureHelp: asBool(settings['lsp.cpp.signatureHelp'], true),
    backgroundIndex: asBool(
      settings['cpp.clangd.backgroundIndex'] ?? settings['lsp.cpp.clangdBackgroundIndex'],
      true,
    ),
    compileCommandsPath: compileCommandsRaw
      ? expandPathVars(compileCommandsRaw, workspaceRoot)
      : '',
    fallbackFlags,
    clangFormat: {
      style: formatStyle,
      fallbackStyle,
      path: asString(settings['cpp.format.clangFormatPath'], 'clang-format'),
    },
    initializationOptions: {
      fallbackFlags,
      clangdFileStatus: true,
    },
  };
}
