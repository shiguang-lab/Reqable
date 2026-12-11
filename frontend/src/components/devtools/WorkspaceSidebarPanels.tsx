import Box from '@mui/material/Box';
import { TextInput } from '../ui/input';
import ButtonBase from '@mui/material/ButtonBase';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { useAppStore, type RestTabState } from '../../store/appStore';
import { downloadText, useWorkspaceStore } from '../../store/workspaceStore';
import { api } from '../../services/api';
import type { Environment, SavedRequest } from '../../types/models';
import { Scrollbar } from '../ui/scrollbar';

export const WorkspaceSidebarPanels: React.FC = () => {
  const activeNav = useAppStore((s) => s.activeNav);
  if (activeNav === 'collections') return <CollectionsPanel />;
  if (activeNav === 'environments') return <EnvironmentsPanel />;
  if (activeNav === 'history') return <HistoryPanel />;
  if (activeNav === 'mobile') return <DevicesPanel />;
  if (activeNav === 'tools') return <ToolsPanel />;
  return null;
};

const PanelHeader: React.FC<{ title: string; actions?: React.ReactNode }> = ({ title, actions }) => (
  <Box sx={{ display: 'flex', height: '31px', flexShrink: 0, alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: '0.5px', borderBottomStyle: 'solid', borderColor: 'var(--border-subtle)', px: '0.875rem' }}>
    <Box component="span" sx={{ fontSize: 'var(--fs-lg)', color: 'var(--text-secondary)' }}>{title}</Box>
    {actions}
  </Box>
);

const CollectionsPanel: React.FC = () => {
  const collections = useWorkspaceStore((s) => s.collections);
  const saveRequest = useWorkspaceStore((s) => s.saveRequest);
  const deleteRequest = useWorkspaceStore((s) => s.deleteRequest);
  const refresh = useWorkspaceStore((s) => s.refreshCollections);
  const openNewRestTab = useAppStore((s) => s.openNewRestTab);
  const activeTab = useAppStore((s) => s.tabs.find((t) => t.id === s.activeTabId));
  const showToast = useAppStore((s) => s.showToast);
  const [filter, setFilter] = useState('');

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const saveCurrent = async () => {
    if (!activeTab || activeTab.kind !== 'rest') {
      showToast('请先打开一个 HTTP 请求');
      return;
    }
    const tab = activeTab as RestTabState;
    const name = window.prompt('保存 API 到集合', tab.title || tab.url)?.trim();
    if (!name) return;
    await saveRequest({
      id: '',
      name,
      method: tab.method,
      url: tab.url,
      headers: tab.headers,
      body: tab.body,
    });
  };

  const items = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return q ? collections.filter((r) => `${r.name} ${r.url}`.toLowerCase().includes(q)) : collections;
  }, [collections, filter]);

  return (
    <Box sx={{ display: 'flex', height: '100%', width: '100%', flexDirection: 'column', backgroundColor: 'var(--bg-sidebar)' }}>
      <PanelHeader
        title="API 集合"
        actions={
          <ButtonBase type="button" onClick={() => void saveCurrent()} sx={{ cursor: 'pointer', fontSize: 'var(--fs-sm)', color: 'var(--accent)' }}>
            保存当前
          </ButtonBase>
        }
      />
      <Box sx={{ p: '0.5rem' }}>
        <TextInput
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="搜索集合"
          sx={{ height: '1.75rem', width: '100%', borderRadius: '0.25rem', border: '1px solid var(--border-subtle)', borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-input)', px: '0.5rem', fontSize: 'var(--fs-base)', outline: 'none', '&:focus': { borderColor: 'var(--accent)' } }}
        />
      </Box>
      <Scrollbar scrollX={false} defer={false} sx={{ flex: '1 1 0%', px: '0.375rem' }}>
        {items.length === 0 && <Empty text="暂无已保存请求" />}
        {items.map((item) => (
          <Box key={item.id} sx={{ display: 'flex', alignItems: 'center', gap: '0.25rem', borderRadius: '0.25rem', px: '0.5rem', py: '0.375rem', '&:hover': { backgroundColor: 'var(--bg-hover)' } }}>
            <ButtonBase
              type="button"
              sx={{ minWidth: 0, flex: '1 1 0%', cursor: 'pointer', textAlign: 'left' }}
              onClick={() =>
                openNewRestTab({
                  title: item.name,
                  method: item.method,
                  url: item.url,
                  headers: item.headers ?? [],
                  body: item.body ?? '',
                })
              }
            >
              <Box sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 'var(--fs-base)', color: 'var(--text-primary)' }}>{item.name}</Box>
              <Box sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 'var(--fs-xs)', color: 'var(--text-muted)' }}>{item.method} {item.url}</Box>
            </ButtonBase>
            <ButtonBase
              type="button"
              onClick={() => void deleteRequest(item.id)}
              sx={{ cursor: 'pointer', color: 'var(--text-muted)', opacity: 0.0, '&:hover': { color: '#fca5a5' }, '.group:hover &': { opacity: 1.0 } }}
              title="删除"
            >
              ×
            </ButtonBase>
          </Box>
        ))}
      </Scrollbar>
    </Box>
  );
};

