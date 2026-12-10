// src/libraries/store.ts
// Persists sources, index caches, installed library manifests, and project lockfiles.

import { getRuntimeApi, getSecretStorage, hasRuntimeApi } from '../util/api';
import { deleteSafe, exists, expandPathVars, joinPath, mkdirSafe, readJsonSafe, writeJsonSafe } from '../util/fs';
import { getPrimaryWorkspaceRoot } from '../builder/projectModel';
import type {
  CachedSourceIndex,
  InstalledLibrary,
  LibrarySource,
  ProjectLockFile,
} from './types';

export const DEFAULT_BUILTIN_SOURCES: LibrarySource[] = [
  {
    id: 'vcpkg',
    name: 'vcpkg',
    kind: 'vcpkg',
    url: 'https://vcpkg.io',
    enabled: true,
    builtin: true,
    priority: 1,
    includeInUpdateCheck: true,
    hideFromResults: false,
    authType: 'none',
    lastStatus: 'idle',
  },
  {
    id: 'conancenter',
    name: 'ConanCenter',
    kind: 'conan',
    url: 'https://center2.conan.io',
    enabled: true,
    builtin: true,
    priority: 2,
    includeInUpdateCheck: true,
    hideFromResults: false,
    authType: 'none',
    lastStatus: 'idle',
  },
];

let installedCache: InstalledLibrary[] | null = null;
const storeListeners = new Set<() => void>();

export function subscribeLibraryStore(cb: () => void): () => void {
  storeListeners.add(cb);
  return () => storeListeners.delete(cb);
}

function notifyStoreListeners(): void {
  storeListeners.forEach((cb) => cb());
}

