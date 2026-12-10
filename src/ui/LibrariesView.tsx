// src/ui/LibrariesView.tsx
import React, { useEffect, useMemo, useState } from 'react';
import { t } from '../util/l10n';
import { buildProject } from '../builder/buildRunner';
import { getInstalledLibraries, loadSources, subscribeLibraryStore } from '../libraries/store';
import { searchAllSources } from '../libraries/sources/registry';
import { checkLibraryUpdates, runCheckForUpdatesFlow } from '../libraries/updates';
import type { InstalledLibrary, LibraryHit, LibrarySource, LibraryUpdateCandidate } from '../libraries/types';
import { FilterChipButton, StatusBadge } from './common/CppThemeChips';
import { getUiComponents, openLibraryDetailTab, subscribePanelBus } from './common/uiBridge';
import { SourcesManager } from './SourcesManager';

type LibraryTabFilter = 'all' | 'installed' | 'updates';

export const LibrariesView: React.FC = () => {
  const { Button, Icon, InputBox } = getUiComponents();
  const [query, setQuery] = useState('');
  const [tabFilter, setTabFilter] = useState<LibraryTabFilter>('all');
  const [selectedSources, setSelectedSources] = useState<string[]>([]);
  const [sources, setSources] = useState<LibrarySource[]>(() => loadSources());
  const [hits, setHits] = useState<LibraryHit[]>([]);
  const [installed, setInstalled] = useState<InstalledLibrary[]>([]);
  const [updates, setUpdates] = useState<LibraryUpdateCandidate[]>([]);
  const [fromCache, setFromCache] = useState(false);
  const [loading, setLoading] = useState(false);
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [sourcesModalOpen, setSourcesModalOpen] = useState(false);

  const reloadLocal = () => {
    setSources(loadSources());
    void getInstalledLibraries(true).then(setInstalled);
  };

  useEffect(() => {
    let active = true;
    void getInstalledLibraries(true).then((list) => {
      if (active) setInstalled(list);
    });
    const unsubStore = subscribeLibraryStore(() => {
      setSources(loadSources());
      void getInstalledLibraries(true).then((list) => {
        if (active) setInstalled(list);
      });
    });
    let lastTrigger = 0;
    const unsubBus = subscribePanelBus((bus) => {
      if (bus.sourcesTrigger > lastTrigger) {
        lastTrigger = bus.sourcesTrigger;
        setSourcesModalOpen(true);
      }
    });
    return () => {
      active = false;
      unsubStore();
      unsubBus();
    };
  }, []);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      setLoading(true);
      void searchAllSources(query, {
        sourceFilterIds: selectedSources.length > 0 ? selectedSources : undefined,
      })
        .then((res) => {
          if (!active) return;
          setHits(res.items);
          setFromCache(res.fromCacheAny);
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 180);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query, selectedSources, sources]);

  const installedNames = useMemo(
    () => new Set(installed.map((i) => i.name.toLowerCase())),
    [installed],
  );
  const updateMap = useMemo(() => {
    const m = new Map<string, LibraryUpdateCandidate>();
    for (const u of updates) m.set(u.installed.name.toLowerCase(), u);
    return m;
  }, [updates]);

  const visibleHits = useMemo(() => {
    if (tabFilter === 'installed') {
      const q = query.trim().toLowerCase();
      return installed
        .filter((i) => !q || i.name.toLowerCase().includes(q))
        .map<LibraryHit>((i) => ({
          id: i.name,
          name: i.name,
          description: i.cmakePackage ? `CMake: ${i.cmakePackage}` : i.rootDir,
          latestVersion: i.version,
          versions: [i.version],
          headerOnly: i.headerOnly,
          includes: i.includes,
          cmakePackage: i.cmakePackage,
          libs: i.libs,
          license: i.license,
          sourceId: i.sourceId,
          sourceName: i.sourceName,
          kind: i.kind,
          sources: [
            {
              sourceId: i.sourceId,
              sourceName: i.sourceName,
              kind: i.kind,
              latestVersion: i.version,
            },
          ],
        }));
    }
    if (tabFilter === 'updates') {
      return updates.map<LibraryHit>((u) => ({
        id: u.installed.name,
        name: u.installed.name,
        description: `${u.installed.version} → ${u.latestVersion}`,
        latestVersion: u.latestVersion,
        versions: [u.latestVersion, u.installed.version],
        sourceId: u.sourceId,
        sourceName: u.sourceName,
        kind: u.installed.kind,
        sources: [
          {
            sourceId: u.sourceId,
            sourceName: u.sourceName,
            kind: u.installed.kind,
            latestVersion: u.latestVersion,
          },
        ],
      }));
    }
    return hits;
  }, [tabFilter, hits, installed, updates, query]);

  const handleCheckUpdates = async () => {
    setCheckingUpdates(true);
    try {
      const found = await checkLibraryUpdates();
      setUpdates(found);
      if (found.length > 0) {
        setTabFilter('updates');
      }
      await runCheckForUpdatesFlow(() => void buildProject());
      setUpdates(await checkLibraryUpdates());
    } finally {
      setCheckingUpdates(false);
    }
  };

  const toggleSourceChip = (id: string) => {
    setSelectedSources((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', padding: '8px' }}>
      {/* Top Actions */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '6px' }}>
        <Button
          variant="type2"
          disabled={checkingUpdates}
          icon={<Icon name={checkingUpdates ? 'loading' : 'sync'} />}
          onClick={() => void handleCheckUpdates()}
          customStyle={{ minHeight: '38px' }}
        >
          {updates.length > 0
            ? t('Check for updates ({0})', String(updates.length))
            : t('Check for updates')}
        </Button>
        <Button
          variant="type2"
          narrow
          icon={<Icon name="globe" />}
          onClick={() => setSourcesModalOpen(true)}
          customStyle={{ minHeight: '38px' }}
        >
          {t('Sources')}
        </Button>
      </div>

      {/* Unified Search Input */}
      <InputBox
        value={query}
        onChange={setQuery}
        placeholder={t('Search C/C++ libraries (fmt, json, boost…)')}
        leftInsideIcon={<Icon name="search" />}
      />

      {/* Primary Filter Chips */}
      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
        <FilterChipButton label={t('All')} active={tabFilter === 'all'} onClick={() => setTabFilter('all')} />
        <FilterChipButton
          label={t('Installed ({0})', String(installed.length))}
          active={tabFilter === 'installed'}
          onClick={() => setTabFilter('installed')}
        />
        <FilterChipButton
          label={t('Updates ({0})', String(updates.length))}
          active={tabFilter === 'updates'}
          onClick={() => setTabFilter('updates')}
        />
      </div>

      {/* Source Filter Toggles */}
      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
        {sources
          .filter((s) => s.enabled && !s.hideFromResults)
          .map((src) => (
            <FilterChipButton
              key={src.id}
              label={src.name}
              active={selectedSources.includes(src.id)}
              onClick={() => toggleSourceChip(src.id)}
            />
          ))}
      </div>

      {fromCache && tabFilter === 'all' ? (
        <div style={{ fontSize: '11px', color: 'var(--ms-text-muted, var(--ms-fg-muted))' }}>
          {t('Showing cached / offline registry index. Connect online and click Sources → Refresh to update.')}
        </div>
      ) : null}

      {/* Merged Single List of Results */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        {loading ? (
          <div style={{ padding: '12px', fontSize: '12px', color: 'var(--ms-text-muted, var(--ms-fg-muted))' }}>
            {t('Searching enabled sources…')}
          </div>
        ) : visibleHits.length === 0 ? (
          <div style={{ padding: '12px', fontSize: '12px', color: 'var(--ms-text-muted, var(--ms-fg-muted))' }}>
            {t('No libraries matched.')}
          </div>
        ) : (
          visibleHits.map((hit) => {
            const isInst = installedNames.has(hit.name.toLowerCase());
            const upd = updateMap.get(hit.name.toLowerCase());
            return (
              <button
                key={`${hit.name}:${hit.sourceId}`}
                type="button"
                onClick={() => openLibraryDetailTab(hit)}
                style={{
                  width: '100%',
                  minHeight: '48px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '4px',
                  padding: '8px 10px',
                  borderRadius: '4px',
                  border: '1px solid var(--ms-border)',
                  background: 'var(--ms-surface-1, var(--ms-bg-elevated))',
                  color: 'var(--ms-text-primary, var(--ms-fg))',
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px', width: '100%' }}>
                  <span style={{ fontSize: '13px', fontWeight: 600 }}>{hit.name}</span>
                  <span style={{ fontSize: '11px', color: 'var(--ms-text-muted, var(--ms-fg-muted))' }}>
                    {hit.latestVersion}
                  </span>
                </div>
                {hit.description ? (
                  <div
                    style={{
                      fontSize: '11px',
                      color: 'var(--ms-text-secondary, var(--ms-fg-muted))',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                      width: '100%',
                    }}
                  >
                    {hit.description}
                  </div>
                ) : null}
                <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap', marginTop: '2px' }}>
                  {hit.sources.map((tag) => (
                    <StatusBadge key={tag.sourceId} label={tag.sourceName} tone="accent" />
                  ))}
                  {isInst ? <StatusBadge label={t('Installed')} tone="ok" /> : null}
                  {upd ? <StatusBadge label={`→ ${upd.latestVersion}`} tone="warn" /> : null}
                </div>
              </button>
            );
          })
        )}
      </div>

      <SourcesManager
        isOpen={sourcesModalOpen}
        onClose={() => setSourcesModalOpen(false)}
        onChanged={() => void reloadLocal()}
      />
    </div>
  );
};
