// src/toolchain/installHints.ts
// Backend-aware missing tool prompt modal (Install / Choose path... / Cancel).

import { getRuntimeApi } from '../util/api';
import { getActiveBackend, runShellCommand, type ExecBackend } from '../util/exec';
import { t } from '../util/l10n';
import { detectToolchain, type ToolchainToolId } from './detect';

interface PackageRecipe {
  nativePkg: string[];
  prootPkg: string[];
  customCmd?: { native?: string; proot?: string };
  settingKey?: string;
}

const TOOL_RECIPES: Record<ToolchainToolId, PackageRecipe> = {
  gcc: { nativePkg: ['clang', 'ndk-sysroot'], prootPkg: ['gcc', 'musl-dev', 'linux-headers'] },
  'g++': { nativePkg: ['clang', 'ndk-sysroot'], prootPkg: ['g++', 'musl-dev', 'linux-headers'] },
  clang: { nativePkg: ['clang', 'ndk-sysroot'], prootPkg: ['clang', 'musl-dev'] },
  'clang++': { nativePkg: ['clang', 'ndk-sysroot'], prootPkg: ['clang', 'musl-dev', 'libstdc++-dev'] },
  clangd: {
    nativePkg: ['clang', 'ndk-sysroot'],
    prootPkg: ['clang', 'clang-extra-tools', 'musl-dev', 'linux-headers'],
    settingKey: 'cpp.clangd.path',
  },
  'clang-format': {
    nativePkg: ['clang'],
    prootPkg: ['clang-extra-tools'],
    settingKey: 'cpp.format.clangFormatPath',
  },
  cmake: { nativePkg: ['cmake', 'make', 'ninja'], prootPkg: ['cmake', 'make', 'samurai'] },
  make: { nativePkg: ['make'], prootPkg: ['make'] },
  ninja: { nativePkg: ['ninja'], prootPkg: ['samurai'] },
  'pkg-config': { nativePkg: ['pkg-config'], prootPkg: ['pkgconf'] },
  bear: { nativePkg: ['bear'], prootPkg: ['bear'] },
  git: { nativePkg: ['git'], prootPkg: ['git'] },
  python3: { nativePkg: ['python'], prootPkg: ['python3', 'py3-pip'] },
  conan: {
    nativePkg: ['python'],
    prootPkg: ['python3', 'py3-pip'],
    customCmd: {
      native: 'pkg install -y python && pip install --user conan',
      proot: 'apk add --no-cache python3 py3-pip && pip install --break-system-packages conan',
    },
  },
  vcpkg: {
    nativePkg: ['git', 'curl', 'zip', 'unzip', 'cmake', 'ninja'],
    prootPkg: ['git', 'curl', 'zip', 'unzip', 'cmake', 'samurai', 'linux-headers'],
    customCmd: {
      native: 'pkg install -y git curl zip unzip cmake ninja && mkdir -p "$HOME/.mscode/cpp" && (test -d "$HOME/.mscode/cpp/vcpkg" || git clone --depth=1 https://github.com/microsoft/vcpkg.git "$HOME/.mscode/cpp/vcpkg") && VCPKG_FORCE_SYSTEM_BINARIES=1 sh "$HOME/.mscode/cpp/vcpkg/bootstrap-vcpkg.sh"',
      proot: 'apk add --no-cache git curl zip unzip cmake samurai bash linux-headers && mkdir -p "$HOME/.mscode/cpp" && (test -d "$HOME/.mscode/cpp/vcpkg" || git clone --depth=1 https://github.com/microsoft/vcpkg.git "$HOME/.mscode/cpp/vcpkg") && VCPKG_FORCE_SYSTEM_BINARIES=1 sh "$HOME/.mscode/cpp/vcpkg/bootstrap-vcpkg.sh"',
    },
  },
};

export function getInstallCommandForTool(
  tool: ToolchainToolId,
  backend: ExecBackend = getActiveBackend(),
): string {
  const recipe = TOOL_RECIPES[tool];
  if (!recipe) {
    return backend === 'native' ? `pkg install -y ${tool}` : `apk add --no-cache ${tool}`;
  }
  if (recipe.customCmd?.[backend]) {
    return recipe.customCmd[backend]!;
  }
  if (backend === 'native') {
    return `pkg install -y ${recipe.nativePkg.join(' ')}`;
  }
  return `apk add --no-cache ${recipe.prootPkg.join(' ')}`;
}

export async function installToolWithProgress(
  tool: ToolchainToolId,
  backend: ExecBackend = getActiveBackend(),
): Promise<boolean> {
  const api = getRuntimeApi();
  const cmd = getInstallCommandForTool(tool, backend);
  const progress = api.window?.notification?.withProgress?.(
    t('Installing {0}', tool),
    `${backend === 'native' ? 'Termux' : 'Alpine'}: ${cmd}`,
  );

  const task = runShellCommand(cmd, {
    execType: backend,
    channel: 'C/C++ Toolchain',
  });

  const res = await task.promise;
  if (res.isMockOutput) {
    progress?.done?.(t('Browser preview mode: run on device to execute "{0}".', cmd));
    return false;
  }
  if (res.exitCode === 0) {
    progress?.done?.(t('{0} installed successfully.', tool));
    await detectToolchain();
    return true;
  }

  progress?.error?.(t('Failed to install {0} (exit code {1}).', tool, res.exitCode), res.stdout);
  return false;
}

/**
 * Prompts the user when a required binary (e.g. cmake, make, clangd) is missing:
 *   "Could not find cmake." -> [Install] [Choose path…] [Cancel]
 */
export async function promptMissingTool(tool: ToolchainToolId): Promise<'installed' | 'chosen' | 'cancelled'> {
  const api = getRuntimeApi();
  const backend = getActiveBackend();
  const installCmd = getInstallCommandForTool(tool, backend);

  const installBtn = t('Install');
  const chooseBtn = t('Choose path…');
  const cancelBtn = t('Cancel');

  const choice = await api.window?.showModalDialog?.({
    title: t('Missing C/C++ Tool'),
    iconName: 'warning',
    message:
      `${t('Could not find {0}.', tool)}\n\n` +
      `${backend === 'native' ? 'Termux' : 'Alpine proot'} command:\n\`${installCmd}\``,
    buttons: [installBtn, chooseBtn, cancelBtn],
  });

  if (choice === installBtn) {
    const ok = await installToolWithProgress(tool, backend);
    return ok ? 'installed' : 'cancelled';
  }

  if (choice === chooseBtn) {
    const picked = await api.window?.showOpenDialog?.({
      mode: 'file',
      title: t('Choose path…'),
    });
    if (picked && typeof picked === 'string') {
      const settingKey = TOOL_RECIPES[tool]?.settingKey || (tool === 'g++' || tool === 'gcc' ? 'cpp.builder.compiler' : '');
      if (settingKey) {
        await api.workspace?.getConfiguration?.()?.update?.(settingKey, picked);
      }
      await detectToolchain();
      return 'chosen';
    }
  }

  return 'cancelled';
}
