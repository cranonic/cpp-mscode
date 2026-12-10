// src/builder/projectModel.ts
// Detects C/C++ project structure (CMake, Make, Quick Project) and manages .mscode/cpp.json.

import { getRuntimeApi } from '../util/api';
import {
  exists,
  expandPathVars,
  joinPath,
  normalizePath,
  readDirSafe,
  readJsonSafe,
  writeJsonSafe,
} from '../util/fs';
import type { CppPreset } from './presets';

export type ProjectKind = 'cmake' | 'make' | 'quick' | 'none';
export type BuilderToolChoice = 'auto' | 'cmake' | 'make' | 'ninja' | 'custom';
export type BuildTypeChoice = 'Debug' | 'Release' | 'RelWithDebInfo' | 'MinSizeRel';

export interface WorkspaceCppConfig {
  tool?: BuilderToolChoice;
  buildDirectory?: string;
  buildType?: BuildTypeChoice;
  generator?: string;
  compiler?: string;
  cStandard?: string;
  cxxStandard?: string;
  target?: string;
  jobs?: string;
  sources?: string[];
  exclude?: string[];
  includeDirs?: string[];
  libDirs?: string[];
  libs?: string[];
  defines?: string[];
  extraFlags?: string[];
  sanitizers?: {
    address?: boolean;
    undefined?: boolean;
  };
  warnings?: 'default' | 'wall' | 'strict';
  preBuild?: string;
  postBuild?: string;
  env?: Record<string, string>;
  presets?: CppPreset[];
  activePreset?: string;
}

export interface DetectedProject {
  kind: ProjectKind;
  workspaceRoot: string;
  buildDir: string;
  manifestFile?: string;
  configPath: string;
  config: WorkspaceCppConfig;
}

const MAKEFILE_NAMES = ['GNUmakefile', 'makefile', 'Makefile'];

export function detectProjectKindFromFiles(
  entryNames: string[],
  hasQuickSources = false,
): { kind: ProjectKind; manifestFile?: string } {
  const nameSet = new Set(entryNames);
  if (nameSet.has('CMakeLists.txt')) {
    return { kind: 'cmake', manifestFile: 'CMakeLists.txt' };
  }
  for (const mk of MAKEFILE_NAMES) {
    if (nameSet.has(mk)) {
      return { kind: 'make', manifestFile: mk };
    }
  }
  if (hasQuickSources) {
    return { kind: 'quick' };
  }
  return { kind: 'quick' };
}

export function resolveBuildDirectory(
  workspaceRoot: string,
  settingTemplate?: string,
): string {
  const raw = (settingTemplate || '${workspaceFolder}/build').trim();
  return normalizePath(expandPathVars(raw, workspaceRoot));
}

export async function readWorkspaceCppConfig(workspaceRoot: string): Promise<WorkspaceCppConfig> {
  const configPath = joinPath(workspaceRoot, '.mscode', 'cpp.json');
  const parsed = await readJsonSafe<WorkspaceCppConfig>(configPath);
  return parsed && typeof parsed === 'object' ? parsed : {};
}

export async function writeWorkspaceCppConfig(
  workspaceRoot: string,
  config: WorkspaceCppConfig,
): Promise<void> {
  const configPath = joinPath(workspaceRoot, '.mscode', 'cpp.json');
  await writeJsonSafe(configPath, config);
}

export function getPrimaryWorkspaceRoot(): string {
  try {
    return normalizePath(getRuntimeApi().workspace?.workspacePath || '');
  } catch {
    return '';
  }
}

export async function detectWorkspaceProject(
  workspaceRoot?: string,
): Promise<DetectedProject | null> {
  const api = getRuntimeApi();
  const root = normalizePath(workspaceRoot || api.workspace?.workspacePath || '');
  if (!root) return null;

  const entries = await readDirSafe(root);
  const entryNames = entries.map((e) => e.name);
  const configPath = joinPath(root, '.mscode', 'cpp.json');
  const config = await readWorkspaceCppConfig(root);

  const cfg = api.workspace?.getConfiguration?.('cpp');
  const preferredTool = (config.tool || cfg?.get?.('builder.tool') || 'auto') as BuilderToolChoice;
  const buildTemplate =
    config.buildDirectory || String(cfg?.get?.('builder.buildDirectory') || '${workspaceFolder}/build');
  const buildDir = resolveBuildDirectory(root, buildTemplate);

  const detected = detectProjectKindFromFiles(
    entryNames,
    Boolean(config.sources && config.sources.length > 0),
  );

  let kind: ProjectKind = detected.kind;
  let manifestFile = detected.manifestFile;

  if (preferredTool === 'cmake' && (await exists(joinPath(root, 'CMakeLists.txt')))) {
    kind = 'cmake';
    manifestFile = 'CMakeLists.txt';
  } else if (preferredTool === 'make') {
    for (const mk of MAKEFILE_NAMES) {
      if (await exists(joinPath(root, mk))) {
        kind = 'make';
        manifestFile = mk;
        break;
      }
    }
  } else if (preferredTool === 'custom') {
    kind = 'quick';
    manifestFile = undefined;
  }

  return {
    kind,
    workspaceRoot: root,
    buildDir,
    manifestFile,
    configPath,
    config,
  };
}
