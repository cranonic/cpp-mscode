// src/libraries/updates.ts
// Checks for updates across enabled sources (includeInUpdateCheck: true) and runs batch updates.

import { getRuntimeApi, hasRuntimeApi } from '../util/api';
import { t } from '../util/l10n';
import { isMajorUpgrade, isUpdateAvailable, sortVersionsDesc } from '../util/semver';
import { installLibrary } from './installer';
import { getInstalledLibraries, loadSources, syncWorkspaceLockFile } from './store';
import { getProviderForKind } from './sources/registry';
import type { LibraryUpdateCandidate } from './types';

export async function checkLibraryUpdates(): Promise<LibraryUpdateCandidate[]> {
  const installed = await getInstalledLibraries(true);
  if (installed.length === 0) return [];

  const eligibleSources = loadSources().filter((s) => s.enabled && s.includeInUpdateCheck);
  const candidates: LibraryUpdateCandidate[] = [];

  for (const lib of installed) {
    const source =
      eligibleSources.find((s) => s.id === lib.sourceId) ||
      eligibleSources[0];
    if (!source) continue;

    try {
      const versions = await getProviderForKind(source.kind).listVersions(source, lib.name);
      const sorted = sortVersionsDesc(versions);
      const latest = sorted[0];
      if (latest && isUpdateAvailable(lib.version, latest)) {
        candidates.push({
          installed: lib,
          latestVersion: latest,
          sourceId: source.id,
          sourceName: source.name,
          isMajorBump: isMajorUpgrade(lib.version, latest),
          selected: true,
        });
      }
    } catch {
      /* individual network failure does not abort checking others */
    }
  }

  return candidates;
}

export async function runCheckForUpdatesFlow(onRebuildRequested?: () => void): Promise<LibraryUpdateCandidate[]> {
  const api = hasRuntimeApi() ? getRuntimeApi() : null;
  const updates = await checkLibraryUpdates();
  if (!api?.window?.showModalDialog) return updates;

  if (updates.length === 0) {
    api.window.showInformationMessage?.(t('All installed C/C++ libraries are up to date.'));
    return updates;
  }

  const summary = updates
    .map((u) => {
      const flag = u.isMajorBump ? ` [${t('MAJOR')}]` : '';
      return `• ${u.installed.name}: ${u.installed.version} → ${u.latestVersion} (${u.sourceName})${flag}`;
    })
    .join('\n');

  const updateAllLabel = t('Update Selected ({0})', String(updates.length));
  const choice = await api.window.showModalDialog({
    title: t('Library Updates Available'),
    message: `${t('Found updates across enabled sources:')}\n\n${summary}`,
    buttons: [updateAllLabel, t('Cancel')],
  });

  if (choice !== updateAllLabel) return updates;

  let succeeded = 0;
  let failed = 0;

  for (const item of updates) {
    if (!item.selected) continue;
    const source = loadSources().find((s) => s.id === item.sourceId);
    if (!source) {
      failed++;
      continue;
    }
    try {
      const details = await getProviderForKind(source.kind).getDetails(source, item.installed.name);
      if (!details) {
        failed++;
        continue;
      }
      const res = await installLibrary(details, item.latestVersion, source.id, true);
      if (res) succeeded++;
      else failed++;
    } catch {
      failed++;
    }
  }

  await syncWorkspaceLockFile();

  if (succeeded > 0) {
    const msg =
      failed > 0
        ? t('Updated {0} libraries ({1} failed). Rebuild project?', String(succeeded), String(failed))
        : t('Updated {0} libraries. Rebuild project?', String(succeeded));
    const rebuildBtn = t('Rebuild Project');
    const postChoice = await api.window.showModalDialog({
      title: t('Updates Complete'),
      message: msg,
      buttons: [rebuildBtn, t('Later')],
    });
    if (postChoice === rebuildBtn) {
      onRebuildRequested?.();
    }
  }

  return updates;
}
