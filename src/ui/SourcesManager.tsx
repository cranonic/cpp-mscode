// src/ui/SourcesManager.tsx
import React, { useEffect, useState } from 'react';
import { t } from '../util/l10n';
import { getRuntimeApi, hasRuntimeApi } from '../util/api';
import {
  clearDownloadCache,
  deleteSourceToken,
  loadSources,
  saveSources,
  setSourceToken,
  subscribeLibraryStore,
} from '../libraries/store';
import { refreshSourceIndex, testSourceConnection } from '../libraries/sources/registry';
import type { LibrarySource, LibrarySourceKind } from '../libraries/types';
import { StatusBadge, ToggleRow } from './common/CppThemeChips';
import { getUiComponents } from './common/uiBridge';

export const SourcesManager: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  onChanged?: () => void;
}> = ({ isOpen, onClose, onChanged }) => {
  const { Button, Icon, InputBox, Modal, Select } = getUiComponents();
  const [sources, setSources] = useState<LibrarySource[]>(() => loadSources());
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testMessages, setTestMessages] = useState<Record<string, { ok: boolean; msg: string }>>({});

  // Add custom source form
  const [showAdd, setShowAdd] = useState(false);
  const [newName, setNewName] = useState('');
  const [newKind, setNewKind] = useState<LibrarySourceKind>('custom-json');
  const [newUrl, setNewUrl] = useState('');
  const [newAuthType, setNewAuthType] = useState<'none' | 'bearer' | 'basic'>('none');
  const [newToken, setNewToken] = useState('');
  const [newShaRequired, setNewShaRequired] = useState(true);

  useEffect(() => {
    return subscribeLibraryStore(() => {
      setSources(loadSources());
    });
  }, []);

  const persist = async (next: LibrarySource[]) => {
    const normalized = next.map((s, idx) => ({ ...s, priority: idx + 1 }));
    setSources(normalized);
    await saveSources(normalized);
    onChanged?.();
  };

  const toggleProp = async (
    id: string,
    key: 'enabled' | 'includeInUpdateCheck' | 'hideFromResults',
    val: boolean,
  ) => {
    await persist(sources.map((s) => (s.id === id ? { ...s, [key]: val } : s)));
  };

  const movePriority = async (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= sources.length) return;
    const copy = [...sources];
    const [removed] = copy.splice(idx, 1);
    if (!removed) return;
    copy.splice(target, 0, removed);
    await persist(copy);
  };

  const handleTest = async (src: LibrarySource) => {
    setTestingId(src.id);
    try {
      const res = await testSourceConnection(src);
      setTestMessages((prev) => ({ ...prev, [src.id]: { ok: res.ok, msg: res.message } }));
    } finally {
      setTestingId(null);
    }
  };

  const handleRefresh = async (src: LibrarySource) => {
    setTestingId(src.id);
    try {
      const updated = await refreshSourceIndex(src.id);
      setSources(updated);
      onChanged?.();
    } finally {
      setTestingId(null);
    }
  };

  const handleAddSource = async () => {
    if (!newName.trim() || !newUrl.trim()) return;
    if (!/^https?:\/\//i.test(newUrl.trim()) && !newUrl.trim().startsWith('ssh://')) {
      if (hasRuntimeApi()) {
        getRuntimeApi().window?.showWarningMessage?.(t('Enter a valid http(s):// or git URL.'));
      }
      return;
    }

    if (hasRuntimeApi() && getRuntimeApi().window?.showModalDialog) {
      const proceed = t('Add Trusted Source');
      const choice = await getRuntimeApi().window.showModalDialog({
        title: t('Untrusted Source Confirmation'),
        message: t(
          'External C/C++ library source "{0}" ({1}) can provide build metadata and archive URLs. Only add sources you trust.',
          newName.trim(),
          newUrl.trim(),
        ),
        buttons: [proceed, t('Cancel')],
      });
      if (choice !== proceed) return;
    }

    const id = `custom-${newName.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString(36)}`;
    const nextSrc: LibrarySource = {
      id,
      name: newName.trim(),
      kind: newKind,
      url: newUrl.trim(),
      enabled: true,
      builtin: false,
      priority: sources.length + 1,
      includeInUpdateCheck: true,
      hideFromResults: false,
      authType: newAuthType,
      sha256Required: newShaRequired,
      lastStatus: 'idle',
    };
    if (newToken.trim() && newAuthType !== 'none') {
      await setSourceToken(id, newToken.trim());
    }
    await persist([...sources, nextSrc]);
    setNewName('');
    setNewUrl('');
    setNewToken('');
    setShowAdd(false);
  };

  const handleRemove = async (src: LibrarySource) => {
    if (src.builtin) return;
    await deleteSourceToken(src.id);
    await persist(sources.filter((s) => s.id !== src.id));
  };

  return (
    <Modal
      isOpen={isOpen}
      title={t('Library Sources Manager')}
      iconName="globe"
      onClose={onClose}
      footerActions={
        <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', gap: '8px', flexWrap: 'wrap' }}>
          <Button
            variant="type2"
            onClick={() => {
              void clearDownloadCache();
              onChanged?.();
            }}
          >
            {t('Clear Index Cache')}
          </Button>
          <div style={{ display: 'flex', gap: '8px' }}>
            <Button variant="type2" icon={<Icon name="add" />} onClick={() => setShowAdd((s) => !s)}>
              {showAdd ? t('Hide Form') : t('Add Custom Source')}
            </Button>
            <Button variant="type1" onClick={onClose}>
              {t('Done')}
            </Button>
          </div>
        </div>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {showAdd ? (
          <div
            style={{
              padding: '10px',
              borderRadius: '4px',
              border: '1px solid var(--ms-accent, var(--ms-border-focus))',
              background: 'var(--ms-surface-1, var(--ms-bg-elevated))',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
            }}
          >
            <div style={{ fontSize: '12px', fontWeight: 600 }}>{t('New Library Source')}</div>
            <InputBox value={newName} onChange={setNewName} placeholder={t('Display name (e.g. Company Internal)')} />
            <Select
              options={[
                { value: 'custom-json', label: t('Custom JSON Index URL') },
                { value: 'custom-git', label: t('Custom Git Repository') },
                { value: 'conan', label: t('Custom Conan v2 Remote') },
                { value: 'vcpkg', label: t('Custom vcpkg Registry') },
              ]}
              value={newKind}
              onChange={(v: string) => setNewKind(v as LibrarySourceKind)}
            />
            <InputBox value={newUrl} onChange={setNewUrl} placeholder="https://example.com/cpp-index.json" />
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
              <Select
                options={[
                  { value: 'none', label: t('Auth: None') },
                  { value: 'bearer', label: t('Auth: Bearer Token') },
                  { value: 'basic', label: t('Auth: Basic Token') },
                ]}
                value={newAuthType}
                onChange={(v: string) => setNewAuthType(v as 'none' | 'bearer' | 'basic')}
              />
              <ToggleRow
                label={t('Require SHA-256')}
                checked={newShaRequired}
                onChange={setNewShaRequired}
              />
            </div>
            {newAuthType !== 'none' ? (
              <InputBox
                type="password"
                value={newToken}
                onChange={setNewToken}
                placeholder={t('Access token (stored securely in secret storage)')}
              />
            ) : null}
            <div style={{ fontSize: '11px', color: 'var(--ms-text-muted, var(--ms-fg-muted))' }}>
              {t('JSON Schema: { "libraries": [{ "name": "mylib", "version": "1.0.0", "downloadUrl": "https://...", "sha256": "...", "headerOnly": true }] }')}
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '6px' }}>
              <Button variant="type2" onClick={() => setShowAdd(false)}>
                {t('Cancel')}
              </Button>
              <Button variant="type1" onClick={() => void handleAddSource()}>
                {t('Save Source')}
              </Button>
            </div>
          </div>
        ) : null}

        {sources.map((src, idx) => {
          const testRes = testMessages[src.id];
          return (
            <div
              key={src.id}
              style={{
                padding: '10px',
                borderRadius: '4px',
                border: '1px solid var(--ms-border)',
                background: 'var(--ms-surface-1, var(--ms-bg-elevated))',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                    <span style={{ fontSize: '13px', fontWeight: 600 }}>{src.name}</span>
                    <StatusBadge label={src.kind} tone="accent" />
                    {src.builtin ? <StatusBadge label={t('Built-in')} tone="neutral" /> : null}
                  </div>
                  <div
                    style={{
                      fontSize: '11px',
                      color: 'var(--ms-text-muted, var(--ms-fg-muted))',
                      wordBreak: 'break-all',
                    }}
                  >
                    {src.url}
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <Button
                    variant="type2"
                    narrow
                    disabled={idx === 0}
                    onClick={() => void movePriority(idx, -1)}
                    icon={<Icon name="arrow-up" />}
                    title={t('Move Higher Priority')}
                  />
                  <Button
                    variant="type2"
                    narrow
                    disabled={idx === sources.length - 1}
                    onClick={() => void movePriority(idx, 1)}
                    icon={<Icon name="arrow-down" />}
                    title={t('Move Lower Priority')}
                  />
                  <Button
                    variant="type2"
                    narrow
                    disabled={testingId === src.id}
                    onClick={() => void handleTest(src)}
                  >
                    {testingId === src.id ? t('Testing…') : t('Test')}
                  </Button>
                  <Button
                    variant="type2"
                    narrow
                    disabled={testingId === src.id}
                    onClick={() => void handleRefresh(src)}
                    icon={<Icon name="refresh" />}
                    title={t('Refresh Index Now')}
                  />
                  {!src.builtin ? (
                    <Button
                      variant="type2"
                      narrow
                      onClick={() => void handleRemove(src)}
                      icon={<Icon name="trash" />}
                      title={t('Delete Source')}
                    />
                  ) : null}
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '6px' }}>
                <ToggleRow
                  label={t('Enabled')}
                  checked={src.enabled}
                  onChange={(v) => void toggleProp(src.id, 'enabled', v)}
                />
                <ToggleRow
                  label={t('Include in updates')}
                  checked={src.includeInUpdateCheck}
                  onChange={(v) => void toggleProp(src.id, 'includeInUpdateCheck', v)}
                />
                <ToggleRow
                  label={t('Hide from results')}
                  checked={src.hideFromResults}
                  onChange={(v) => void toggleProp(src.id, 'hideFromResults', v)}
                />
              </div>

              {testRes ? (
                <div style={{ fontSize: '11px', color: testRes.ok ? 'var(--ms-success)' : 'var(--ms-error)' }}>
                  {testRes.msg}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </Modal>
  );
};
