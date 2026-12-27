import React, { useEffect, useMemo, useRef, useState } from 'react';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import IconButton from '@mui/material/IconButton';
import {
  Cable,
  FolderKanban,
  Gauge,
  GitCompare,
  HardDrive,
  History,
  MonitorSmartphone,
  Radio,
  Server,
  Sparkles,
  Terminal,
  Workflow,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { ICON_LG } from '../../designsystem/iconSizes';
import { api } from '../../services/api';
import { useAppStore } from '../../store/appStore';
import type { BillingOrder, BillingPlan, SubscriptionPlan } from '../../types/models';
import { Dialog, DialogContent, Scrollbar } from '../ui';

const KEY_LABELS: Record<string, string> = {
  'rewrite.active_rules': '启用中的重写规则数量',
  'script.active_rules': '启用中的 Python 脚本数量',
  'gateway.active_rules': '启用中的网关规则数量',
  'mirror.active_rules': '启用中的镜像规则数量',
  'breakpoint.active_rules': '启用中的断点规则数量',
  'ssl.custom_profiles': '自定义 SSL 代理策略数量',
  'collection.folders': '接口集合文件夹数量',
  'collection.items': '保存接口数量',
  'env.count': '环境变量套数',
  'env.vars_per_set': '单套环境变量数量',
  'capture.bookmarks': '书签数量',
  'export.har_max': '单次导出 HAR 条数',
  'ws.concurrent': 'WebSocket 并发连接数',
  'grpc.proto_files': '导入的 .proto 规范文件数',
  'proxy.turbo_mode': '极速模式（TurboMode）',
  'privacy.data_masking': '数据脱敏',
  'proxy.throttling_custom': '自定义网络限速',
  'proxy.secondary_multi': '多配置二级代理',
  'diff.unlimited': '多请求对比',
  'adb.auto_install': 'ADB 一键装证',
  'window.multi': '独立原生弹窗',
  'toolbox.advanced': '开发者工具箱高级项',
  'replay.loop': '定时与循环重放',
  'grpc.reflection': 'gRPC Server Reflection',
  'grpc.stream': 'gRPC 双向流式调试',
  'replay.performance': '高性能压测重放模式',
  'local_api.rewrite': 'LocalAPI 本地控制接口',
  'report.server': '本地报告服务器（Report Server）',
  'mcp.write': 'MCP 写入控制工具',
  'mcp.full': 'MCP 全量自动化工具',
  'cloud.sync': '云同步',
  'subscription.upgrade': '订阅升级',
};

const PLAN_TITLES: Record<'free' | 'pro' | 'ultra', string> = {
  free: 'Free 免费版',
  pro: 'Pro 专业版',
  ultra: 'Ultra 旗舰版',
};

const TIER_RANK: Record<SubscriptionPlan, number> = { free: 0, pro: 1, ultra: 2 };

const BILLING_PLANS: BillingPlan[] = [
  {
    id: 'askable:pro:monthly',
    productId: 'askable',
    tier: 'pro',
    name: 'Askable Pro 专业版（月付）',
    billingCycle: 'monthly',
    priceCents: 1490,
    currency: 'CNY',
    durationDays: 31,
    maxDevices: 6,
    active: true,
  },
  {
    id: 'askable:pro:yearly',
    productId: 'askable',
    tier: 'pro',
    name: 'Askable Pro 专业版（年付）',
    billingCycle: 'yearly',
    priceCents: 9900,
    currency: 'CNY',
    durationDays: 366,
    maxDevices: 6,
    active: true,
  },
  {
    id: 'askable:pro:lifetime',
    productId: 'askable',
    tier: 'pro',
    name: 'Askable Pro 专业版（终身）',
    billingCycle: 'lifetime',
    priceCents: 29900,
    currency: 'CNY',
    durationDays: 36500,
    maxDevices: 6,
    active: true,
  },
  {
    id: 'askable:ultra:monthly',
    productId: 'askable',
    tier: 'ultra',
    name: 'Askable Ultra 旗舰版（月付）',
    billingCycle: 'monthly',
    priceCents: 2900,
    currency: 'CNY',
    durationDays: 31,
    maxDevices: 10,
    active: true,
  },
  {
    id: 'askable:ultra:yearly',
    productId: 'askable',
    tier: 'ultra',
    name: 'Askable Ultra 旗舰版（年付）',
    billingCycle: 'yearly',
    priceCents: 19900,
    currency: 'CNY',
    durationDays: 366,
    maxDevices: 10,
    active: true,
  },
  {
    id: 'askable:ultra:lifetime',
    productId: 'askable',
    tier: 'ultra',
    name: 'Askable Ultra 旗舰版（终身）',
    billingCycle: 'lifetime',
    priceCents: 49900,
    currency: 'CNY',
    durationDays: 36500,
    maxDevices: 10,
    active: true,
  },
];

type PaidTier = 'pro' | 'ultra';

interface BenefitItem {
  title: string;
  desc: string;
  icon: React.ComponentType<{ size?: number; strokeWidth?: number }>;
}

const TIER_BENEFITS: Record<PaidTier, BenefitItem[]> = {
  pro: [
    { title: '多设备', desc: '最多 6 台设备同时登录', icon: MonitorSmartphone },
    { title: '配额无限制', desc: '重写、脚本、断点、网关、集合、环境与书签不设上限', icon: FolderKanban },
    { title: '高级调试', desc: '极速模式、自定义限速、数据脱敏、多窗口与 ADB 一键装证', icon: Zap },
    { title: '完整工具箱', desc: '27 项工具全部可用，含 HMAC、AES、RSA 与 JWT 验签', icon: Wrench },
    { title: '协议能力', desc: '无限导入 .proto，并支持 gRPC Server Reflection', icon: Cable },
    { title: '重放与对比', desc: '定时重放，以及不限条数的请求对比', icon: GitCompare },
    { title: '历史与导出', desc: '调试历史保留 30 天，HAR 导出不限条数', icon: History },
    { title: 'MCP 调用', desc: '每日 200 次，可读取流量并发送 REST', icon: Terminal },
  ],
  ultra: [
    { title: '包含 Pro 全部权益', desc: '高级调试、无限配额、完整工具箱与多设备能力全部继承', icon: Sparkles },
    { title: '多设备', desc: '最多 10 台设备同时登录', icon: MonitorSmartphone },
    { title: '流式调试', desc: 'gRPC 双向流式调用与规范库管理', icon: Radio },
    { title: '高性能压测', desc: '多次循环重放与 performance 压测模式', icon: Gauge },
    { title: 'MCP 全量工具', desc: '全量 MCP 工具，调用次数不限', icon: Workflow },
    { title: 'LocalAPI', desc: '本地控制接口全量解锁', icon: Server },
    { title: '报告服务器', desc: '本地 Report Server 可对外提供调试报告', icon: HardDrive },
    { title: '调试历史', desc: '调试历史永久保留，HAR 导出不限条数', icon: History },
  ],
};

function formatYuan(cents: number): string {
  const yuan = cents / 100;
  if (Number.isInteger(yuan)) return String(yuan);
  return yuan.toFixed(1).replace(/\.0$/, '');
}

function cycleTitle(plan: BillingPlan): string {
  if (plan.billingCycle === 'lifetime' || plan.durationDays >= 3650) return '终身会员';
  if (plan.billingCycle === 'yearly' || plan.durationDays >= 360) return '年度会员';
  if (plan.billingCycle === 'monthly' || plan.durationDays <= 31) return '月度会员';
  return plan.name;
}

function durationLabel(plan: BillingPlan): string {
  if (plan.billingCycle === 'lifetime' || plan.durationDays >= 3650) return '永久使用';
  if (plan.billingCycle === 'yearly' || plan.durationDays >= 360) return '有效期1年';
  if (plan.durationDays > 0) return `有效期${plan.durationDays}天`;
  return plan.billingCycle === 'monthly' ? '有效期31天' : '按套餐周期生效';
}

function cycleRank(plan: BillingPlan): number {
  if (plan.billingCycle === 'monthly') return 0;
  if (plan.billingCycle === 'yearly') return 1;
  if (plan.billingCycle === 'lifetime') return 2;
  return 3;
}

function pickPlan(plans: BillingPlan[], tier: PaidTier, cycle?: string): BillingPlan | undefined {
  const ofTier = plans.filter((p) => p.tier === tier);
  return (
    (cycle ? ofTier.find((p) => p.billingCycle === cycle) : undefined) ||
    ofTier.find((p) => p.billingCycle === 'monthly') ||
    ofTier[0]
  );
}

const PLAN_CACHE_TTL_MS = 5 * 60 * 1000;
let cachedPlans: BillingPlan[] | null = null;
let cachedPlansAt = 0;
let inflightPlans: Promise<BillingPlan[] | null> | null = null;

/** Silently warms the billing plan cache on startup so opening UpgradeModal never flickers. */
export function preloadBillingPlans(): Promise<BillingPlan[] | null> {
  if (cachedPlans && Date.now() - cachedPlansAt < PLAN_CACHE_TTL_MS) {
    return Promise.resolve(cachedPlans);
  }
  if (inflightPlans) return inflightPlans;
  inflightPlans = api
    .listBillingPlans()
    .then((list) => {
      if (!Array.isArray(list)) return null;
      const activePlans = list.filter((p) => p.active && (p.tier === 'pro' || p.tier === 'ultra'));
      if (activePlans.length === 0) return null;
      cachedPlans = activePlans;
      cachedPlansAt = Date.now();
      return activePlans;
    })
    .catch(() => null)
    .finally(() => {
      inflightPlans = null;
    });
  return inflightPlans;
}

function plansEqual(a: BillingPlan[], b: BillingPlan[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (
      x.id !== y.id ||
      x.productId !== y.productId ||
      x.tier !== y.tier ||
      x.billingCycle !== y.billingCycle ||
      x.priceCents !== y.priceCents ||
      x.currency !== y.currency ||
      x.durationDays !== y.durationDays ||
      x.maxDevices !== y.maxDevices ||
      x.name !== y.name ||
      x.active !== y.active
    ) {
      return false;
    }
  }
  return true;
}

export const UpgradeModal: React.FC = () => {
  const prompt = useAppStore((s) => s.upgradePrompt);
  const close = useAppStore((s) => s.closeUpgradePrompt);
  const authState = useAppStore((s) => s.authState);
  const snap = useAppStore((s) => s.entitlementSnapshot);
  const setAccountModalOpen = useAppStore((s) => s.setAccountModalOpen);
  const showToast = useAppStore((s) => s.showToast);
  const refreshEntitlementSnapshot = useAppStore((s) => s.refreshEntitlementSnapshot);

  const initialPlans = cachedPlans ?? BILLING_PLANS;
  const [selectedTier, setSelectedTier] = useState<PaidTier>('pro');
  const [plans, setPlans] = useState<BillingPlan[]>(initialPlans);
  const [selectedPlanId, setSelectedPlanId] = useState(initialPlans[0].id);

  useEffect(() => {
    if (!prompt) return;
    let active = true;
    void preloadBillingPlans().then((activePlans) => {
      if (!active || !activePlans) return;
      setPlans((prev) => (plansEqual(prev, activePlans) ? prev : activePlans));
    });
    return () => {
      active = false;
    };
  }, [prompt]);
  const [creatingOrder, setCreatingOrder] = useState(false);
  const [pendingOrder, setPendingOrder] = useState<BillingOrder | null>(null);
  const [checkingOrder, setCheckingOrder] = useState(false);
  const scrollViewportRef = useRef<HTMLElement | null>(null);

  const requiredRank = TIER_RANK[prompt?.requiredPlan === 'ultra' ? 'ultra' : 'pro'];
  const currentRank = TIER_RANK[snap.plan] ?? 0;

  const availableTiers = useMemo(() => {
    const tiers = Array.from(new Set(plans.map((p) => p.tier).filter((t): t is PaidTier => t === 'pro' || t === 'ultra')));
    return tiers
      .filter((tier) => TIER_RANK[tier] >= requiredRank && TIER_RANK[tier] >= currentRank)
      .sort((a, b) => TIER_RANK[a] - TIER_RANK[b]);
  }, [plans, requiredRank, currentRank]);

  const tierPlans = useMemo(
    () => plans.filter((p) => p.tier === selectedTier).sort((a, b) => cycleRank(a) - cycleRank(b)),
    [plans, selectedTier]
  );

  const selectedPlan = plans.find((p) => p.id === selectedPlanId) || tierPlans[0];
  const benefits = TIER_BENEFITS[selectedTier];

  useEffect(() => {
    if (!prompt) {
      setPendingOrder(null);
      return;
    }
    void refreshEntitlementSnapshot();
    setPendingOrder(null);
    const nextTier =
      availableTiers.find((t) => t === (prompt.requiredPlan === 'ultra' ? 'ultra' : 'pro')) ||
      availableTiers[0] ||
      'pro';
    setSelectedTier(nextTier);
    const preferred = pickPlan(plans, nextTier);
    if (preferred) setSelectedPlanId(preferred.id);
    // Reset only when a new upgrade prompt opens — never wipe pendingOrder on background plan/entitlement updates.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prompt]);

  useEffect(() => {
    if (!prompt || availableTiers.length === 0) return;
    if (!availableTiers.includes(selectedTier)) {
      const nextTier = availableTiers[0];
      setSelectedTier(nextTier);
      const preferred = pickPlan(plans, nextTier);
      if (preferred) setSelectedPlanId(preferred.id);
      return;
    }
    if (!plans.some((p) => p.id === selectedPlanId && p.tier === selectedTier)) {
      const preferred = pickPlan(plans, selectedTier);
      if (preferred) setSelectedPlanId(preferred.id);
    }
  }, [prompt, plans, availableTiers, selectedTier, selectedPlanId]);

  const applyOrder = async (latest: BillingOrder, announce: boolean, isCancelled?: () => boolean) => {
    if (isCancelled?.()) return;
    setPendingOrder(latest);
    if (String(latest.status || '').toLowerCase() === 'paid') {
      await api.refreshAuthUserInfo();
      await refreshEntitlementSnapshot();
      if (isCancelled?.()) return;
      showToast('订阅已激活');
      close();
      return;
    }
    if (announce) showToast(`订单状态：${latest.status}（暂未支付）`);
  };

  useEffect(() => {
    if (!prompt) return;
    const viewport = scrollViewportRef.current;
    if (viewport) viewport.scrollTop = 0;
  }, [prompt, selectedTier]);

  useEffect(() => {
    const terminal = new Set(['paid', 'expired', 'canceled', 'cancelled', 'failed', 'refunded']);
    if (!prompt || !pendingOrder || terminal.has(String(pendingOrder.status || '').toLowerCase())) return;
    let cancelled = false;
    const orderId = pendingOrder.id;
    const timer = window.setInterval(() => {
      void api
        .getBillingOrder(orderId)
        .then((latest) => applyOrder(latest, false, () => cancelled))
        .catch(() => undefined);
    }, 2500);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [prompt, pendingOrder?.id, pendingOrder?.status]);

  if (!prompt) return null;

  const label = KEY_LABELS[prompt.key] || prompt.key;
  const showReason = prompt.key !== 'subscription.upgrade';
  const title = currentRank >= TIER_RANK.pro ? '升级会员' : '开通会员';

  const selectTier = (tier: PaidTier) => {
    const cycle = selectedPlan?.billingCycle;
    setSelectedTier(tier);
    const next = pickPlan(plans, tier, cycle);
    if (next) setSelectedPlanId(next.id);
  };

  const handlePurchase = async () => {
    if (!authState.authenticated) {
      close();
      setAccountModalOpen(true);
      return;
    }
    if (!selectedPlan) {
      showToast('请选择订阅套餐', { variant: 'error' });
      return;
    }
    setCreatingOrder(true);
    try {
      const order = await api.createBillingOrder(selectedPlan.id, 'wechat');
      setPendingOrder(order);
      showToast(`已生成订单，金额 ¥${formatYuan(order.amountCents)}`);
    } catch (e) {
      showToast(e instanceof Error ? e.message : '创建订单失败', { variant: 'error' });
    } finally {
      setCreatingOrder(false);
    }
  };

  const handleCheckOrder = async () => {
    if (!pendingOrder) return;
    setCheckingOrder(true);
    try {
      const latest = await api.getBillingOrder(pendingOrder.id);
      await applyOrder(latest, true);
    } catch (e) {
      showToast(e instanceof Error ? e.message : '查询订单失败', { variant: 'error' });
    } finally {
      setCheckingOrder(false);
    }
  };

  const purchaseLabel = !authState.authenticated
    ? '登录后购买'
    : creatingOrder
      ? '创建订单中...'
      : pendingOrder
        ? '重新下单'
        : '立即购买';

  return (
    <Dialog open={Boolean(prompt)} onOpenChange={(open) => !open && close()}>
      <DialogContent
        hideClose
        sx={{
          width: 520,
          maxWidth: '94vw',
          height: 680,
          maxHeight: '90vh',
          backgroundColor: 'var(--bg-canvas)',
        }}
      >
        <Box
          sx={{
            position: 'relative',
            zIndex: 1,
            display: 'flex',
            height: 52,
            flexShrink: 0,
            alignItems: 'center',
            justifyContent: 'center',
            px: '48px',
            borderBottom: '1px solid var(--border-subtle)',
            backgroundColor: 'var(--bg-canvas)',
          }}
        >
          <Box sx={{ fontSize: 16, fontWeight: 600, color: 'var(--text-primary)' }}>{title}</Box>
          <IconButton
            aria-label="关闭"
            onClick={close}
            sx={{
              position: 'absolute',
              right: 12,
              top: '50%',
              transform: 'translateY(-50%)',
              width: 28,
              height: 28,
              borderRadius: '4px',
              color: 'var(--text-secondary)',
              '&:hover': { backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' },
            }}
          >
            <X size={ICON_LG} strokeWidth={1.75} />
          </IconButton>
        </Box>

        <Scrollbar ref={scrollViewportRef} scrollX={false} defer={false} sx={{ flex: 1, minHeight: 0 }}>
          <Box sx={{ px: '22px', pt: '6px', pb: '18px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {snap.source === 'trial' && (
              <Box sx={{ fontSize: 12.5, lineHeight: 1.6, color: 'var(--text-secondary)' }}>
                当前为 Pro 试用，购买后按所选套餐生效
              </Box>
            )}

            {showReason && (
              <Box sx={{ fontSize: 12.5, lineHeight: 1.6, color: 'var(--text-secondary)' }}>
                {prompt.reason === 'quota_exceeded'
                  ? `「${label}」已达当前套餐上限 ${prompt.limit ?? ''}，开通${PLAN_TITLES[prompt.requiredPlan === 'ultra' ? 'ultra' : 'pro']}后即可解除限制。`
                  : `「${label}」需要 ${PLAN_TITLES[prompt.requiredPlan === 'ultra' ? 'ultra' : 'pro']}，选择套餐即可解锁。`}
              </Box>
            )}

            {snap.plan === 'free' && (
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <ButtonBase
                  type="button"
                  disabled={!authState.authenticated || !snap.trialEligible}
                  onClick={() => {
                    if (!authState.authenticated) {
                      close();
                      setAccountModalOpen(true);
                      return;
                    }
                    void api
                      .startBillingTrial()
                      .then(async () => {
                        await refreshEntitlementSnapshot();
                        showToast('Pro 试用已开始');
                        close();
                      })
                      .catch((err) => {
                        showToast(err instanceof Error ? err.message : '无法开始试用', { variant: 'error' });
                      });
                  }}
                  sx={{
                    height: 36,
                    borderRadius: '8px',
                    border: '1px solid var(--accent)',
                    color: 'var(--accent)',
                    fontSize: 13.5,
                    fontWeight: 600,
                    opacity: authState.authenticated && !snap.trialEligible ? 0.55 : 1,
                  }}
                >
                  {authState.authenticated ? '开始 30 天试用' : '登录后开始 30 天试用'}
                </ButtonBase>
                {authState.authenticated && !snap.trialEligible && snap.trialReason && (
                  <Box sx={{ fontSize: 12, color: 'var(--text-secondary)' }}>{snap.trialReason}</Box>
                )}
              </Box>
            )}

            {availableTiers.length > 1 && (
              <Box
                sx={{
                  display: 'grid',
                  gridTemplateColumns: `repeat(${availableTiers.length}, minmax(0, 1fr))`,
                  gap: '8px',
                  p: '4px',
                  borderRadius: '10px',
                  backgroundColor: 'var(--bg-elevated)',
                }}
              >
                {availableTiers.map((tier) => {
                  const active = selectedTier === tier;
                  return (
                    <ButtonBase
                      key={tier}
                      type="button"
                      onClick={() => selectTier(tier)}
                      sx={{
                        height: 36,
                        borderRadius: '8px',
                        fontSize: 13.5,
                        fontWeight: active ? 600 : 500,
                        color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                        backgroundColor: active ? 'var(--bg-canvas)' : 'transparent',
                        boxShadow: active ? 'inset 0 0 0 1px var(--accent)' : 'none',
                        '&:hover': { color: 'var(--text-primary)' },
                      }}
                    >
                      {PLAN_TITLES[tier]}
                    </ButtonBase>
                  );
                })}
              </Box>
            )}

            <Box>
              <Box sx={{ fontSize: 13, color: 'var(--text-secondary)', mb: '10px' }}>会员套餐</Box>
              <Box
                sx={{
                  display: 'grid',
                  gridTemplateColumns: `repeat(${Math.max(tierPlans.length, 1)}, minmax(0, 1fr))`,
                  gap: '10px',
                }}
              >
                {tierPlans.map((plan) => {
                  const selected = selectedPlan?.id === plan.id;
                  return (
                    <ButtonBase
                      key={plan.id}
                      type="button"
                      onClick={() => setSelectedPlanId(plan.id)}
                      sx={{
                        minHeight: 148,
                        px: '10px',
                        py: '16px',
                        borderRadius: '12px',
                        border: '1.5px solid',
                        borderColor: selected ? 'var(--accent)' : 'var(--border-subtle)',
                        backgroundColor: 'var(--bg-elevated)',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        textAlign: 'center',
                        gap: '10px',
                      }}
                    >
                      <Box sx={{ fontSize: 15, fontWeight: 600, color: 'var(--text-primary)' }}>{cycleTitle(plan)}</Box>
                      <Box sx={{ display: 'flex', alignItems: 'baseline', color: 'var(--accent)', lineHeight: 1 }}>
                        <Box component="span" sx={{ fontSize: 18, fontWeight: 700, mr: '1px' }}>
                          ¥
                        </Box>
                        <Box
                          component="span"
                          sx={{
                            fontSize: tierPlans.length > 2 ? 26 : 30,
                            fontWeight: 700,
                            letterSpacing: '-0.02em',
                          }}
                        >
                          {formatYuan(plan.priceCents)}
                        </Box>
                      </Box>
                      <Box sx={{ fontSize: 12.5, color: 'var(--text-muted)' }}>{durationLabel(plan)}</Box>
                    </ButtonBase>
                  );
                })}
              </Box>
            </Box>

            <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: '6px', fontSize: 12, lineHeight: 1.7, color: 'var(--text-secondary)' }}>
              <Box sx={{ color: '#ef4444', mt: '1px', flexShrink: 0 }}>*</Box>
              <Box>
                会员能力随所选套餐生效，最多 {selectedPlan?.maxDevices ?? (selectedTier === 'ultra' ? 10 : 6)}{' '}
                台设备同时使用。购买会员则代表您同意我们的
                <Box
                  component="button"
                  type="button"
                  onClick={() => void api.openExternalURL('https://shiguanglab.com/terms')}
                  sx={{
                    display: 'inline',
                    border: 0,
                    p: 0,
                    mx: '2px',
                    background: 'none',
                    color: 'var(--accent)',
                    fontSize: 12,
                    cursor: 'pointer',
                    '&:hover': { textDecoration: 'underline' },
                  }}
                >
                  《服务条款》
                </Box>
                。
              </Box>
            </Box>

            {pendingOrder && (
              <Box
                sx={{
                  p: '12px 14px',
                  borderRadius: '10px',
                  border: '1px solid var(--border-subtle)',
                  backgroundColor: 'var(--bg-elevated)',
                  fontSize: 12.5,
                  lineHeight: 1.6,
                  color: 'var(--text-secondary)',
                }}
              >
                <Box sx={{ color: 'var(--text-primary)', fontWeight: 600, mb: '4px' }}>订单待支付</Box>
                订单号 {pendingOrder.id} · ¥{formatYuan(pendingOrder.amountCents)} · 状态 {pendingOrder.status}
                <Box sx={{ mt: '4px', fontSize: 12, color: 'var(--text-muted)' }}>
                  当前客户端尚未返回付款二维码或支付链接，请在拾光账户页完成支付后点击「刷新状态」。
                </Box>
                <Box sx={{ mt: '8px' }}>
                  <ButtonBase
                    type="button"
                    disabled={checkingOrder}
                    onClick={() => void handleCheckOrder()}
                    sx={{
                      height: 28,
                      px: '10px',
                      borderRadius: '6px',
                      border: '1px solid var(--border-subtle)',
                      color: 'var(--text-primary)',
                      fontSize: 12.5,
                      '&:hover': { backgroundColor: 'var(--bg-hover)' },
                    }}
                  >
                    {checkingOrder ? '查询中...' : '刷新订单状态'}
                  </ButtonBase>
                </Box>
              </Box>
            )}

            <Box>
              <Box sx={{ fontSize: 13, color: 'var(--text-secondary)', mb: '10px' }}>
                {PLAN_TITLES[selectedTier]}权益
              </Box>
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {benefits.map((item) => {
                  const Icon = item.icon;
                  return (
                    <Box
                      key={item.title}
                      sx={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '12px',
                        px: '14px',
                        py: '12px',
                        borderRadius: '10px',
                        border: '1px solid var(--border-subtle)',
                        backgroundColor: 'var(--bg-elevated)',
                      }}
                    >
                      <Box sx={{ color: 'var(--text-secondary)', display: 'flex', flexShrink: 0 }}>
                        <Icon size={20} strokeWidth={1.7} />
                      </Box>
                      <Box sx={{ minWidth: 0 }}>
                        <Box sx={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)', lineHeight: 1.3 }}>
                          {item.title}
                        </Box>
                        <Box sx={{ fontSize: 12.5, color: 'var(--text-secondary)', mt: '3px', lineHeight: 1.45 }}>
                          {item.desc}
                        </Box>
                      </Box>
                    </Box>
                  );
                })}
              </Box>
            </Box>
          </Box>
        </Scrollbar>

        <Box sx={{ flexShrink: 0, px: '20px', pt: '10px', pb: '16px', backgroundColor: 'var(--bg-canvas)' }}>
          <ButtonBase
            type="button"
            disabled={creatingOrder}
            onClick={() => void handlePurchase()}
            sx={{
              width: '100%',
              height: 46,
              borderRadius: '10px',
              backgroundColor: 'var(--accent)',
              color: '#ffffff',
              fontSize: 16,
              fontWeight: 700,
              letterSpacing: '0.04em',
              '&:hover': { backgroundColor: 'var(--accent-hover)' },
              '&.Mui-disabled': { opacity: 0.55, color: '#ffffff' },
            }}
          >
            {purchaseLabel}
          </ButtonBase>
        </Box>
      </DialogContent>
    </Dialog>
  );
};
