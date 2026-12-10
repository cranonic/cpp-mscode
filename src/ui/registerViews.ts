// src/ui/registerViews.ts
import { getRuntimeApi, type Disposable } from '../util/api';
import { t } from '../util/l10n';
import { refreshProjectState } from '../builder/buildRunner';
import { CppSidebarRoot } from './CppSidebarView';
import { LibraryDetail } from './LibraryDetail';
import { focusCppSidebarSection } from './common/uiBridge';

export function registerCppViews(): Disposable[] {
  const api = getRuntimeApi();
  const disposables: Disposable[] = [];

  if (api.window?.registerCustomTab) {
    const tabDisposable = api.window.registerCustomTab('cpp-library-detail', LibraryDetail);
    if (tabDisposable?.dispose) disposables.push(tabDisposable);
  }

  if (api.window?.sidebar?.registerPanel) {
    const panelDisposable = api.window.sidebar.registerPanel({
      activityBarId: 'cpp-panel',
      header: {
        title: 'C/C++',
        actions: [
          {
            id: 'cpp.refreshProjectHeader',
            icon: 'refresh',
            label: t('Refresh C/C++ Project'),
            title: t('Refresh C/C++ Project'),
            onClick: () => void refreshProjectState(),
          },
          {
            id: 'cpp.openSourcesHeader',
            icon: 'globe',
            label: t('Manage Library Sources'),
            title: t('Manage Library Sources'),
            onClick: () => focusCppSidebarSection('libraries', true),
          },
        ],
      },
      sections: [
        {
          id: 'cpp.mainSection',
          title: 'C/C++',
          content: CppSidebarRoot,
          defaultExpanded: true,
        },
      ],
    });
    if (panelDisposable?.dispose) disposables.push(panelDisposable);
  }

  return disposables;
}
