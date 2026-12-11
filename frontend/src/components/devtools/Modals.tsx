import { ICON_SM, ICON_MD, ICON_LG } from '../../designsystem/iconSizes';
import Box from '@mui/material/Box';
import { TextArea, TextInput } from '../ui/input';
import ButtonBase from '@mui/material/ButtonBase';
import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  BookmarkPlus,
  Bug,
  CheckCircle2,
  Columns2,
  Copy,
  Download,
  ExternalLink,
  EyeOff,
  FileCode2,
  Folder,
  Gauge,
  Github,
  Globe,
  HelpCircle,
  Keyboard,
  LayoutTemplate,
  Lock,
  LockOpen,
  MessageCircle,
  MessageSquarePlus,
  Palette,
  Plane,
  Play,
  Plus,
  QrCode,
  RefreshCw,
  Repeat2,
  Send,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Terminal,
  TrafficCone,
  Trash2,
  Unlink2,
  UploadCloud,
  Wand2,
  XCircle,
  Zap,
} from 'lucide-react';
import { api } from '../../services/api';
import { useAppStore } from '../../store/appStore';
import { ACCENT_PRESETS } from '../atoms/Badges';
import { DeviceSearchLoading, GLYPH, AskableGlyph } from '../atoms/AskableIcons';
import { Button, Dialog, DialogContent, DialogHeader, DialogTitle, AskableModal, AskableModalActionButton, Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
  Scrollbar,
} from '../ui';
import type { AndroidCertStatus, AndroidDevice, CAStatus } from '../../types/models';

type CertPlatform = 'Android' | 'iOS' | 'Firefox' | 'Magisk' | 'Java VM';

const CERT_PLATFORM_TILES: { id: CertPlatform; label: string; glyph: number }[] = [
  { id: 'Android', label: 'Android', glyph: GLYPH.PLATFORM_ANDROID },
  { id: 'iOS', label: 'iOS', glyph: GLYPH.PLATFORM_IOS },
  { id: 'Firefox', label: 'Firefox', glyph: GLYPH.PLATFORM_FIREFOX },
  { id: 'Magisk', label: 'Magisk', glyph: GLYPH.PLATFORM_MAGISK },
  { id: 'Java VM', label: 'Java VM', glyph: GLYPH.PLATFORM_JAVA },
];