export async function getStorageRootPath(): Promise<string> {
  let template = '~/.mscode/cpp/libraries';
  if (hasRuntimeApi()) {
    const configured = getRuntimeApi().workspace?.getConfiguration?.('cpp')?.get?.('libraries.storagePath');
    if (typeof configured === 'string' && configured.trim()) {
      template = configured.trim();
    }
  }
  const ws = getPrimaryWorkspaceRoot() || undefined;
  let homeDir = '/home';
  const nodeEnv = (globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process?.env;
  if (nodeEnv?.HOME) {
    homeDir = nodeEnv.HOME;
  }
  return expandPathVars(template, ws, homeDir);
}

function secretKeyForSource(sourceId: string): string {
  return `cpp.sourceToken.${sourceId}`;
}

export async function getSourceToken(sourceId: string): Promise<string | undefined> {
  const secrets = getSecretStorage();
  if (!secrets) return undefined;
  try {
    return await secrets.get(secretKeyForSource(sourceId));
  } catch {
    return undefined;
  }
}

export async function setSourceToken(sourceId: string, token: string): Promise<void> {
  const secrets = getSecretStorage();
  if (!secrets) return;
  if (!token.trim()) {
    await secrets.delete(secretKeyForSource(sourceId));
  } else {
    await secrets.store(secretKeyForSource(sourceId), token.trim());
  }
}

export async function deleteSourceToken(sourceId: string): Promise<void> {
  const secrets = getSecretStorage();
  if (!secrets) return;
  await secrets.delete(secretKeyForSource(sourceId));
}

export function loadSources(): LibrarySource[] {
  let raw: unknown = null;
  if (hasRuntimeApi()) {
    raw = getRuntimeApi().workspace?.getConfiguration?.('cpp')?.get?.('libraries.sources');
  }
  const configured = Array.isArray(raw) ? (raw as Partial<LibrarySource>[]) : [];
  const merged = new Map<string, LibrarySource>();

  for (const def of DEFAULT_BUILTIN_SOURCES) {
    merged.set(def.id, { ...def });
  }

  for (const item of configured) {
    if (!item || typeof item.id !== 'string' || !item.id.trim()) continue;
    const prev = merged.get(item.id);
    if (prev) {
      merged.set(item.id, {
        ...prev,
        ...item,
        builtin: prev.builtin,
        kind: prev.kind,
      });
    } else if (item.kind && item.url) {
      merged.set(item.id, {
        id: item.id.trim(),
        name: item.name?.trim() || item.id.trim(),
        kind: item.kind,
        url: item.url.trim(),
        enabled: item.enabled !== false,
        builtin: false,
        priority: typeof item.priority === 'number' ? item.priority : merged.size + 1,
        includeInUpdateCheck: item.includeInUpdateCheck !== false,
        hideFromResults: Boolean(item.hideFromResults),
        authType: item.authType || 'none',
        sha256Required: item.sha256Required !== false,
        lastSyncedAt: item.lastSyncedAt,
        lastError: item.lastError,
        lastStatus: item.lastStatus || 'idle',
      });
    }
  }

  return Array.from(merged.values()).sort((a, b) => a.priority - b.priority);
}

export async function saveSources(sources: LibrarySource[]): Promise<void> {
  const normalized = sources
    .map((s, idx) => ({
      ...s,
      priority: idx + 1,
    }));
  if (hasRuntimeApi()) {
    await getRuntimeApi().workspace?.getConfiguration?.('cpp')?.update?.(
      'libraries.sources',
      normalized,
      true,
    );
  }
  notifyStoreListeners();
}

export async function readSourceIndexCache(sourceId: string): Promise<CachedSourceIndex | null> {
  const root = await getStorageRootPath();
  return readJsonSafe<CachedSourceIndex>(joinPath(root, '_index', `${sourceId}.json`));
}

export async function writeSourceIndexCache(cache: CachedSourceIndex): Promise<void> {
  if (!hasRuntimeApi()) return;
  try {
    const root = await getStorageRootPath();
    const dir = joinPath(root, '_index');
    await mkdirSafe(dir);
    await writeJsonSafe(joinPath(dir, `${cache.sourceId}.json`), cache);
  } catch {
    /* ignore cache persistence errors */
  }
}

export async function getInstalledLibraries(forceReload = false): Promise<InstalledLibrary[]> {
  if (installedCache && !forceReload) {
    return installedCache;
  }
  const root = await getStorageRootPath();
  const idxPath = joinPath(root, 'installed-index.json');
  const data = await readJsonSafe<{ libraries?: InstalledLibrary[] }>(idxPath);
  installedCache = Array.isArray(data?.libraries) ? data.libraries : [];
  return installedCache;
}

export async function saveInstalledLibrary(lib: InstalledLibrary): Promise<void> {
  const root = await getStorageRootPath();
  await mkdirSafe(root);
  await mkdirSafe(lib.rootDir);
  await writeJsonSafe(joinPath(lib.rootDir, 'manifest.json'), lib);

  const current = await getInstalledLibraries(true);
  const filtered = current.filter(
    (x) => !(x.name.toLowerCase() === lib.name.toLowerCase() && x.sourceId === lib.sourceId),
  );
  filtered.push(lib);
  filtered.sort((a, b) => a.name.localeCompare(b.name));
  installedCache = filtered;
  await writeJsonSafe(joinPath(root, 'installed-index.json'), { libraries: filtered });
  await syncWorkspaceLockFile(filtered);
  notifyStoreListeners();
}

export async function removeInstalledLibrary(name: string, sourceId?: string): Promise<void> {
  const root = await getStorageRootPath();
  const current = await getInstalledLibraries(true);
  const removed = current.filter(
    (x) => x.name.toLowerCase() === name.toLowerCase() && (!sourceId || x.sourceId === sourceId),
  );
  for (const item of removed) {
    if (item.rootDir && (await exists(item.rootDir))) {
      await deleteSafe(item.rootDir);
    }
  }
  const next = current.filter(
    (x) => !(x.name.toLowerCase() === name.toLowerCase() && (!sourceId || x.sourceId === sourceId)),
  );
  installedCache = next;
  await mkdirSafe(root);
  await writeJsonSafe(joinPath(root, 'installed-index.json'), { libraries: next });
  await syncWorkspaceLockFile(next);
  notifyStoreListeners();
}

export async function syncWorkspaceLockFile(libs?: InstalledLibrary[]): Promise<void> {
  const ws = getPrimaryWorkspaceRoot();
  if (!ws) return;
  const current = libs || (await getInstalledLibraries());
  const lockDir = joinPath(ws, '.mscode');
  await mkdirSafe(lockDir);
  const lock: ProjectLockFile = {
    schemaVersion: 1,
    libraries: current.map((l) => ({
      name: l.name,
      version: l.version,
      sourceId: l.sourceId,
      includeDirs: l.includeDirs,
      libDirs: l.libDirs,
      libs: l.libs,
      cmakePackage: l.cmakePackage,
      headerOnly: l.headerOnly,
      installedAt: l.installedAt,
    })),
  };
  await writeJsonSafe(joinPath(lockDir, 'cpp-libs.json'), lock);
}

export async function clearDownloadCache(): Promise<void> {
  const root = await getStorageRootPath();
  await deleteSafe(joinPath(root, '_index'));
  notifyStoreListeners();
}
