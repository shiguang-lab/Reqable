import React from 'react';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import { api } from '../../services/api';
import { useAppStore } from '../../store/appStore';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '../ui';

function phaseTitle(phase: string): string {
  switch (phase) {
    case 'checking':
      return '正在检查更新';
    case 'available':
    case 'downloading':
      return '正在下载更新';
    case 'downloaded':
      return '更新已就绪';
    case 'installing':
      return '正在安装更新';
    case 'current':
      return '已是最新版本';
    case 'error':
      return '更新未完成';
    default:
      return '软件更新';
  }
}

export const UpdateModal: React.FC = () => {
  const open = useAppStore((s) => s.updateModalOpen);
  const status = useAppStore((s) => s.updateStatus);
  const setUpdateModalOpen = useAppStore((s) => s.setUpdateModalOpen);
  const applyUpdateStatus = useAppStore((s) => s.applyUpdateStatus);

  const close = () => {
    if (status.phase === 'installing') return;
    void api.dismissUpdatePrompt().then(applyUpdateStatus).catch(() => {});
    setUpdateModalOpen(false);
  };

  const primary = async () => {
    if (status.phase === 'downloaded') {
      const next = await api.installUpdate();
      applyUpdateStatus(next);
      return;
    }
    if (status.phase === 'error') {
      if (!status.latest || !status.download) {
        await api.checkUpdate();
        applyUpdateStatus(await api.getUpdateStatus());
        return;
      }
      applyUpdateStatus(await api.downloadUpdate());
      return;
    }
    if (status.phase === 'available') {
      applyUpdateStatus(await api.downloadUpdate());
      return;
    }
    if (status.phase === 'current' || status.phase === 'idle') {
      close();
    }
  };

  const primaryLabel =
    status.phase === 'downloaded'
      ? '重启并安装'
      : status.phase === 'error'
        ? '重试'
        : status.phase === 'available'
          ? '下载更新'
          : status.phase === 'downloading' || status.phase === 'installing' || status.phase === 'checking'
            ? '请稍候'
            : '完成';

  const primaryDisabled =
    status.phase === 'downloading' ||
    status.phase === 'installing' ||
    status.phase === 'checking' ||
    (status.phase === 'downloaded' && !status.canInstall);

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) close(); }}>
      <DialogContent sx={{ width: 460, maxWidth: 'calc(100vw - 32px)' }}>
        <DialogHeader>
          <DialogTitle>软件更新</DialogTitle>
        </DialogHeader>
        <Box sx={{ px: '18px', py: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <Box sx={{ fontSize: 'var(--fs-lg)', fontWeight: 600, color: 'var(--text-primary)' }}>{phaseTitle(status.phase)}</Box>
          <Box sx={{ fontSize: 'var(--fs-sm)', lineHeight: 1.6, color: 'var(--text-secondary)' }}>
            {status.message || '正在查看是否有新版本。'}
          </Box>
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: '6px', p: '10px 12px', borderRadius: '8px', backgroundColor: 'var(--bg-elevated)' }}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: '12px', fontSize: 'var(--fs-sm)' }}>
              <Box sx={{ color: 'var(--text-secondary)' }}>当前版本</Box>
              <Box sx={{ color: 'var(--text-primary)', fontWeight: 600 }}>{status.current || '—'}</Box>
            </Box>
            {status.latest && (
              <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: '12px', fontSize: 'var(--fs-sm)' }}>
                <Box sx={{ color: 'var(--text-secondary)' }}>新版本</Box>
                <Box sx={{ color: 'var(--accent)', fontWeight: 600 }}>{status.latest}</Box>
              </Box>
            )}
          </Box>
          {status.notes && (
            <Box sx={{ fontSize: 'var(--fs-sm)', lineHeight: 1.6, color: 'var(--text-secondary)', whiteSpace: 'pre-wrap' }}>
              {status.notes}
            </Box>
          )}
          {(status.phase === 'downloading' || status.phase === 'downloaded') && (
            <Box>
              <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: '6px', fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)' }}>
                <span>下载进度</span>
                <span>{status.percent || 0}%</span>
              </Box>
              <Box sx={{ height: 6, borderRadius: 999, backgroundColor: 'var(--bg-hover)', overflow: 'hidden' }}>
                <Box sx={{ width: `${Math.max(0, Math.min(100, status.percent || 0))}%`, height: '100%', backgroundColor: 'var(--accent)' }} />
              </Box>
            </Box>
          )}
          {status.phase === 'downloaded' && !status.canInstall && (
            <Box sx={{ fontSize: 'var(--fs-sm)', color: 'var(--warn-yellow)' }}>当前不是安装版，无法在应用内替换。</Box>
          )}
        </Box>
        <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', px: '18px', py: '12px', borderTop: '1px solid var(--border-subtle)' }}>
          <ButtonBase
            type="button"
            onClick={close}
            disabled={status.phase === 'installing'}
            sx={{ minWidth: 72, height: 32, px: '12px', borderRadius: '6px', border: '1px solid var(--border-strong)', color: 'var(--text-primary)', fontSize: 'var(--fs-sm)' }}
          >
            {status.phase === 'downloaded' ? '稍后' : '关闭'}
          </ButtonBase>
          <ButtonBase
            type="button"
            onClick={() => { void primary().catch((err) => applyUpdateStatus({ ...status, phase: 'error', message: err instanceof Error ? err.message : '更新失败' })); }}
            disabled={primaryDisabled}
            sx={{
              minWidth: 96,
              height: 32,
              px: '12px',
              borderRadius: '6px',
              backgroundColor: 'var(--accent)',
              color: '#1b1b1b',
              fontSize: 'var(--fs-sm)',
              fontWeight: 600,
              opacity: primaryDisabled ? 0.55 : 1,
            }}
          >
            {primaryLabel}
          </ButtonBase>
        </Box>
      </DialogContent>
    </Dialog>
  );
};
