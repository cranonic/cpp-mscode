// src/libraries/resolver.ts
// Generates #include directives, compiler/linker flags, and one-tap integration snippets/writes.

import { getRuntimeApi, hasRuntimeApi } from '../util/api';
import { exists, joinPath, mkdirSafe, readJsonSafe, readTextSafe, writeJsonSafe, writeTextSafe } from '../util/fs';
import { t } from '../util/l10n';
import { getPrimaryWorkspaceRoot, type WorkspaceCppConfig } from '../builder/projectModel';
import type { InstalledLibrary, LibraryDetails } from './types';

export type IntegrationTargetKind = 'compile_flags.txt' | 'CMakeLists.txt' | 'Makefile' | '.mscode/cpp.json';

export function buildIncludeDirectives(lib: Pick<InstalledLibrary | LibraryDetails, 'name' | 'includes'>): string {
  const headers = lib.includes?.length ? lib.includes : [`${lib.name}.h`];
  return headers.map((h) => `#include <${h}>`).join('\n');
}

export function buildCompilerFlags(lib: Pick<InstalledLibrary, 'includeDirs' | 'libDirs' | 'libs' | 'headerOnly'>): {
  includeFlags: string[];
  linkFlags: string[];
  combined: string;
} {
  const includeFlags = lib.includeDirs.map((d) => `-I${d}`);
  const linkFlags = lib.headerOnly
    ? []
    : [...lib.libDirs.map((d) => `-L${d}`), ...lib.libs.map((l) => `-l${l}`)];
  return {
    includeFlags,
    linkFlags,
    combined: [...includeFlags, ...linkFlags].join(' '),
  };
}

export function buildIntegrationSnippet(
  kind: IntegrationTargetKind,
  lib: InstalledLibrary,
): string {
  const pkg = lib.cmakePackage || lib.name;
  const flags = buildCompilerFlags(lib);
  if (kind === 'compile_flags.txt') {
    return flags.includeFlags.join('\n');
  }
  if (kind === 'CMakeLists.txt') {
    return [
      `# ${lib.name} (${lib.version})`,
      `find_package(${pkg} CONFIG REQUIRED)`,
      `target_link_libraries(\${PROJECT_NAME} PRIVATE ${pkg}::${pkg})`,
    ].join('\n');
  }
  if (kind === 'Makefile') {
    return [
      `# ${lib.name} (${lib.version})`,
      `CXXFLAGS += ${flags.includeFlags.join(' ')}`,
      flags.linkFlags.length ? `LDFLAGS += ${flags.linkFlags.join(' ')}` : '',
    ]
      .filter(Boolean)
      .join('\n');
  }
  return JSON.stringify(
    {
      includeDirs: lib.includeDirs,
      libDirs: lib.libDirs,
      libs: lib.libs,
    },
    null,
    2,
  );
}

export async function insertIncludesAtCursor(snippet: string): Promise<boolean> {
  if (!hasRuntimeApi()) return false;
  const api = getRuntimeApi();
  const editor = api.window?.activeTextEditor;
  if (!editor?.edit) return false;
  try {
    await editor.edit((builder: { insert: (pos: unknown, txt: string) => void }) => {
      builder.insert(editor.selection?.active || { line: 0, character: 0 }, `${snippet}\n`);
    });
    return true;
  } catch {
    return false;
  }
}

export async function applyLibraryIntegrationToWorkspace(
  kind: IntegrationTargetKind,
  lib: InstalledLibrary,
): Promise<{ ok: boolean; path?: string; message: string }> {
  const ws = getPrimaryWorkspaceRoot();
  if (!ws) {
    return { ok: false, message: t('Open a workspace folder first.') };
  }
  const api = getRuntimeApi();
  const snippet = buildIntegrationSnippet(kind, lib);

  if (kind === 'compile_flags.txt') {
    const filePath = joinPath(ws, 'compile_flags.txt');
    const existing = (await readTextSafe(filePath)) || '';
    const existingLines = new Set(existing.split(/\r?\n/).map((l) => l.trim()).filter(Boolean));
    const additions = snippet.split('\n').filter((line) => line && !existingLines.has(line));
    const next = existing
      ? `${existing.trimEnd()}\n${additions.join('\n')}\n`
      : `${snippet}\n`;
    await writeTextSafe(filePath, next);
    return { ok: true, path: filePath, message: t('Updated compile_flags.txt') };
  }

  if (kind === '.mscode/cpp.json') {
    const dir = joinPath(ws, '.mscode');
    await mkdirSafe(dir);
    const filePath = joinPath(dir, 'cpp.json');
    const existing = (await readJsonSafe<WorkspaceCppConfig>(filePath)) || {};
    const next: WorkspaceCppConfig = {
      ...existing,
      includeDirs: Array.from(new Set([...(existing.includeDirs || []), ...lib.includeDirs])),
      libDirs: Array.from(new Set([...(existing.libDirs || []), ...lib.libDirs])),
      libs: Array.from(new Set([...(existing.libs || []), ...lib.libs])),
    };
    await writeJsonSafe(filePath, next);
    return { ok: true, path: filePath, message: t('Updated .mscode/cpp.json') };
  }

  const targetFile = joinPath(ws, kind);
  const current = (await readTextSafe(targetFile)) || '';
  if (current.includes(snippet)) {
    return { ok: true, path: targetFile, message: t('{0} already includes {1}', kind, lib.name) };
  }

  if (api.window?.showModalDialog) {
    const applyBtn = t('Append Snippet');
    const choice = await api.window.showModalDialog({
      title: t('Integrate {0} into {1}', lib.name, kind),
      message: `${t('The following lines will be appended to {0}:', kind)}\n\n${snippet}`,
      buttons: [applyBtn, t('Cancel')],
    });
    if (choice !== applyBtn) {
      return { ok: false, message: t('Cancelled') };
    }
  }

  const next = current ? `${current.trimEnd()}\n\n${snippet}\n` : `${snippet}\n`;
  if (!(await exists(targetFile))) {
    await writeTextSafe(targetFile, next);
  } else {
    await writeTextSafe(targetFile, next);
  }
  return { ok: true, path: targetFile, message: t('Updated {0}', kind) };
}
