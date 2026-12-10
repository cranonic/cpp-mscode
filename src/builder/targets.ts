// src/builder/targets.ts
// Target definitions shared across CMake, Make, and Quick Project backends.

import { basename, extname, joinPath } from '../util/fs';

export type TargetKind = 'executable' | 'library' | 'utility';

export interface BuildTarget {
  name: string;
  kind: TargetKind;
  source: 'cmake' | 'make' | 'quick';
  binaryPath?: string;
}

const C_CPP_SOURCE_EXTS = new Set(['.c', '.cpp', '.cc', '.cxx', '.c++']);

export function isCppSourceFile(filePath: string): boolean {
  return C_CPP_SOURCE_EXTS.has(extname(filePath));
}

export function resolveTargetBinaryPath(
  workspaceRoot: string,
  buildDir: string,
  target: BuildTarget,
): string {
  if (target.binaryPath) return target.binaryPath;
  if (target.source === 'quick') {
    const outName = target.name && target.name !== 'all' ? target.name : 'app';
    return joinPath(buildDir, outName);
  }
  if (target.source === 'cmake') {
    return joinPath(buildDir, target.name);
  }
  const stem = basename(target.name || 'a.out');
  return joinPath(workspaceRoot, stem);
}
