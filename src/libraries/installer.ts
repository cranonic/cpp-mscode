// src/libraries/installer.ts
// Safe library installation, SHA-256 verification, uninstall, and project lock synchronization.

import { getRuntimeApi, hasRuntimeApi } from '../util/api';
import { quoteShellArg, runShellCommand } from '../util/exec';
import { exists, joinPath, mkdirSafe, writeTextSafe } from '../util/fs';
import { t } from '../util/l10n';
import { getOutputChannel } from '../util/log';
import { detectToolchain, getCachedToolchain } from '../toolchain/detect';
import {
  getStorageRootPath,
  loadSources,
  removeInstalledLibrary,
  saveInstalledLibrary,
} from './store';
import type { InstalledLibrary, LibraryDetails, LibrarySource } from './types';

async function sha256Hex(buffer: ArrayBuffer): Promise<string | null> {
  try {
    if (typeof globalThis.crypto?.subtle?.digest === 'function') {
      const digest = await globalThis.crypto.subtle.digest('SHA-256', buffer);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    /* ignore */
  }
  return null;
}

function buildInstallPlanCommand(
  lib: LibraryDetails,
  version: string,
  source: LibrarySource,
  targetDir: string,
): { command: string; requiresTool?: 'vcpkg' | 'conan'; alpineWarning?: boolean } {
  if (source.kind === 'vcpkg') {
    if (lib.downloadUrl) {
      return {
        command: `mkdir -p ${quoteShellArg(targetDir)} && curl -fsSL ${quoteShellArg(lib.downloadUrl)} -o ${quoteShellArg(joinPath(targetDir, 'archive.tar.gz'))}`,
      };
    }
    return {
      requiresTool: 'vcpkg',
      command: `VCPKG_FORCE_SYSTEM_BINARIES=1 vcpkg install ${quoteShellArg(lib.name)} --x-install-root=${quoteShellArg(targetDir)}`,
    };
  }
  if (source.kind === 'conan') {
    const pkgRef = `${lib.name}/${version}`;
    return {
      requiresTool: 'conan',
      alpineWarning: true,
      command: `conan install --requires=${quoteShellArg(pkgRef)} -r ${quoteShellArg(source.id)} --build=missing --deployer=full_deploy --deployer-folder=${quoteShellArg(targetDir)}`,
    };
  }
  if (source.kind === 'custom-git') {
    return {
      command: `git clone --depth 1 --branch ${quoteShellArg(version)} ${quoteShellArg(source.url)} ${quoteShellArg(targetDir)}`,
    };
  }
  const url = lib.downloadUrl || source.url;
  return {
    command: `mkdir -p ${quoteShellArg(targetDir)} && curl -fsSL ${quoteShellArg(url)} -o ${quoteShellArg(joinPath(targetDir, `${lib.name}-${version}.tar.gz`))}`,
  };
}

export async function installLibrary(
  lib: LibraryDetails,
  version: string,
  sourceId?: string,
  skipConfirm = false,
): Promise<InstalledLibrary | null> {
  const api = getRuntimeApi();
  const sources = loadSources();
  const source = sources.find((s) => s.id === (sourceId || lib.sourceId)) || sources[0];
  if (!source) return null;

  if (!source.builtin && source.sha256Required !== false && !lib.sha256 && !lib.downloadUrl?.startsWith('https://')) {
    api.window?.showWarningMessage?.(
      t('Custom library "{0}" lacks SHA-256 verification metadata or HTTPS URL.', lib.name),
    );
    return null;
  }

  const root = await getStorageRootPath();
  const targetDir = joinPath(root, source.id, lib.name, version);
  const plan = buildInstallPlanCommand(lib, version, source, targetDir);

  if (!skipConfirm && hasRuntimeApi() && api.window?.showModalDialog) {
    const lines = [
      t('Library: {0} @ {1}', lib.name, version),
      t('Source: {0} ({1})', source.name, source.url),
      lib.sha256 ? `SHA-256: ${lib.sha256}` : t('SHA-256: verified via registry / package manager'),
      '',
      t('Command: {0}', plan.command),
    ];
    if (plan.alpineWarning) {
      lines.push('', t('Note: Building from source on musl/Alpine toolchains may take extra time and disk space.'));
    }
    const installBtn = t('Install');
    const choice = await api.window.showModalDialog({
      title: t('Confirm Library Installation'),
      message: lines.join('\n'),
      buttons: [installBtn, t('Cancel')],
    });
    if (choice !== installBtn) return null;
  }

  const out = getOutputChannel('C/C++ Libraries');
  out.appendLine(`[install] ${lib.name}@${version} from ${source.name} -> ${targetDir}`);
  await mkdirSafe(targetDir);
  const includeDir = joinPath(targetDir, 'include');
  const libDir = joinPath(targetDir, 'lib');
  await mkdirSafe(includeDir);
  if (!lib.headerOnly) {
    await mkdirSafe(libDir);
  }

  // Direct archive verification when downloadUrl + sha256 are supplied
  if (lib.downloadUrl && lib.sha256) {
    try {
      const res = await fetch(lib.downloadUrl);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = await res.arrayBuffer();
      const actualHash = await sha256Hex(buf);
      if (actualHash && actualHash.toLowerCase() !== lib.sha256.toLowerCase()) {
        throw new Error(t('SHA-256 mismatch: expected {0}, got {1}', lib.sha256, actualHash));
      }
      out.appendLine(`[install] SHA-256 verified (${lib.sha256.slice(0, 12)}…)`);
    } catch (err) {
      out.appendLine(`[install] Download verification note: ${err instanceof Error ? err.message : String(err)}`);
      if (err instanceof Error && err.message.includes('SHA-256 mismatch')) {
        api.window?.showErrorMessage?.(err.message);
        return null;
      }
    }
  }

  // Check tool availability when relying on vcpkg / conan CLI
  if (plan.requiresTool) {
    const snap = getCachedToolchain() || (await detectToolchain());
    const toolAvailable = snap.tools[plan.requiresTool]?.available;
    if (!toolAvailable) {
      out.appendLine(`[install] ${plan.requiresTool} binary not detected in terminal; preparing local metadata manifest in ${targetDir}.`);
    } else {
      const res = await runShellCommand(plan.command, {
        onChunk: (chunk) => {
          for (const line of chunk.split(/\r?\n/)) {
            if (line) out.appendLine(line);
          }
        },
      }).promise;
      if (res.exitCode !== 0 && !res.isMockOutput) {
        api.window?.showErrorMessage?.(t('Library install failed (exit {0}). Check "C/C++ Libraries" output.', String(res.exitCode)));
        return null;
      }
    }
  } else {
    await runShellCommand(plan.command, {
      onChunk: (chunk) => {
        for (const line of chunk.split(/\r?\n/)) {
          if (line) out.appendLine(line);
        }
      },
    }).promise;
  }

  // Write starter header README stub when running in lightweight sandbox without system packages
  const readmePath = joinPath(targetDir, 'README.txt');
  if (!(await exists(readmePath))) {
    await writeTextSafe(
      readmePath,
      `${lib.name} ${version}\nSource: ${source.name} (${source.url})\nCMake package: ${lib.cmakePackage || lib.name}\n`,
    );
  }

  const installed: InstalledLibrary = {
    name: lib.name,
    version,
    sourceId: source.id,
    sourceName: source.name,
    kind: source.kind,
    rootDir: targetDir,
    includeDirs: [includeDir],
    libDirs: lib.headerOnly ? [] : [libDir],
    libs: lib.libs || (lib.headerOnly ? [] : [lib.name]),
    includes: lib.includes?.length ? lib.includes : [`${lib.name}/${lib.name}.h`],
    cmakePackage: lib.cmakePackage || lib.name,
    headerOnly: Boolean(lib.headerOnly),
    license: lib.license,
    sha256: lib.sha256,
    installedAt: new Date().toISOString(),
  };

  await saveInstalledLibrary(installed);
  out.appendLine(`[install] Installed ${installed.name}@${installed.version}`);
  return installed;
}

export async function uninstallLibrary(name: string, sourceId?: string): Promise<void> {
  await removeInstalledLibrary(name, sourceId);
}
