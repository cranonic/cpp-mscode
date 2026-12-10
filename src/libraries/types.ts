// src/libraries/types.ts

export type LibrarySourceKind = 'vcpkg' | 'conan' | 'custom-json' | 'custom-git';

export interface LibrarySource {
  id: string;
  name: string;
  kind: LibrarySourceKind;
  url: string;
  enabled: boolean;
  builtin: boolean;
  priority: number;
  includeInUpdateCheck: boolean;
  hideFromResults: boolean;
  authType?: 'none' | 'bearer' | 'basic';
  sha256Required?: boolean;
  lastSyncedAt?: string;
  lastError?: string;
  lastStatus?: 'ok' | 'stale' | 'error' | 'idle';
}

export interface LibrarySourceTag {
  sourceId: string;
  sourceName: string;
  kind: LibrarySourceKind;
  latestVersion: string;
}

export interface LibraryHit {
  id: string;
  name: string;
  description: string;
  latestVersion: string;
  versions?: string[];
  license?: string;
  homepage?: string;
  headerOnly?: boolean;
  tags?: string[];
  dependencies?: string[];
  includes?: string[];
  cmakePackage?: string;
  libs?: string[];
  downloadUrl?: string;
  sha256?: string;
  sourceId: string;
  sourceName: string;
  kind: LibrarySourceKind;
  sources: LibrarySourceTag[];
  fromCache?: boolean;
}

export interface LibraryDetails extends LibraryHit {
  versions: string[];
  recipeUrl?: string;
  portUrl?: string;
  readmeExcerpt?: string;
}

export interface InstalledLibrary {
  name: string;
  version: string;
  sourceId: string;
  sourceName: string;
  kind: LibrarySourceKind;
  rootDir: string;
  includeDirs: string[];
  libDirs: string[];
  libs: string[];
  includes: string[];
  cmakePackage?: string;
  headerOnly: boolean;
  license?: string;
  sha256?: string;
  installedAt: string;
}

export interface LibraryUpdateCandidate {
  installed: InstalledLibrary;
  latestVersion: string;
  sourceId: string;
  sourceName: string;
  isMajorBump: boolean;
  selected: boolean;
}

export interface ProjectLockEntry {
  name: string;
  version: string;
  sourceId: string;
  includeDirs: string[];
  libDirs: string[];
  libs: string[];
  cmakePackage?: string;
  headerOnly: boolean;
  installedAt: string;
}

export interface ProjectLockFile {
  schemaVersion: number;
  libraries: ProjectLockEntry[];
}

export interface CachedSourceIndex {
  sourceId: string;
  fetchedAt: string;
  etag?: string;
  items: LibraryHit[];
}

export interface LibraryProvider {
  kind: LibrarySourceKind;
  search(source: LibrarySource, query: string, signal?: AbortSignal): Promise<LibraryHit[]>;
  getDetails(source: LibrarySource, name: string, signal?: AbortSignal): Promise<LibraryDetails | null>;
  listVersions(source: LibrarySource, name: string, signal?: AbortSignal): Promise<string[]>;
  testConnection(source: LibrarySource, signal?: AbortSignal): Promise<{ ok: boolean; message: string }>;
}
