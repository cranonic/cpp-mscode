// src/lsp/serverLifecycle.ts
// Manages clangd registration, settings-reactive restart, header/source switch, and public state subscriptions.

import { getRuntimeApi, type Disposable, type ExtensionContextLike } from '../util/api';
import { dirname, exists, extname, joinPath } from '../util/fs';
import { t } from '../util/l10n';
import {
  CLANGD_CHECK_CMD,
  CPP_LANGS,
  buildClangdCommand,
  resolveClangdOptions,
} from './clangdCommand';
import { registerCppLanguageConfigurations } from './clangdConfig';

export interface CppLspState {
  languageId: string;
  state: 'starting' | 'ready' | 'stopped' | 'error';
  mode?: 'web-worker' | 'terminal' | 'fallback';
  detail?: string;
}

const SOURCE_EXTS = ['.c', '.cpp', '.cc', '.cxx', '.c++'];
const HEADER_EXTS = ['.h', '.hpp', '.hh', '.hxx'];

let currentLspDisposable: Disposable | null = null;
let currentState: CppLspState = { languageId: 'cpp', state: 'stopped' };
const stateSubscribers = new Set<(state: CppLspState) => void>();

function notifyStateSubscribers(next: CppLspState): void {
  currentState = next;
  stateSubscribers.forEach((cb) => cb(next));
}

export function getCppLspState(): CppLspState {
  return currentState;
}

export function onDidChangeCppLspState(cb: (state: CppLspState) => void): Disposable {
  stateSubscribers.add(cb);
  return { dispose: () => stateSubscribers.delete(cb) };
}

export function activeCppLanguage(): 'c' | 'cpp' {
  const api = getRuntimeApi();
  const id = api.window?.activeTextEditor?.document?.languageId;
  return id === 'c' ? 'c' : 'cpp';
}

function registerClangdOnce(): Disposable {
  const api = getRuntimeApi();
  if (currentLspDisposable) {
    try {
      currentLspDisposable.dispose();
    } catch {
      /* ignore */
    }
    currentLspDisposable = null;
  }

  const reg = api.lsp.registerServer([...CPP_LANGS], {
    packages: ['clang', 'ndk-sysroot', 'make'],
    prootPackages: [
      'clang',
      'clang-extra-tools',
      'make',
      'musl-dev',
      'linux-headers',
      'g++',
    ],
    checkCmd: CLANGD_CHECK_CMD,
    serverCmd: (settings: Record<string, unknown>) =>
      buildClangdCommand(settings, api.workspace?.workspacePath),
    resolveOptions: (settings: Record<string, unknown>) =>
      resolveClangdOptions(settings, api.workspace?.workspacePath),
  });

  currentLspDisposable = {
    dispose: () => {
      try {
        reg?.dispose?.();
      } catch {
        try {
          api.lsp.unregisterServer([...CPP_LANGS]);
        } catch {
          /* ignore */
        }
      }
      currentLspDisposable = null;
    },
  };
  return currentLspDisposable;
}

export async function startClangdServer(): Promise<void> {
  const api = getRuntimeApi();
  registerClangdOnce();
  await api.lsp.startServer?.(activeCppLanguage());
}

export function stopClangdServer(): void {
  const api = getRuntimeApi();
  for (const lang of CPP_LANGS) {
    api.lsp.stopServer?.(lang);
  }
  notifyStateSubscribers({ languageId: activeCppLanguage(), state: 'stopped' });
}

export async function restartClangdServer(): Promise<void> {
  const api = getRuntimeApi();
  registerClangdOnce();
  if (typeof api.lsp.restartServer === 'function') {
    await api.lsp.restartServer([...CPP_LANGS]);
  } else {
    for (const lang of CPP_LANGS) api.lsp.stopServer?.(lang);
    await api.lsp.startServer?.(activeCppLanguage());
  }
}