export const CertModal: React.FC = () => {
  const open = useAppStore((s) => s.caModalOpen);
  const setOpen = useAppStore((s) => s.setCAModalOpen);
  const proxyStatus = useAppStore((s) => s.proxyStatus);
  const showToast = useAppStore((s) => s.showToast);
  const [info, setInfo] = useState<CAStatus | null>(null);
  const [installing, setInstalling] = useState(false);
  const [installError, setInstallError] = useState<string | null>(null);
  const [tab, setTab] = useState<'auto' | 'manual'>('auto');
  const [platform, setPlatform] = useState<CertPlatform | null>(null);
  const [showHelp, setShowHelp] = useState(false);
  const [javaHome, setJavaHome] = useState('');
  const [adbPath, setAdbPath] = useState('');
  const [showAdbConfig, setShowAdbConfig] = useState(false);
  const [androidDevices, setAndroidDevices] = useState<AndroidDevice[]>([]);
  const [androidStatus, setAndroidStatus] = useState<AndroidCertStatus | null>(null);
  const [androidLoading, setAndroidLoading] = useState(false);
  const [androidError, setAndroidError] = useState<string | null>(null);
  const [selectedAndroidSerial, setSelectedAndroidSerial] = useState('');

  const refreshAndroidDevices = async (path = adbPath) => {
    setAndroidLoading(true);
    setAndroidError(null);
    try {
      const resolved = await api.resolveAdbPath(path).catch(() => path);
      if (resolved && resolved !== path) setAdbPath(resolved);
      const devices = await api.listAndroidDevices(path || resolved || '');
      const online = (devices || []).filter((d) => d.state === 'device');
      setAndroidDevices(online);
      const serial =
        selectedAndroidSerial && online.some((d) => d.serial === selectedAndroidSerial)
          ? selectedAndroidSerial
          : online[0]?.serial || '';
      setSelectedAndroidSerial(serial);
      if (serial) {
        const status = await api.inspectAndroidDevice(path || resolved || '', serial);
        setAndroidStatus(status);
        if (status.adbPath && !path) setAdbPath(status.adbPath);
      } else {
        setAndroidStatus(null);
      }
    } catch (err: any) {
      setAndroidDevices([]);
      setAndroidStatus(null);
      setAndroidError(String(err?.message ?? err ?? 'ADB 检测失败'));
    } finally {
      setAndroidLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    setInstalling(false);
    setInstallError(null);
    if (open) {
      setPlatform(null);
      setShowHelp(false);
      setShowAdbConfig(false);
      setAndroidDevices([]);
      setAndroidStatus(null);
      setAndroidError(null);
      setSelectedAndroidSerial('');
      void api
        .getCAInfo()
        .then((next) => {
          if (!cancelled) setInfo(next);
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
    };
  }, [open]);

  useEffect(() => {
    if (!open || platform !== 'Android') return;
    void refreshAndroidDevices();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, platform]);

  const isTrusted = info ? info.trusted : proxyStatus.caTrusted;

  const handleInstall = async () => {
    setInstallError(null);
    setInstalling(true);
    try {
      const next = await api.installCA();
      setInfo(next);
      showToast(next.trusted ? 'CA 根证书已成功安装并信任' : 'CA 证书已安装');
    } catch (err: any) {
      const msg = String(err?.message ?? err ?? '安装失败');
      setInstallError(msg);
      showToast(`安装失败，可手动导入证书: ${msg}`);
      void api.getCAInfo().then(setInfo).catch(() => {});
    } finally {
      setInstalling(false);
    }
  };

  const downloadCert = () => {
    const content = info?.pem || '';
    if (!content) {
      showToast('证书内容尚未就绪');
      return;
    }
    const blob = new Blob([content], { type: 'application/x-x509-ca-cert' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'askable-ca.crt';
    a.click();
    URL.revokeObjectURL(url);
    showToast('已导出 askable-ca.crt');
  };

  const modalTitle = platform
    ? platform === 'Android'
      ? '安装证书到Android'
      : platform === 'iOS'
        ? '安装证书到iOS'
        : platform === 'Firefox'
          ? '安装证书到Firefox'
          : platform === 'Magisk'
            ? '使用Magisk安装证书'
            : '安装证书到Java VM'
    : '安装证书';

  const modalHeight =
    platform === 'iOS' || platform === 'Firefox' || platform === 'Magisk' ? 530 : 450;

  return (
    <AskableModal
      open={open}
      onOpenChange={setOpen}
      title={modalTitle}
      width={600}
      height={modalHeight}
      footerExtra={
        showHelp ? (
          <Box sx={[{ mx: '1rem', mt: '0.375rem', borderRadius: '5px', border: '1px solid var(--border-subtle)', borderColor: '#454548', backgroundColor: '#2B2B2B', px: '0.75rem', py: '0.5rem', fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)' }, { display: 'inline-flex', height: '1.75rem', width: '1.75rem', cursor: 'pointer', alignItems: 'center', justifyContent: 'center', borderRadius: '0.25rem', color: 'var(--text-secondary)', '&:hover': { backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' } }, { display: 'inline-flex', height: '1.75rem', width: '1.75rem', cursor: 'pointer', alignItems: 'center', justifyContent: 'center', borderRadius: '0.25rem', color: 'var(--text-secondary)', '&:hover': { backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' } }]}>
            若抓包仍提示 SSL 握手失败，请确认设备与本机处于同一局域网并已完成 Root CA 信任。
          </Box>
        ) : undefined
      }
      footerLeft={
        <>
          {platform !== 'Java VM' && (
            <ButtonBase
              type="button"
              onClick={() => setShowHelp((v) => !v)}
              
              title="帮助"
            >
              <HelpCircle size={ICON_MD} />
            </ButtonBase>
          )}
          {platform === 'iOS' && (
            <ButtonBase
              type="button"
              onClick={downloadCert}
              
              title="导出证书"
            >
              <Download size={ICON_MD} />
            </ButtonBase>
          )}
        </>
      }
      footerRight={
        <>
          {platform === 'Android' && (
            <AskableModalActionButton onClick={() => setShowAdbConfig((v) => !v)}>
              ADB路径
            </AskableModalActionButton>
          )}
          <AskableModalActionButton
            onClick={() => {
              if (platform) {
                setPlatform(null);
                setShowHelp(false);
              } else {
                setOpen(false);
              }
            }}
          >
            完成
          </AskableModalActionButton>
        </>
      }
    >
      {!platform ? (
            <>
              {/* Underline Tabs: 自动 | 手动 */}
              <Box sx={{ mx: '24px', display: 'grid', flexShrink: 0, gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', borderBottomWidth: '0.5px', borderBottomStyle: 'solid', borderColor: '#3d3d3f' }}>
                {(['auto', 'manual'] as const).map((t) => {
                  const active = tab === t;
                  return (
                    <ButtonBase
                      key={t}
                      type="button"
                      onClick={() => setTab(t)}
                      sx={[{ position: 'relative', display: 'flex', height: '30px', cursor: 'pointer', alignItems: 'center', justifyContent: 'center', fontSize: 'var(--fs-lg)', transition: 'background-color 150ms, border-color 150ms, color 150ms, fill 150ms, stroke 150ms' }, active ? { fontWeight: 500, color: 'var(--text-primary)' } : { color: 'var(--text-secondary)', '&:hover': { color: 'var(--text-primary)' } }]}
                    >
                      {t === 'auto' ? '自动' : '手动'}
                      {active && (
                        <Box component="span" sx={{ position: 'absolute', bottom: '0px', left: '0px', right: '0px', height: '2px', backgroundColor: 'var(--accent)' }} />
                      )}
                    </ButtonBase>
                  );
                })}
              </Box>

              {tab === 'auto' ? (
                <Box sx={{ display: 'flex', flex: '1 1 0%', flexDirection: 'column', alignItems: 'center', justifyContent: 'space-between', px: '1.5rem', pb: '14px', pt: '0.5rem' }}>
                  <Box sx={{ display: 'flex', flex: '1 1 0%', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
                    {isTrusted ? (
                      <>
                        <ShieldCheck size={44} style={{ color: '#5ecb6d' }} strokeWidth={2.1} />
                        <Box sx={{ mt: '1rem', fontSize: 'var(--fs-2xl)', fontWeight: 500, color: 'var(--text-primary)' }}>证书已安装</Box>
                      </>
                    ) : (
                      <>
                        <ShieldAlert size={44} style={{ color: 'var(--warn-yellow)' }} strokeWidth={2.1} />
                        <Box sx={{ mt: '0.75rem', fontSize: 'var(--fs-2xl)', fontWeight: 500, color: 'var(--text-primary)' }}>证书未安装</Box>
                        <ButtonBase
                          type="button"
                          disabled={installing}
                          onClick={() => void handleInstall()}
                          sx={{ mt: '0.625rem', cursor: 'pointer', borderRadius: '5px', backgroundColor: 'var(--accent)', px: '1rem', py: '0.375rem', fontSize: 'var(--fs-lg)', fontWeight: 500, color: '#1b1b1c', '&:hover': { filter: 'brightness(110%)' }, '&:disabled': { opacity: 0.6 } }}
                        >
                          {installing ? '安装中...' : '安装证书'}
                        </ButtonBase>
                        {installError && (
                          <Box sx={{ mt: '0.5rem', maxWidth: '360px', textAlign: 'center', fontSize: 'var(--fs-sm)', lineHeight: 'nu', color: '#f28b82' }}>
                            {installError}{' '}
                            <ButtonBase
                              type="button"
                              onClick={() => setTab('manual')}
                              sx={{ cursor: 'pointer', color: 'var(--accent)', textDecoration: 'underline', textUnderlineOffset: '2px' }}
                            >
                              手动安装
                            </ButtonBase>
                          </Box>
                        )}
                      </>
                    )}
                  </Box>

                  <Box sx={{ display: 'flex', flexShrink: 0, flexDirection: 'column', alignItems: 'center' }}>
                    <Box sx={{ mb: '18px', fontSize: 'var(--fs-lg)', lineHeight: 'on', color: 'var(--text-secondary)' }}>
                      安装到其他设备或应用程序
                    </Box>
                    <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '21px' }}>
                      {CERT_PLATFORM_TILES.map((tile) => (
                        <ButtonBase
                          key={tile.id}
                          type="button"
                          onClick={() => {
                            if (tile.id === 'Android') {
                              setAndroidLoading(true);
                              setAndroidError(null);
                              setAndroidDevices([]);
                              setAndroidStatus(null);
                            }
                            setPlatform(tile.id);
                          }}
                          sx={{ display: 'flex', height: '59px', width: '64px', cursor: 'pointer', flexDirection: 'column', alignItems: 'center', justifyContent: 'space-between', borderRadius: '6px', border: '1px solid var(--border-subtle)', borderColor: '#464648', backgroundColor: '#2b2b2c', pb: '8px', pt: '6px', color: '#ebebef', transition: 'background-color 150ms, border-color 150ms, color 150ms, fill 150ms, stroke 150ms', '&:hover': { borderColor: '#606064', backgroundColor: '#353537' } }}
                        >
                          <AskableGlyph code={tile.glyph} size={29} />
                          <Box component="span" sx={{ fontSize: 'var(--fs-base)', lineHeight: 'on' }}>{tile.label}</Box>
                        </ButtonBase>
                      ))}
                    </Box>
                  </Box>
                </Box>
              ) : (
                <Scrollbar scrollX={false} defer={false} sx={{ display: 'flex', flex: '1 1 0%', flexDirection: 'column', gap: '0.75rem', px: '1.5rem', py: '1rem' }}>
                  <Box>
                    <Box sx={{ fontSize: 'var(--fs-lg)', fontWeight: 500, color: 'var(--text-primary)' }}>
                      1. 导出 Askable Proxy CA 证书文件
                    </Box>
                    <ButtonBase
                      type="button"
                      onClick={downloadCert}
                      sx={{ mt: '0.375rem', cursor: 'pointer', fontSize: 'var(--fs-base)', color: 'var(--accent)', textDecoration: 'underline', textUnderlineOffset: '4px', '&:hover': { filter: 'brightness(110%)' } }}
                    >
                      askable-ca.crt
                    </ButtonBase>
                    {info?.path && (
                      <ButtonBase
                        type="button"
                        onClick={() => {
                          void navigator.clipboard.writeText(info.path);
                          showToast('已复制证书路径');
                        }}
                        sx={{ ml: '0.75rem', cursor: 'pointer', fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)', '&:hover': { color: 'var(--text-primary)' } }}
                      >
                        (复制本地路径)
                      </ButtonBase>
                    )}
                  </Box>

                  <Box>
                    <Box sx={{ mb: '0.5rem', fontSize: 'var(--fs-lg)', fontWeight: 500, color: 'var(--text-primary)' }}>
                      2. 添加 Askable Proxy CA 证书文件到系统 Keychain Access
                    </Box>
                    <Box sx={{ overflow: 'hidden', borderRadius: '6px', border: '1px solid var(--border-subtle)', borderColor: '#3d3d3f', backgroundColor: '#1e1e1f' }}>
                      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid var(--border-subtle)', borderColor: '#343436', backgroundColor: '#262628', px: '0.75rem', py: '0.375rem', fontSize: 'var(--fs-sm)' }}>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
                          <Box component="span" sx={{ height: '0.625rem', width: '0.625rem', borderRadius: '9999px', backgroundColor: '#ff5f57' }} />
                          <Box component="span" sx={{ height: '0.625rem', width: '0.625rem', borderRadius: '9999px', backgroundColor: '#febc2e' }} />
                          <Box component="span" sx={{ height: '0.625rem', width: '0.625rem', borderRadius: '9999px', backgroundColor: '#28c840' }} />
                          <Box component="span" sx={{ ml: '0.5rem', fontWeight: 500, color: 'var(--text-primary)' }}>Keychain Access</Box>
                        </Box>
                        <Box component="span" sx={{ borderRadius: '0.25rem', backgroundColor: '#1a1a1b', px: '0.5rem', py: '0.125rem', fontSize: 'var(--fs-xs)', color: 'var(--text-secondary)' }}>
                          Q askable
                        </Box>
                      </Box>
                      <Box sx={{ display: 'grid', gridTemplateColumns: '110px 1fr', fontSize: 'var(--fs-sm)' }}>
                        <Box sx={{ borderRight: '1px solid var(--border-subtle)', borderColor: '#343436', p: '0.5rem', color: 'var(--text-secondary)' }}>
                          <Box sx={{ fontSize: 'var(--fs-xs)', color: 'var(--text-muted)' }}>Default Keychains</Box>
                          <Box sx={{ mt: '0.25rem', borderRadius: '0.25rem', border: '1px solid var(--border-subtle)', borderColor: '#e05244', px: '0.375rem', py: '0.125rem', color: 'var(--text-primary)' }}>
                            login
                          </Box>
                          <Box sx={{ mt: '0.5rem', fontSize: 'var(--fs-xs)', color: 'var(--text-muted)' }}>System Keychains</Box>
                          <Box sx={{ mt: '0.25rem', px: '0.375rem' }}>System</Box>
                        </Box>
                        <Box sx={{ p: '0.625rem' }}>
                          <Box sx={{ fontWeight: 500, color: 'var(--text-primary)' }}>Askable Proxy CA</Box>
                          <Box sx={{ mt: '0.125rem', fontSize: 'var(--fs-xs)', color: 'var(--text-secondary)' }}>
                            Root certificate authority
                          </Box>
                          <Box sx={{ mt: '0.25rem', fontSize: 'var(--fs-xs)', color: '#5ecb6d' }}>
                            ● This certificate is marked as trusted for this account
                          </Box>
                          <Box sx={{ mt: '0.5rem', borderRadius: '0.25rem', backgroundColor: '#0c56d0', px: '0.5rem', py: '0.25rem', fontSize: 'var(--fs-xs)', color: '#ffffff' }}>
                            Askable Proxy CA — certificate
                          </Box>
                        </Box>
                      </Box>
                    </Box>
                  </Box>
                </Scrollbar>
              )}
            </>
          ) : platform === 'Android' ? (
            <Box sx={{ display: 'flex', flex: '1 1 0%', flexDirection: 'column', minHeight: 0, px: '1.5rem', py: '0.875rem' }}>
              {androidLoading ? (
                <Box sx={{ display: 'flex', flex: '1 1 0%', alignItems: 'center', justifyContent: 'center' }}>
                  <DeviceSearchLoading />
                </Box>
              ) : androidDevices.length === 0 ? (
                <Box sx={{ display: 'flex', flex: '1 1 0%', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
                  <XCircle size={44} style={{ color: '#ef4444' }} strokeWidth={2} />
                  <Box sx={{ mt: '0.75rem', fontSize: 'var(--fs-xl)', fontWeight: 500, color: 'var(--text-primary)' }}>未发现连接的设备！</Box>
                  <Box sx={{ mt: '0.375rem', fontSize: 'var(--fs-base)', color: 'var(--text-secondary)', textAlign: 'center' }}>
                    请确认设备已连接USB并开启USB调试。
                    {androidError ? (
                      <Box component="div" sx={{ mt: '0.5rem', color: '#fca5a5', fontSize: 'var(--fs-sm)' }}>{androidError}</Box>
                    ) : null}
                  </Box>
                  <ButtonBase
                    type="button"
                    onClick={() => void refreshAndroidDevices()}
                    sx={{ mt: '1rem', display: 'inline-flex', cursor: 'pointer', alignItems: 'center', gap: '0.375rem', borderRadius: '5px', border: '1px solid var(--border-subtle)', borderColor: '#454548', backgroundColor: '#363638', px: '0.875rem', py: '0.375rem', fontSize: 'var(--fs-base)', color: 'var(--text-primary)', '&:hover': { backgroundColor: '#424245' } }}
                  >
                    <Box component="span">重新加载</Box>
                    <RefreshCw size={ICON_SM} />
                  </ButtonBase>
                </Box>
              ) : (
                <>
                  <Box sx={{ display: 'flex', flexShrink: 0, alignItems: 'center', justifyContent: 'space-between', mb: '0.75rem' }}>
                    <Box sx={{ display: 'flex', minWidth: 0, alignItems: 'center', gap: '0.5rem', fontSize: 'var(--fs-base)', color: 'var(--text-secondary)' }}>
                      <Smartphone size={ICON_MD} />
                      <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        设备 {androidStatus?.device.name || androidDevices[0]?.name}
                      </Box>
                    </Box>
                    <ButtonBase
                      type="button"
                      disabled={androidLoading}
                      onClick={() => void refreshAndroidDevices()}
                      title="重新检测"
                      sx={{ display: 'inline-flex', height: 28, width: 28, cursor: 'pointer', alignItems: 'center', justifyContent: 'center', borderRadius: '4px', color: 'var(--text-secondary)', '&:hover': { backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' } }}
                    >
                      <RefreshCw size={ICON_SM} />
                    </ButtonBase>
                  </Box>
                  <Box sx={{ display: 'grid', flex: '1 1 0%', minHeight: 0, gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                    {[
                      {
                        key: 'system',
                        title: '系统证书',
                        known: Boolean(androidStatus?.systemKnown),
                        installed: Boolean(androidStatus?.systemInstalled),
                        message: androidStatus?.systemMessage || '未知证书安装状态',
                        actionLabel: androidStatus?.rootKnown && !androidStatus.rooted ? '未Root设备' : androidStatus?.systemInstalled ? '已安装' : '需要Root',
                        actionDisabled: true,
                        actionIcon: <Lock size={ICON_SM} />,
                      },
                      {
                        key: 'user',
                        title: '用户证书',
                        known: Boolean(androidStatus?.userKnown),
                        installed: Boolean(androidStatus?.userInstalled),
                        message: androidStatus?.userMessage || '未知证书安装状态',
                        actionLabel: '查看指引',
                        actionDisabled: false,
                        actionIcon: <ExternalLink size={ICON_SM} />,
                        onAction: () =>
                          showToast(
                            '用户证书安装：导出 CA → 传到手机 → 设置中安装。Android 7+ 普通 App 仍可能不信任用户证书，调试建议配合系统证书/Magisk。'
                          ),
                      },
                    ].map((card) => (
                      <Box
                        key={card.key}
                        sx={{
                          display: 'flex',
                          flexDirection: 'column',
                          borderRadius: '8px',
                          border: '1px solid var(--border-subtle)',
                          borderColor: '#3d3d3f',
                          backgroundColor: '#262628',
                          overflow: 'hidden',
                        }}
                      >
                        <Box sx={{ px: '0.875rem', py: '0.625rem', fontSize: 'var(--fs-lg)', fontWeight: 500, color: 'var(--text-primary)', borderBottom: '1px solid #343436' }}>
                          {card.title}
                        </Box>
                        <Box sx={{ display: 'flex', flex: '1 1 0%', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', px: '0.75rem', py: '1.25rem' }}>
                          {card.installed ? (
                            <CheckCircle2 size={44} style={{ color: 'var(--askable-green)' }} strokeWidth={2} />
                          ) : (
                            <HelpCircle size={44} style={{ color: 'var(--warn-yellow)' }} strokeWidth={2} />
                          )}
                          <Box sx={{ mt: '0.75rem', fontSize: 'var(--fs-lg)', fontWeight: 500, color: 'var(--text-primary)', textAlign: 'center' }}>
                            {card.message}
                          </Box>
                        </Box>
                        <Box sx={{ p: '0.75rem' }}>
                          <ButtonBase
                            type="button"
                            disabled={card.actionDisabled}
                            onClick={card.onAction}
                            sx={{
                              display: 'inline-flex',
                              width: '100%',
                              cursor: card.actionDisabled ? 'default' : 'pointer',
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: '0.375rem',
                              borderRadius: '5px',
                              border: '1px solid #454548',
                              backgroundColor: '#363638',
                              px: '0.75rem',
                              py: '0.5rem',
                              fontSize: 'var(--fs-base)',
                              color: 'var(--text-primary)',
                              '&:hover': card.actionDisabled ? undefined : { backgroundColor: '#424245' },
                              '&.Mui-disabled': { opacity: 0.55, color: 'var(--text-secondary)' },
                            }}
                          >
                            {card.actionIcon}
                            <Box component="span">{card.actionLabel}</Box>
                          </ButtonBase>
                        </Box>
                      </Box>
                    ))}
                  </Box>
                </>
              )}
              {showAdbConfig && (
                <Box sx={{ mt: '0.875rem', flexShrink: 0 }}>
                  <Box sx={{ mb: '0.375rem', fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)' }}>ADB 路径</Box>
                  <Box sx={{ display: 'flex', gap: '0.5rem' }}>
                    <TextInput
                      value={adbPath}
                      onChange={(e) => setAdbPath(e.target.value)}
                      placeholder="例如: ~/Library/Android/sdk/platform-tools/adb"
                      sx={{ height: '2rem', flex: '1 1 0%', borderRadius: '4px', border: '1px solid var(--border-subtle)', borderColor: '#454548', backgroundColor: '#212122', px: '0.625rem', fontSize: 'var(--fs-base)', color: 'var(--text-primary)', outline: 'none', '&:focus': { borderColor: 'var(--accent)' } }}
                    />
                    <ButtonBase
                      type="button"
                      onClick={() => void refreshAndroidDevices(adbPath)}
                      sx={{ flexShrink: 0, borderRadius: '4px', border: '1px solid #454548', backgroundColor: '#363638', px: '0.75rem', fontSize: 'var(--fs-base)', color: 'var(--text-primary)', '&:hover': { backgroundColor: '#424245' } }}
                    >
                      应用
                    </ButtonBase>
                  </Box>
                </Box>
              )}
            </Box>
          ) : platform === 'iOS' ? (
            <Scrollbar scrollX={false} defer={false} sx={{ display: 'flex', flex: '1 1 0%', flexDirection: 'column', gap: '0.75rem', px: '1.5rem', py: '1rem' }}>
              <Box>
                <Box sx={{ fontSize: 'var(--fs-lg)', fontWeight: 500, color: 'var(--text-primary)' }}>1. 在iOS设备上配置Wifi代理</Box>
                <Box sx={{ mt: '0.125rem', fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)' }}>
                  保持手机和PC连接在同一个局域网，选择iOS设备当前连接的Wi-Fi并设置为手动代理。
                </Box>
                <Box sx={{ mt: '0.5rem', borderRadius: '6px', border: '1px solid var(--border-subtle)', borderColor: '#3d3d3f', backgroundColor: '#141415', px: '1rem', py: '0.625rem', fontSize: 'var(--fs-base)' }}>
                  <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid var(--border-subtle)', borderColor: '#2a2a2c', py: '0.25rem' }}>
                    <Box component="span" sx={{ color: 'var(--text-secondary)' }}>服务器</Box>
                    <Box component="span" sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', color: '#ef4444' }}>{proxyStatus.host}</Box>
                  </Box>
                  <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', py: '0.25rem' }}>
                    <Box component="span" sx={{ color: 'var(--text-secondary)' }}>端口</Box>
                    <Box component="span" sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', color: '#ef4444' }}>{proxyStatus.port}</Box>
                  </Box>
                </Box>
              </Box>
              <Box>
                <Box sx={{ fontSize: 'var(--fs-lg)', fontWeight: 500, color: 'var(--text-primary)' }}>2. 在iOS设备上下载CA证书</Box>
                <Box sx={{ mt: '0.25rem', display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: 'var(--fs-base)', color: 'var(--text-secondary)' }}>
                  <Box component="span">手机浏览器打开下载链接:</Box>
                  <Box component="span" sx={{ color: 'var(--accent)' }}>Askable Proxy CA（本机导出）</Box>
                  <ButtonBase
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText('Askable Proxy CA（本机导出）');
                      showToast('已复制证书下载链接');
                    }}
                    sx={{ cursor: 'pointer', borderRadius: '0.25rem', p: '0.25rem', color: 'var(--text-secondary)', '&:hover': { backgroundColor: '#38383a', color: 'var(--text-primary)' } }}
                    title="复制链接"
                  >
                    <Copy size={ICON_SM} />
                  </ButtonBase>
                </Box>
                <Box sx={{ mt: '0.125rem', fontSize: 'var(--fs-sm)', color: 'var(--text-muted)' }}>
                  如果这一步无法成功，请点击左下角手动导出证书并拷贝到iOS设备上。
                </Box>
              </Box>
              <Box>
                <Box sx={{ fontSize: 'var(--fs-lg)', fontWeight: 500, color: 'var(--text-primary)' }}>3. 在iOS设备上安装CA证书</Box>
                <Box sx={{ mt: '0.125rem', fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)' }}>
                  3.1 安装操作步骤：设置 -&gt; 已下载描述文件 -&gt; 选择文件 -&gt; 安装。并在“关于本机 -&gt; 证书信任设置”中开启完全信任。
                </Box>
              </Box>
            </Scrollbar>
          ) : platform === 'Firefox' ? (
            <Scrollbar scrollX={false} defer={false} sx={{ display: 'flex', flex: '1 1 0%', flexDirection: 'column', gap: '0.75rem', px: '1.5rem', py: '1rem' }}>
              <Box sx={{ fontSize: 'var(--fs-base)', color: 'var(--text-secondary)' }}>
                ⓘ Firefox浏览器内置了自己的证书系统，需要手动安装证书。
              </Box>
              <Box>
                <Box sx={{ fontSize: 'var(--fs-lg)', fontWeight: 500, color: 'var(--text-primary)' }}>
                  1. 导出 Askable Proxy CA 证书文件
                </Box>
                <ButtonBase
                  type="button"
                  onClick={downloadCert}
                  sx={{ mt: '0.25rem', cursor: 'pointer', fontSize: 'var(--fs-base)', color: 'var(--accent)', textDecoration: 'underline', textUnderlineOffset: '4px', '&:hover': { filter: 'brightness(110%)' } }}
                >
                  askable-ca.crt
                </ButtonBase>
              </Box>
              <Box>
                <Box sx={{ fontSize: 'var(--fs-lg)', fontWeight: 500, color: 'var(--text-primary)' }}>
                  2. 安装 Askable Proxy CA 证书文件到 Firefox浏览器
                </Box>
                <Box sx={{ mt: '0.25rem', fontSize: 'var(--fs-base)', color: 'var(--text-secondary)' }}>
                  2.1 在浏览器中输入下面地址打开 Privacy &amp; Security。
                </Box>
                <Box sx={{ mt: '0.375rem', display: 'inline-flex', alignItems: 'center', gap: '0.75rem', borderRadius: '5px', border: '1px solid var(--border-subtle)', borderColor: '#3d3d3f', backgroundColor: '#222223', px: '0.75rem', py: '0.375rem', fontSize: 'var(--fs-base)' }}>
                  <Box component="span" sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', color: 'var(--text-primary)' }}>firefox://settings/certificates</Box>
                  <ButtonBase
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText('firefox://settings/certificates');
                      showToast('已复制 Firefox 证书设置地址');
                    }}
                    sx={{ cursor: 'pointer', color: 'var(--text-secondary)', '&:hover': { color: 'var(--text-primary)' } }}
                    title="复制"
                  >
                    <Copy size={ICON_SM} />
                  </ButtonBase>
                </Box>
                <Box sx={{ mt: '0.5rem', fontSize: 'var(--fs-base)', color: 'var(--text-secondary)' }}>
                  2.2 打开 Certificates -&gt; View Certificates -&gt; Authorities -&gt; Import 并选择第一步导出的证书文件。
                </Box>
              </Box>
            </Scrollbar>
          ) : platform === 'Magisk' ? (
            <Scrollbar scrollX={false} defer={false} sx={{ display: 'flex', flex: '1 1 0%', flexDirection: 'column', gap: '0.75rem', px: '1.5rem', py: '1rem' }}>
              <Box sx={{ fontSize: 'var(--fs-base)', lineHeight: 'elaxe', color: 'var(--text-secondary)' }}>
                ⓘ 适用于已经刷入Magisk环境的Android设备，使用Magisk安装证书到系统证书目录。
                <Box component="span" sx={{ color: 'var(--accent)' }}>支持Magisk和KernelSU。</Box>
              </Box>
              <Box>
                <Box sx={{ fontSize: 'var(--fs-lg)', fontWeight: 500, color: 'var(--text-primary)' }}>1. 下载Magisk模块</Box>
                <ButtonBase
                  type="button"
                  onClick={downloadCert}
                  sx={{ mt: '0.25rem', cursor: 'pointer', fontSize: 'var(--fs-base)', color: 'var(--accent)', textDecoration: 'underline', textUnderlineOffset: '4px', '&:hover': { filter: 'brightness(110%)' } }}
                >
                  askable-magisk.zip
                </ButtonBase>
              </Box>
              <Box>
                <Box sx={{ fontSize: 'var(--fs-lg)', fontWeight: 500, color: 'var(--text-primary)' }}>2. 安装Magisk模块</Box>
                <Box sx={{ mt: '0.25rem', fontSize: 'var(--fs-sm)', lineHeight: 'elaxe', color: 'var(--text-secondary)' }}>
                  模块中已经自动集成了当前证书，直接使用即可。如果您有安装其他证书相关模块，请先卸载或禁用，防止造成冲突。
                </Box>
                <Box sx={{ mt: '0.625rem', borderRadius: '6px', border: '1px solid var(--border-subtle)', borderColor: '#3d3d3f', backgroundColor: '#1e1e1f', p: '0.875rem' }}>
                  <Box sx={{ fontSize: 'var(--fs-lg)', fontWeight: 600, color: '#ffffff' }}>Askable Certificate Installer</Box>
                  <Box sx={{ fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)' }}>v1.0 by Askable</Box>
                  <Box sx={{ mt: '0.625rem', fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)' }}>
                    Install Askable CA certificate into System CA Store.
                  </Box>
                </Box>
              </Box>
            </Scrollbar>
          ) : (
            <Box sx={{ display: 'flex', flex: '1 1 0%', flexDirection: 'column', justifyContent: 'space-between', px: '1.5rem', py: '1.25rem' }}>
              <Box sx={{ display: 'flex', flex: '1 1 0%', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
                <HelpCircle size={44} style={{ color: 'var(--warn-yellow)' }} strokeWidth={2} />
                <Box sx={{ mt: '0.75rem', fontSize: 'var(--fs-xl)', fontWeight: 500, color: 'var(--text-primary)' }}>未知证书安装状态</Box>
              </Box>
              <Box>
                <Box sx={{ mb: '0.375rem', fontSize: 'var(--fs-base)', color: 'var(--text-secondary)' }}>Java安装路径</Box>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.5rem', borderRadius: '5px', border: '1px solid var(--border-subtle)', borderColor: '#454548', backgroundColor: '#212122', px: '0.75rem', py: '0.375rem' }}>
                  <TextInput
                    value={javaHome}
                    onChange={(e) => setJavaHome(e.target.value)}
                    placeholder="Java安装路径"
                    sx={{ minWidth: 0, flex: '1 1 0%', backgroundColor: 'transparent', fontSize: 'var(--fs-base)', color: 'var(--text-primary)', outline: 'none', '&::placeholder': { color: 'var(--text-muted)' } }}
                  />
                  <ButtonBase
                    type="button"
                    onClick={() =>
                      showToast(
                        info?.path
                          ? `请执行: keytool -import -trustcacerts -alias askable -file "${info.path}" -keystore $JAVA_HOME/lib/security/cacerts`
                          : '请先填写 JAVA_HOME 安装路径'
                      )
                    }
                    sx={{ cursor: 'pointer', color: 'var(--text-secondary)', '&:hover': { color: 'var(--text-primary)' } }}
                    title="查看导入命令"
                  >
                    <Folder size={ICON_SM} />
                  </ButtonBase>
                </Box>
              </Box>
            </Box>
          )}
    </AskableModal>
  );
};

export const SettingsModal: React.FC = () => {
  const open = useAppStore((s) => s.settingsModalOpen);
  const setOpen = useAppStore((s) => s.setSettingsModalOpen);
  const prefs = useAppStore((s) => s.prefs);
  const updatePrefs = useAppStore((s) => s.updatePrefs);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent sx={{ width: '480px' }}>
        <DialogHeader>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Palette size={ICON_MD} style={{ color: 'var(--accent)' }} />
            <DialogTitle>外观与偏好设置</DialogTitle>
          </Box>
        </DialogHeader>

        <Box sx={{ display: 'flex', flexDirection: 'column', gap: '1rem', p: '1rem' }}>
          <Box>
            <Box sx={{ mb: '0.5rem', fontWeight: 600 }}>主题模式</Box>
            <Box sx={{ display: 'flex', gap: '0.625rem' }}>
              {(['dark', 'light'] as const).map((mode) => (
                <ButtonBase
                  key={mode}
                  type="button"
                  onClick={() => void updatePrefs({ themeMode: mode })}
                  sx={[{ height: '2.25rem', flex: '1 1 0%', borderRadius: '6px', fontWeight: 600, cursor: 'pointer' }, mode === 'dark' ? { backgroundColor: '#1c1e21', color: '#ffffff' } : { backgroundColor: '#f8f9fa', color: '#111827' }, prefs.themeMode === mode ? { borderWidth: '2px', borderStyle: 'solid', borderColor: 'var(--accent)' } : { border: '1px solid var(--border-subtle)', borderColor: 'var(--border-subtle)' }]}
                >
                  {mode === 'dark' ? '暗色主题 (Dark)' : '亮色主题 (Light)'}
                </ButtonBase>
              ))}
            </Box>
          </Box>

          <Box>
            <Box sx={{ mb: '0.5rem', fontWeight: 600 }}>11 种强调色</Box>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: '0.625rem' }}>
              {ACCENT_PRESETS.map((p) => {
                const active = prefs.accentColor.toLowerCase() === p.color.toLowerCase();
                return (
                  <ButtonBase
                    key={p.color}
                    type="button"
                    title={p.name}
                    onClick={() => void updatePrefs({ accentColor: p.color })}
                    sx={{
                      display: 'inline-flex',
                      height: 28,
                      width: 28,
                      cursor: 'pointer',
                      alignItems: 'center',
                      justifyContent: 'center',
                      borderRadius: '9999px',
                      border: '2px solid',
                      borderColor: active ? '#ffffff' : 'transparent',
                    }}
                    style={{
                      background: p.color,
                      boxShadow: active ? `0 0 0 2px ${p.color}` : 'none',
                    }}
                  >
                    {active && <CheckCircle2 size={ICON_SM} color="#fff" />}
                  </ButtonBase>
                );
              })}
            </Box>
          </Box>
        </Box>
      </DialogContent>
    </Dialog>
  );
};

export const CommandPaletteModal: React.FC = () => {
  const open = useAppStore((s) => s.commandPaletteOpen);
  const setOpen = useAppStore((s) => s.setCommandPaletteOpen);
  const openNewRestTab = useAppStore((s) => s.openNewRestTab);
  const openRewriteManager = useAppStore((s) => s.openRewriteManager);
  const setCAModalOpen = useAppStore((s) => s.setCAModalOpen);
  const setPortModalOpen = useAppStore((s) => s.setPortModalOpen);
  const setMcpModalOpen = useAppStore((s) => s.setMcpModalOpen);
  const setQuickbarModalOpen = useAppStore((s) => s.setQuickbarModalOpen);
  const setInterceptionModalTab = useAppStore((s) => s.setInterceptionModalTab);
  const setSettingsModalOpen = useAppStore((s) => s.setSettingsModalOpen);
  const toggleSystemProxy = useAppStore((s) => s.toggleSystemProxy);
  const toggleSplitDirection = useAppStore((s) => s.toggleSplitDirection);
  const clearTraffic = useAppStore((s) => s.clearTraffic);
  const toggleRecording = useAppStore((s) => s.toggleRecording);

  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIdx(0);
    }
  }, [open]);

  const commands = useMemo(
    () => [
      {
        id: 'new_http',
        title: '新建 HTTP 请求',
        badge: 'API',
        desc: '打开新的 REST API Composer 标签页',
        icon: <Plus size={ICON_MD} />,
        run: () => openNewRestTab(),
      },
      {
        id: 'mcp',
        title: '配置MCP服务器',
        badge: '工具',
        desc: '查看或管理已连接的 Askable MCP 服务器实例',
        icon: <AskableGlyph code={GLYPH.MCP_LINK} size={ICON_MD} />,
        run: () => setMcpModalOpen(true),
      },
      {
        id: 'quickbar',
        title: '自定义快捷栏',
        badge: '视图',
        desc: '配置顶部控制胶囊右侧显示的功能快捷入口',
        icon: <LayoutTemplate size={ICON_MD} />,
        run: () => setQuickbarModalOpen(true),
      },
      {
        id: 'rewrite',
        title: '重写规则管理器',
        badge: '规则',
        desc: '配置重定向、替换与修改请求/响应规则',
        icon: <Wand2 size={ICON_MD} />,
        run: () => openRewriteManager(),
      },
      {
        id: 'breakpoint',
        title: '断点拦截',
        badge: '调试',
        desc: '配置请求/响应断点并实时修改放行或中止流量',
        icon: <Bug size={ICON_MD} />,
        run: () => setInterceptionModalTab('breakpoint'),
      },
      {
        id: 'gateway',
        title: '网关 / 访问控制',
        badge: '规则',
        desc: '拦截或放行匹配 URL 的 HTTP/HTTPS/SOCKS5 流量',
        icon: <ShieldCheck size={ICON_MD} />,
        run: () => setInterceptionModalTab('gateway'),
      },
      {
        id: 'mirror',
        title: '镜像 / 反向代理',
        badge: '规则',
        desc: '将线上域名流量映射转发到本地调试服务',
        icon: <Columns2 size={ICON_MD} />,
        run: () => setInterceptionModalTab('mirror'),
      },
      {
        id: 'throttle',
        title: '网络限制 (弱网模拟)',
        badge: '网络',
        desc: '模拟延迟与上下行带宽限速',
        icon: <Gauge size={ICON_MD} />,
        run: () => setInterceptionModalTab('throttle'),
      },
      {
        id: 'proxy_chain',
        title: '二级代理配置',
        badge: '代理',
        desc: '配置上游 HTTP / SOCKS5 级联代理',
        icon: <Plane size={ICON_MD} />,
        run: () => setInterceptionModalTab('proxy_chain'),
      },
      {
        id: 'sysproxy',
        title: '切换系统代理',
        badge: '代理',
        desc: '开启或关闭系统 HTTP/HTTPS 代理接管',
        icon: <Play size={ICON_MD} />,
        run: () => void toggleSystemProxy(),
      },
      {
        id: 'port',
        title: '修改端口号',
        badge: '代理',
        desc: '更改 Askable 本地 HTTP/HTTPS 代理监听端口',
        icon: <RefreshCw size={ICON_MD} />,
        run: () => setPortModalOpen(true),
      },
      {
        id: 'cert',
        title: '安装证书',
        badge: '证书',
        desc: '查看或安装 Askable Root CA 到系统/Android/iOS',
        icon: <Shield size={ICON_MD} />,
        run: () => setCAModalOpen(true),
      },
      {
        id: 'layout',
        title: '切换分栏布局',
        badge: '视图',
        desc: '在左右分栏与上下分栏视图之间切换',
        icon: <Columns2 size={ICON_MD} />,
        run: () => void toggleSplitDirection(),
      },
      {
        id: 'recording',
        title: '切换录制抓包状态',
        badge: '调试',
        desc: '暂停或恢复向列表写入新的捕获记录',
        icon: <Play size={ICON_MD} />,
        run: () => void toggleRecording(),
      },
      {
        id: 'clear',
        title: '清空当前捕获列表',
        badge: '调试',
        desc: '移除当前会话中的所有已捕获请求',
        icon: <Trash2 size={ICON_MD} />,
        run: () => void clearTraffic(),
      },
      {
        id: 'settings',
        title: '设置',
        badge: '设置',
        desc: '调整主题、11 种强调色及工作台设置',
        icon: <Palette size={ICON_MD} />,
        run: () => setSettingsModalOpen(true),
      },
    ],
    [
      clearTraffic,
      openNewRestTab,
      openRewriteManager,
      setCAModalOpen,
      setMcpModalOpen,
      setPortModalOpen,
      setInterceptionModalTab,
      setQuickbarModalOpen,
      setSettingsModalOpen,
      toggleRecording,
      toggleSplitDirection,
      toggleSystemProxy,
    ]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    return commands.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.desc.toLowerCase().includes(q) ||
        c.badge.toLowerCase().includes(q)
    );
  }, [commands, query]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent hideClose sx={{ width: '540px', gap: '0.625rem', borderColor: 'var(--border-strong)', backgroundColor: '#323232', p: '1rem', boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.55)' }}>
        <TextInput
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActiveIdx((i) => Math.min(i + 1, Math.max(0, filtered.length - 1)));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActiveIdx((i) => Math.max(i - 1, 0));
            } else if (e.key === 'Enter' && filtered[activeIdx]) {
              filtered[activeIdx].run();
              setOpen(false);
            }
          }}
          placeholder="搜索 API、工具、规则等"
          sx={{ height: '40px', width: '100%', borderRadius: '6px', border: '1px solid var(--border-subtle)', borderColor: 'var(--accent)', backgroundColor: '#2a2a2b', px: '0.875rem', fontSize: 'var(--fs-lg)', color: 'var(--text-primary)', outline: 'none', '&::placeholder': { color: 'var(--text-muted)' } }}
        />
        <Scrollbar scrollX={false} defer={false} sx={{ display: 'flex', maxHeight: '456px', flexDirection: 'column', gap: '0.5rem' }}>
          {filtered.length === 0 ? (
            <Box sx={{ py: '2rem', textAlign: 'center', fontSize: 'var(--fs-base)', color: 'var(--text-muted)' }}>无匹配命令</Box>
          ) : (
            filtered.map((cmd, i) => (
              <ButtonBase
                key={cmd.id}
                type="button"
                onMouseEnter={() => setActiveIdx(i)}
                onClick={() => {
                  cmd.run();
                  setOpen(false);
                }}
                sx={[{ display: 'flex', width: '100%', cursor: 'pointer', alignItems: 'center', gap: '0.75rem', borderRadius: '6px', border: '1px solid var(--border-subtle)', px: '0.875rem', py: '0.625rem', textAlign: 'left', transition: 'background-color 150ms, border-color 150ms, color 150ms, fill 150ms, stroke 150ms' }, i === activeIdx ? { borderColor: 'var(--accent)', backgroundColor: '#282829' } : { borderColor: 'var(--border-subtle)', backgroundColor: '#282829', '&:hover': { borderColor: 'var(--border-strong)' } }]}
              >
                <Box component="span" sx={{ display: 'flex', width: '1.25rem', flexShrink: 0, alignItems: 'center', justifyContent: 'center', color: 'var(--text-primary)' }}>
                  {cmd.icon}
                </Box>
                <Box sx={{ minWidth: 0, flex: '1 1 0%' }}>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: 'var(--fs-lg)', fontWeight: 500, color: 'var(--text-primary)' }}>
                    <Box component="span">{cmd.title}</Box>
                    <Box component="span" sx={{ borderRadius: '4px', backgroundColor: '#3a3a3c', px: '0.375rem', py: '0.125rem', fontSize: 'var(--fs-xs)', fontWeight: 400, color: 'var(--text-secondary)' }}>
                      {cmd.badge}
                    </Box>
                  </Box>
                  <Box sx={{ mt: '0.125rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)' }}>{cmd.desc}</Box>
                </Box>
              </ButtonBase>
            ))
          )}
        </Scrollbar>
      </DialogContent>
    </Dialog>
  );
};

export const MCPClientsModal: React.FC = () => {
  const open = useAppStore((s) => s.mcpModalOpen);
  const setOpen = useAppStore((s) => s.setMcpModalOpen);
  const mcpClients = useAppStore((s) => s.mcpClients);
  const removeMcpClient = useAppStore((s) => s.removeMcpClient);

  return (
    <AskableModal
      open={open}
      onOpenChange={setOpen}
      title="MCP客户端"
      width={500}
      height={500}
      bodySx={{ gap: '0.625rem', overflowY: 'auto', border: '1px solid #464646', p: '0.75rem', '&::-webkit-scrollbar-thumb': { background: 'transparent' }, '&:hover::-webkit-scrollbar-thumb': { background: 'rgba(160, 160, 160, 0.25)' } }}
      footerRight={
        <AskableModalActionButton onClick={() => setOpen(false)}>关闭</AskableModalActionButton>
      }
    >
      {mcpClients.length === 0 ? (
        <Box sx={{ display: 'flex', flex: '1 1 0%', alignItems: 'center', justifyContent: 'center', fontSize: 'var(--fs-lg)', color: 'var(--text-secondary)' }}>
          没有连接上的客户端
        </Box>
      ) : (
        mcpClients.map((client) => (
          <Box
            key={client.id}
            sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', borderRadius: '6px', border: '1px solid var(--border-subtle)', borderColor: '#464646', backgroundColor: '#363638', px: '0.875rem', py: '0.75rem' }}
          >
            <Box sx={{ display: 'flex', minWidth: 0, alignItems: 'center', gap: '0.75rem' }}>
              <Box sx={{ display: 'flex', height: '2.25rem', width: '2.25rem', flexShrink: 0, flexDirection: 'column', overflow: 'hidden', borderRadius: '5px', border: '1px solid var(--border-subtle)', borderColor: 'rgba(255, 255, 255, 0.1)', backgroundColor: '#3d3d40' }}>
                <Box sx={{ height: '7px', width: '100%', backgroundColor: 'var(--askable-green)' }} />
                <Box sx={{ display: 'flex', flex: '1 1 0%', alignItems: 'center', justifyContent: 'center', fontFamily: 'var(--font-mono)', fontSize: 'var(--fs-sm)', fontWeight: 600, color: '#ffffff' }}>
                  &gt;_
                </Box>
              </Box>
              <Box sx={{ minWidth: 0 }}>
                <Box sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 'var(--fs-lg)', fontWeight: 500, color: 'var(--text-primary)' }}>
                  {client.name}
                </Box>
                <Box sx={{ mt: '0.25rem', display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)' }}>
                  <Box component="span" sx={{ borderRadius: '0.25rem', backgroundColor: 'var(--askable-green)', px: '0.375rem', py: '1px', fontSize: 'var(--fs-xs)', fontWeight: 500, color: '#1b1b1c' }}>
                    {client.transport}
                  </Box>
                  <Box component="span">连接于：{client.connectedAt}</Box>
                </Box>
              </Box>
            </Box>
            <ButtonBase
              type="button"
              title="断开连接"
              onClick={() => removeMcpClient(client.id)}
              sx={{ cursor: 'pointer', borderRadius: '0.25rem', p: '0.375rem', color: 'var(--text-secondary)', '&:hover': { backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' } }}
            >
              <Unlink2 size={ICON_SM} />
            </ButtonBase>
          </Box>
        ))
      )}
    </AskableModal>
  );
};

export const EditReplayModal: React.FC = () => {
  const rec = useAppStore((s) => s.editReplayRecord);
  const setRec = useAppStore((s) => s.setEditReplayRecord);
  const replayEdited = useAppStore((s) => s.replayEdited);

  const [method, setMethod] = useState('GET');
  const [url, setUrl] = useState('');
  const [headersText, setHeadersText] = useState('');
  const [body, setBody] = useState('');

  useEffect(() => {
    if (!rec) return;
    setMethod(rec.method || 'GET');
    setUrl(rec.url || '');
    setHeadersText((rec.reqHeaders ?? []).map((h) => `${h.key}: ${h.value}`).join('\n'));
    setBody(rec.reqBodyText ?? '');
  }, [rec]);

  const handleSend = async () => {
    const headers = headersText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const idx = line.indexOf(':');
        if (idx <= 0) return { key: line, value: '' };
        return { key: line.slice(0, idx).trim(), value: line.slice(idx + 1).trim() };
      });
    await replayEdited(method, url, headers, body);
  };

  return (
    <Dialog open={Boolean(rec)} onOpenChange={(o) => !o && setRec(null)}>
      <DialogContent sx={{ width: '620px' }}>
        <DialogHeader>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Send size={ICON_SM} style={{ color: 'var(--accent)' }} />
            <DialogTitle>编辑并重发请求</DialogTitle>
          </Box>
        </DialogHeader>
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', p: '1rem' }}>
          <Box sx={{ display: 'flex', gap: '0.5rem' }}>
            <Select value={method} onValueChange={setMethod}>
              <SelectTrigger
                sx={{ height: '2rem', width: 'auto', flexShrink: 0, borderRadius: '4px', borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-input)', px: '0.5rem', fontSize: 'var(--fs-base)', fontWeight: 600, color: 'var(--accent)' }}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'].map((m) => (
                  <SelectItem key={m} value={m}>
                    {m}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <TextInput
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', height: '2rem', flex: '1 1 0%', borderRadius: '4px', border: '1px solid var(--border-subtle)', borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-input)', px: '0.625rem', fontSize: 'var(--fs-base)', color: 'var(--text-primary)' }}
            />
          </Box>

          <Box>
            <Box sx={{ mb: '0.25rem', fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)' }}>请求头 (每行 Key: Value)</Box>
            <TextArea
              value={headersText}
              onChange={(e) => setHeadersText(e.target.value)}
              rows={5}
              sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', width: '100%', borderRadius: '4px', border: '1px solid var(--border-subtle)', borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-input)', p: '0.5rem', fontSize: 'var(--fs-sm)', color: 'var(--text-primary)' }}
            />
          </Box>

          <Box>
            <Box sx={{ mb: '0.25rem', fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)' }}>请求体</Box>
            <TextArea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              rows={5}
              sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', width: '100%', borderRadius: '4px', border: '1px solid var(--border-subtle)', borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-input)', p: '0.5rem', fontSize: 'var(--fs-sm)', color: 'var(--text-primary)' }}
            />
          </Box>

          <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
            <Button variant="secondary" onClick={() => setRec(null)}>
              取消
            </Button>
            <Button onClick={() => void handleSend()}>发送请求</Button>
          </Box>
        </Box>
      </DialogContent>
    </Dialog>
  );
};

export const NoteModal: React.FC = () => {
  const item = useAppStore((s) => s.noteModalRecord);
  const setItem = useAppStore((s) => s.setNoteModalRecord);
  const setNote = useAppStore((s) => s.setNote);
  const [text, setText] = useState('');

  useEffect(() => {
    if (item) setText(item.note);
  }, [item]);

  const handleSave = async () => {
    if (!item) return;
    await setNote(item.id, text.trim());
    setItem(null);
  };

  return (
    <Dialog open={Boolean(item)} onOpenChange={(o) => !o && setItem(null)}>
      <DialogContent sx={{ width: '420px' }}>
        <DialogHeader>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <MessageSquarePlus size={ICON_SM} style={{ color: 'var(--accent)' }} />
            <DialogTitle>添加请求备注</DialogTitle>
          </Box>
        </DialogHeader>
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', p: '1rem' }}>
          <TextArea
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                void handleSave();
              }
            }}
            rows={4}
            placeholder="输入备注说明，支持通过“备注”过滤条件检索..."
            sx={{ width: '100%', borderRadius: '4px', border: '1px solid var(--border-subtle)', borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-input)', p: '0.625rem', fontSize: 'var(--fs-base)', color: 'var(--text-primary)' }}
          />
          <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
            <Button variant="secondary" onClick={() => setItem(null)}>
              取消
            </Button>
            <Button onClick={() => void handleSave()}>保存</Button>
          </Box>
        </Box>
      </DialogContent>
    </Dialog>
  );
};

function parseBookmarkPattern(raw: string): { host: string; path: string } {
  const pattern = raw.trim();
  if (!pattern) return { host: '', path: '' };
  const i = pattern.indexOf('/');
  if (i < 0) return { host: pattern, path: '' };
  return { host: pattern.slice(0, i), path: pattern.slice(i) };
}

/** 官方「添加书签」：书签* + 添加至（大列表选文件夹，右上角新建文件夹）. */
export const AddBookmarkModal: React.FC = () => {
  const modal = useAppStore((s) => s.addBookmarkModal);
  const close = useAppStore((s) => s.closeAddBookmarkModal);
  const addBookmark = useAppStore((s) => s.addBookmark);
  const createBookmarkFolder = useAppStore((s) => s.createBookmarkFolder);
  const folders = useAppStore((s) => s.workbench.bookmarks ?? []);
  const [pattern, setPattern] = useState('');
  const [folderId, setFolderId] = useState('pinned');
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const newFolderInputRef = React.useRef<HTMLInputElement | null>(null);

  const open = Boolean(modal);
  const canSubmit = pattern.trim().length > 0 && Boolean(folderId);
  const folderList =
    folders.length > 0
      ? folders
      : [{ id: 'pinned', name: '我的书签', count: 0, isDefault: true }];

  useEffect(() => {
    if (!modal) {
      setPattern('');
      setCreatingFolder(false);
      return;
    }
    setPattern(modal.initialPattern);
    const list = useAppStore.getState().workbench.bookmarks ?? [];
    const def =
      list.find((f) => f.isDefault || f.id === 'pinned')?.id ?? list[0]?.id ?? 'pinned';
    setFolderId(def);
    setCreatingFolder(false);
    setNewFolderName('');
  }, [modal]);

  useEffect(() => {
    if (creatingFolder) {
      window.setTimeout(() => newFolderInputRef.current?.focus(), 0);
    }
  }, [creatingFolder]);

  const handleAdd = async () => {
    if (!modal || !canSubmit) return;
    const { host, path } = parseBookmarkPattern(pattern);
    if (!host) return;
    await addBookmark(folderId, host, path);
    close();
  };

  const handleCreateFolder = async () => {
    const name = newFolderName.trim();
    if (!name) return;
    const id = await createBookmarkFolder(name);
    if (id) setFolderId(id);
    setCreatingFolder(false);
    setNewFolderName('');
  };

  const fieldInputSx = {
    boxSizing: 'border-box' as const,
    height: '34px',
    width: '100%',
    borderRadius: '5px',
    border: '1px solid #464648 !important',
    backgroundColor: '#242426',
    px: '12px',
    fontSize: 'var(--fs-lg)',
    color: 'var(--text-primary)',
    outline: 'none',
    '&:focus': { borderColor: 'var(--accent) !important' },
  };

  return (
    <AskableModal
      open={open}
      onOpenChange={(o) => {
        if (!o) {
          setCreatingFolder(false);
          close();
        }
      }}
      title="添加书签"
      width={500}
      inset={false}
      footerRight={
        <>
          <AskableModalActionButton onClick={close}>取消</AskableModalActionButton>
          <AskableModalActionButton disabled={!canSubmit} onClick={() => void handleAdd()}>
            添加
          </AskableModalActionButton>
        </>
      }
    >
      <Box sx={{ position: 'relative', display: 'flex', flexDirection: 'column', gap: '14px', px: '20px', pb: '8px', pt: '4px' }}>
        <Box>
          <Box
            component="label"
            sx={{
              display: 'block',
              mb: '6px',
              fontSize: 'var(--fs-base)',
              color: 'var(--text-secondary)',
            }}
          >
            书签{' '}
            <Box component="span" sx={{ color: '#f87171' }}>
              *
            </Box>
          </Box>
          <TextInput
            autoFocus
            value={pattern}
            placeholder={modal?.kind === 'path' ? 'example.com/api/v1' : 'example.com'}
            onChange={(e) => setPattern(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && canSubmit && !creatingFolder) void handleAdd();
            }}
            sx={fieldInputSx}
          />
        </Box>

        <Box>
          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              mb: '6px',
              minHeight: 22,
            }}
          >
            <Box component="span" sx={{ fontSize: 'var(--fs-base)', color: 'var(--text-secondary)' }}>
              添加至
            </Box>
            <ButtonBase
              disableRipple
              title="新建文件夹"
              onClick={() => {
                setNewFolderName('');
                setCreatingFolder(true);
              }}
              sx={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: 28,
                height: 28,
                borderRadius: '4px',
                color: 'var(--text-secondary)',
                '&:hover': { color: 'var(--text-primary)', backgroundColor: 'rgba(255,255,255,0.06)' },
              }}
            >
              <AskableGlyph code={GLYPH.FOLDER_PLUS} size={18} />
            </ButtonBase>
          </Box>

          <Scrollbar
            scrollX={false}
            defer={false}
            sx={{
              height: 220,
              borderRadius: '6px',
              border: '1px solid #424244',
              backgroundColor: '#2B2B2B',
              py: '4px',
            }}
          >
            {folderList.map((folder) => {
              const selected = folder.id === folderId;
              return (
                <ButtonBase
                  key={folder.id}
                  onClick={() => setFolderId(folder.id)}
                  sx={{
                    display: 'flex',
                    width: '100%',
                    alignItems: 'center',
                    gap: '8px',
                    px: '12px',
                    height: 34,
                    textAlign: 'left',
                    color: 'var(--text-primary)',
                    overflow: 'hidden',
                    '&:hover': { backgroundColor: 'var(--bg-hover)' },
                    '.MuiTouchRipple-child': { backgroundColor: 'rgba(255, 255, 255, 0.28)' },
                  }}
                >
                  <AskableGlyph
                    code={GLYPH.BOOKMARK_FOLDER}
                    size={18}
                    sx={{ flexShrink: 0, color: 'var(--text-secondary)' }}
                  />
                  <Box
                    component="span"
                    sx={{
                      flex: 1,
                      fontSize: 'var(--fs-base)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {folder.name}
                  </Box>
                  {selected && (
                    <AskableGlyph
                      code={GLYPH.CHECK}
                      size={ICON_SM}
                      sx={{ flexShrink: 0, color: 'var(--warn-yellow)' }}
                    />
                  )}
                </ButtonBase>
              );
            })}
          </Scrollbar>
        </Box>

        {creatingFolder && (
          <Box
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setCreatingFolder(false);
            }}
            sx={{
              position: 'absolute',
              inset: -4,
              zIndex: 30,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: 'rgba(0, 0, 0, 0.45)',
              borderRadius: '6px',
            }}
          >
            <Box
              role="dialog"
              aria-label="新建文件夹"
              onMouseDown={(e) => e.stopPropagation()}
              sx={{
                width: 360,
                borderRadius: '10px',
                border: '1px solid #48484a',
                backgroundColor: '#363636',
                boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.55)',
                overflow: 'hidden',
              }}
            >
              <Box
                sx={{
                  display: 'flex',
                  height: 52,
                  alignItems: 'center',
                  justifyContent: 'center',
                  px: '16px',
                  fontSize: 'var(--fs-2xl)',
                  fontWeight: 500,
                  color: 'var(--text-primary)',
                }}
              >
                新建文件夹
              </Box>
              <Box sx={{ px: '20px', pb: '8px' }}>
                <Box sx={{ mb: '6px', fontSize: 'var(--fs-base)', color: 'var(--text-secondary)' }}>
                  名称{' '}
                  <Box component="span" sx={{ color: '#f87171' }}>
                    *
                  </Box>
                </Box>
                <TextInput
                  ref={newFolderInputRef}
                  value={newFolderName}
                  placeholder=""
                  onChange={(e) => setNewFolderName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleCreateFolder();
                    if (e.key === 'Escape') setCreatingFolder(false);
                  }}
                  sx={fieldInputSx}
                />
              </Box>
              <Box
                sx={{
                  display: 'flex',
                  height: 48,
                  alignItems: 'center',
                  justifyContent: 'flex-end',
                  gap: '16px',
                  px: '18px',
                }}
              >
                <AskableModalActionButton onClick={() => setCreatingFolder(false)}>
                  取消
                </AskableModalActionButton>
                <AskableModalActionButton
                  disabled={!newFolderName.trim()}
                  onClick={() => void handleCreateFolder()}
                >
                  完成
                </AskableModalActionButton>
              </Box>
            </Box>
          </Box>
        )}
      </Box>
    </AskableModal>
  );
};

