import React, { useEffect, useState } from 'react';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import {
  CheckCircle2,
  Database,
  Eye,
  EyeOff,
  Gauge,
  Gem,
  History,
  List,
  Lock,
  LogOut,
  Loader2,
  Monitor,
  MonitorSmartphone,
  Radio,
  User,
  Workflow,
  Wrench,
  Zap,
} from 'lucide-react';
import shiguangLogoUrl from '../../assets/shiguang-logo.svg';
import { membershipBenefits, membershipFooter, planBadgeLabel, trialStatusLabel, type MembershipBenefitId } from '../../lib/membershipBenefits';
import { api } from '../../services/api';
import { useAppStore } from '../../store/appStore';
import type { BillingDeviceSeat } from '../../types/models';
import { Button, Dialog, DialogContent, DialogHeader, DialogTitle, Scrollbar } from '../ui';

type PersonalCenterTab = 'membership' | 'data' | 'devices';

const GitHubGlyph: React.FC = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.57.1.78-.25.78-.55 0-.27-.01-1.17-.02-2.13-3.2.7-3.88-1.36-3.88-1.36-.52-1.33-1.28-1.68-1.28-1.68-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.68 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.47.11-3.06 0 0 .97-.31 3.18 1.18a11.1 11.1 0 0 1 5.78 0c2.21-1.49 3.18-1.18 3.18-1.18.63 1.59.23 2.77.11 3.06.74.81 1.19 1.83 1.19 3.09 0 4.41-2.69 5.39-5.25 5.67.41.36.78 1.06.78 2.14 0 1.54-.01 2.79-.01 3.17 0 .31.21.66.79.55A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
  </svg>
);

const GoogleGlyph: React.FC = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true">
    <path
      fill="#EA4335"
      d="M12 10.2v3.9h5.45c-.24 1.25-.96 2.31-2.04 3.02l3.3 2.56c1.92-1.77 3.03-4.38 3.03-7.48 0-.71-.06-1.4-.18-2.06H12Z"
    />
    <path
      fill="#4285F4"
      d="M12 22c2.75 0 5.06-.91 6.74-2.46l-3.3-2.56c-.91.61-2.08.98-3.44.98-2.64 0-4.88-1.78-5.68-4.18H2.91v2.64A10 10 0 0 0 12 22Z"
    />
    <path
      fill="#FBBC05"
      d="M6.32 13.78A5.99 5.99 0 0 1 6 12c0-.62.11-1.22.32-1.78V7.58H2.91A10 10 0 0 0 2 12c0 1.61.39 3.14 1.09 4.42l3.23-2.64Z"
    />
    <path
      fill="#34A853"
      d="M12 6.04c1.5 0 2.84.52 3.9 1.53l2.92-2.92C17.05 2.99 14.75 2 12 2A10 10 0 0 0 2.91 7.58l3.41 2.64C7.12 7.82 9.36 6.04 12 6.04Z"
    />
  </svg>
);

const AppleGlyph: React.FC = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M16.365 1.43c0 1.14-.493 2.27-1.177 3.08-.744.9-1.99 1.57-2.987 1.57-.12 0-.23-.02-.3-.03-.01-.06-.04-.22-.04-.39 0-1.15.572-2.27 1.206-2.98.804-.94 2.142-1.64 3.248-1.68.03.13.05.28.05.43Zm4.565 15.71c-.03.07-.463 1.58-1.518 3.12-.945 1.34-1.94 2.71-3.43 2.71-1.517 0-1.9-.88-3.63-.88-1.698 0-2.302.91-3.67.91-1.377 0-2.332-1.26-3.428-2.8-1.287-1.82-2.323-4.63-2.323-7.28 0-4.28 2.797-6.55 5.552-6.55 1.448 0 2.675.95 3.6.95.865 0 2.222-1.01 3.902-1.01.613 0 2.886.06 4.374 2.19-.13.09-2.383 1.37-2.383 4.19 0 3.26 2.854 4.42 2.955 4.45Z" />
  </svg>
);

const BENEFIT_ICONS: Record<MembershipBenefitId, React.ComponentType<{ size?: number; style?: React.CSSProperties }>> = {
  advanced: Zap,
  quota: Database,
  devices: MonitorSmartphone,
  protocol: Radio,
  toolbox: Wrench,
  history: History,
  mcp: Workflow,
  automation: Gauge,
};

