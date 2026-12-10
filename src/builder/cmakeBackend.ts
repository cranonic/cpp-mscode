// src/builder/cmakeBackend.ts
// CMake configure, build, clean, install, and target discovery helpers.

import { quoteShellArg } from '../util/exec';
import { joinPath, readTextSafe } from '../util/fs';
import type { BuildTypeChoice } from './projectModel';
import type { BuildTarget } from './targets';

export interface CMakeCommandOptions {
  workspaceRoot: string;
  buildDir: string;
  buildType: BuildTypeChoice;
  generator?: string;
  compiler?: string;
  jobs?: string;
  exportCompileCommands?: boolean;
  cmakeArgs?: string[];
  prefixPaths?: string[];
  toolchainFile?: string;
}

export function buildCMakeConfigureCommand(opts: CMakeCommandOptions): string {
  const parts: string[] = [
    'cmake',
    '-S',
    quoteShellArg(opts.workspaceRoot),
    '-B',
    quoteShellArg(opts.buildDir),
    `-DCMAKE_BUILD_TYPE=${quoteShellArg(opts.buildType)}`,
  ];

  if (opts.exportCompileCommands !== false) {
    parts.push('-DCMAKE_EXPORT_COMPILE_COMMANDS=ON');
  }

  if (opts.generator && opts.generator !== 'auto') {
    parts.push('-G', quoteShellArg(opts.generator));
  }

  if (opts.compiler === 'gcc') {
    parts.push('-DCMAKE_C_COMPILER=gcc', '-DCMAKE_CXX_COMPILER=g++');
  } else if (opts.compiler === 'clang') {
    parts.push('-DCMAKE_C_COMPILER=clang', '-DCMAKE_CXX_COMPILER=clang++');
  } else if (opts.compiler && opts.compiler !== 'auto') {
    parts.push(`-DCMAKE_CXX_COMPILER=${quoteShellArg(opts.compiler)}`);
  }

  if (opts.toolchainFile) {
    parts.push(`-DCMAKE_TOOLCHAIN_FILE=${quoteShellArg(opts.toolchainFile)}`);
  }

  if (opts.prefixPaths && opts.prefixPaths.length > 0) {
    parts.push(`-DCMAKE_PREFIX_PATH=${quoteShellArg(opts.prefixPaths.join(';'))}`);
  }

  for (const arg of opts.cmakeArgs || []) {
    if (arg.trim()) parts.push(arg.trim());
  }

  return parts.join(' ');
}

export function buildCMakeBuildCommand(
  buildDir: string,
  targetName?: string,
  jobs?: string,
): string {
  const parts = ['cmake', '--build', quoteShellArg(buildDir)];
  if (targetName && targetName !== 'all') {
    parts.push('--target', quoteShellArg(targetName));
  }
  const j = jobs && jobs !== 'auto' ? Number(jobs) : 0;
  if (Number.isFinite(j) && j > 0) {
    parts.push('-j', String(Math.round(j)));
  } else {
    parts.push('--parallel');
  }
  return parts.join(' ');
}

export function buildCMakeCleanCommand(buildDir: string): string {
  return `cmake --build ${quoteShellArg(buildDir)} --target clean`;
}

export function buildCMakeInstallCommand(buildDir: string): string {
  return `cmake --install ${quoteShellArg(buildDir)}`;
}

export function parseCMakeHelpTargets(helpOutput: string): BuildTarget[] {
  const targets: BuildTarget[] = [{ name: 'all', kind: 'utility', source: 'cmake' }];
  const seen = new Set<string>(['all']);
  const ignored = new Set(['edit_cache', 'rebuild_cache', 'depend', 'preinstall', 'clean', 'install']);

  for (const rawLine of helpOutput.split(/\r?\n/)) {
    const m = /^\.\.\.\s+([A-Za-z0-9_.:/-]+)/.exec(rawLine.trim());
    if (!m) continue;
    const name = m[1];
    if (seen.has(name) || ignored.has(name) || name.startsWith('CMakeFiles')) continue;
    seen.add(name);
    targets.push({ name, kind: 'executable', source: 'cmake' });
  }
  return targets;
}

export function parseCMakeListsTargets(cmakeText: string): BuildTarget[] {
  const targets: BuildTarget[] = [{ name: 'all', kind: 'utility', source: 'cmake' }];
  const seen = new Set<string>(['all']);

  const execRe = /add_executable\s*\(\s*([A-Za-z0-9_.-]+)/gi;
  let m: RegExpExecArray | null;
  while ((m = execRe.exec(cmakeText)) !== null) {
    const name = m[1];
    if (name && !name.startsWith('$') && !seen.has(name)) {
      seen.add(name);
      targets.push({ name, kind: 'executable', source: 'cmake' });
    }
  }

  const libRe = /add_library\s*\(\s*([A-Za-z0-9_.-]+)/gi;
  while ((m = libRe.exec(cmakeText)) !== null) {
    const name = m[1];
    if (name && !name.startsWith('$') && !seen.has(name)) {
      seen.add(name);
      targets.push({ name, kind: 'library', source: 'cmake' });
    }
  }

  return targets;
}

export async function readCMakeListsTargets(workspaceRoot: string): Promise<BuildTarget[]> {
  const content = await readTextSafe(joinPath(workspaceRoot, 'CMakeLists.txt'));
  if (!content) return [{ name: 'all', kind: 'utility', source: 'cmake' }];
  return parseCMakeListsTargets(content);
}