const EnvironmentsPanel: React.FC = () => {
  const environments = useWorkspaceStore((s) => s.environments);
  const refresh = useWorkspaceStore((s) => s.refreshEnvironments);
  const saveEnvironment = useWorkspaceStore((s) => s.saveEnvironment);
  const deleteEnvironment = useWorkspaceStore((s) => s.deleteEnvironment);
  const selectEnvironment = useWorkspaceStore((s) => s.selectEnvironment);
  const [editing, setEditing] = useState<Environment | null>(null);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const startNew = () =>
    setEditing({ id: '', name: '', variables: {}, selected: false });

  return (
    <Box sx={{ display: 'flex', height: '100%', width: '100%', flexDirection: 'column', backgroundColor: 'var(--bg-sidebar)' }}>
      <PanelHeader
        title="环境变量"
        actions={<ButtonBase type="button" onClick={startNew} sx={{ cursor: 'pointer', fontSize: 'var(--fs-sm)', color: 'var(--accent)' }}>新建</ButtonBase>}
      />
      {editing ? (
        <EnvironmentEditor
          value={editing}
          onCancel={() => setEditing(null)}
          onSave={async (env) => {
            await saveEnvironment(env);
            setEditing(null);
          }}
        />
      ) : (
        <Scrollbar scrollX={false} defer={false} sx={{ flex: '1 1 0%', p: '0.375rem' }}>
          {environments.length === 0 && <Empty text="暂无环境变量" />}
          {environments.map((env) => (
            <Box key={env.id} sx={{ borderRadius: '0.25rem', px: '0.5rem', py: '0.5rem', '&:hover': { backgroundColor: 'var(--bg-hover)' } }}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <TextInput
                  type="radio"
                  checked={Boolean(env.selected)}
                  onChange={() => void selectEnvironment(env.id === undefined ? null : env.id)}
                  sx={{ cursor: 'pointer', accentColor: 'var(--accent)' }}
                />
                <ButtonBase type="button" onClick={() => setEditing(env)} sx={{ minWidth: 0, flex: '1 1 0%', cursor: 'pointer', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textAlign: 'left', fontSize: 'var(--fs-base)' }}>
                  {env.name}
                </ButtonBase>
                <Box component="span" sx={{ fontSize: 'var(--fs-xs)', color: 'var(--text-muted)' }}>{Object.keys(env.variables || {}).length}</Box>
                <ButtonBase type="button" onClick={() => void deleteEnvironment(env.id)} sx={{ cursor: 'pointer', color: 'var(--text-muted)', opacity: 0.0, '&:hover': { color: '#fca5a5' }, '.group:hover &': { opacity: 1.0 } }}>×</ButtonBase>
              </Box>
              <Box sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', mt: '0.25rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', pl: '1.25rem', fontSize: 'var(--fs-xs)', color: 'var(--text-muted)' }}>
                {Object.entries(env.variables || {}).slice(0, 2).map(([k, v]) => `${k}=${v}`).join('  ')}
              </Box>
            </Box>
          ))}
        </Scrollbar>
      )}
    </Box>
  );
};

