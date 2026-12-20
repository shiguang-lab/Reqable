import React, { useEffect, useState } from 'react';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import appIconUrl from '../../assets/askable-appicon.png';
import { api } from '../../services/api';
import { appIdentityRows, appIdentityText, type AppIdentity } from '../../lib/appIdentity';
import { useAppStore } from '../../store/appStore';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '../ui';

const emptyInfo: AppIdentity = { version: '', build: '', arch: '', os: '' };

export const AboutModal: React.FC = () => {
  const open = useAppStore((s) => s.aboutModalOpen);
  const setAboutModalOpen = useAppStore((s) => s.setAboutModalOpen);
  const setUpdateModalOpen = useAppStore((s) => s.setUpdateModalOpen);
  const [info, setInfo] = useState<AppIdentity>(emptyInfo);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setCopied(false);
    void api.getAppInfo().then((next) => {
      if (!active || !next) return;
      setInfo({ version: next.version, build: next.build, arch: next.arch, os: next.os });
    }).catch(() => {});
    return () => {
      active = false;
    };
  }, [open]);

  const close = () => setAboutModalOpen(false);

  const copyIdentity = async () => {
    try {
      await navigator.clipboard.writeText(appIdentityText(info));
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const checkUpdate = () => {
    close();
    useAppStore.getState().applyUpdateStatus({
      phase: 'checking',
      current: info.version,
      percent: 0,
      message: '正在检查更新。',
      canInstall: false,
      prompt: false,
    });
    setUpdateModalOpen(true);
    void (async () => {
      const checked = await api.checkUpdate();
      let status = await api.getUpdateStatus();
      if (checked.updateAvailable === 'true' && status.phase !== 'downloaded' && status.phase !== 'downloading') {
        status = await api.downloadUpdate();
      }
      useAppStore.getState().applyUpdateStatus({ ...status, prompt: true });
    })().catch((err) => {
      useAppStore.getState().applyUpdateStatus({
        phase: 'error',
        current: info.version,
        percent: 0,
        message: err instanceof Error ? err.message : '检查更新失败',
        canInstall: false,
        prompt: true,
      });
    });
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) close(); }}>
      <DialogContent sx={{ width: 400, maxWidth: 'calc(100vw - 32px)' }}>
        <DialogHeader>
          <DialogTitle>关于 Askable</DialogTitle>
        </DialogHeader>
        <Box sx={{ px: '22px', pt: '22px', pb: '18px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '14px' }}>
          <Box
            component="img"
            src={appIconUrl}
            alt=""
            sx={{ width: 72, height: 72, borderRadius: '16px', boxShadow: '0 8px 20px rgba(0,0,0,0.28)' }}
          />
          <Box sx={{ textAlign: 'center' }}>
            <Box sx={{ fontSize: 'var(--fs-xl)', fontWeight: 600, color: 'var(--text-primary)' }}>Askable</Box>
            <Box sx={{ mt: '4px', fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)' }}>API 调试与 MITM 代理</Box>
          </Box>
          <Box sx={{ width: '100%', display: 'flex', flexDirection: 'column', gap: '8px', p: '12px 14px', borderRadius: '8px', backgroundColor: 'var(--bg-elevated)' }}>
            {appIdentityRows(info).map((row) => (
              <Box key={row.label} sx={{ display: 'flex', justifyContent: 'space-between', gap: '16px', fontSize: 'var(--fs-sm)' }}>
                <Box sx={{ color: 'var(--text-secondary)' }}>{row.label}</Box>
                <Box sx={{ color: 'var(--text-primary)', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{row.value}</Box>
              </Box>
            ))}
          </Box>
        </Box>
        <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', px: '18px', py: '12px', borderTop: '1px solid var(--border-subtle)' }}>
          <ButtonBase
            type="button"
            onClick={() => { void copyIdentity(); }}
            sx={{ minWidth: 72, height: 32, px: '12px', borderRadius: '6px', border: '1px solid var(--border-strong)', color: 'var(--text-primary)', fontSize: 'var(--fs-sm)' }}
          >
            {copied ? '已复制' : '复制信息'}
          </ButtonBase>
          <ButtonBase
            type="button"
            onClick={checkUpdate}
            sx={{ minWidth: 84, height: 32, px: '12px', borderRadius: '6px', border: '1px solid var(--border-strong)', color: 'var(--text-primary)', fontSize: 'var(--fs-sm)' }}
          >
            检查更新
          </ButtonBase>
          <ButtonBase
            type="button"
            onClick={close}
            sx={{ minWidth: 72, height: 32, px: '12px', borderRadius: '6px', backgroundColor: 'var(--accent)', color: '#1b1b1b', fontSize: 'var(--fs-sm)', fontWeight: 600 }}
          >
            关闭
          </ButtonBase>
        </Box>
      </DialogContent>
    </Dialog>
  );
};
