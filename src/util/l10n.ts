// src/util/l10n.ts
import { getRuntimeApi, hasRuntimeApi } from './api';

export function t(message: string, ...args: Array<string | number>): string {
  if (hasRuntimeApi()) {
    try {
      const api = getRuntimeApi();
      if (typeof api.l10n?.t === 'function') {
        return String(api.l10n.t(message, ...args));
      }
    } catch {
      /* fallback below */
    }
  }
  return message.replace(/\{(\d+)\}/g, (match, idxStr) => {
    const idx = Number(idxStr);
    return idx >= 0 && idx < args.length ? String(args[idx]) : match;
  });
}