const EnvironmentEditor: React.FC<{ value: Environment; onSave: (env: Environment) => void; onCancel: () => void }> = ({
  value,
  onSave,
  onCancel,
}) => {
  const [name, setName] = useState(value.name);
  const [rows, setRows] = useState<[string, string][]>(Object.entries(value.variables || {}));

  return (
    <Box sx={{ display: 'flex', flex: '1 1 0%', flexDirection: 'column', gap: '0.5rem', p: '0.625rem' }}>
      <TextInput
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="环境名称"
        sx={{ height: '1.75rem', borderRadius: '0.25rem', border: '1px solid var(--border-subtle)', borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-input)', px: '0.5rem', fontSize: 'var(--fs-base)', outline: 'none', '&:focus': { borderColor: 'var(--accent)' } }}
      />
      <Scrollbar scrollX={false} defer={false} sx={{ flex: '1 1 0%' }}>
        {rows.map(([k, v], i) => (
          <Box key={i} sx={{ mb: '0.25rem', display: 'flex', gap: '0.25rem' }}>
            <TextInput value={k} onChange={(e) => setRows((prev) => prev.map((r, j) => (j === i ? [e.target.value, r[1]] : r)))} placeholder="变量" sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', height: '1.75rem', minWidth: 0, flex: '1 1 0%', borderRadius: '0.25rem', border: '1px solid var(--border-subtle)', borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-input)', px: '0.375rem', fontSize: 'var(--fs-sm)' }} />
            <TextInput value={v} onChange={(e) => setRows((prev) => prev.map((r, j) => (j === i ? [r[0], e.target.value] : r)))} placeholder="值" sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', height: '1.75rem', minWidth: 0, flex: '1 1 0%', borderRadius: '0.25rem', border: '1px solid var(--border-subtle)', borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-input)', px: '0.375rem', fontSize: 'var(--fs-sm)' }} />
            <ButtonBase type="button" onClick={() => setRows((prev) => prev.filter((_, j) => j !== i))} sx={{ cursor: 'pointer', px: '0.25rem', color: 'var(--text-muted)' }}>×</ButtonBase>
          </Box>
        ))}
        <ButtonBase type="button" onClick={() => setRows((prev) => [...prev, ['', '']])} sx={{ cursor: 'pointer', fontSize: 'var(--fs-sm)', color: 'var(--accent)' }}>+ 添加变量</ButtonBase>
      </Scrollbar>
      <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
        <ButtonBase type="button" onClick={onCancel} sx={{ cursor: 'pointer', borderRadius: '0.25rem', border: '1px solid var(--border-subtle)', borderColor: 'var(--border-subtle)', px: '0.625rem', py: '0.25rem', fontSize: 'var(--fs-sm)' }}>取消</ButtonBase>
        <ButtonBase
          type="button"
          onClick={() => onSave({
            ...value,
            name: name.trim() || '未命名环境',
            variables: Object.fromEntries(rows.filter(([k]) => k.trim())),
          })}
          sx={{ cursor: 'pointer', borderRadius: '0.25rem', backgroundColor: 'var(--accent)', px: '0.625rem', py: '0.25rem', fontSize: 'var(--fs-sm)', color: '#1b1b1c' }}
        >
          保存
        </ButtonBase>
      </Box>
    </Box>
  );
};

