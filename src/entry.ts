// src/entry.ts
// Standalone .msxt bundle entry point importing @mscode/api and delegating to src/main.ts.

import * as mscodeModule from '@mscode/api';
import type { ExtensionContextLike, MSCodeAPILike } from './util/api';
import { activate as coreActivate, deactivate as coreDeactivate } from './main';

function resolveMscodeApi(apiArg?: MSCodeAPILike): MSCodeAPILike {
  if (apiArg && typeof apiArg === 'object' && ('window' in apiArg || 'lsp' in apiArg || 'commands' in apiArg)) {
    return apiArg;
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const mod = mscodeModule as Record<string, any> | undefined;
  const candidate = mod?.mscode ?? mod?.default ?? mod;
  return candidate as MSCodeAPILike;
}

export async function activate(context: ExtensionContextLike, apiArg?: MSCodeAPILike): Promise<void> {
  await coreActivate(context, resolveMscodeApi(apiArg));
}

export function deactivate(): void {
  coreDeactivate();
}
