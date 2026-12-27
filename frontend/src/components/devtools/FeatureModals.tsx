import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { useAppStore } from '../../store/appStore';
import { useWorkspaceStore } from '../../store/workspaceStore';
import type { MCPAccess, ReportEntry, ReverseProxyRule, ReverseProxyStatus } from '../../types/models';
import { AskableModal, AskableModalActionButton, Checkbox } from '../ui';
import { TextInput } from '../ui/input';

export const ReverseProxyModal: React.FC = () => {
  const open = useAppStore((s) => s.reverseProxyModalOpen);
  const setOpen = useAppStore((s) => s.setReverseProxyModalOpen);
  const prefs = useAppStore((s) => s.prefs);
  const showToast = useAppStore((s) => s.showToast);
  const [rules, setRules] = useState<ReverseProxyRule[]>([]);
  const [status, setStatus] = useState<ReverseProxyStatus[]>([]);
  const [name, setName] = useState('');
  const [port, setPort] = useState('18080');
  const [target, setTarget] = useState('http://127.0.0.1:8080');
  const [tls, setTls] = useState(false);

  const reload = async () => {
    const [nextRules, nextStatus] = await Promise.all([
      api.getReverseProxies().catch(() => [] as ReverseProxyRule[]),
      api.listReverseProxyStatus().catch(() => [] as ReverseProxyStatus[]),
    ]);
    setRules(nextRules);
    setStatus(nextStatus);
    const saved = await api.getPrefs().catch(() => prefs);
    useAppStore.setState({ prefs: saved });
  };

  useEffect(() => {
    if (open) void reload();
  }, [open]);

  const statusOf = (id: string) => status.find((item) => item.id === id);

  return (
    <AskableModal
      open={open}
      onOpenChange={setOpen}
      title="反向代理"
      width={560}
      footerRight={<AskableModalActionButton onClick={() => setOpen(false)}>完成</AskableModalActionButton>}
    >
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', width: '100%' }}>
        <Box sx={{ fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)' }}>
          反向代理在独立端口接收请求，并转发到目标服务。客户端不需要设置系统代理。
        </Box>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <Checkbox
            checked={Boolean(prefs.reverseProxyEnabled)}
            onCheckedChange={(checked) => {
              void api.setReverseProxyEnabled(checked).then(() => reload()).catch((err: Error) => showToast(err.message));
            }}
          />
          <Box component="span">启用反向代理</Box>
        </Box>
        {rules.map((rule) => {
          const live = statusOf(rule.id);
          return (
            <Box key={rule.id} sx={{ display: 'flex', alignItems: 'center', gap: '0.5rem', border: '1px solid var(--border-subtle)', borderRadius: '6px', px: '0.75rem', py: '0.5rem' }}>
              <Checkbox
                checked={rule.enabled}
                onCheckedChange={(checked) => {
                  void api.saveReverseProxy({ ...rule, enabled: checked }).then(() => reload()).catch((err: Error) => showToast(err.message));
                }}
              />
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Box sx={{ fontSize: 'var(--fs-base)', color: 'var(--text-primary)' }}>{rule.name}</Box>
                <Box sx={{ fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)', fontFamily: 'var(--font-mono)' }}>
                  :{rule.listenPort} → {rule.targetUrl}
                  {live?.running ? ` · ${live.listenAddr}` : live?.error ? ` · ${live.error}` : ''}
                </Box>
              </Box>
              <ButtonBase
                type="button"
                onClick={() => void api.deleteReverseProxy(rule.id).then(() => reload())}
                sx={{ color: 'var(--text-secondary)', fontSize: 'var(--fs-sm)' }}
              >
                删除
              </ButtonBase>
            </Box>
          );
        })}
        <TextInput value={name} onChange={(e) => setName(e.target.value)} placeholder="名称" />
        <TextInput value={port} onChange={(e) => setPort(e.target.value)} placeholder="本地端口" />
        <TextInput value={target} onChange={(e) => setTarget(e.target.value)} placeholder="目标地址，例如 http://127.0.0.1:8080" />
        <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <Checkbox checked={tls} onCheckedChange={setTls} />
          <Box component="span">本地端口使用 HTTPS</Box>
        </Box>
        <ButtonBase
          type="button"
          onClick={() => {
            void api.saveReverseProxy({
              id: '',
              name,
              enabled: true,
              listenPort: Number(port) || 0,
              targetUrl: target,
              tls,
            }).then(async () => {
              if (!prefs.reverseProxyEnabled) await api.setReverseProxyEnabled(true);
              setName('');
              await reload();
              showToast('反向代理已保存');
            }).catch((err: Error) => showToast(err.message || '保存失败'));
          }}
          sx={{ alignSelf: 'flex-start', borderRadius: '5px', backgroundColor: 'var(--accent)', px: '0.875rem', py: '0.375rem', color: '#fff', fontSize: 'var(--fs-base)' }}
        >
          新建反向代理
        </ButtonBase>
      </Box>
    </AskableModal>
  );
};

export const ReportInboxModal: React.FC = () => {
  const open = useAppStore((s) => s.reportInboxOpen);
  const setOpen = useAppStore((s) => s.setReportInboxOpen);
  const reportRunning = useWorkspaceStore((s) => Boolean(s.reportStatus?.running));
  const [reports, setReports] = useState<ReportEntry[]>([]);

  useEffect(() => {
    if (!open) return;
    const load = () => {
      void api.listReports().then(setReports).catch(() => setReports([]));
    };
    load();
    if (!reportRunning) return;
    const timer = window.setInterval(load, 2000);
    return () => window.clearInterval(timer);
  }, [open, reportRunning]);

  return (
    <AskableModal
      open={open}
      onOpenChange={setOpen}
      title="报告"
      width={560}
      height={480}
      footerRight={<AskableModalActionButton onClick={() => setOpen(false)}>关闭</AskableModalActionButton>}
      footerLeft={
        <Box sx={{ display: 'flex', gap: '0.5rem' }}>
          <AskableModalActionButton
            onClick={() => {
              void api.clearReports().then(() => setReports([]));
            }}
          >
            清空
          </AskableModalActionButton>
          <AskableModalActionButton
            onClick={() => {
              void api.stopReportServer().then((status) => {
                useWorkspaceStore.getState().setReportStatus(status);
                useAppStore.getState().showToast('报告服务器已停止');
              }).catch((err: Error) => useAppStore.getState().showToast(err.message || '停止失败'));
            }}
          >
            停止服务
          </AskableModalActionButton>
        </Box>
      }
    >
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', width: '100%', overflow: 'auto' }}>
        {reports.length === 0 ? (
          <Box sx={{ color: 'var(--text-secondary)', fontSize: 'var(--fs-base)' }}>还没有收到报告。客户端可向报告服务器 POST JSON。</Box>
        ) : reports.map((report) => (
          <Box key={report.id} sx={{ border: '1px solid var(--border-subtle)', borderRadius: '6px', p: '0.625rem' }}>
            <Box sx={{ fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)' }}>{new Date(report.receivedAt).toLocaleString('zh-CN', { hour12: false })}</Box>
            <Box component="pre" sx={{ m: 0, mt: '0.35rem', whiteSpace: 'pre-wrap', fontSize: 'var(--fs-sm)', color: 'var(--text-primary)', fontFamily: 'var(--font-mono)' }}>
              {typeof report.payload === 'string' ? report.payload : JSON.stringify(report.payload, null, 2)}
            </Box>
          </Box>
        ))}
      </Box>
    </AskableModal>
  );
};

export const AccessTokenModal: React.FC = () => {
  const open = useAppStore((s) => s.accessTokenOpen);
  const setOpen = useAppStore((s) => s.setAccessTokenOpen);
  const showToast = useAppStore((s) => s.showToast);
  const [access, setAccess] = useState<MCPAccess>({ running: false, url: '', token: '' });
  const [revealToken, setRevealToken] = useState(false);

  useEffect(() => {
    if (!open) {
      setRevealToken(false);
      return;
    }
    void api.getMcpAccess().then(setAccess).catch(() => setAccess({ running: false, url: '', token: '' }));
  }, [open]);

  const copy = async (value: string) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      showToast('已复制');
    } catch {
      showToast('复制失败', { variant: 'error' });
    }
  };

  return (
    <AskableModal
      open={open}
      onOpenChange={setOpen}
      title="访问令牌"
      width={520}
      footerRight={<AskableModalActionButton onClick={() => setOpen(false)}>关闭</AskableModalActionButton>}
    >
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', width: '100%' }}>
        <Box sx={{ fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)' }}>
          MCP 桥接只监听本机。调用工具和列出工具时需要带上此令牌。令牌不会写入抓包记录。
        </Box>
        <Box sx={{ fontSize: 'var(--fs-base)' }}>状态：{access.running ? '运行中' : '未启动'}</Box>
        <Box sx={{ fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)' }}>地址</Box>
        <Box sx={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
          <Box sx={{ flex: 1, fontFamily: 'var(--font-mono)', fontSize: 'var(--fs-sm)', wordBreak: 'break-all' }}>{access.url || '—'}</Box>
          <ButtonBase type="button" onClick={() => void copy(access.url)} sx={{ color: 'var(--accent)', fontSize: 'var(--fs-sm)' }}>复制</ButtonBase>
        </Box>
        <Box sx={{ fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)' }}>令牌</Box>
        <Box sx={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
          <Box sx={{ flex: 1, fontFamily: 'var(--font-mono)', fontSize: 'var(--fs-sm)', wordBreak: 'break-all' }}>
            {access.token ? (revealToken ? access.token : `${access.token.slice(0, 6)}••••••••••••`) : '—'}
          </Box>
          {access.token && (
            <ButtonBase type="button" onClick={() => setRevealToken((v) => !v)} sx={{ color: 'var(--text-secondary)', fontSize: 'var(--fs-sm)' }}>
              {revealToken ? '隐藏' : '显示'}
            </ButtonBase>
          )}
          <ButtonBase type="button" onClick={() => void copy(access.token)} sx={{ color: 'var(--accent)', fontSize: 'var(--fs-sm)' }}>复制</ButtonBase>
        </Box>
      </Box>
    </AskableModal>
  );
};