const HistoryPanel: React.FC = () => {
  const recentFiles = useWorkspaceStore((s) => s.recentFiles);
  const refresh = useWorkspaceStore((s) => s.refreshRecentFiles);
  const clearRecent = useWorkspaceStore((s) => s.clearRecentFiles);
  const showInfo = useWorkspaceStore((s) => s.showInfo);
  const showToast = useAppStore((s) => s.showToast);
  const refreshTraffic = useAppStore((s) => s.refreshTraffic);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const importFile = async (file: File) => {
    const content = await file.text();
    const count = await api.importSessionContent(content);
    await refreshTraffic();
    void refresh();
    showToast(`已导入 ${count} 条流量记录`);
  };

  const exportSession = async () => {
    const content = await api.exportSessionContent();
    downloadText(content, `askable-session-${Date.now()}.json`, 'application/json');
    void refresh();
  };

  return (
    <Box sx={{ display: 'flex', height: '100%', width: '100%', flexDirection: 'column', backgroundColor: 'var(--bg-sidebar)' }}>
      <PanelHeader
        title="历史"
        actions={
          <ButtonBase type="button" onClick={() => void clearRecent()} sx={{ cursor: 'pointer', fontSize: 'var(--fs-sm)', color: 'var(--accent)' }}>清空</ButtonBase>
        }
      />
      <Box sx={{ display: 'flex', gap: '0.375rem', borderBottom: '1px solid var(--border-subtle)', borderColor: 'var(--border-subtle)', p: '0.5rem' }}>
        <SidebarButton label="打开" onClick={() => fileRef.current?.click()} />
        <SidebarButton label="导出" onClick={() => void exportSession()} />
        <SidebarButton label="恢复" onClick={async () => {
          try {
            const n = await api.recoverSession();
            await refreshTraffic();
            showToast(`已恢复 ${n} 条记录`);
          } catch (err: any) {
            showToast(err?.message ?? '恢复失败');
          }
        }} />
        <TextInput
          ref={fileRef}
          type="file"
          accept=".json,.har,.chls"
          sx={{ display: 'none' }}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void importFile(file);
            e.target.value = '';
          }}
        />
      </Box>
      <Scrollbar scrollX={false} defer={false} sx={{ flex: '1 1 0%', p: '0.375rem' }}>
        {recentFiles.length === 0 && <Empty text="暂无最近文件" />}
        {recentFiles.map((item) => (
          <ButtonBase
            key={`${item.name}-${item.at}`}
            type="button"
            onClick={() => showInfo('最近文件', [`名称：${item.name}`, `时间：${new Date(item.at).toLocaleString()}`])}
            sx={{ display: 'block', width: '100%', cursor: 'pointer', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', borderRadius: '0.25rem', px: '0.5rem', py: '0.375rem', textAlign: 'left', fontSize: 'var(--fs-base)', color: 'var(--text-secondary)', '&:hover': { backgroundColor: 'var(--bg-hover)' } }}
          >
            {item.name}
          </ButtonBase>
        ))}
      </Scrollbar>
    </Box>
  );
};