export async function switchHeaderSource(): Promise<boolean> {
  const api = getRuntimeApi();
  const editor = api.window?.activeTextEditor;
  const doc = editor?.document;
  if (!doc?.fsPath) {
    api.window?.showWarningMessage?.(t('Open a C or C++ file first.'));
    return false;
  }

  const filePath = String(doc.fsPath);
  const uri = String(doc.uri || (filePath.startsWith('file://') ? filePath : `file://${filePath}`));
  const lang = doc.languageId === 'c' ? 'c' : 'cpp';

  // 1. Ask clangd via LSP extension request first
  if (typeof api.lsp?.sendRequest === 'function') {
    try {
      const targetUri = await api.lsp.sendRequest(lang, 'textDocument/switchSourceHeader', {
        uri,
      });
      if (typeof targetUri === 'string' && targetUri.length > 0) {
        const cleanPath = decodeURIComponent(targetUri.replace(/^file:\/\//i, ''));
        api.window.openTab({
          id: cleanPath,
          type: 'code',
          title: cleanPath.split('/').pop() || cleanPath,
          filePath: cleanPath,
        });
        return true;
      }
    } catch {
      /* fallback to filesystem pair search */
    }
  }

  // 2. Fallback heuristic: sibling extension match
  const ext = extname(filePath);
  const stem = filePath.slice(0, filePath.length - ext.length);
  const candidates = SOURCE_EXTS.includes(ext)
    ? HEADER_EXTS
    : HEADER_EXTS.includes(ext)
      ? SOURCE_EXTS
      : [];

  for (const candExt of candidates) {
    const candPath = `${stem}${candExt}`;
    if (await exists(candPath)) {
      api.window.openTab({
        id: candPath,
        type: 'code',
        title: candPath.split('/').pop() || candPath,
        filePath: candPath,
      });
      return true;
    }
  }

  // Also check ../include or ../src sibling layout if inside src/ or include/
  const dir = dirname(filePath);
  const baseName = stem.split('/').pop() || '';
  const parentDir = dirname(dir);
  for (const sub of ['include', 'src']) {
    for (const candExt of candidates) {
      const candPath = joinPath(parentDir, sub, `${baseName}${candExt}`);
      if (await exists(candPath)) {
        api.window.openTab({
          id: candPath,
          type: 'code',
          title: candPath.split('/').pop() || candPath,
          filePath: candPath,
        });
        return true;
      }
    }
  }

  api.window?.showInformationMessage?.(t('No matching header or source file found.'));
  return false;
}

export function initLspLifecycle(context: ExtensionContextLike): void {
  const api = getRuntimeApi();
  registerClangdOnce();
  context.subscriptions.push({
    dispose: () => {
      currentLspDisposable?.dispose();
    },
  });

  for (const langDisp of registerCppLanguageConfigurations()) {
    context.subscriptions.push(langDisp);
  }

  if (typeof api.lsp?.getState === 'function') {
    const snap = api.lsp.getState(activeCppLanguage());
    if (snap && CPP_LANGS.includes(snap.languageId)) {
      currentState = snap;
    }
  }

  if (typeof api.lsp?.onDidChangeState === 'function') {
    const stateSub = api.lsp.onDidChangeState([...CPP_LANGS], (ev: CppLspState) => {
      notifyStateSubscribers(ev);
    });
    if (stateSub) context.subscriptions.push(stateSub);
  }

  // Restart clangd cleanly if clang-related settings or build database change
  if (typeof api.workspace?.onDidChangeConfiguration === 'function') {
    let restartTimer: ReturnType<typeof setTimeout> | null = null;
    const cfgSub = api.workspace.onDidChangeConfiguration(
      (e: { affectsConfiguration: (s: string) => boolean }) => {
        if (
          e.affectsConfiguration('cpp.clangd') ||
          e.affectsConfiguration('cpp.format') ||
          e.affectsConfiguration('lsp.cpp') ||
          e.affectsConfiguration('lsp.c')
        ) {
          if (restartTimer) clearTimeout(restartTimer);
          restartTimer = setTimeout(() => {
            restartTimer = null;
            if (currentState.state === 'ready' || currentState.state === 'starting') {
              void restartClangdServer();
            }
          }, 300);
        }
      },
    );
    if (cfgSub) context.subscriptions.push(cfgSub);
  }

  if (typeof api.workspace?.createFileSystemWatcher === 'function') {
    const watcher = api.workspace.createFileSystemWatcher(
      '**/{compile_commands.json,compile_flags.txt,.clangd,.clang-format}',
    );
    const triggerReload = () => {
      if (currentState.state === 'ready') {
        void restartClangdServer();
      }
    };
    context.subscriptions.push(
      watcher,
      watcher.onDidCreate(triggerReload),
      watcher.onDidChange(triggerReload),
      watcher.onDidDelete(triggerReload),
    );
  }
}
