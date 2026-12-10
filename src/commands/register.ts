// src/commands/register.ts
// Registers all 20 C/C++ commands declared in manifest.json.

import { getRuntimeApi, type Disposable } from '../util/api';
import { basename, dirname, exists, extname, joinPath } from '../util/fs';
import { t } from '../util/l10n';
import {
  buildProject,
  cleanProject,
  configureProject,
  generateCompileCommands,
  getBuilderSnapshot,
  rebuildProject,
  refreshProjectState,
  runActiveFileOrTarget,
  setBuilderOption,
} from '../builder/buildRunner';
import type { BuildTypeChoice, BuilderToolChoice } from '../builder/projectModel';
import { runCheckForUpdatesFlow } from '../libraries/updates';
import {
  restartClangdServer,
  startClangdServer,
  stopClangdServer,
} from '../lsp/serverLifecycle';
import { detectToolchain } from '../toolchain/detect';
import { focusCppSidebarSection } from '../ui/common/uiBridge';

async function switchHeaderSourceCommand(): Promise<void> {
  const api = getRuntimeApi();
  const activeDoc = api.window?.activeTextEditor?.document;
  const fsPath: string | undefined = activeDoc?.fsPath || activeDoc?.uri;
  if (!fsPath) return;

  // 1. Try clangd extension request `textDocument/switchSourceHeader`
  const fileUri = fsPath.startsWith('file://') ? fsPath : `file://${fsPath}`;
  for (const langId of ['cpp', 'c']) {
    try {
      const targetUri = await api.lsp?.sendRequest?.(langId, 'textDocument/switchSourceHeader', {
        uri: fileUri,
      });
      if (typeof targetUri === 'string' && targetUri.length > 0) {
        const cleanPath = targetUri.startsWith('file://') ? targetUri.slice(7) : targetUri;
        await api.window?.openFile?.(cleanPath);
        return;
      }
    } catch {
      /* fall back to sibling scan */
    }
  }

  // 2. Sibling fallback (.h/.hpp/.hh <-> .cpp/.cc/.cxx/.c)
  const ext = extname(fsPath);
  const base = basename(fsPath);
  const stem = ext ? base.slice(0, base.length - ext.length) : base;
  const dir = dirname(fsPath);
  const isHeader = ['.h', '.hpp', '.hh', '.hxx'].includes(ext);
  const candidates = isHeader
    ? ['.cpp', '.cc', '.cxx', '.c']
    : ['.hpp', '.h', '.hh', '.hxx'];

  for (const nextExt of candidates) {
    const candidate = joinPath(dir, `${stem}${nextExt}`);
    if (await exists(candidate)) {
      await api.window?.openFile?.(candidate);
      return;
    }
  }

  api.window?.showInformationMessage?.(t('No matching header or source file found for {0}.', base));
}

async function openLspActionsQuickPick(): Promise<void> {
  const api = getRuntimeApi();
  const picked = await api.window?.showQuickPick?.(
    [
      { label: t('Restart clangd Language Server'), id: 'restart' },
      { label: t('Start clangd Language Server'), id: 'start' },
      { label: t('Stop clangd Language Server'), id: 'stop' },
      { label: t('Switch Header / Source'), id: 'switch' },
      { label: t('Generate compile_commands.json'), id: 'compdb' },
    ],
    { placeHolder: t('C/C++ Language Server Actions') },
  );
  if (!picked?.id) return;
  if (picked.id === 'restart') await restartClangdServer();
  else if (picked.id === 'start') await startClangdServer();
  else if (picked.id === 'stop') await stopClangdServer();
  else if (picked.id === 'switch') await switchHeaderSourceCommand();
  else if (picked.id === 'compdb') await generateCompileCommands();
}

export function registerCppCommands(): Disposable[] {
  const api = getRuntimeApi();
  const reg = api.commands?.registerCommand;
  if (typeof reg !== 'function') return [];

  const entries: Array<[string, (...args: unknown[]) => unknown]> = [
    ['cpp.lspActions', () => openLspActionsQuickPick()],
    ['cpp.startServer', () => startClangdServer()],
    ['cpp.stopServer', () => stopClangdServer()],
    ['cpp.restartServer', () => restartClangdServer()],
    ['cpp.switchHeaderSource', () => switchHeaderSourceCommand()],
    ['cpp.build', () => buildProject()],
    ['cpp.rebuild', () => rebuildProject()],
    ['cpp.clean', () => cleanProject()],
    ['cpp.configure', () => configureProject()],
    ['cpp.run', () => runActiveFileOrTarget(false)],
    [
      'cpp.selectTarget',
      async () => {
        const snap = getBuilderSnapshot();
        const items = snap.targets.map((x) => ({ label: x.name, description: x.kind }));
        const picked = await api.window?.showQuickPick?.(items, { placeHolder: t('Select build target') });
        if (picked?.label) setBuilderOption('selectedTarget', picked.label);
      },
    ],
    [
      'cpp.selectKit',
      async () => {
        const picked = await api.window?.showQuickPick?.(
          [
            { label: 'auto', description: t('Auto-detect compiler') },
            { label: 'gcc', description: 'GCC (gcc / g++)' },
            { label: 'clang', description: 'Clang (clang / clang++)' },
          ],
          { placeHolder: t('Select compiler kit') },
        );
        if (picked?.label) setBuilderOption('kit', picked.label);
      },
    ],
    [
      'cpp.selectBuildType',
      async () => {
        const picked = await api.window?.showQuickPick?.(
          ['Debug', 'Release', 'RelWithDebInfo', 'MinSizeRel'].map((label) => ({ label })),
          { placeHolder: t('Select build type') },
        );
        if (picked?.label) setBuilderOption('buildType', picked.label as BuildTypeChoice);
      },
    ],
    [
      'cpp.selectTool',
      async () => {
        const picked = await api.window?.showQuickPick?.(
          [
            { label: 'auto', description: t('CMake → Make → Quick') },
            { label: 'cmake', description: 'CMake' },
            { label: 'make', description: 'GNU Make' },
            { label: 'quick', description: 'Quick Compiler' },
          ],
          { placeHolder: t('Select build tool') },
        );
        if (picked?.label) setBuilderOption('tool', picked.label as BuilderToolChoice);
      },
    ],
    ['cpp.generateCompileCommands', () => generateCompileCommands()],
    ['cpp.openBuilder', () => focusCppSidebarSection('builder')],
    ['cpp.openLibraries', () => focusCppSidebarSection('libraries')],
    ['cpp.checkLibraryUpdates', () => runCheckForUpdatesFlow(() => void buildProject())],
    ['cpp.openSourcesManager', () => focusCppSidebarSection('libraries', true)],
    [
      'cpp.detectToolchain',
      async () => {
        await detectToolchain();
        await refreshProjectState();
        focusCppSidebarSection('toolchain');
      },
    ],
  ];

  const disposables: Disposable[] = [];
  for (const [id, handler] of entries) {
    const d = reg(id, handler);
    if (d?.dispose) disposables.push(d);
  }
  return disposables;
}
