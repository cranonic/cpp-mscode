// src/ui/LibraryDetail.tsx
import React, { useEffect, useMemo, useState } from 'react';
import { getRuntimeApi, hasRuntimeApi } from '../util/api';
import { t } from '../util/l10n';
import { installLibrary, uninstallLibrary } from '../libraries/installer';
import {
  applyLibraryIntegrationToWorkspace,
  buildCompilerFlags,
  buildIncludeDirectives,
  buildIntegrationSnippet,
  insertIncludesAtCursor,
  type IntegrationTargetKind,
} from '../libraries/resolver';
import { getInstalledLibraries, subscribeLibraryStore } from '../libraries/store';
import { getLibraryDetailsAcrossSources } from '../libraries/sources/registry';
import type { InstalledLibrary, LibraryDetails, LibraryHit } from '../libraries/types';
import { StatusBadge } from './common/CppThemeChips';
import {
  copyToClipboard,
  getLibrarySelectionForTab,
  getUiComponents,
  type LibraryTabSelection,
} from './common/uiBridge';

export const LibraryDetail: React.FC<{
  tabId?: string;
  name?: string;
  preferredSourceId?: string;
  hit?: LibraryHit;
}> = (props) => {
  const { Button, Icon, Select } = getUiComponents();
  const selection: LibraryTabSelection | null = getLibrarySelectionForTab(props.tabId, {
    name: props.name,
    preferredSourceId: props.preferredSourceId,
    hit: props.hit,
  });

  const [details, setDetails] = useState<LibraryDetails | null>(
    selection?.hit
      ? {
          ...selection.hit,
          versions: selection.hit.versions?.length
            ? selection.hit.versions
            : [selection.hit.latestVersion],
        }
      : null,
  );
  const [selectedSourceId, setSelectedSourceId] = useState<string>(
    selection?.preferredSourceId || selection?.hit?.sourceId || 'vcpkg',
  );
  const [selectedVersion, setSelectedVersion] = useState<string>(
    selection?.hit?.latestVersion || 'latest',
  );
  const [installedList, setInstalledList] = useState<InstalledLibrary[]>([]);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');

  const libName = selection?.name || details?.name || '';

  useEffect(() => {
    let active = true;
    const loadInstalled = async () => {
      const libs = await getInstalledLibraries(true);
      if (active) setInstalledList(libs);
    };
    void loadInstalled();
    const unsub = subscribeLibraryStore(() => void loadInstalled());

    if (libName) {
      void getLibraryDetailsAcrossSources(libName, selectedSourceId).then((res) => {
        if (!active || !res) return;
        setDetails(res);
        setSelectedSourceId(res.sourceId);
        setSelectedVersion(res.versions[0] || res.latestVersion);
      });
    }

    return () => {
      active = false;
      unsub();
    };
  }, [libName, selectedSourceId]);

  const installedMatch = useMemo(
    () => installedList.find((l) => l.name.toLowerCase() === libName.toLowerCase()) || null,
    [installedList, libName],
  );

  const syntheticLib: InstalledLibrary | null = useMemo(() => {
    if (installedMatch) return installedMatch;
    if (!details) return null;
    return {
      name: details.name,
      version: selectedVersion,
      sourceId: details.sourceId,
      sourceName: details.sourceName,
      kind: details.kind,
      rootDir: `~/.mscode/cpp/libraries/${details.sourceId}/${details.name}/${selectedVersion}`,
      includeDirs: [`~/.mscode/cpp/libraries/${details.sourceId}/${details.name}/${selectedVersion}/include`],
      libDirs: details.headerOnly
        ? []
        : [`~/.mscode/cpp/libraries/${details.sourceId}/${details.name}/${selectedVersion}/lib`],
      libs: details.libs || (details.headerOnly ? [] : [details.name]),
      includes: details.includes?.length ? details.includes : [`${details.name}/${details.name}.h`],
      cmakePackage: details.cmakePackage || details.name,
      headerOnly: Boolean(details.headerOnly),
      license: details.license,
      installedAt: '',
    };
  }, [installedMatch, details, selectedVersion]);

  if (!details) {
    return (
      <div style={{ padding: '24px', color: 'var(--ms-text-muted, var(--ms-fg-muted))' }}>
        {t('Select a library from the C/C++ Libraries panel to inspect and install it.')}
      </div>
    );
  }

  const includeCode = syntheticLib ? buildIncludeDirectives(syntheticLib) : '';
  const flags = syntheticLib ? buildCompilerFlags(syntheticLib) : null;

  const notifyFeedback = (msg: string) => {
    setFeedback(msg);
    setTimeout(() => setFeedback(''), 3500);
  };

  const handleInstall = async () => {
    setBusy(true);
    try {
      const res = await installLibrary(details, selectedVersion, selectedSourceId);
      if (res) notifyFeedback(t('Installed {0} @ {1}', res.name, res.version));
    } finally {
      setBusy(false);
    }
  };

  const handleUninstall = async () => {
    if (!installedMatch) return;
    setBusy(true);
    try {
      await uninstallLibrary(installedMatch.name, installedMatch.sourceId);
      notifyFeedback(t('Removed {0}', installedMatch.name));
    } finally {
      setBusy(false);
    }
  };

  const handleOneTapApply = async (kind: IntegrationTargetKind) => {
    if (!syntheticLib) return;
    const res = await applyLibraryIntegrationToWorkspace(kind, syntheticLib);
    if (res.ok && hasRuntimeApi()) {
      getRuntimeApi().window?.showInformationMessage?.(res.message);
    }
    notifyFeedback(res.message);
  };

  return (
    <div
      style={{
        height: '100%',
        overflowY: 'auto',
        padding: '20px',
        color: 'var(--ms-text-primary, var(--ms-fg))',
        background: 'var(--ms-editor-bg, var(--ms-bg))',
      }}
    >
      <div style={{ maxWidth: '840px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '16px' }}>
        {/* Header Card */}
        <div
          style={{
            padding: '16px',
            borderRadius: '6px',
            border: '1px solid var(--ms-border)',
            background: 'var(--ms-surface-1, var(--ms-bg-elevated))',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', flexWrap: 'wrap' }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <h1 style={{ margin: 0, fontSize: '20px', fontWeight: 700 }}>{details.name}</h1>
                <StatusBadge label={`v${selectedVersion}`} tone="accent" />
                {details.headerOnly ? <StatusBadge label={t('Header-only')} tone="ok" /> : null}
                {installedMatch ? <StatusBadge label={t('Installed ({0})', installedMatch.version)} tone="ok" /> : null}
              </div>
              <p style={{ margin: '6px 0 0', fontSize: '13px', color: 'var(--ms-text-secondary, var(--ms-fg-muted))' }}>
                {details.description || t('No description provided.')}
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
            {details.license ? <StatusBadge label={t('License: {0}', details.license)} tone="neutral" /> : null}
            {details.sources.map((s) => (
              <StatusBadge key={s.sourceId} label={`${s.sourceName} (${s.latestVersion})`} tone="accent" />
            ))}
          </div>

          {/* Install controls */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '8px', alignItems: 'center' }}>
            {details.sources.length > 1 ? (
              <Select
                options={details.sources.map((s) => ({
                  value: s.sourceId,
                  label: `${t('Source')}: ${s.sourceName}`,
                }))}
                value={selectedSourceId}
                onChange={(val: string) => setSelectedSourceId(val)}
              />
            ) : null}
            <Select
              options={details.versions.map((v) => ({ value: v, label: `${t('Version')}: ${v}` }))}
              value={selectedVersion}
              onChange={(val: string) => setSelectedVersion(val)}
            />
            <div style={{ display: 'flex', gap: '8px' }}>
              <Button
                variant="type1"
                disabled={busy}
                icon={<Icon name={busy ? 'loading' : 'cloud-download'} />}
                onClick={() => void handleInstall()}
                customStyle={{ minHeight: '40px', flex: 1 }}
              >
                {installedMatch ? t('Reinstall / Switch') : t('Install')}
              </Button>
              {installedMatch ? (
                <Button
                  variant="type2"
                  disabled={busy}
                  icon={<Icon name="trash" />}
                  onClick={() => void handleUninstall()}
                  customStyle={{ minHeight: '40px' }}
                >
                  {t('Remove')}
                </Button>
              ) : null}
            </div>
          </div>

          {feedback ? (
            <div style={{ fontSize: '12px', color: 'var(--ms-success)' }}>{feedback}</div>
          ) : null}
        </div>

        {/* Use in your project */}
        {syntheticLib ? (
          <div
            style={{
              padding: '16px',
              borderRadius: '6px',
              border: '1px solid var(--ms-border)',
              background: 'var(--ms-surface-1, var(--ms-bg-elevated))',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
            }}
          >
            <h2 style={{ margin: 0, fontSize: '15px', fontWeight: 600 }}>{t('Use in your project')}</h2>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                <span style={{ fontSize: '12px', fontWeight: 600 }}>{t('Header Include')}</span>
                <div style={{ display: 'flex', gap: '6px' }}>
                  <Button
                    variant="type2"
                    narrow
                    onClick={() => {
                      void copyToClipboard(includeCode);
                      notifyFeedback(t('Copied #include snippet'));
                    }}
                  >
                    {t('Copy')}
                  </Button>
                  <Button
                    variant="type2"
                    narrow
                    onClick={() => {
                      void insertIncludesAtCursor(includeCode).then((ok) =>
                        notifyFeedback(ok ? t('Inserted at cursor') : t('Open a C/C++ file first')),
                      );
                    }}
                  >
                    {t('Insert at Cursor')}
                  </Button>
                </div>
              </div>
              <pre
                style={{
                  margin: 0,
                  padding: '10px',
                  borderRadius: '4px',
                  border: '1px solid var(--ms-border)',
                  background: 'var(--ms-editor-bg, var(--ms-bg))',
                  fontSize: '12px',
                  overflowX: 'auto',
                }}
              >
                {includeCode}
              </pre>
            </div>

            {flags ? (
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                  <span style={{ fontSize: '12px', fontWeight: 600 }}>{t('Compiler & Linker Flags')}</span>
                  <Button
                    variant="type2"
                    narrow
                    onClick={() => {
                      void copyToClipboard(flags.combined);
                      notifyFeedback(t('Copied flags'));
                    }}
                  >
                    {t('Copy Flags')}
                  </Button>
                </div>
                <pre
                  style={{
                    margin: 0,
                    padding: '10px',
                    borderRadius: '4px',
                    border: '1px solid var(--ms-border)',
                    background: 'var(--ms-editor-bg, var(--ms-bg))',
                    fontSize: '12px',
                    overflowX: 'auto',
                  }}
                >
                  {flags.combined}
                </pre>
              </div>
            ) : null}

            <div>
              <div style={{ fontSize: '12px', fontWeight: 600, marginBottom: '6px' }}>
                {t('One-Tap Project Integration')}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '8px' }}>
                {(['compile_flags.txt', 'CMakeLists.txt', 'Makefile', '.mscode/cpp.json'] as IntegrationTargetKind[]).map(
                  (kind) => (
                    <Button
                      key={kind}
                      variant="type2"
                      onClick={() => void handleOneTapApply(kind)}
                      customStyle={{ minHeight: '40px' }}
                      title={buildIntegrationSnippet(kind, syntheticLib)}
                    >
                      {t('Add to {0}', kind)}
                    </Button>
                  ),
                )}
              </div>
            </div>
          </div>
        ) : null}

        {/* Metadata / Dependencies */}
        {details.dependencies?.length || details.homepage ? (
          <div
            style={{
              padding: '16px',
              borderRadius: '6px',
              border: '1px solid var(--ms-border)',
              background: 'var(--ms-surface-1, var(--ms-bg-elevated))',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
            }}
          >
            {details.homepage ? (
              <div style={{ fontSize: '12px' }}>
                <strong>{t('Homepage')}:</strong> {details.homepage}
              </div>
            ) : null}
            {details.dependencies?.length ? (
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
                <strong style={{ fontSize: '12px' }}>{t('Dependencies')}:</strong>
                {details.dependencies.map((d) => (
                  <StatusBadge key={d} label={d} tone="neutral" />
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
};