/** Official-style 新建书签 / 重命名书签 dialog (host input). */
export const BookmarkHostModal: React.FC = () => {
  const modal = useAppStore((s) => s.bookmarkHostModal);
  const close = useAppStore((s) => s.closeBookmarkHostModal);
  const addBookmarkHost = useAppStore((s) => s.addBookmarkHost);
  const renameBookmarkItem = useAppStore((s) => s.renameBookmarkItem);
  const setFilterQuery = useAppStore((s) => s.setFilterQuery);
  const [value, setValue] = useState('');

  const open = Boolean(modal);
  const isRename = modal?.mode === 'rename';
  const canSubmit = value.trim().length > 0;

  useEffect(() => {
    if (modal) {
      setValue(modal.initialHost ?? '');
    } else {
      setValue('');
    }
  }, [modal]);

  const handleDone = async () => {
    const host = value.trim();
    if (!modal || !host) return;
    if (isRename && modal.itemId) {
      const prevHost = modal.initialHost ?? '';
      await renameBookmarkItem(modal.itemId, host);
      if (prevHost && prevHost.toLowerCase() !== host.toLowerCase()) {
        await setFilterQuery((prev) => {
          const list = prev.selectedBookmarks ?? [];
          if (!list.some((h) => h.toLowerCase() === prevHost.toLowerCase())) return prev;
          return {
            ...prev,
            selectedBookmarks: list.map((h) =>
              h.toLowerCase() === prevHost.toLowerCase() ? host : h
            ),
          };
        });
      }
    } else {
      await addBookmarkHost(modal.folderId, host);
    }
    close();
  };

  return (
    <AskableModal
      open={open}
      onOpenChange={(o) => {
        if (!o) close();
      }}
      title={isRename ? '重命名书签' : '新建书签'}
      width={420}
      inset={false}
      footerRight={
        <>
          <AskableModalActionButton onClick={close}>取消</AskableModalActionButton>
          <AskableModalActionButton disabled={!canSubmit} onClick={() => void handleDone()}>
            完成
          </AskableModalActionButton>
        </>
      }
    >
      <Box sx={{ px: '20px', pb: '8px', pt: '4px' }}>
        <Box sx={{ mb: '6px', fontSize: 'var(--fs-base)', color: 'var(--text-secondary)' }}>
          书签{' '}
          <Box component="span" sx={{ color: '#f87171' }}>
            *
          </Box>
        </Box>
        <TextInput
          autoFocus
          value={value}
          placeholder="example.com"
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && canSubmit) void handleDone();
          }}
          sx={{
            boxSizing: 'border-box',
            height: '34px',
            width: '100%',
            borderRadius: '5px',
            border: '1px solid #464648 !important',
            backgroundColor: '#242426',
            px: '12px',
            fontSize: 'var(--fs-lg)',
            color: 'var(--text-primary)',
            outline: 'none',
            '&:focus': { borderColor: 'var(--accent) !important' },
          }}
        />
      </Box>
    </AskableModal>
  );
};

