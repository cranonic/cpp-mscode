// src/util/log.ts
import { getRuntimeApi, hasRuntimeApi } from './api';

export interface OutputChannelHandle {
  appendLine: (line: string) => void;
  clear?: () => void;
  show?: (preserveFocus?: boolean) => void;
}

const channels = new Map<string, OutputChannelHandle>();

export function getOutputChannel(name = 'C/C++'): OutputChannelHandle {
  const existing = channels.get(name);
  if (existing) return existing;
  if (hasRuntimeApi()) {
    const api = getRuntimeApi();
    if (typeof api.window?.createOutputChannel === 'function') {
      const ch = api.window.createOutputChannel(name) as OutputChannelHandle;
      channels.set(name, ch);
      return ch;
    }
  }
  const noop: OutputChannelHandle = {
    appendLine: () => {},
    clear: () => {},
    show: () => {},
  };
  return noop;
}

export function logLine(channelName: string, message: string): void {
  getOutputChannel(channelName).appendLine(message);
}

export function clearLogChannels(): void {
  channels.clear();
}
