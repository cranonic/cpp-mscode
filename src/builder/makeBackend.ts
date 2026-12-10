// src/builder/makeBackend.ts
// Make command builder and Makefile rule parser.

import { quoteShellArg } from '../util/exec';
import { joinPath, readTextSafe } from '../util/fs';
import type { BuildTarget } from './targets';

export interface MakeCommandOptions {
  makefile?: string;
  targetName?: string;
  jobs?: string;
  makeArgs?: string[];
  compiler?: string;
}

export function buildMakeCommand(opts: MakeCommandOptions): string {
  const parts: string[] = ['make'];
  if (opts.makefile && opts.makefile !== 'Makefile') {
    parts.push('-f', quoteShellArg(opts.makefile));
  }
  const j = opts.jobs && opts.jobs !== 'auto' ? Number(opts.jobs) : 0;
  if (Number.isFinite(j) && j > 0) {
    parts.push(`-j${Math.round(j)}`);
  }
  if (opts.compiler === 'clang') {
    parts.push('CC=clang', 'CXX=clang++');
  } else if (opts.compiler === 'gcc') {
    parts.push('CC=gcc', 'CXX=g++');
  }
  for (const arg of opts.makeArgs || []) {
    if (arg.trim()) parts.push(arg.trim());
  }
  if (opts.targetName) {
    parts.push(quoteShellArg(opts.targetName));
  }
  return parts.join(' ');
}

export function buildBearMakeCommand(opts: MakeCommandOptions, hasBear: boolean): string {
  const makeCmd = buildMakeCommand({ ...opts, targetName: opts.targetName || 'all' });
  if (hasBear) {
    return `bear -- ${makeCmd}`;
  }
  return makeCmd;
}

export function parseMakefileTargets(makefileText: string): BuildTarget[] {
  const targets: BuildTarget[] = [];
  const seen = new Set<string>();

  for (const line of makefileText.split(/\r?\n/)) {
    if (!line || line.startsWith('\t') || line.trim().startsWith('#')) continue;
    // Skip variable assignments (:=, ?=, +=, =)
    if (/^[A-Za-z0-9_.-]+\s*(?::|\+|\?)?=/.test(line)) continue;

    const m = /^([A-Za-z0-9_.-]+)\s*:(?!=)/.exec(line);
    if (!m) continue;
    const name = m[1];
    if (!name || name.startsWith('.') || seen.has(name)) continue;
    seen.add(name);
    targets.push({
      name,
      kind: name === 'clean' || name === 'install' || name === 'all' ? 'utility' : 'executable',
      source: 'make',
    });
  }

  if (targets.length === 0) {
    targets.push({ name: 'all', kind: 'utility', source: 'make' });
  }
  return targets;
}

export async function readMakefileTargets(
  workspaceRoot: string,
  manifestFile = 'Makefile',
): Promise<BuildTarget[]> {
  const content = await readTextSafe(joinPath(workspaceRoot, manifestFile));
  if (!content) return [{ name: 'all', kind: 'utility', source: 'make' }];
  return parseMakefileTargets(content);
}