const PORT_PRESETS = [8000, 8080, 8888, 9000, 9090, 9999];

export const PortModal: React.FC = () => {
  const open = useAppStore((s) => s.portModalOpen);
  const setOpen = useAppStore((s) => s.setPortModalOpen);
  const currentPort = useAppStore((s) => s.proxyStatus.port);
  const setPort = useAppStore((s) => s.setPort);
  const showToast = useAppStore((s) => s.showToast);

  const [value, setValue] = useState(String(currentPort || 9000));

  useEffect(() => {
    if (open) {
      setValue(String(currentPort || 9000));
    }
  }, [open, currentPort]);

  const randomizePort = () => {
    const rnd = Math.floor(10000 + Math.random() * 50000);
    setValue(String(rnd));
  };

  const handleDone = async () => {
    const num = Number(value.trim());
    if (!Number.isInteger(num) || num < 1 || num > 65535) {
      showToast('请输入 1 - 65535 之间的有效端口号');
      return;
    }
    setOpen(false);
    if (num !== currentPort) {
      await setPort(num);
    }
  };

  return (
    <AskableModal
      open={open}
      onOpenChange={setOpen}
      title="修改端口号"
      width={500}
      inset={false}
      footerRight={
        <AskableModalActionButton onClick={() => void handleDone()}>完成</AskableModalActionButton>
      }
    >
      <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', px: '1.5rem', pt: '0.75rem', pb: '0.75rem' }}>
        {/* Centered Port Input + Random Refresh Button matching real Askable */}
        <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
          <TextInput
            autoFocus
            value={value}
            onChange={(e) => setValue(e.target.value.replace(/[^0-9]/g, '').slice(0, 5))}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleDone();
            }}
            sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', height: '42px', width: '108px', borderRadius: '4px', borderWidth: '0.5px', borderStyle: 'solid', borderColor: 'var(--border-strong)', backgroundColor: '#2b2b2b', textAlign: 'center', fontSize: 'var(--fs-3xl)', fontWeight: 500, letterSpacing: '0.05em', color: '#ffffff', outline: 'none', '&:focus': { borderColor: 'var(--accent)' } }}
          />
          <ButtonBase
            type="button"
            title="随机可用端口"
            onClick={randomizePort}
            sx={{ display: 'inline-flex', height: '2rem', width: '2rem', cursor: 'pointer', alignItems: 'center', justifyContent: 'center', borderRadius: '0.25rem', color: 'var(--text-secondary)', '&:hover': { backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' } }}
          >
            <RefreshCw size={ICON_SM} />
          </ButtonBase>
        </Box>

        {/* 6 Preset Port Buttons matching real Askable: 8000 | 8080 | 8888 | 9000 | 9090 | 9999 */}
        <Box sx={{ mt: '1.25rem', display: 'flex', width: '100%', alignItems: 'center', justifyContent: 'center', gap: '0.5rem' }}>
          {PORT_PRESETS.map((p) => {
            const active = Number(value) === p;
            return (
              <ButtonBase
                key={p}
                type="button"
                onClick={() => setValue(String(p))}
                sx={[{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', height: '28px', minWidth: '50px', cursor: 'pointer', borderRadius: '4px', border: '1px solid var(--border-subtle)', px: '0.5rem', fontSize: 'var(--fs-base)', transition: 'background-color 150ms, border-color 150ms, color 150ms, fill 150ms, stroke 150ms' }, active ? { borderColor: 'var(--accent)', backgroundColor: 'var(--accent-soft)', color: 'var(--text-primary)' } : { borderColor: 'var(--border-subtle)', backgroundColor: 'transparent', color: 'var(--text-secondary)', '&:hover': { borderColor: 'var(--border-strong)', color: 'var(--text-primary)' } }]}
              >
                {p}
              </ButtonBase>
            );
          })}
        </Box>
      </Box>
    </AskableModal>
  );
};

interface QuickbarItemDef {
  id: string;
  label: string;
  renderIcon: (size?: number) => React.ReactNode;
}

export const QUICKBAR_ITEMS_CATALOG: QuickbarItemDef[] = [
  { id: 'cert', label: '证书', renderIcon: (size = ICON_LG) => <AskableGlyph code={GLYPH.SHIELD_CERT} size={size} /> },
  { id: 'sysproxy', label: '系统代理', renderIcon: (size = ICON_LG) => <AskableGlyph code={GLYPH.SYSPROXY_GLOBE} size={size} /> },
  { id: 'command', label: '命令面板', renderIcon: (size = ICON_LG) => <AskableGlyph code={GLYPH.COMMAND_KEY} size={size} /> },
  { id: 'mcp', label: 'MCP', renderIcon: (size = ICON_LG) => <AskableGlyph code={GLYPH.MCP_LINK} size={size} /> },
  { id: 'script', label: '脚本', renderIcon: (size = ICON_LG) => <FileCode2 size={size} /> },
  { id: 'breakpoint', label: '断点', renderIcon: (size = ICON_LG) => <Bug size={size} /> },
  { id: 'rewrite', label: '重写', renderIcon: (size = ICON_LG) => <AskableGlyph code={GLYPH.REWRITE_MAGIC} size={size} /> },
  { id: 'gateway', label: '网关', renderIcon: (size = ICON_LG) => <ShieldCheck size={size} /> },
  { id: 'mirror', label: '镜像', renderIcon: (size = ICON_LG) => <Columns2 size={size} /> },
  { id: 'ssl', label: 'SSL代理', renderIcon: (size = ICON_LG) => <LockOpen size={size} /> },
  { id: 'terminal', label: '代理终端', renderIcon: (size = ICON_LG) => <Terminal size={size} /> },
  { id: 'qrcode', label: '设备二维码', renderIcon: (size = ICON_LG) => <QrCode size={size} /> },
  { id: 'turbo', label: '极速模式', renderIcon: (size = ICON_LG) => <Zap size={size} /> },
  { id: 'incognito', label: '无痕模式', renderIcon: (size = ICON_LG) => <EyeOff size={size} /> },
  { id: 'proxy_chain', label: '二级代理', renderIcon: (size = ICON_LG) => <Plane size={size} /> },
  { id: 'reverse', label: '反向代理', renderIcon: (size = ICON_LG) => <Repeat2 size={size} /> },
  { id: 'throttle', label: '网络限制', renderIcon: (size = ICON_LG) => <Gauge size={size} /> },
  { id: 'report', label: '报告服务器', renderIcon: (size = ICON_LG) => <UploadCloud size={size} /> },
  { id: 'acl', label: '访问控制', renderIcon: (size = ICON_LG) => <TrafficCone size={size} /> },
];

export const CustomizeQuickbarModal: React.FC = () => {
  const open = useAppStore((s) => s.quickbarModalOpen);
  const setOpen = useAppStore((s) => s.setQuickbarModalOpen);
  const quickbarItems = useAppStore((s) => s.quickbarItems);
  const setQuickbarItems = useAppStore((s) => s.setQuickbarItems);
  const dismissToolbarPinTips = useAppStore((s) => s.dismissToolbarPinTips);
  const showToast = useAppStore((s) => s.showToast);

  const [draft, setDraft] = useState<string[]>(quickbarItems);

  useEffect(() => {
    if (open) {
      setDraft(quickbarItems);
    }
  }, [open, quickbarItems]);

  const toggleItem = (id: string) => {
    setDraft((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  };

  const handleDone = () => {
    setQuickbarItems(draft);
    dismissToolbarPinTips();
    setOpen(false);
    showToast(`快捷栏已更新（已显示 ${draft.length} 项）`);
  };

  return (
    <AskableModal
      open={open}
      onOpenChange={setOpen}
      title="自定义快捷栏"
      width={640}
      inset={false}
      footerRight={
        <>
          <AskableModalActionButton onClick={() => setOpen(false)}>取消</AskableModalActionButton>
          <AskableModalActionButton onClick={handleDone}>完成</AskableModalActionButton>
        </>
      }
    >
      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0, 1fr))', columnGap: '0.5rem', rowGap: '1.25rem', px: '1.75rem', py: '0.75rem' }}>
        {QUICKBAR_ITEMS_CATALOG.map((item) => {
          const active = draft.includes(item.id);
          return (
            <ButtonBase
              key={item.id}
              type="button"
              onClick={() => toggleItem(item.id)}
              sx={[{ display: 'flex', cursor: 'pointer', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '0.5rem', borderRadius: '6px', py: '0.5rem', transition: 'background-color 150ms, border-color 150ms, color 150ms, fill 150ms, stroke 150ms', '&:hover': { backgroundColor: 'var(--bg-hover)' } }, active ? { color: 'var(--askable-green)' } : { color: 'var(--text-primary)' }]}
            >
              <Box component="span" sx={{ display: 'flex', height: '1.5rem', alignItems: 'center', justifyContent: 'center' }}>{item.renderIcon()}</Box>
              <Box component="span" sx={{ fontSize: 'var(--fs-base)', lineHeight: 'on', whiteSpace: 'nowrap' }}>{item.label}</Box>
            </ButtonBase>
          );
        })}
      </Box>
    </AskableModal>
  );
};

export const SaveSearchModal: React.FC = () => {
  const open = useAppStore((s) => s.saveSearchModalOpen);
  const setOpen = useAppStore((s) => s.setSaveSearchModalOpen);
  const savedSearches = useAppStore((s) => s.savedSearches);
  const saveCurrentSearch = useAppStore((s) => s.saveCurrentSearch);
  const applySavedSearch = useAppStore((s) => s.applySavedSearch);
  const deleteSavedSearch = useAppStore((s) => s.deleteSavedSearch);
  const [name, setName] = useState('');

  useEffect(() => {
    if (open) setName('');
  }, [open]);

  return (
    <AskableModal
      open={open}
      onOpenChange={setOpen}
      title="保存搜索条件"
      width={460}
      inset={false}
      footerRight={
        <>
          <AskableModalActionButton onClick={() => setOpen(false)}>取消</AskableModalActionButton>
          <AskableModalActionButton
            onClick={() => {
              if (!name.trim()) return;
              saveCurrentSearch(name);
            }}
          >
            添加
          </AskableModalActionButton>
        </>
      }
    >
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: '1rem', px: '1.25rem', py: '0.75rem' }}>
        <Box>
          <Box sx={{ mb: '0.375rem', display: 'block', fontSize: 'var(--fs-base)', color: 'var(--text-secondary)' }}>
            名称 <Box component="span" sx={{ color: 'var(--danger-red)' }}>*</Box>
          </Box>
          <TextInput
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && name.trim()) {
                saveCurrentSearch(name);
              }
            }}
            placeholder="输入搜索条件名称"
            sx={{ height: '34px', width: '100%', borderRadius: '5px', border: '1px solid var(--border-subtle)', borderColor: '#464648', backgroundColor: '#242426', px: '0.75rem', fontSize: 'var(--fs-lg)', color: 'var(--text-primary)', outline: 'none', '&::placeholder': { color: 'var(--text-muted)' }, '&:focus': { borderColor: 'var(--accent)' } }}
          />
        </Box>

        <Box>
          <Box sx={{ mb: '0.375rem', display: 'flex', alignItems: 'center', gap: '0.375rem', fontSize: 'var(--fs-base)', color: 'var(--text-secondary)' }}>
            <BookmarkPlus size={ICON_SM} />
            <Box component="span">已保存条件</Box>
          </Box>
          <Scrollbar scrollX={false} defer={false} sx={{ maxHeight: '180px', borderRadius: '6px', border: '1px solid var(--border-subtle)', borderColor: '#434345', backgroundColor: '#262628', p: '0.375rem' }}>
            {savedSearches.length === 0 ? (
              <Box sx={{ py: '1.5rem', textAlign: 'center', fontSize: 'var(--fs-base)', color: 'var(--text-muted)' }}>
                暂无已保存的搜索条件
              </Box>
            ) : (
              savedSearches.map((item) => (
                <Box
                  key={item.id}
                  sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderRadius: '4px', px: '0.625rem', py: '0.375rem', '&:hover': { backgroundColor: 'var(--bg-hover)' } }}
                >
                  <ButtonBase
                    type="button"
                    onClick={() => void applySavedSearch(item.id)}
                    sx={{ display: 'flex', minWidth: 0, flex: '1 1 0%', cursor: 'pointer', alignItems: 'center', gap: '0.5rem', textAlign: 'left', fontSize: 'var(--fs-base)', color: 'var(--text-primary)' }}
                  >
                    <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.name}</Box>
                    <Box component="span" sx={{ flexShrink: 0, fontSize: 'var(--fs-sm)', color: 'var(--text-muted)' }}>
                      ({item.conditions.length} 条)
                    </Box>
                  </ButtonBase>
                  <ButtonBase
                    type="button"
                    title="删除"
                    onClick={() => deleteSavedSearch(item.id)}
                    sx={{ cursor: 'pointer', borderRadius: '0.25rem', p: '0.25rem', color: 'var(--text-muted)', opacity: 0.0, '&:hover': { color: 'var(--danger-red)' }, '.group:hover &': { opacity: 1.0 } }}
                  >
                    <Trash2 size={ICON_SM} />
                  </ButtonBase>
                </Box>
              ))
            )}
          </Scrollbar>
        </Box>
      </Box>
    </AskableModal>
  );
};

