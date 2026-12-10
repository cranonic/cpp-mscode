// src/ui/common/uiBridge.ts
import type React from 'react';
import { getRuntimeApi, hasRuntimeApi } from '../../util/api';
import type { LibraryHit } from '../../libraries/types';

export interface MSCodeUiComponents {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  Collapsible: React.ComponentType<any>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  Button: React.ComponentType<any>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  SplitButton: React.ComponentType<any>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  Icon: React.ComponentType<any>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  InputBox: React.ComponentType<any>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  Modal: React.ComponentType<any>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  Select: React.ComponentType<any>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  RichText: React.ComponentType<any>;
}

export function getUiComponents(): MSCodeUiComponents {
  return getRuntimeApi().ui.components as MSCodeUiComponents;
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* ignore */
  }
  if (hasRuntimeApi() && getRuntimeApi().env?.clipboard?.writeText) {
    await getRuntimeApi().env.clipboard.writeText(text);
    return true;
  }
  return false;
}

export interface LibraryTabSelection {
  name: string;
  preferredSourceId?: string;
  hit?: LibraryHit;
}

const activeTabSelections = new Map<string, LibraryTabSelection>();

export function getLibrarySelectionForTab(tabId?: string, propsData?: Partial<LibraryTabSelection>): LibraryTabSelection | null {
  if (propsData?.name) {
    return {
      name: propsData.name,
      preferredSourceId: propsData.preferredSourceId,
      hit: propsData.hit,
    };
  }
  if (tabId && activeTabSelections.has(tabId)) {
    return activeTabSelections.get(tabId) || null;
  }
  const first = activeTabSelections.values().next();
  return first.done ? null : first.value;
}

export function openLibraryDetailTab(hit: LibraryHit): void {
  if (!hasRuntimeApi()) return;
  const api = getRuntimeApi();
  const tabId = `cpp-lib-${hit.name.toLowerCase().replace(/[^a-z0-9-_]/g, '_')}`;
  const selection: LibraryTabSelection = {
    name: hit.name,
    preferredSourceId: hit.sourceId,
    hit,
  };
  activeTabSelections.set(tabId, selection);
  api.window?.openTab?.({
    id: tabId,
    type: 'cpp-library-detail',
    title: `${hit.name}`,
    icon: 'package',
    props: selection,
  });
}

export type SidebarSectionFocus = 'builder' | 'libraries' | 'toolchain';

export interface PanelBusState {
  focus: SidebarSectionFocus;
  sourcesTrigger: number;
}

let busState: PanelBusState = { focus: 'builder', sourcesTrigger: 0 };
const busListeners = new Set<(s: PanelBusState) => void>();

export function subscribePanelBus(cb: (s: PanelBusState) => void): () => void {
  busListeners.add(cb);
  return () => busListeners.delete(cb);
}

export function focusCppSidebarSection(section: SidebarSectionFocus, openSources = false): void {
  busState = {
    focus: section,
    sourcesTrigger: openSources ? busState.sourcesTrigger + 1 : busState.sourcesTrigger,
  };
  busListeners.forEach((cb) => cb(busState));
  try {
    getRuntimeApi().window?.sidebar?.show?.('cpp-panel');
  } catch {
    /* ignore */
  }
}
