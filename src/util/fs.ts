// src/util/fs.ts
import { getRuntimeApi, hasRuntimeApi } from './api';

export interface DirEntry {
  name: string;
  path: string;
  isDirectory: boolean;
}

export function normalizePath(p: string): string {
  if (!p) return '';
  const cleaned = p.replace(/\\/g, '/').replace(/\/+/g, '/');
  return cleaned.length > 1 && cleaned.endsWith('/') ? cleaned.slice(0, -1) : cleaned;
}

export function joinPath(...parts: string[]): string {
  const filtered = parts.filter((x) => typeof x === 'string' && x.length > 0);
  if (filtered.length === 0) return '';
  const first = filtered[0]!;
  const isAbs = first.startsWith('/') || first.startsWith('~/');
  const joined = filtered
    .map((seg, i) => {
      let s = seg.replace(/\\/g, '/');
      if (i > 0) s = s.replace(/^\/+/, '');
      if (i < filtered.length - 1) s = s.replace(/\/+$/, '');
      return s;
    })
    .filter(Boolean)
    .join('/');
  return isAbs && !joined.startsWith('/') && !joined.startsWith('~/') ? `/${joined}` : joined;
}

export function dirname(p: string): string {
  const n = normalizePath(p);
  const idx = n.lastIndexOf('/');
  if (idx < 0) return '.';
  if (idx === 0) return '/';
  return n.slice(0, idx);
}

export function basename(p: string): string {
  const n = normalizePath(p);
  const idx = n.lastIndexOf('/');
  return idx >= 0 ? n.slice(idx + 1) : n;
}

export function extname(p: string): string {
  const base = basename(p);
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot).toLowerCase() : '';
}

export function expandPathVars(template: string, workspaceRoot?: string, homeDir?: string): string {
  let out = template || '';
  if (workspaceRoot) {
    out = out.replace(/\$\{workspaceFolder\}/g, normalizePath(workspaceRoot));
  }
  const resolvedHome = homeDir || '/home';
  if (out.startsWith('~/')) {
    out = joinPath(resolvedHome, out.slice(2));
  } else if (out === '~') {
    out = resolvedHome;
  }
  return out;
}

export async function exists(path: string): Promise<boolean> {
  if (!path || !hasRuntimeApi()) return false;
  try {
    return Boolean(await getRuntimeApi().fs.exists(path));
  } catch {
    return false;
  }
}

export async function readDirSafe(path: string): Promise<DirEntry[]> {
  if (!path || !hasRuntimeApi()) return [];
  try {
    const res = await getRuntimeApi().fs.readDir(path);
    return Array.isArray(res) ? (res as DirEntry[]) : [];
  } catch {
    return [];
  }
}

export async function readTextSafe(path: string): Promise<string | null> {
  if (!path || !hasRuntimeApi()) return null;
  try {
    return String(await getRuntimeApi().fs.readFile(path));
  } catch {
    return null;
  }
}

export async function readJsonSafe<T = unknown>(path: string): Promise<T | null> {
  const text = await readTextSafe(path);
  if (text === null || !text.trim()) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

export async function writeTextSafe(path: string, content: string): Promise<void> {
  await getRuntimeApi().fs.writeFile(path, content);
}

export async function writeJsonSafe(path: string, value: unknown): Promise<void> {
  await getRuntimeApi().fs.writeJson(path, value, 2);
}

export async function mkdirSafe(path: string): Promise<void> {
  if (!path || !hasRuntimeApi()) return;
  try {
    await getRuntimeApi().fs.mkdir(path);
  } catch {
    /* ignore if already exists */
  }
}

export async function deleteSafe(path: string): Promise<void> {
  if (!path || !hasRuntimeApi()) return;
  try {
    await getRuntimeApi().fs.delete(path);
  } catch {
    /* ignore */
  }
}