const DevicesPanel: React.FC = () => {
  const proxyStatus = useAppStore((s) => s.proxyStatus);
  const [ips, setIps] = useState<string[]>([]);
  const [qr, setQr] = useState('');
  const showInfo = useWorkspaceStore((s) => s.showInfo);
  const showToast = useAppStore((s) => s.showToast);

  useEffect(() => {
    void api.listLocalIPs().then(setIps).catch(() => setIps([proxyStatus.host]));
  }, [proxyStatus.host]);

  const target = `http://${proxyStatus.host}:${proxyStatus.port}`;
  useEffect(() => {
    void QRCode.toDataURL(target, { width: 180, margin: 1 }).then(setQr).catch(() => {});
  }, [target]);

  return (
    <Box sx={{ display: 'flex', height: '100%', width: '100%', flexDirection: 'column', backgroundColor: 'var(--bg-sidebar)' }}>
      <PanelHeader title="设备" />
      <Scrollbar scrollX={false} defer={false} sx={{ flex: '1 1 0%', p: '0.75rem' }}>
        <Box sx={{ borderRadius: '0.25rem', border: '1px solid var(--border-subtle)', borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-panel-alt)', p: '0.5rem', textAlign: 'center' }}>
          {qr && <Box component="img" src={qr} alt="设备二维码" sx={{ mx: 'auto', height: '150px', width: '150px', borderRadius: '0.25rem', backgroundColor: '#ffffff', p: '0.25rem' }} />}
          <Box sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', mt: '0.5rem', fontSize: 'var(--fs-sm)', color: 'var(--text-primary)' }}>{target}</Box>
          <Box sx={{ mt: '0.25rem', fontSize: 'var(--fs-xs)', color: 'var(--text-muted)' }}>手机扫码后配置 Wi-Fi 代理</Box>
        </Box>
        <Box sx={{ mt: '0.75rem', fontSize: 'var(--fs-sm)', textTransform: 'uppercase', color: 'var(--text-muted)' }}>本机地址</Box>
        {ips.map((ip) => (
          <ButtonBase
            key={ip}
            type="button"
            onClick={() => {
              void navigator.clipboard.writeText(`${ip}:${proxyStatus.port}`);
              showToast('已复制代理地址');
            }}
            sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', mt: '0.25rem', display: 'block', width: '100%', cursor: 'pointer', borderRadius: '0.25rem', px: '0.5rem', py: '0.25rem', textAlign: 'left', fontSize: 'var(--fs-base)', '&:hover': { backgroundColor: 'var(--bg-hover)' } }}
          >
            {ip}:{proxyStatus.port}
          </ButtonBase>
        ))}
        <ButtonBase
          type="button"
          onClick={() => showInfo('协同控制', [
            '同一局域网内将设备代理指向上方地址。',
            '移动端请安装并信任 Askable CA 证书。',
            '桌面端保持调试运行，设备流量会自动进入调试列表。',
          ])}
          sx={{ mt: '0.75rem', width: '100%', cursor: 'pointer', borderRadius: '0.25rem', border: '1px solid var(--border-subtle)', borderColor: 'var(--border-subtle)', py: '0.375rem', fontSize: 'var(--fs-base)', color: 'var(--text-secondary)', '&:hover': { color: 'var(--text-primary)' } }}
        >
          协同控制说明
        </ButtonBase>
      </Scrollbar>
    </Box>
  );
};

const ToolsPanel: React.FC = () => {
  const openToolbox = useWorkspaceStore((s) => s.openToolbox);
  const groups = [
    { name: '编码 / 解码', ids: ['tools.encode.Base64', 'tools.decode.Base64', 'tools.encode.URL', 'tools.decode.URL', 'tools.encode.JSON转义', 'tools.decode.JSON转义', 'tools.encode.Unicode', 'tools.decode.Unicode'] },
    { name: 'Hash / HMAC', ids: ['tools.hash.MD5', 'tools.hash.SHA-256', 'tools.hmac.MD5', 'tools.hmac.SHA-256'] },
    { name: '加密 / 解密', ids: ['tools.encrypt.AES - CBC', 'tools.decrypt.AES - CBC', 'tools.encrypt.AES - GCM', 'tools.decrypt.AES - GCM'] },
    { name: '视图 / 生成器', ids: ['tools.viewer.JSON', 'tools.viewer.Hex', 'tools.timestamp', 'tools.uuid', 'tools.regex', 'tools.qrcode', 'tools.ipLookup'] },
  ];
  return (
    <Box sx={{ display: 'flex', height: '100%', width: '100%', flexDirection: 'column', backgroundColor: 'var(--bg-sidebar)' }}>
      <PanelHeader title="工具箱" />
      <Scrollbar scrollX={false} defer={false} sx={{ flex: '1 1 0%', p: '0.375rem' }}>
        {groups.map((group) => (
          <Box key={group.name} sx={{ mb: '0.5rem' }}>
            <Box sx={{ px: '0.5rem', py: '0.25rem', fontSize: 'var(--fs-sm)', color: 'var(--text-muted)' }}>{group.name}</Box>
            {group.ids.map((id) => (
              <ButtonBase
                key={id}
                type="button"
                onClick={() => openToolbox(id)}
                sx={{ display: 'block', width: '100%', cursor: 'pointer', borderRadius: '0.25rem', px: '0.5rem', py: '0.375rem', textAlign: 'left', fontSize: 'var(--fs-base)', color: 'var(--text-secondary)', '&:hover': { backgroundColor: 'var(--bg-hover)' } }}
              >
                {id.split('.').slice(1).join(' · ')}
              </ButtonBase>
            ))}
          </Box>
        ))}
      </Scrollbar>
    </Box>
  );
};

const SidebarButton: React.FC<{ label: string; onClick: () => void }> = ({ label, onClick }) => (
  <ButtonBase type="button" onClick={onClick} sx={{ flex: '1 1 0%', cursor: 'pointer', borderRadius: '0.25rem', border: '1px solid var(--border-subtle)', borderColor: 'var(--border-subtle)', py: '0.25rem', fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)', '&:hover': { color: 'var(--text-primary)' } }}>
    {label}
  </ButtonBase>
);

const Empty: React.FC<{ text: string }> = ({ text }) => (
  <Box sx={{ py: '2rem', textAlign: 'center', fontSize: 'var(--fs-sm)', color: 'var(--text-muted)' }}>{text}</Box>
);
