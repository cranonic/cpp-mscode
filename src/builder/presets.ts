// src/builder/presets.ts
// Preset management for .mscode/cpp.json and CMakePresets.json import.

import { joinPath, readJsonSafe } from '../util/fs';
import {
  readWorkspaceCppConfig,
  writeWorkspaceCppConfig,
  type BuildTypeChoice,
  type BuilderToolChoice,
} from './projectModel';

export interface CppPreset {
  name: string;
  displayName?: string;
  description?: string;
  tool?: BuilderToolChoice;
  buildType?: BuildTypeChoice;
  generator?: string;
  buildDirectory?: string;
  compiler?: string;
  cxxStandard?: string;
  cStandard?: string;
  cmakeArgs?: string[];
  makeArgs?: string[];
  extraFlags?: string[];
  env?: Record<string, string>;
}

interface RawCMakePresetsFile {
  configurePresets?: Array<{
    name: string;
    displayName?: string;
    description?: string;
    hidden?: boolean;
    generator?: string;
    binaryDir?: string;
    cacheVariables?: Record<string, unknown>;
    environment?: Record<string, string | null>;
  }>;
}

export function parseCMakePresetsJson(raw: RawCMakePresetsFile): CppPreset[] {
  if (!raw || !Array.isArray(raw.configurePresets)) return [];
  const result: CppPreset[] = [];

  for (const item of raw.configurePresets) {
    if (!item || item.hidden || !item.name) continue;
    const rawBuildType = String(item.cacheVariables?.CMAKE_BUILD_TYPE || 'Debug');
    const buildType: BuildTypeChoice = (
      ['Debug', 'Release', 'RelWithDebInfo', 'MinSizeRel'].includes(rawBuildType)
        ? rawBuildType
        : 'Debug'
    ) as BuildTypeChoice;

    const env: Record<string, string> = {};
    if (item.environment && typeof item.environment === 'object') {
      for (const [k, v] of Object.entries(item.environment)) {
        if (typeof v === 'string') env[k] = v;
      }
    }

    result.push({
      name: item.name,
      displayName: item.displayName || item.name,
      description: item.description,
      tool: 'cmake',
      buildType,
      generator: item.generator,
      buildDirectory: item.binaryDir,
      env: Object.keys(env).length > 0 ? env : undefined,
    });
  }
  return result;
}

export async function loadAllPresets(workspaceRoot: string): Promise<CppPreset[]> {
  const cfg = await readWorkspaceCppConfig(workspaceRoot);
  const localPresets = Array.isArray(cfg.presets) ? cfg.presets : [];
  const cmakePresetsRaw = await readJsonSafe<RawCMakePresetsFile>(
    joinPath(workspaceRoot, 'CMakePresets.json'),
  );
  const imported = cmakePresetsRaw ? parseCMakePresetsJson(cmakePresetsRaw) : [];

  const merged = new Map<string, CppPreset>();
  for (const p of imported) merged.set(p.name, p);
  for (const p of localPresets) merged.set(p.name, p);
  return Array.from(merged.values());
}

export async function saveNamedPreset(
  workspaceRoot: string,
  preset: CppPreset,
): Promise<CppPreset[]> {
  const cfg = await readWorkspaceCppConfig(workspaceRoot);
  const existing = Array.isArray(cfg.presets) ? cfg.presets : [];
  const next = [...existing.filter((p) => p.name !== preset.name), preset];
  await writeWorkspaceCppConfig(workspaceRoot, {
    ...cfg,
    presets: next,
    activePreset: preset.name,
  });
  return next;
}
