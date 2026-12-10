// src/lsp/statusItem.ts
// Manages C/C++ clangd and Builder status bar items using mscode.window.statusBar.

import { getRuntimeApi, type ExtensionContextLike } from '../util/api';
import { t } from '../util/l10n';
import { type CppLspState, getCppLspState, onDidChangeCppLspState } from './serverLifecycle';

export interface BuilderStatusSummary {
  buildType: string;
  kitLabel: string;
  targetName: string;
  building?: boolean;
  hasProject?: boolean;
}

let lspBarItem: { update: (patch: Record<string, unknown>) => void; dispose: () => void } | null = null;
let configBarItem: { update: (patch: Record<string, unknown>) => void; dispose: () => void } | null = null;
let buildBarItem: { update: (patch: Record<string, unknown>) => void; dispose: () => void } | null = null;
let runBarItem: { update: (patch: Record<string, unknown>) => void; dispose: () => void } | null = null;

const CPP_WHEN =
  "activeTabType == 'code' && editorLangId == 'c' || " +
  "activeTabType == 'code' && editorLangId == 'cpp'";

function renderLspStatus(detail: CppLspState): void {
  if (!lspBarItem) return;
  const badge = detail.languageId === 'c' ? 'C' : 'C++';
  if (detail.state === 'starting') {
    lspBarItem.update({
      label: `{${badge}} ${t('Starting…')}`,
      icon: 'sync',
      spin: true,
      color: undefined,
      tooltip: t('Starting {0} Language Server…', badge),
    });
  } else if (detail.state === 'stopped') {
    lspBarItem.update({
      label: `{${badge}} ${t('Off')}`,
      icon: 'debug-stop',
      spin: false,
      color: undefined,
      tooltip: t('{0} Language Server Stopped (Click for options)', badge),
    });
  } else if (detail.state === 'error') {
    lspBarItem.update({
      label: `{${badge}} ${t('Error')}`,
      icon: 'error',
      spin: false,
      color: 'var(--ms-error, #f14c4c)',
      tooltip: detail.detail || t('{0} Language Server Error', badge),
    });
  } else {
    lspBarItem.update({
      label: `{${badge}}`,
      icon: 'code',
      spin: false,
      color: undefined,
      tooltip: detail.detail || t('{0} Language Server Ready', badge),
    });
  }
}

export function updateBuilderStatusBar(summary: BuilderStatusSummary): void {
  const show = Boolean(summary.hasProject);
  if (configBarItem) {
    configBarItem.update({
      hidden: !show,
      label: `${summary.buildType} · ${summary.kitLabel} · [${summary.targetName}]`,
      icon: 'settings-gear',
      tooltip: t('Select Build Target / Kit / Build Type'),
    });
  }
  if (buildBarItem) {
    buildBarItem.update({
      hidden: !show,
      label: summary.building ? t('Building…') : t('Build'),
      icon: summary.building ? 'sync' : 'play',
      spin: Boolean(summary.building),
      tooltip: t('Build Project (Ctrl+Shift+B)'),
    });
  }
  if (runBarItem) {
    runBarItem.update({
      hidden: !show,
      label: t('Run'),
      icon: 'play',
      tooltip: t('Run Target or Active File (Ctrl+F5)'),
    });
  }
}

export function initStatusBarItems(context: ExtensionContextLike): void {
  const api = getRuntimeApi();
  if (!api.window?.statusBar?.registerItem) return;

  lspBarItem = api.window.statusBar.registerItem({
    id: 'cpp-lsp-status',
    alignment: 'right',
    priority: 90,
    icon: 'code',
    label: '{C++}',
    when: CPP_WHEN,
    tooltip: 'C/C++ Language Server (clangd)',
    command: 'cpp.lspActions',
  });

  configBarItem = api.window.statusBar.registerItem({
    id: 'cpp-builder-config',
    alignment: 'left',
    priority: 42,
    icon: 'settings-gear',
    label: 'Debug · auto · [all]',
    when: CPP_WHEN,
    hidden: true,
    command: 'cpp.selectTarget',
  });

  buildBarItem = api.window.statusBar.registerItem({
    id: 'cpp-builder-build',
    alignment: 'left',
    priority: 41,
    icon: 'play',
    label: t('Build'),
    when: CPP_WHEN,
    hidden: true,
    command: 'cpp.build',
  });

  runBarItem = api.window.statusBar.registerItem({
    id: 'cpp-builder-run',
    alignment: 'left',
    priority: 40,
    icon: 'play',
    label: t('Run'),
    when: CPP_WHEN,
    hidden: true,
    command: 'cpp.run',
  });

  for (const item of [lspBarItem, configBarItem, buildBarItem, runBarItem]) {
    if (item) context.subscriptions.push(item);
  }

  renderLspStatus(getCppLspState());
  context.subscriptions.push(onDidChangeCppLspState(renderLspStatus));
}
