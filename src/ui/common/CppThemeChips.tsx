// src/ui/common/CppThemeChips.tsx
import React from 'react';
import { getUiComponents } from './uiBridge';

export type BadgeTone = 'neutral' | 'accent' | 'ok' | 'warn' | 'error';

export const StatusBadge: React.FC<{ label: string; tone?: BadgeTone }> = ({
  label,
  tone = 'neutral',
}) => {
  const palette: Record<BadgeTone, { bg: string; fg: string; border: string }> = {
    neutral: {
      bg: 'var(--ms-surface-2, var(--ms-bg-elevated))',
      fg: 'var(--ms-text-secondary, var(--ms-fg-muted))',
      border: 'var(--ms-border)',
    },
    accent: {
      bg: 'var(--ms-accent-subtle, var(--ms-bg-active))',
      fg: 'var(--ms-accent, var(--ms-link))',
      border: 'var(--ms-accent, var(--ms-border-focus))',
    },
    ok: {
      bg: 'var(--ms-surface-2, var(--ms-bg-elevated))',
      fg: 'var(--ms-success)',
      border: 'var(--ms-success)',
    },
    warn: {
      bg: 'var(--ms-surface-2, var(--ms-bg-elevated))',
      fg: 'var(--ms-warning)',
      border: 'var(--ms-warning)',
    },
    error: {
      bg: 'var(--ms-surface-2, var(--ms-bg-elevated))',
      fg: 'var(--ms-error)',
      border: 'var(--ms-error)',
    },
  };
  const colors = palette[tone];
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        padding: '2px 7px',
        fontSize: '11px',
        lineHeight: 1.3,
        fontWeight: 600,
        borderRadius: '3px',
        border: `1px solid ${colors.border}`,
        background: colors.bg,
        color: colors.fg,
        whiteSpace: 'nowrap',
      }}
    >
      {label}
    </span>
  );
};

export const FilterChipButton: React.FC<{
  label: string;
  active: boolean;
  onClick: () => void;
}> = ({ label, active, onClick }) => {
  const { Button } = getUiComponents();
  return (
    <Button
      variant={active ? 'type1' : 'type2'}
      narrow
      onClick={onClick}
      customStyle={{
        minHeight: '32px',
        padding: '4px 10px',
        fontSize: '12px',
      }}
    >
      {label}
    </Button>
  );
};

export const ToggleRow: React.FC<{
  label: string;
  description?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}> = ({ label, description, checked, onChange }) => {
  const { Icon } = getUiComponents();
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      style={{
        width: '100%',
        minHeight: '40px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '10px',
        padding: '6px 10px',
        borderRadius: '4px',
        border: '1px solid var(--ms-border)',
        background: checked ? 'var(--ms-bg-active)' : 'var(--ms-surface-1, var(--ms-bg-elevated))',
        color: 'var(--ms-text-primary, var(--ms-fg))',
        cursor: 'pointer',
        textAlign: 'left',
      }}
    >
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: '12px', fontWeight: 500 }}>{label}</div>
        {description ? (
          <div style={{ fontSize: '11px', color: 'var(--ms-text-muted, var(--ms-fg-muted))' }}>
            {description}
          </div>
        ) : null}
      </div>
      <Icon
        name={checked ? 'check' : 'circle-outline'}
        style={{
          color: checked ? 'var(--ms-accent, var(--ms-link))' : 'var(--ms-text-muted, var(--ms-fg-muted))',
          flexShrink: 0,
        }}
      />
    </button>
  );
};
