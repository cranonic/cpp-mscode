// src/toolchain/detect.ts
// Probes available C/C++ compilers, language tools, build systems, and package managers.

import { getRuntimeApi, hasRuntimeApi } from '../util/api';
import { getActiveBackend, quoteShellArg, runShellCommand, type ExecBackend } from '../util/exec';

export type ToolchainToolId =
  | 'gcc'
  | 'g++'
  | 'clang'
  | 'clang++'
  | 'clangd'
  | 'clang-format'
  | 'cmake'
  | 'make'
  | 'ninja'
  | 'pkg-config'
  | 'bear'
  | 'git'
  | 'python3'
  | 'conan'
  | 'vcpkg';

export interface DetectedTool {
  id: ToolchainToolId;
  available: boolean;
  path: string;
  version: string;
  probedInMock: boolean;
}

export interface ToolchainSnapshot {
  backend: ExecBackend;
  detectedAt: number;
  probedInMock: boolean;
  tools: Record<ToolchainToolId, DetectedTool>;
  compilers: DetectedTool[];
}

export const ALL_TOOLS: ToolchainToolId[] = [
  'gcc',
  'g++',
  'clang',
  'clang++',
  'clangd',
  'clang-format',
  'cmake',
  'make',
  'ninja',
  'pkg-config',
  'bear',
  'git',
  'python3',
  'conan',
  'vcpkg',
];

let cachedSnapshot: ToolchainSnapshot | null = null;
const listeners = new Set<(snap: ToolchainSnapshot) => void>();

export function getCachedToolchain(): ToolchainSnapshot | null {
  return cachedSnapshot;
}

export function subscribeToolchain(cb: (snap: ToolchainSnapshot) => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function parseProbeOutput(raw: string): Record<ToolchainToolId, DetectedTool> {
  const result = {} as Record<ToolchainToolId, DetectedTool>;
  for (const id of ALL_TOOLS) {
    result[id] = { id, available: false, path: '', version: '', probedInMock: false };
  }

  for (const line of raw.split(/\r?\n/)) {
    const match = /^TOOL:([a-z0-9+_-]+)\|([^|]*)\|(.*)$/i.exec(line.trim());
    if (!match) continue;
    const id = match[1] as ToolchainToolId;
    if (!(id in result)) continue;
    const toolPath = match[2].trim();
    const version = match[3].trim();
    result[id] = {
      id,
      available: Boolean(toolPath),
      path: toolPath,
      version: version || (toolPath ? 'installed' : ''),
      probedInMock: false,
    };
  }
  return result;
}

function resolveOverrideMap(): Partial<Record<ToolchainToolId, string>> {
  if (!hasRuntimeApi()) return {};
  const cfg = getRuntimeApi().workspace?.getConfiguration?.('cpp');
  const overrides: Partial<Record<ToolchainToolId, string>> = {};
  const clangdPath = cfg?.get?.('clangd.path');
  if (typeof clangdPath === 'string' && clangdPath.trim() && clangdPath.trim() !== 'clangd') {
    overrides.clangd = clangdPath.trim();
  }
  const fmtPath = cfg?.get?.('format.clangFormatPath');
  if (typeof fmtPath === 'string' && fmtPath.trim() && fmtPath.trim() !== 'clang-format') {
    overrides['clang-format'] = fmtPath.trim();
  }
  const customCompiler = cfg?.get?.('builder.compiler');
  if (
    typeof customCompiler === 'string' &&
    customCompiler.trim() &&
    !['auto', 'gcc', 'clang'].includes(customCompiler.trim())
  ) {
    overrides['g++'] = customCompiler.trim();
  }
  return overrides;
}

export async function detectToolchain(): Promise<ToolchainSnapshot> {
  const backend = getActiveBackend();
  const overrides = resolveOverrideMap();

  const probeSnippets = ALL_TOOLS.map((tool) => {
    const target = overrides[tool] || tool;
    const q = quoteShellArg(target);
    return (
      `P=$(command -v ${q} 2>/dev/null || true); ` +
      `V=""; if [ -n "$P" ]; then V=$("$P" --version 2>/dev/null | head -n 1 || true); fi; ` +
      `printf 'TOOL:${tool}|%s|%s\\n' "$P" "$V"`
    );
  });

  const res = await runShellCommand(probeSnippets.join('; '), { execType: backend }).promise;
  const tools = parseProbeOutput(res.stdout);

  if (res.isMockOutput) {
    for (const id of ALL_TOOLS) {
      tools[id].probedInMock = true;
    }
  }

  const compilers = (['g++', 'clang++', 'gcc', 'clang'] as ToolchainToolId[])
    .map((id) => tools[id])
    .filter((t) => t.available);

  const snapshot: ToolchainSnapshot = {
    backend,
    detectedAt: Date.now(),
    probedInMock: res.isMockOutput,
    tools,
    compilers,
  };

  cachedSnapshot = snapshot;
  listeners.forEach((cb) => cb(snapshot));
  return snapshot;
}