export const AccountModal: React.FC = () => {
  const open = useAppStore((s) => s.accountModalOpen);
  const setOpen = useAppStore((s) => s.setAccountModalOpen);
  const authState = useAppStore((s) => s.authState);
  const entitlementSnapshot = useAppStore((s) => s.entitlementSnapshot);
  const openUpgradePrompt = useAppStore((s) => s.openUpgradePrompt);
  const benefits = membershipBenefits(entitlementSnapshot);
  const planBadge = planBadgeLabel(entitlementSnapshot.plan, entitlementSnapshot.source);
  const trialLabel = trialStatusLabel(entitlementSnapshot);
  const refreshEntitlementSnapshot = useAppStore((s) => s.refreshEntitlementSnapshot);
  const startLogin = useAppStore((s) => s.startLogin);
  const cancelLogin = useAppStore((s) => s.cancelLogin);
  const loginWithPassword = useAppStore((s) => s.loginWithPassword);
  const logout = useAppStore((s) => s.logout);
  const showToast = useAppStore((s) => s.showToast);

  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submittingPassword, setSubmittingPassword] = useState(false);
  const [pendingTarget, setPendingTarget] = useState<'shiguang' | 'github' | 'google'>('shiguang');
  const [localError, setLocalError] = useState('');
  const [loggingOut, setLoggingOut] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [devices, setDevices] = useState<BillingDeviceSeat[]>([]);
  const [loadingDevices, setLoadingDevices] = useState(false);
  const [activeTab, setActiveTab] = useState<PersonalCenterTab>('membership');
  const [syncStatus, setSyncStatus] = useState<{ lastSyncAt?: string; lastError?: string; bytes: number; quotaBytes: number; plan: string } | null>(null);
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncConflicts, setSyncConflicts] = useState<string[]>([]);
  const [startingTrial, setStartingTrial] = useState(false);
  useEffect(() => {
    setAvatarFailed(false);
  }, [authState.user?.picture]);
  useEffect(() => {
    if (!open || !authState.authenticated) return;
    void api.refreshAuthUserInfo().catch(() => {});
    void refreshEntitlementSnapshot();
  }, [open, authState.authenticated, refreshEntitlementSnapshot]);

  useEffect(() => {
    if (!open || !authState.authenticated || activeTab !== 'devices') return;
    let cancelled = false;
    setLoadingDevices(true);
    api
      .listBillingDevices()
      .then((list) => {
        if (!cancelled) setDevices(list);
      })
      .catch(() => {
        if (!cancelled) setDevices([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingDevices(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, authState.authenticated, activeTab]);

  useEffect(() => {
    if (!open || !authState.authenticated || activeTab !== 'data') return;
    let cancelled = false;
    api.getCloudSyncStatus().then((status) => {
      if (!cancelled) setSyncStatus(status);
    }).catch(() => {
      if (!cancelled) setSyncStatus(null);
    });
    return () => {
      cancelled = true;
    };
  }, [open, authState.authenticated, activeTab]);

  const runCloudSync = async (direction: 'push' | 'pull', strategy = '') => {
    setSyncBusy(true);
    try {
      const result = direction === 'push' ? await api.pushCloudSync(strategy) : await api.pullCloudSync(strategy);
      if (result.conflicts && result.conflicts.length > 0) {
        setSyncConflicts(result.conflicts);
        showToast(result.message);
      } else {
        setSyncConflicts([]);
        showToast(result.message);
        if (direction === 'pull') {
          const { useWorkspaceStore } = await import('../../store/workspaceStore');
          await useWorkspaceStore.getState().loadWorkspace();
        }
      }
      const status = await api.getCloudSyncStatus();
      setSyncStatus(status);
    } catch (err: any) {
      const message = String(err?.message ?? err);
      if (message.includes('ERR_PLAN_REQUIRED')) {
        setOpen(false);
        openUpgradePrompt({ reason: 'plan_required', requiredPlan: 'pro', key: 'cloud.sync', rawMessage: message });
      }
      showToast(message.includes('ERR_PLAN_REQUIRED') ? '云同步需要 Pro 或 Ultra' : message, { variant: 'error' });
    } finally {
      setSyncBusy(false);
    }
  };

  const user = authState.user;
  const displayName = user?.name || user?.preferredUsername || user?.email || user?.subject || '拾光用户';
  const subLabel = user?.email || (user?.preferredUsername ? `@${user.preferredUsername}` : user?.subject || '');
  const deviceLabel = `mac@${user?.preferredUsername || user?.name || 'askable'}`;
  const initial = displayName.trim().charAt(0).toUpperCase() || 'U';

  const handleLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await logout();
    } finally {
      setLoggingOut(false);
    }
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingPassword) return;
    const account = emailInput.trim();
    if (!account) {
      setLocalError('请输入拾光邮箱或用户名');
      return;
    }
    if (!passwordInput) {
      setLocalError('请输入密码');
      return;
    }
    setLocalError('');
    setSubmittingPassword(true);
    try {
      await loginWithPassword(account, passwordInput);
      setPasswordInput('');
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmittingPassword(false);
    }
  };

  const handleExternalLogin = (target: 'shiguang' | 'github' | 'google') => {
    setLocalError('');
    setPendingTarget(target);
    void startLogin(target);
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent
        sx={{
          width: authState.authenticated && user ? '960px' : '385px',
          maxWidth: '94vw',
          overflow: 'hidden',
        }}
      >
        {authState.authenticated && user ? (
          <Box sx={{ display: 'flex', flexDirection: 'column', height: '720px', maxHeight: '90vh', backgroundColor: 'var(--bg-canvas)' }}>
            <DialogHeader sx={{ justifyContent: 'center' }}>
              <DialogTitle>个人中心</DialogTitle>
            </DialogHeader>

            <Box
              sx={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                px: '20px',
                py: '14px',
                borderBottom: '1px solid var(--border-subtle)',
                flexShrink: 0,
              }}
            >
              <Box sx={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                {user.picture && !avatarFailed ? (
                  <Box
                    component="img"
                    src={user.picture}
                    alt={displayName}
                    referrerPolicy="no-referrer"
                    onError={() => setAvatarFailed(true)}
                    sx={{
                      width: '44px',
                      height: '44px',
                      borderRadius: '9999px',
                      objectFit: 'cover',
                      flexShrink: 0,
                      border: '1px solid var(--border-subtle)',
                    }}
                  />
                ) : (
                  <Box
                    sx={{
                      width: '44px',
                      height: '44px',
                      borderRadius: '9999px',
                      backgroundColor: 'var(--accent)',
                      color: '#ffffff',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: '18px',
                      fontWeight: 700,
                      flexShrink: 0,
                    }}
                  >
                    {initial}
                  </Box>
                )}

                <Box sx={{ minWidth: 0 }}>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                    <Box
                      sx={{
                        fontSize: '16px',
                        fontWeight: 600,
                        color: 'var(--text-primary)',
                        lineHeight: 1.3,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {displayName}
                    </Box>
                    {planBadge && (
                      <Box
                        component="span"
                        sx={{
                          flexShrink: 0,
                          fontSize: '11px',
                          fontWeight: 600,
                          px: '6px',
                          py: '1px',
                          borderRadius: '4px',
                          backgroundColor: 'color-mix(in srgb, var(--accent) 16%, transparent)',
                          color: 'var(--accent)',
                        }}
                      >
                        {planBadge}
                      </Box>
                    )}
                    {entitlementSnapshot.source === 'trial' && !String(planBadge || '').includes('试用') && (
                      <Box
                        component="span"
                        sx={{
                          flexShrink: 0,
                          fontSize: '11px',
                          fontWeight: 600,
                          px: '6px',
                          py: '1px',
                          borderRadius: '4px',
                          backgroundColor: 'color-mix(in srgb, var(--accent) 16%, transparent)',
                          color: 'var(--accent)',
                        }}
                      >
                        试用
                      </Box>
                    )}
                  </Box>
                  <Box
                    sx={{
                      fontSize: '12.5px',
                      color: 'var(--text-secondary)',
                      mt: '2px',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {subLabel}
                  </Box>
                </Box>
              </Box>

              <ButtonBase
                type="button"
                title="退出登录"
                aria-label="退出登录"
                disabled={loggingOut}
                onClick={() => void handleLogout()}
                sx={{
                  width: '32px',
                  height: '32px',
                  borderRadius: '6px',
                  color: 'var(--text-secondary)',
                  '&:hover': { backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' },
                }}
              >
                <LogOut size={17} />
              </ButtonBase>
            </Box>

            {/* Body: Left Nav + Right Content */}
            <Box sx={{ display: 'flex', flex: '1 1 0%', minHeight: 0 }}>
              {/* Left Sidebar */}
              <Box
                sx={{
                  width: '196px',
                  flexShrink: 0,
                  borderRight: '1px solid var(--border-subtle)',
                  p: '14px 12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '4px',
                }}
              >
                {(
                  [
                    { id: 'membership', label: '会员权益', icon: Monitor },
                    { id: 'data', label: '数据管理', icon: List },
                    { id: 'devices', label: '登录设备', icon: MonitorSmartphone },
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <ButtonBase
                      key={item.id}
                      type="button"
                      onClick={() => setActiveTab(item.id)}
                      sx={{
                        width: '100%',
                        justifyContent: 'flex-start',
                        gap: '10px',
                        px: '12px',
                        height: '36px',
                        borderRadius: '6px',
                        fontSize: '13.5px',
                        fontWeight: active ? 500 : 400,
                        color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                        backgroundColor: active ? 'var(--bg-hover)' : 'transparent',
                        '&:hover': { backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' },
                      }}
                    >
                      <Icon size={16} />
                      <span>{item.label}</span>
                    </ButtonBase>
                  );
                })}
              </Box>

              {/* Right Content */}
              <Scrollbar style={{ flex: '1 1 0%', minWidth: 0, height: '100%' }}>
                <Box sx={{ p: '22px 26px' }}>
                {activeTab === 'membership' && (
                  <Box sx={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                    <Box>
                      <Box sx={{ fontSize: '12.5px', color: 'var(--text-secondary)', mb: '8px' }}>我的会员</Box>

                      <Box
                        sx={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          p: '14px 16px',
                          borderRadius: '8px',
                          border: '1px solid var(--border-subtle)',
                          backgroundColor: 'var(--bg-surface)',
                        }}
                      >
                        <Box>
                          <Box sx={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <Box sx={{ fontSize: '15px', fontWeight: 600, color: 'var(--text-primary)' }}>
                              {entitlementSnapshot.plan === 'ultra'
                                ? 'Ultra 旗舰版'
                                : entitlementSnapshot.source === 'trial'
                                  ? 'Pro 试用'
                                  : entitlementSnapshot.plan === 'pro'
                                    ? 'Pro 专业版'
                                    : 'Free 免费版'}
                            </Box>
                            {planBadge && (
                              <Box
                                component="span"
                                sx={{
                                  fontSize: '11px',
                                  fontWeight: 600,
                                  px: '6px',
                                  py: '1px',
                                  borderRadius: '4px',
                                  backgroundColor: 'color-mix(in srgb, var(--accent) 16%, transparent)',
                                  color: 'var(--accent)',
                                }}
                              >
                                {planBadge}
                              </Box>
                            )}
                            {entitlementSnapshot.verified && (
                              <Box
                                component="span"
                                sx={{
                                  fontSize: '11px',
                                  px: '6px',
                                  py: '1px',
                                  borderRadius: '4px',
                                  backgroundColor: 'color-mix(in srgb, var(--accent) 16%, transparent)',
                                  color: 'var(--accent)',
                                }}
                              >
                                已验签激活
                              </Box>
                            )}
                          </Box>
                          <Box sx={{ fontSize: '12.5px', color: 'var(--text-secondary)', mt: '4px' }}>
                            {entitlementSnapshot.source === 'trial'
                              ? trialLabel
                              : entitlementSnapshot.plan === 'free'
                                ? `当前配额：重写 ${entitlementSnapshot.usage?.['rewrite.active_rules'] ?? 0}/${entitlementSnapshot.quotas?.['rewrite.active_rules'] ?? 3} · 脚本 ${entitlementSnapshot.usage?.['script.active_rules'] ?? 0}/${entitlementSnapshot.quotas?.['script.active_rules'] ?? 3} · 集合 ${entitlementSnapshot.usage?.['collection.items'] ?? 0}/${entitlementSnapshot.quotas?.['collection.items'] ?? 30}`
                                : entitlementSnapshot.plan === 'pro'
                                  ? '已解锁全部本地高级调试与无限制规则'
                                  : '已解锁全量 MCP 自动化、LocalAPI 与流式调试'}
                          </Box>
                        </Box>
                        <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '8px' }}>
                        {entitlementSnapshot.plan === 'free' && (
                          <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '6px', maxWidth: '180px' }}>
                            <ButtonBase
                              type="button"
                              disabled={startingTrial || !entitlementSnapshot.trialEligible}
                              onClick={() => {
                                setStartingTrial(true);
                                void api
                                  .startBillingTrial()
                                  .then(async () => {
                                    await refreshEntitlementSnapshot();
                                    showToast('Pro 试用已开始');
                                  })
                                  .catch((err) => {
                                    showToast(err instanceof Error ? err.message : '无法开始试用', { variant: 'error' });
                                  })
                                  .finally(() => setStartingTrial(false));
                              }}
                              sx={{
                                px: '14px',
                                height: '32px',
                                borderRadius: '6px',
                                border: '1px solid var(--accent)',
                                color: 'var(--accent)',
                                fontSize: '13px',
                                fontWeight: 500,
                                opacity: startingTrial || !entitlementSnapshot.trialEligible ? 0.55 : 1,
                                '&:hover': { backgroundColor: 'color-mix(in srgb, var(--accent) 12%, transparent)' },
                              }}
                            >
                              {startingTrial ? '正在开始试用' : '开始 30 天试用'}
                            </ButtonBase>
                            {!entitlementSnapshot.trialEligible && entitlementSnapshot.trialReason && (
                              <Box sx={{ fontSize: '11.5px', color: 'var(--text-secondary)', textAlign: 'right', lineHeight: 1.4 }}>
                                {entitlementSnapshot.trialReason}
                              </Box>
                            )}
                          </Box>
                        )}
                        {entitlementSnapshot.plan !== 'ultra' && (
                          <ButtonBase
                            type="button"
                            onClick={() => {
                              setOpen(false);
                              openUpgradePrompt({
                                reason: 'plan_required',
                                requiredPlan: entitlementSnapshot.plan === 'pro' ? 'ultra' : 'pro',
                                key: 'subscription.upgrade',
                                rawMessage: '',
                              });
                            }}
                            sx={{
                              px: '14px',
                              height: '32px',
                              borderRadius: '6px',
                              border: '1px solid var(--accent)',
                              color: 'var(--accent)',
                              fontSize: '13px',
                              fontWeight: 500,
                              '&:hover': { backgroundColor: 'color-mix(in srgb, var(--accent) 12%, transparent)' },
                            }}
                          >
                            {entitlementSnapshot.plan === 'pro' ? '升级 Ultra' : '立即升级'}
                          </ButtonBase>
                        )}
                        </Box>
                      </Box>
                    </Box>

                    <Box>
                      <Box sx={{ fontSize: '12.5px', color: 'var(--text-secondary)', mb: '8px' }}>会员权益</Box>
                      <Box
                        sx={{
                          display: 'grid',
                          gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
                          gap: '10px',
                        }}
                      >
                        {benefits.map((item) => {
                          const Icon = BENEFIT_ICONS[item.id] ?? Gem;
                          const unlocked = item.unlocked;
                          return (
                            <ButtonBase
                              key={item.id}
                              type="button"
                              onClick={() => {
                                if (!unlocked) {
                                  openUpgradePrompt({
                                    reason: 'plan_required',
                                    requiredPlan: item.requiredPlan,
                                    key: item.id,
                                    rawMessage: `${item.title}需要 ${item.requiredPlan === 'ultra' ? 'Ultra' : 'Pro'}`,
                                  });
                                  return;
                                }
                                if (item.action === 'devices') setActiveTab('devices');
                              }}
                              sx={{
                                display: 'flex',
                                flexDirection: 'column',
                                alignItems: 'center',
                                textAlign: 'center',
                                p: '16px 10px 14px',
                                borderRadius: '8px',
                                border: '1px solid var(--border-subtle)',
                                backgroundColor: 'var(--bg-surface)',
                                width: '100%',
                              }}
                            >
                              <Icon size={20} style={{ color: unlocked ? 'var(--accent)' : 'var(--text-secondary)', marginBottom: '10px' }} />
                              <Box sx={{ fontSize: '13.5px', fontWeight: 600, color: 'var(--text-primary)', mb: '4px' }}>
                                {item.title}
                              </Box>
                              <Box
                                sx={{
                                  fontSize: '11.5px',
                                  color: 'var(--text-secondary)',
                                  lineHeight: 1.4,
                                  minHeight: '32px',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  mb: '10px',
                                }}
                              >
                                {item.desc}
                              </Box>
                              <Box
                                sx={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                  px: '10px',
                                  height: '22px',
                                  borderRadius: '4px',
                                  fontSize: '11.5px',
                                  fontWeight: 500,
                                  backgroundColor: unlocked
                                    ? 'rgba(34, 197, 94, 0.14)'
                                    : 'rgba(255, 255, 255, 0.06)',
                                  color: unlocked ? '#4ade80' : 'var(--text-secondary)',
                                }}
                              >
                                {unlocked ? <CheckCircle2 size={12} /> : <Lock size={12} />}
                                <span>{item.badge}</span>
                              </Box>
                            </ButtonBase>
                          );
                        })}
                      </Box>
                    </Box>

                    <Box sx={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: 'var(--text-secondary)' }}>
                      <Box sx={{ width: '4px', height: '4px', borderRadius: '9999px', backgroundColor: '#ef4444' }} />
                      <span>{membershipFooter(entitlementSnapshot)}</span>
                    </Box>
                  </Box>
                )}

                {activeTab === 'data' && (
                  <Box sx={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    <Box sx={{ fontSize: '12.5px', color: 'var(--text-secondary)' }}>本机数据</Box>
                    <Box
                      sx={{
                        p: '14px 16px',
                        borderRadius: '8px',
                        border: '1px solid var(--border-subtle)',
                        backgroundColor: 'var(--bg-surface)',
                      }}
                    >
                      <Box sx={{ fontSize: '14px', fontWeight: 600, color: 'var(--text-primary)' }}>保存在当前设备</Box>
                      <Box sx={{ fontSize: '12.5px', color: 'var(--text-secondary)', mt: '4px', lineHeight: 1.5 }}>
                        抓包记录、Cookie 和登录状态留在本机。接口集合、环境变量、重写规则、脚本和拦截配置可以同步到云端。未登录也可以继续使用本机数据。
                      </Box>
                      <Box sx={{ fontSize: '12.5px', color: 'var(--text-secondary)', mt: '8px', lineHeight: 1.5 }}>
                        {entitlementSnapshot.plan === 'ultra'
                          ? '当前 Ultra：调试历史永久保留，HAR 导出不限条数，云同步额度 1 GB。'
                          : entitlementSnapshot.plan === 'pro'
                            ? '当前 Pro：调试历史保留 30 天，HAR 导出不限条数，云同步额度 100 MB。'
                            : '当前 Free：调试历史保留 14 天，HAR 单次最多导出 20 条。云同步需要 Pro 或 Ultra。'}
                      </Box>
                    </Box>
                    <Box
                      sx={{
                        p: '14px 16px',
                        borderRadius: '8px',
                        border: '1px solid var(--border-subtle)',
                        backgroundColor: 'var(--bg-surface)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '10px',
                      }}
                    >
                      <Box sx={{ fontSize: '14px', fontWeight: 600, color: 'var(--text-primary)' }}>云同步</Box>
                      <Box sx={{ fontSize: '12.5px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                        环境变量里的密钥会随同步上传。抓包记录不会上传。
                        {syncStatus?.lastSyncAt ? ` 上次同步 ${new Date(syncStatus.lastSyncAt).toLocaleString('zh-CN', { hour12: false })}。` : ' 还没有同步过。'}
                        {syncStatus && syncStatus.quotaBytes > 0 ? ` 已用 ${Math.ceil(syncStatus.bytes / 1024)} KB / ${Math.round(syncStatus.quotaBytes / (1024 * 1024))} MB。` : ''}
                      </Box>
                      {syncStatus?.lastError ? (
                        <Box sx={{ fontSize: '12.5px', color: 'var(--danger, #f87171)' }}>{syncStatus.lastError}</Box>
                      ) : null}
                      {syncConflicts.length > 0 ? (
                        <Box sx={{ fontSize: '12.5px', color: 'var(--warn-yellow)', lineHeight: 1.5 }}>
                          这些内容两边都改过：{syncConflicts.join('、')}
                        </Box>
                      ) : null}
                      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                        <Button size="sm" disabled={syncBusy} onClick={() => void runCloudSync('push')}>
                          {syncBusy ? '同步中…' : '上传到云端'}
                        </Button>
                        <Button size="sm" variant="secondary" disabled={syncBusy} onClick={() => void runCloudSync('pull')}>
                          从云端恢复
                        </Button>
                        {syncConflicts.length > 0 ? (
                          <>
                            <Button size="sm" variant="secondary" disabled={syncBusy} onClick={() => void runCloudSync('push', 'local')}>
                              保留本机
                            </Button>
                            <Button size="sm" variant="secondary" disabled={syncBusy} onClick={() => void runCloudSync('pull', 'remote')}>
                              使用云端
                            </Button>
                          </>
                        ) : null}
                      </Box>
                    </Box>
                  </Box>
                )}

                {activeTab === 'devices' && (
                  <Box sx={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <Box sx={{ fontSize: '12.5px', color: 'var(--text-secondary)' }}>
                        我的设备（{loadingDevices ? '…' : devices.length > 0 ? devices.length : 1} / {entitlementSnapshot.quotas?.['devices.max'] ?? 1}）
                      </Box>
                      {loadingDevices && <Loader2 size={13} className="animate-spin" style={{ color: 'var(--text-secondary)' }} />}
                    </Box>

                    {devices.length > 0 ? (
                      devices.map((dev) => (
                        <Box
                          key={dev.deviceId}
                          sx={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            p: '14px 16px',
                            borderRadius: '8px',
                            border: '1px solid',
                            borderColor: dev.current ? 'var(--accent)' : 'var(--border-subtle)',
                            backgroundColor: 'var(--bg-surface)',
                          }}
                        >
                          <Box sx={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                            <Box sx={{ color: 'var(--text-primary)', display: 'flex', alignItems: 'center' }}>
                              <AppleGlyph />
                            </Box>
                            <Box>
                              <Box sx={{ fontSize: '14px', fontWeight: 600, color: 'var(--text-primary)' }}>
                                {dev.deviceName || dev.platform || 'Askable Desktop'}
                              </Box>
                              <Box sx={{ fontSize: '12px', color: 'var(--text-secondary)', mt: '2px' }}>
                                {dev.current ? '当前设备' : `最近活跃：${new Date(dev.lastSeenAt).toLocaleString('zh-CN')}`}
                              </Box>
                            </Box>
                          </Box>
                          {dev.current ? (
                            <CheckCircle2 size={18} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                          ) : (
                            <ButtonBase
                              type="button"
                              onClick={async () => {
                                if (!window.confirm(`确定移除设备「${dev.deviceName || dev.platform || dev.deviceId}」吗？`)) return;
                                try {
                                  await api.removeBillingDevice(dev.deviceId);
                                  setDevices((prev) => prev.filter((x) => x.deviceId !== dev.deviceId));
                                  showToast('已移除设备席位');
                                } catch (e) {
                                  showToast(e instanceof Error ? e.message : '移除失败', { variant: 'error' });
                                }
                              }}
                              sx={{
                                px: '10px',
                                height: '26px',
                                borderRadius: '5px',
                                border: '1px solid var(--border-subtle)',
                                color: 'var(--text-secondary)',
                                fontSize: '12px',
                                '&:hover': { color: '#ef4444', borderColor: '#ef4444' },
                              }}
                            >
                              移除
                            </ButtonBase>
                          )}
                        </Box>
                      ))
                    ) : (
                      <Box
                        sx={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          p: '14px 16px',
                          borderRadius: '8px',
                          border: '1px solid var(--accent)',
                          backgroundColor: 'var(--bg-surface)',
                        }}
                      >
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                          <Box sx={{ color: 'var(--text-primary)', display: 'flex', alignItems: 'center' }}>
                            <AppleGlyph />
                          </Box>
                          <Box>
                            <Box sx={{ fontSize: '14px', fontWeight: 600, color: 'var(--text-primary)' }}>{deviceLabel}</Box>
                            <Box sx={{ fontSize: '12.5px', color: 'var(--text-secondary)', mt: '2px' }}>当前设备</Box>
                          </Box>
                        </Box>
                        <CheckCircle2 size={18} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                      </Box>
                    )}
                  </Box>
                )}
                </Box>
              </Scrollbar>
            </Box>
          </Box>
        ) : authState.signingIn ? (
          <Box sx={{ p: '34px 24px 28px', display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center' }}>
            <Box
              sx={{
                width: '52px',
                height: '52px',
                borderRadius: '9999px',
                backgroundColor: 'color-mix(in srgb, var(--accent) 14%, transparent)',
                color: 'var(--accent)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                mb: '16px',
              }}
            >
              <Loader2 size={24} className="animate-spin" />
            </Box>

            <Box sx={{ fontSize: '18px', fontWeight: 600, color: 'var(--text-primary)', mb: '8px' }}>
              等待浏览器完成登录
            </Box>

            <Box sx={{ fontSize: '13.5px', color: 'var(--text-secondary)', lineHeight: 1.6, mb: '24px', maxWidth: '300px' }}>
              请在打开的浏览器窗口中完成登录与授权，确认后将自动返回 Askable。
            </Box>

            <Box sx={{ display: 'flex', gap: '10px', width: '100%' }}>
              <Button
                variant="secondary"
                size="lg"
                type="button"
                onClick={() => void cancelLogin()}
                sx={{ flex: '1 1 0%', height: '40px', fontSize: '14px' }}
              >
                返回
              </Button>
              <Button
                size="lg"
                type="button"
                onClick={() => void startLogin(pendingTarget)}
                sx={{ flex: '1 1 0%', height: '40px', fontSize: '14px', fontWeight: 600 }}
              >
                重新打开浏览器
              </Button>
            </Box>
          </Box>
        ) : (
          <Box component="form" onSubmit={handleFormSubmit} sx={{ p: '28px 24px 28px' }}>
            <Box
              sx={{
                textAlign: 'center',
                fontSize: '20px',
                lineHeight: '28px',
                fontWeight: 600,
                color: 'var(--text-primary)',
                mb: '22px',
              }}
            >
              登录Askable账户
            </Box>

            <Box sx={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <Box>
                <Box
                  component="label"
                  htmlFor="askable-login-email"
                  sx={{ display: 'block', fontSize: '13px', fontWeight: 500, color: 'var(--text-secondary)', mb: '6px' }}
                >
                  邮箱或用户名
                </Box>
                <Box
                  component="input"
                  id="askable-login-email"
                  type="text"
                  value={emailInput}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) => setEmailInput(e.target.value)}
                  placeholder="请输入拾光邮箱或用户名"
                  sx={{
                    width: '100%',
                    height: '40px',
                    px: '12px',
                    borderRadius: '4px',
                    border: '1px solid var(--border-strong)',
                    backgroundColor: 'var(--bg-surface)',
                    color: 'var(--text-primary)',
                    fontSize: '14px',
                    outline: 'none',
                    boxSizing: 'border-box',
                    '&:focus': { borderColor: 'var(--accent)' },
                  }}
                />
              </Box>

              <Box>
                <Box
                  component="label"
                  htmlFor="askable-login-password"
                  sx={{ display: 'block', fontSize: '13px', fontWeight: 500, color: 'var(--text-secondary)', mb: '6px' }}
                >
                  密码
                </Box>
                <Box sx={{ position: 'relative' }}>
                  <Box
                    component="input"
                    id="askable-login-password"
                    type={showPassword ? 'text' : 'password'}
                    value={passwordInput}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => setPasswordInput(e.target.value)}
                    placeholder="请输入密码"
                    sx={{
                      width: '100%',
                      height: '40px',
                      pl: '12px',
                      pr: '38px',
                      borderRadius: '4px',
                      border: '1px solid var(--border-strong)',
                      backgroundColor: 'var(--bg-surface)',
                      color: 'var(--text-primary)',
                      fontSize: '14px',
                      outline: 'none',
                      boxSizing: 'border-box',
                      '&:focus': { borderColor: 'var(--accent)' },
                    }}
                  />
                  <ButtonBase
                    type="button"
                    aria-label={showPassword ? '隐藏密码' : '显示密码'}
                    onClick={() => setShowPassword((v) => !v)}
                    sx={{
                      position: 'absolute',
                      right: '8px',
                      top: '50%',
                      transform: 'translateY(-50%)',
                      width: '28px',
                      height: '28px',
                      borderRadius: '4px',
                      color: 'var(--text-secondary)',
                      '&:hover': { color: 'var(--text-primary)' },
                    }}
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </ButtonBase>
                </Box>
              </Box>

              {(localError || authState.error) && (
                <Box
                  sx={{
                    borderRadius: '4px',
                    border: '1px solid rgba(239, 68, 68, 0.35)',
                    backgroundColor: 'rgba(239, 68, 68, 0.1)',
                    color: '#f87171',
                    p: '8px 10px',
                    fontSize: '13px',
                  }}
                >
                  {localError || authState.error}
                </Box>
              )}

              <Button
                size="lg"
                type="submit"
                disabled={submittingPassword}
                sx={{ width: '100%', height: '40px', mt: '4px', fontSize: '15px', fontWeight: 600 }}
              >
                {submittingPassword ? '登录中…' : '登录'}
              </Button>

              <Box
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  fontSize: '13px',
                  lineHeight: '20px',
                  color: 'var(--text-secondary)',
                }}
              >
                <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: '4px', lineHeight: '20px' }}>
                  <Box component="span" sx={{ lineHeight: '20px' }}>
                    还没有账号？
                  </Box>
                  <ButtonBase
                    type="button"
                    onClick={() => void api.openAuthPage('register')}
                    sx={{
                      color: 'var(--accent)',
                      fontWeight: 500,
                      fontSize: '13px',
                      lineHeight: '20px',
                      p: 0,
                      cursor: 'pointer',
                      '&:hover': { textDecoration: 'underline' },
                    }}
                  >
                    注册
                  </ButtonBase>
                </Box>
                <ButtonBase
                  type="button"
                  onClick={() => void api.openAuthPage('forgot_password')}
                  sx={{
                    color: 'var(--accent)',
                    fontWeight: 500,
                    fontSize: '13px',
                    lineHeight: '20px',
                    p: 0,
                    cursor: 'pointer',
                    '&:hover': { textDecoration: 'underline' },
                  }}
                >
                  忘记密码
                </ButtonBase>
              </Box>

              <Box sx={{ display: 'flex', alignItems: 'center', gap: '12px', mt: '20px', mb: '8px' }}>
                <Box sx={{ flex: '1 1 0%', height: '1px', backgroundColor: 'var(--border-subtle)' }} />
                <Box sx={{ fontSize: '12.5px', color: 'var(--text-secondary)' }}>通过以下方式登录</Box>
                <Box sx={{ flex: '1 1 0%', height: '1px', backgroundColor: 'var(--border-subtle)' }} />
              </Box>

              <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '10px' }}>
                {(
                  [
                    {
                      id: 'shiguang',
                      label: '拾光',
                      icon: <Box component="img" src={shiguangLogoUrl} alt="" sx={{ width: '16px', height: '16px', borderRadius: '3px', objectFit: 'contain' }} />,
                    },
                    { id: 'github', label: 'GitHub', icon: <GitHubGlyph /> },
                    { id: 'google', label: '谷歌', icon: <GoogleGlyph /> },
                  ] as const
                ).map((item) => (
                  <ButtonBase
                    key={item.id}
                    type="button"
                    onClick={() => handleExternalLogin(item.id)}
                    sx={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '6px',
                      height: '38px',
                      borderRadius: '4px',
                      border: '1px solid var(--border-strong)',
                      backgroundColor: 'transparent',
                      color: 'var(--text-secondary)',
                      fontSize: '13.5px',
                      fontWeight: 500,
                      cursor: 'pointer',
                      '&:hover': {
                        backgroundColor: 'var(--bg-hover)',
                        color: 'var(--text-primary)',
                        borderColor: 'var(--accent)',
                      },
                    }}
                  >
                    {item.icon}
                    <span>{item.label}</span>
                  </ButtonBase>
                ))}
              </Box>
            </Box>
          </Box>
        )}
      </DialogContent>
    </Dialog>
  );
};
