// src/ui/CppSidebarView.tsx
import React, { useEffect, useState } from 'react';
import { t } from '../util/l10n';
import { BuilderView } from './BuilderView';
import { LibrariesView } from './LibrariesView';
import { ToolchainView } from './ToolchainView';
import {
  getUiComponents,
  subscribePanelBus,
  type SidebarSectionFocus,
} from './common/uiBridge';

export const CppSidebarRoot: React.FC = () => {
  const { Collapsible } = getUiComponents();
  const [expanded, setExpanded] = useState<Record<SidebarSectionFocus, boolean>>({
    builder: true,
    libraries: true,
    toolchain: false,
  });

  useEffect(() => {
    return subscribePanelBus((next) => {
      setExpanded((prev) => ({ ...prev, [next.focus]: true }));
    });
  }, []);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflowY: 'auto' }}>
      <Collapsible
        title={t('Builder & Run')}
        expanded={expanded.builder}
        onToggle={(val: boolean) => setExpanded((p) => ({ ...p, builder: val }))}
      >
        <BuilderView />
      </Collapsible>

      <Collapsible
        title={t('Libraries')}
        expanded={expanded.libraries}
        onToggle={(val: boolean) => setExpanded((p) => ({ ...p, libraries: val }))}
      >
        <LibrariesView />
      </Collapsible>

      <Collapsible
        title={t('Toolchain')}
        expanded={expanded.toolchain}
        onToggle={(val: boolean) => setExpanded((p) => ({ ...p, toolchain: val }))}
      >
        <ToolchainView />
      </Collapsible>
    </div>
  );
};