const COMMUNITY_ITEMS: {
  id: string;
  label: string;
  url?: string;
  copyText?: string;
  icon: React.ReactNode;
}[] = [
  { id: 'site', label: '网站', url: 'https://reqable.com', icon: <Globe size={ICON_LG} /> },
  { id: 'docs', label: '文档', url: 'https://reqable.com/docs', icon: <BookOpen size={ICON_LG} /> },
  { id: 'github', label: 'GitHub', url: 'https://github.com/reqable/reqable-app', icon: <Github size={ICON_LG} /> },
  { id: 'wechat', label: '微信公众号', copyText: 'Askable', icon: <MessageCircle size={ICON_LG} /> },
  { id: 'juejin', label: '掘金', url: 'https://juejin.cn', icon: <FileCode2 size={ICON_LG} /> },
  { id: 'appstore', label: 'App Store', url: 'https://apps.apple.com/app/reqable/id6444620030', icon: <Smartphone size={ICON_LG} /> },
  { id: 'playstore', label: 'Play Store', url: 'https://play.google.com/store/apps/details?id=com.reqable.android', icon: <Play size={ICON_LG} /> },
];

export const CommunityModal: React.FC = () => {
  const open = useAppStore((s) => s.communityModalOpen);
  const setOpen = useAppStore((s) => s.setCommunityModalOpen);
  const showToast = useAppStore((s) => s.showToast);

  return (
    <AskableModal
      open={open}
      onOpenChange={setOpen}
      title="社区和媒体"
      width={480}
      inset={false}
      footerRight={
        <AskableModalActionButton onClick={() => setOpen(false)}>关闭</AskableModalActionButton>
      }
    >
      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '0.75rem', px: '1.5rem', py: '0.75rem' }}>
        {COMMUNITY_ITEMS.map((item) => (
          <ButtonBase
            key={item.id}
            type="button"
            onClick={() => {
              if (item.url) {
                void api.openExternalURL(item.url);
                setOpen(false);
              } else if (item.copyText) {
                void navigator.clipboard.writeText(item.copyText);
                showToast(`已复制公众号名称：${item.copyText}`);
              }
            }}
            sx={{ display: 'flex', cursor: 'pointer', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '0.5rem', borderRadius: '6px', border: '1px solid var(--border-subtle)', borderColor: '#454547', backgroundColor: '#2a2a2c', py: '0.875rem', color: 'var(--text-primary)', transition: 'background-color 150ms, border-color 150ms, color 150ms, fill 150ms, stroke 150ms', '&:hover': { borderColor: 'var(--accent)', backgroundColor: 'var(--bg-hover)' } }}
          >
            <Box component="span" sx={{ color: 'var(--text-primary)' }}>{item.icon}</Box>
            <Box component="span" sx={{ fontSize: 'var(--fs-base)', color: 'var(--text-secondary)' }}>{item.label}</Box>
          </ButtonBase>
        ))}
      </Box>
    </AskableModal>
  );
};

