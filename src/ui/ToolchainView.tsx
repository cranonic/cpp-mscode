// src/ui/ToolchainView.tsx
import React, { useEffect, useState } from 'react';
import { t } from '../util/l10n';
import {
  detectToolchain,
  getCachedToolchain,
  type ToolchainSnapshot,
  type ToolchainToolId,
} from '../toolchain/detect';
import { promptMissingTool } from '../toolchain/installHints';
import { StatusBadge } from './common/CppThemeChips';
import { getUiComponents } from './common/uiBridge';

const TOOL_ORDER: ToolchainToolId[] = [
  'clangd',
  'g++',
  'gcc',
  'clang++',
  'clang',
  'cmake',
  'make',
  'ninja',
  'conan',
  'vcpkg',
  'bear',
  'pkg-config',
];

export const ToolchainView: React.FC = () => {
  const { Button, Icon } = getUiComponents();
  const [snap, setSnap] = useState<ToolchainSnapshot | null>(() => getCachedToolchain());
  const [loading, setLoading] = useState(false);

  const runProbe = async () => {
    setLoading(true);
    try {
      const next = await detectToolchain();
      setSnap(next);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (snap) return;
    let active = true;
    void detectToolchain().then((next) => {
      if (active) setSnap(next);
    });
    return () => {
      active = false;
    };
  }, [snap]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', padding: '8px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
        <span style={{ fontSize: '11px', color: 'var(--ms-text-muted, var(--ms-fg-muted))' }}>
          {snap
            ? t('Backend: {0}', snap.backend)
            : t('Probing system tools…')}
        </span>
        <Button
          variant="type2"
          narrow
          disabled={loading}
          icon={<Icon name={loading ? 'loading' : 'refresh'} />}
          onClick={() => void runProbe()}
          customStyle={{ minHeight: '36px' }}
        >
          {t('Refresh')}
        </Button>
      </div>

      {snap?.probedInMock ? (
        <div
          style={{
            padding: '8px 10px',
            borderRadius: '4px',
            border: '1px solid var(--ms-warning)',
            background: 'var(--ms-surface-2, var(--ms-bg-elevated))',
            fontSize: '11px',
            color: 'var(--ms-text-primary, var(--ms-fg))',
          }}
        >
          {t('Browser preview sandbox detected: connect a local / Termis native backend to probe system compilers.')}
        </div>
      ) : null}

      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        {TOOL_ORDER.map((toolId) => {
          const info = snap?.tools[toolId];
          const available = Boolean(info?.available);
          return (
            <div
              key={toolId}
              style={{
                minHeight: '42px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                padding: '6px 10px',
                borderRadius: '4px',
                border: '1px solid var(--ms-border)',
                background: 'var(--ms-surface-1, var(--ms-bg-elevated))',
              }}
            >
              <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: '2px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--ms-text-primary, var(--ms-fg))' }}>
                    {toolId}
                  </span>
                  <StatusBadge
                    label={available ? t('Detected') : t('Missing')}
                    tone={available ? 'ok' : 'neutral'}
                  />
                </div>
                {available && info?.version ? (
                  <span
                    style={{
                      fontSize: '11px',
                      color: 'var(--ms-text-muted, var(--ms-fg-muted))',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {info.version}
                  </span>
                ) : null}
              </div>

              {!available ? (
                <Button
                  variant="type2"
                  narrow
                  onClick={() => void promptMissingTool(toolId)}
                  customStyle={{ minHeight: '34px', flexShrink: 0 }}
                >
                  {t('Install')}
                </Button>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
};
