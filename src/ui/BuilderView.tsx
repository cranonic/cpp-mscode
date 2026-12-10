// src/ui/BuilderView.tsx
import React, { useEffect, useState } from 'react';
import { getRuntimeApi, hasRuntimeApi } from '../util/api';
import { t } from '../util/l10n';
import { restartClangdServer } from '../lsp/serverLifecycle';
import {
  applyPreset,
  buildProject,
  cancelActiveBuild,
  cleanProject,
  configureProject,
  generateCompileCommands,
  getBuilderSnapshot,
  installProject,
  selectQuickSources,
  rebuildProject,
  refreshProjectState,
  runActiveFileOrTarget,
  saveCurrentAsPreset,
  setBuilderOption,
  subscribeBuilder,
  type BuilderSnapshot,
} from '../builder/buildRunner';
import type { BuildTypeChoice, BuilderToolChoice } from '../builder/projectModel';
import { StatusBadge, ToggleRow } from './common/CppThemeChips';
import { getUiComponents } from './common/uiBridge';

export const BuilderView: React.FC = () => {
  const { Button, Icon, InputBox, Select } = getUiComponents();
  const [snap, setSnap] = useState<BuilderSnapshot>(() => getBuilderSnapshot());
  const [presetDraft, setPresetDraft] = useState('');
  const [showPresetForm, setShowPresetForm] = useState(false);

  useEffect(() => {
    const unsub = subscribeBuilder(setSnap);
    if (!snap.project) {
      void refreshProjectState();
    }
    return unsub;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const proj = snap.project;
  const targetOptions = (snap.targets.length ? snap.targets : [{ name: 'all', kind: 'utility', source: 'quick' as const }]).map(
    (item) => ({
      value: item.name,
      label: item.name,
      description: item.kind,
    }),
  );

  const openConfigFile = () => {
    if (!hasRuntimeApi() || !proj?.manifestFile) return;
    getRuntimeApi().window?.openFile?.(proj.manifestFile);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', padding: '8px' }}>
      {/* Run section */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '6px',
          padding: '8px',
          borderRadius: '4px',
          border: '1px solid var(--ms-border)',
          background: 'var(--ms-surface-1, var(--ms-bg-elevated))',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--ms-text-muted, var(--ms-fg-muted))' }}>
            {t('Run')}
          </span>
          <span style={{ fontSize: '11px', color: 'var(--ms-text-muted, var(--ms-fg-muted))' }}>
            {t('Single file via Code Runner')}
          </span>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
          <Button
            variant="type1"
            icon={<Icon name="play" />}
            onClick={() => void runActiveFileOrTarget(true)}
            customStyle={{ minHeight: '40px' }}
          >
            {t('Run File')}
          </Button>
          <Button
            variant="type2"
            icon={<Icon name="debug-start" />}
            disabled={!proj}
            onClick={() => void runActiveFileOrTarget(false)}
            customStyle={{ minHeight: '40px' }}
          >
            {t('Run Target')}
          </Button>
        </div>
      </div>

      {/* Build header */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
          padding: '8px',
          borderRadius: '4px',
          border: '1px solid var(--ms-border)',
          background: 'var(--ms-surface-1, var(--ms-bg-elevated))',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--ms-text-muted, var(--ms-fg-muted))' }}>
              {t('Build')}
            </span>
            <StatusBadge
              label={proj ? proj.kind.toUpperCase() : t('No Workspace')}
              tone={proj ? 'accent' : 'neutral'}
            />
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
            {proj?.manifestFile ? (
              <Button variant="type2" narrow onClick={openConfigFile} customStyle={{ minHeight: '32px' }}>
                {t('Open Manifest')}
              </Button>
            ) : null}
            <Button
              variant="type2"
              narrow
              icon={<Icon name="refresh" />}
              onClick={() => void refreshProjectState()}
              customStyle={{ minHeight: '32px' }}
              title={t('Refresh Project')}
            />
          </div>
        </div>

        {proj?.kind === 'quick' ? (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
            <span style={{ fontSize: '11px', color: 'var(--ms-text-muted, var(--ms-fg-muted))' }}>
              {proj.config.sources?.length
                ? t('{0} source files configured', String(proj.config.sources.length))
                : t('Using active C/C++ editor file')}
            </span>
            <Button
              variant="type2"
              narrow
              onClick={() => void selectQuickSources()}
              customStyle={{ minHeight: '36px', flexShrink: 0 }}
            >
              {t('Select sources…')}
            </Button>
          </div>
        ) : null}

        {/* Selectors */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <Select
            options={targetOptions}
            value={snap.selectedTarget}
            onChange={(val: string) => setBuilderOption('selectedTarget', val)}
            disabled={!proj}
          />
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
            <Select
              options={[
                { value: 'auto', label: 'Kit: Auto' },
                { value: 'gcc', label: 'GCC' },
                { value: 'clang', label: 'Clang' },
              ]}
              value={snap.kit}
              onChange={(val: string) => setBuilderOption('kit', val)}
              disabled={!proj}
            />
            <Select
              options={[
                { value: 'Debug', label: 'Debug' },
                { value: 'Release', label: 'Release' },
                { value: 'RelWithDebInfo', label: 'RelWithDebInfo' },
                { value: 'MinSizeRel', label: 'MinSizeRel' },
              ]}
              value={snap.buildType}
              onChange={(val: string) => setBuilderOption('buildType', val as BuildTypeChoice)}
              disabled={!proj}
            />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
            <Select
              options={[
                { value: 'auto', label: 'Tool: Auto' },
                { value: 'cmake', label: 'CMake' },
                { value: 'make', label: 'Make' },
                { value: 'ninja', label: 'Ninja' },
                { value: 'custom', label: 'Quick / Custom' },
              ]}
              value={snap.tool}
              onChange={(val: string) => setBuilderOption('tool', val as BuilderToolChoice)}
              disabled={!proj}
            />
            <Select
              options={[
                { value: 'c++17', label: 'C++17' },
                { value: 'c++20', label: 'C++20' },
                { value: 'c++23', label: 'C++23' },
              ]}
              value={snap.cxxStandard}
              onChange={(val: string) => setBuilderOption('cxxStandard', val)}
              disabled={!proj}
            />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
            <Select
              options={[
                { value: 'auto', label: 'Jobs: Auto' },
                { value: '1', label: 'Jobs: 1' },
                { value: '2', label: 'Jobs: 2' },
                { value: '4', label: 'Jobs: 4' },
                { value: '8', label: 'Jobs: 8' },
              ]}
              value={snap.jobs}
              onChange={(val: string) => setBuilderOption('jobs', val)}
              disabled={!proj}
            />
            <Select
              options={[
                { value: 'default', label: 'Warnings: Default' },
                { value: 'wall', label: 'Warnings: -Wall -Wextra' },
                { value: 'strict', label: 'Warnings: -Werror' },
              ]}
              value={snap.warnings}
              onChange={(val: string) => setBuilderOption('warnings', val as 'default' | 'wall' | 'strict')}
              disabled={!proj}
            />
          </div>
        </div>

        {/* Sanitizers & Presets */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
          <ToggleRow
            label="ASan"
            checked={snap.sanitizers.address}
            onChange={(next) => setBuilderOption('sanitizers', { ...snap.sanitizers, address: next })}
          />
          <ToggleRow
            label="UBSan"
            checked={snap.sanitizers.undefined}
            onChange={(next) => setBuilderOption('sanitizers', { ...snap.sanitizers, undefined: next })}
          />
        </div>

        <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
          <div style={{ flex: 1 }}>
            <Select
              options={[
                { value: '', label: t('Preset: Custom / None') },
                ...snap.presets.map((p) => ({ value: p.name, label: `${p.displayName || p.name}` })),
              ]}
              value={snap.activePreset}
              onChange={(val: string) => void applyPreset(val)}
              disabled={!proj}
            />
          </div>
          <Button
            variant="type2"
            narrow
            onClick={() => setShowPresetForm((s) => !s)}
            customStyle={{ minHeight: '36px' }}
          >
            {t('Save Preset')}
          </Button>
        </div>

        {showPresetForm ? (
          <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
            <div style={{ flex: 1 }}>
              <InputBox
                value={presetDraft}
                onChange={setPresetDraft}
                placeholder={t('Preset name (e.g. linux-asan)')}
              />
            </div>
            <Button
              variant="type1"
              narrow
              onClick={() => {
                if (presetDraft.trim()) {
                  void saveCurrentAsPreset(presetDraft.trim());
                  setPresetDraft('');
                  setShowPresetForm(false);
                }
              }}
              customStyle={{ minHeight: '36px' }}
            >
              {t('Save')}
            </Button>
          </div>
        ) : null}

        {/* Action Buttons */}
        <div style={{ display: 'grid', gridTemplateColumns: snap.building ? '1fr 1fr' : '1fr', gap: '6px' }}>
          <Button
            variant="type1"
            icon={<Icon name={snap.building ? 'loading' : 'tools'} />}
            disabled={!proj || snap.building}
            onClick={() => void buildProject()}
            customStyle={{ minHeight: '40px' }}
          >
            {snap.building ? t('Building…') : t('Build Target')}
          </Button>
          {snap.building ? (
            <Button
              variant="type2"
              icon={<Icon name="debug-stop" />}
              onClick={cancelActiveBuild}
              customStyle={{ minHeight: '40px' }}
            >
              {t('Cancel')}
            </Button>
          ) : null}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
          <Button variant="type2" disabled={!proj || snap.building} onClick={() => void configureProject()} customStyle={{ minHeight: '38px' }}>
            {t('Configure')}
          </Button>
          <Button variant="type2" disabled={!proj || snap.building} onClick={() => void rebuildProject()} customStyle={{ minHeight: '38px' }}>
            {t('Rebuild')}
          </Button>
          <Button variant="type2" disabled={!proj || snap.building} onClick={() => void cleanProject()} customStyle={{ minHeight: '38px' }}>
            {t('Clean')}
          </Button>
          <Button variant="type2" disabled={!proj || snap.building} onClick={() => void installProject()} customStyle={{ minHeight: '38px' }}>
            {t('Install')}
          </Button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
          <Button variant="type2" disabled={!proj || snap.building} onClick={() => void generateCompileCommands()} customStyle={{ minHeight: '38px' }}>
            {t('compile_commands')}
          </Button>
          <Button variant="type2" onClick={() => void restartClangdServer()} customStyle={{ minHeight: '38px' }}>
            {t('Reload clangd')}
          </Button>
        </div>

        {snap.lastExitCode !== null ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
            <StatusBadge
              label={snap.lastExitCode === 0 ? t('Build Succeeded') : t('Exit {0}', String(snap.lastExitCode))}
              tone={snap.lastExitCode === 0 ? 'ok' : 'error'}
            />
            {snap.lastErrorCount > 0 ? (
              <StatusBadge label={t('{0} errors', String(snap.lastErrorCount))} tone="error" />
            ) : null}
            {snap.lastWarningCount > 0 ? (
              <StatusBadge label={t('{0} warnings', String(snap.lastWarningCount))} tone="warn" />
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Discovered Targets List */}
      {snap.targets.length > 0 ? (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
            padding: '8px',
            borderRadius: '4px',
            border: '1px solid var(--ms-border)',
            background: 'var(--ms-surface-1, var(--ms-bg-elevated))',
          }}
        >
          <span style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--ms-text-muted, var(--ms-fg-muted))' }}>
            {t('Targets ({0})', String(snap.targets.length))}
          </span>
          {snap.targets.slice(0, 12).map((tgt) => (
            <div
              key={tgt.name}
              style={{
                minHeight: '40px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                padding: '4px 8px',
                borderRadius: '4px',
                border: '1px solid var(--ms-border)',
                background:
                  tgt.name === snap.selectedTarget
                    ? 'var(--ms-bg-active)'
                    : 'var(--ms-surface-2, var(--ms-bg-elevated))',
              }}
            >
              <div style={{ minWidth: 0, display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span style={{ fontSize: '12px', fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {tgt.name}
                </span>
                <StatusBadge label={tgt.kind} tone="neutral" />
              </div>
              <div style={{ display: 'flex', gap: '4px', flexShrink: 0 }}>
                <Button
                  variant="type2"
                  narrow
                  disabled={snap.building}
                  onClick={() => {
                    setBuilderOption('selectedTarget', tgt.name);
                    void buildProject(tgt.name);
                  }}
                  customStyle={{ minHeight: '32px' }}
                >
                  {t('Build')}
                </Button>
                {tgt.kind === 'executable' ? (
                  <Button
                    variant="type2"
                    narrow
                    disabled={snap.building}
                    onClick={() => {
                      setBuilderOption('selectedTarget', tgt.name);
                      void runActiveFileOrTarget(false);
                    }}
                    customStyle={{ minHeight: '32px' }}
                  >
                    {t('Run')}
                  </Button>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
};
