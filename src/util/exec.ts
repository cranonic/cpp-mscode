// src/util/exec.ts
// Shell command runner wrapping mscode.tasks and mscode.terminalSwitch.

import { getRuntimeApi } from './api';

export type ExecBackend = 'proot' | 'native';

export interface ExecCommandOptions {
  cwd?: string;
  channel?: string | false;
  execType?: ExecBackend;
  preferred?: ExecBackend;
  confirmBackendSwitch?: boolean;
  onChunk?: (chunk: string) => void;
  env?: Record<string, string>;
}

export interface ExecCommandResult {
  exitCode: number;
  stdout: string;
  isMockOutput: boolean;
}

export function getActiveBackend(): ExecBackend {
  const api = getRuntimeApi();
  try {
    const backend = api.terminalSwitch?.getDefaultBackend?.();
    if (backend === 'native' || backend === 'proot') return backend;
    const cfg = api.workspace?.getConfiguration?.('terminal');
    return cfg?.get?.('defaultExecMode') === 'native' ? 'native' : 'proot';
  } catch {
    return 'proot';
  }
}

export function quoteShellArg(arg: string): string {
  if (!arg) return "''";
  if (/^[A-Za-z0-9_./:=+-]+$/.test(arg)) return arg;
  return `'${arg.replace(/'/g, `'\\''`)}'`;
}

export function buildEnvPrefix(env?: Record<string, string>): string {
  if (!env) return '';
  const pairs = Object.entries(env).filter(([k]) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(k));
  if (pairs.length === 0) return '';
  return pairs.map(([k, v]) => `${k}=${quoteShellArg(String(v))}`).join(' ') + ' ';
}

export function isSimulatedMockOutput(output: string): boolean {
  return output.includes('[Mock] $') || output.includes('[Mock] Done');
}

export function runShellCommand(
  cmd: string,
  options: ExecCommandOptions = {},
): { promise: Promise<ExecCommandResult>; terminate: () => void } {
  const api = getRuntimeApi();
  const fullCmd = `${buildEnvPrefix(options.env)}${cmd}`;
  const chunks: string[] = [];

  const handleData = (data: string) => {
    chunks.push(data);
    options.onChunk?.(data);
  };

  const cwd = options.cwd || api.workspace?.workspacePath || '/';
  const backend = options.execType || options.preferred || getActiveBackend();

  const task = options.confirmBackendSwitch
    ? api.tasks.execute(fullCmd, handleData, {
        cwd,
        channel: options.channel ?? false,
        preferred: backend,
        confirm: true,
      })
    : api.tasks.execute(
        fullCmd,
        cwd,
        handleData,
        options.channel ?? false,
        backend,
      );

  const promise = Promise.resolve(task.result).then((res: { exitCode?: number }) => {
    const stdout = chunks.join('');
    return {
      exitCode: typeof res?.exitCode === 'number' ? res.exitCode : 1,
      stdout,
      isMockOutput: isSimulatedMockOutput(stdout),
    };
  });

  return {
    promise,
    terminate: () => {
      try {
        task.terminate?.();
      } catch {
        /* ignore */
      }
    },
  };
}
