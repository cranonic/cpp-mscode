// src/main.ts
// Activation and deactivation entry for Mono Studio C/C++ extension (v2.0.0).

import { setRuntimeApi, type Disposable, type ExtensionContextLike, type MSCodeAPILike } from './util/api';
import { clearLogChannels } from './util/log';
import { refreshProjectState } from './builder/buildRunner';
import { registerCommands } from './commands/registerProxy';
import { startAutoRefreshScheduler } from './libraries/sources/registry';
import { initLspLifecycle } from './lsp/serverLifecycle';
import { initStatusBarItems } from './lsp/statusItem';
import { detectToolchain } from './toolchain/detect';
import { registerCppViews } from './ui/registerViews';

let activeDisposables: Disposable[] = [];

export async function activate(context: ExtensionContextLike, api: MSCodeAPILike): Promise<void> {
  setRuntimeApi(api, context);
  activeDisposables = [];

  const pushDisposable = (d?: Disposable | null) => {
    if (!d?.dispose) return;
    activeDisposables.push(d);
    context.subscriptions.push(d);
  };

  // Language editing configuration + clangd LSP registration + status items
  initLspLifecycle(context);
  initStatusBarItems(context);

  // Commands, custom tab, and C/C++ sidebar panel
  for (const d of registerCommands()) pushDisposable(d);
  for (const d of registerCppViews()) pushDisposable(d);

  // Watch build manifests to keep discovered CMake/Make/Quick targets synced
  const watcher = api.workspace?.createFileSystemWatcher?.('**/CMakeLists.txt');
  if (watcher?.onDidChange) {
    pushDisposable(watcher.onDidChange(() => void refreshProjectState()));
    pushDisposable(watcher.onDidCreate?.(() => void refreshProjectState()));
    pushDisposable(watcher);
  }

  pushDisposable(startAutoRefreshScheduler());

  // Non-blocking startup probes
  void detectToolchain();
  void refreshProjectState();
}

export function deactivate(): void {
  for (const d of activeDisposables) {
    try {
      d.dispose();
    } catch {
      /* ignore */
    }
  }
  activeDisposables = [];
  clearLogChannels();
}