const WORKBENCH_SHORTCUTS = [
  { keys: '⇧⌘P', desc: '打开命令面板' },
  { keys: '⌘F', desc: '展开 / 聚焦搜索栏' },
  { keys: 'F12', desc: '切换系统代理' },
  { keys: '⇧⌘[', desc: '折叠 / 展开工作台侧边栏' },
  { keys: '⇧⌘\\', desc: '进入 / 退出禅模式' },
  { keys: '⇧⌘]', desc: '切换垂直 / 水平布局' },
  { keys: '⇧⌘C', desc: '复制选中请求的 cURL' },
  { keys: '⌘K', desc: '清空工作台抓包列表' },
];

export const KeyboardShortcutsModal: React.FC = () => {
  const open = useAppStore((s) => s.shortcutsModalOpen);
  const setOpen = useAppStore((s) => s.setShortcutsModalOpen);

  return (
    <AskableModal
      open={open}
      onOpenChange={setOpen}
      title="快捷键"
      width={480}
      inset={false}
      footerLeft={
        <ButtonBase
          type="button"
          onClick={() => void api.openExternalURL('https://reqable.com/docs/capture/shortcut')}
          sx={{ display: 'inline-flex', cursor: 'pointer', alignItems: 'center', gap: '0.25rem', fontSize: 'var(--fs-base)', color: 'var(--text-secondary)', '&:hover': { color: 'var(--text-primary)' } }}
        >
          <ExternalLink size={ICON_SM} />
          <Box component="span">在线文档</Box>
        </ButtonBase>
      }
      footerRight={
        <AskableModalActionButton onClick={() => setOpen(false)}>关闭</AskableModalActionButton>
      }
    >
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: '0.375rem', px: '1.25rem', py: '0.5rem' }}>
        {WORKBENCH_SHORTCUTS.map((sc) => (
          <Box
            key={sc.keys}
            sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderRadius: '5px', border: '1px solid var(--border-subtle)', borderColor: '#424244', backgroundColor: '#29292b', px: '0.75rem', py: '0.5rem' }}
          >
            <Box sx={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: 'var(--fs-base)', color: 'var(--text-primary)' }}>
              <Keyboard size={ICON_SM} style={{ color: 'var(--text-secondary)' }} />
              <Box component="span">{sc.desc}</Box>
            </Box>
            <Box component="kbd" sx={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', borderRadius: '0.25rem', backgroundColor: '#3a3a3d', px: '0.5rem', py: '0.125rem', fontSize: 'var(--fs-sm)', color: '#e5e5e5' }}>
              {sc.keys}
            </Box>
          </Box>
        ))}
      </Box>
    </AskableModal>
  );
};
