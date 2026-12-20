import type { EntitlementSnapshot, SubscriptionPlan } from '../types/models';

export type MembershipBenefitId =
  | 'advanced'
  | 'quota'
  | 'devices'
  | 'protocol'
  | 'toolbox'
  | 'history'
  | 'mcp'
  | 'automation';

export interface MembershipBenefit {
  id: MembershipBenefitId;
  title: string;
  desc: string;
  unlocked: boolean;
  badge: string;
  requiredPlan: SubscriptionPlan;
  action?: 'devices';
}

const PLAN_RANK: Record<SubscriptionPlan, number> = {
  free: 0,
  pro: 1,
  ultra: 2,
};

function planOf(snapshot: EntitlementSnapshot): SubscriptionPlan {
  if (snapshot.plan === 'ultra' || snapshot.plan === 'pro') return snapshot.plan;
  return 'free';
}

function featureOn(snapshot: EntitlementSnapshot, key: string, fallback: boolean): boolean {
  if (Object.prototype.hasOwnProperty.call(snapshot.features ?? {}, key)) {
    return Boolean(snapshot.features[key]);
  }
  return fallback;
}

function quotaOf(snapshot: EntitlementSnapshot, key: string, fallback: number): number {
  const value = snapshot.quotas?.[key];
  return typeof value === 'number' ? value : fallback;
}

function deviceLimit(plan: SubscriptionPlan, snapshot: EntitlementSnapshot): number {
  const fallback = plan === 'ultra' ? 10 : plan === 'pro' ? 6 : 1;
  return quotaOf(snapshot, 'devices.max', fallback);
}

function unlimitedRewrite(plan: SubscriptionPlan, snapshot: EntitlementSnapshot): boolean {
  const fallback = plan === 'free' ? 3 : -1;
  return quotaOf(snapshot, 'rewrite.active_rules', fallback) < 0;
}

function historyDays(plan: SubscriptionPlan, snapshot: EntitlementSnapshot): number {
  const fallback = plan === 'ultra' ? -1 : plan === 'pro' ? 30 : 14;
  return quotaOf(snapshot, 'history.retention_days', fallback);
}

function harLimit(plan: SubscriptionPlan, snapshot: EntitlementSnapshot): number {
  const fallback = plan === 'free' ? 20 : -1;
  return quotaOf(snapshot, 'export.har_max', fallback);
}

function mcpDaily(plan: SubscriptionPlan, snapshot: EntitlementSnapshot): number {
  const fallback = plan === 'ultra' ? -1 : plan === 'pro' ? 200 : 20;
  return quotaOf(snapshot, 'mcp.daily_calls', fallback);
}

function trialActive(snapshot: EntitlementSnapshot): boolean {
  return snapshot.source === 'trial' && planOf(snapshot) === 'pro';
}

function unlockedBadge(snapshot: EntitlementSnapshot, unlocked: boolean, locked: string): string {
  if (!unlocked) return locked;
  return trialActive(snapshot) ? '试用中' : '已解锁';
}

export function membershipBenefits(snapshot: EntitlementSnapshot): MembershipBenefit[] {
  const plan = planOf(snapshot);
  const paid = PLAN_RANK[plan] >= PLAN_RANK.pro;
  const ultra = plan === 'ultra';
  const devices = deviceLimit(plan, snapshot);
  const trial = trialActive(snapshot);
  const advanced = featureOn(snapshot, 'proxy.turbo_mode', paid);
  const reflection = featureOn(snapshot, 'grpc.reflection', paid);
  const stream = featureOn(snapshot, 'grpc.stream', ultra);
  const toolbox = featureOn(snapshot, 'toolbox.advanced', paid);
  const mcpFull = featureOn(snapshot, 'mcp.full', ultra);
  const mcpWrite = featureOn(snapshot, 'mcp.write', paid);
  const localAPI = featureOn(snapshot, 'local_api.rewrite', ultra);
  const report = featureOn(snapshot, 'report.server', ultra);
  const perf = featureOn(snapshot, 'replay.performance', ultra);
  const replayLoop = featureOn(snapshot, 'replay.loop', paid);
  const days = historyDays(plan, snapshot);
  const har = harLimit(plan, snapshot);
  const mcpCalls = mcpDaily(plan, snapshot);

  return [
    {
      id: 'advanced',
      title: '高级调试',
      desc: advanced
        ? '极速模式、自定义限速、数据脱敏与多窗口已解锁'
        : '极速模式、自定义限速、数据脱敏与多窗口',
      unlocked: advanced,
      badge: unlockedBadge(snapshot, advanced, 'Pro 专享'),
      requiredPlan: 'pro',
    },
    {
      id: 'quota',
      title: '配额无限制',
      desc: unlimitedRewrite(plan, snapshot)
        ? '重写、脚本、断点、网关、集合与环境不设上限'
        : '免费版保留重写、脚本、集合等基础配额',
      unlocked: unlimitedRewrite(plan, snapshot),
      badge: unlockedBadge(snapshot, unlimitedRewrite(plan, snapshot), 'Pro 专享'),
      requiredPlan: 'pro',
    },
    {
      id: 'devices',
      title: '多设备',
      desc: devices > 1 ? `最多 ${devices} 台设备同时登录` : trial ? '试用期间可登录 1 台设备' : '当前可登录 1 台设备',
      unlocked: devices > 1,
      badge: devices > 1 ? unlockedBadge(snapshot, true, 'Pro 专享') : trial ? '试用仅 1 台' : 'Pro 专享',
      requiredPlan: 'pro',
      action: 'devices',
    },
    {
      id: 'protocol',
      title: '协议能力',
      desc: stream
        ? '无限 proto、Reflection 与 gRPC 双向流'
        : reflection
          ? '无限 proto，并支持 gRPC Reflection'
          : 'Unary 调用，最多导入 3 个 proto',
      unlocked: reflection,
      badge: unlockedBadge(snapshot, reflection, 'Pro 专享'),
      requiredPlan: 'pro',
    },
    {
      id: 'toolbox',
      title: '完整工具箱',
      desc: toolbox ? '27 项工具全部可用，含 HMAC、AES、RSA 与 JWT' : '基础编解码可用，高级加解密需 Pro',
      unlocked: toolbox,
      badge: unlockedBadge(snapshot, toolbox, 'Pro 专享'),
      requiredPlan: 'pro',
    },
    {
      id: 'history',
      title: '历史与重放',
      desc:
        days < 0
          ? '调试历史永久保留，循环重放与 HAR 导出不限'
          : replayLoop
            ? `调试历史保留 ${days} 天，支持定时重放，HAR 导出不限`
            : `调试历史保留 ${days} 天，HAR 单次最多 ${har} 条`,
      unlocked: replayLoop || days < 0 || days > 14,
      badge: unlockedBadge(snapshot, replayLoop || days < 0 || days > 14, 'Pro 专享'),
      requiredPlan: 'pro',
    },
    {
      id: 'mcp',
      title: 'MCP 自动化',
      desc: mcpFull
        ? '全量 MCP 工具，调用次数不限'
        : mcpWrite
          ? `每日 ${mcpCalls} 次，可读取流量并发送 REST`
          : `只读查询，每日 ${mcpCalls} 次`,
      unlocked: mcpWrite || mcpFull,
      badge: unlockedBadge(snapshot, mcpWrite || mcpFull, 'Pro 专享'),
      requiredPlan: 'pro',
    },
    {
      id: 'automation',
      title: '自动化服务',
      desc:
        localAPI && report && perf
          ? 'LocalAPI、报告服务器与高性能压测已解锁'
          : 'LocalAPI、报告服务器与高性能压测',
      unlocked: localAPI && report && perf,
      badge: localAPI && report && perf ? '已解锁' : 'Ultra 专享',
      requiredPlan: 'ultra',
    },
  ];
}

export function membershipFooter(snapshot: EntitlementSnapshot): string {
  const plan = planOf(snapshot);
  if (plan === 'ultra') {
    return `Ultra 已解锁全量 MCP、LocalAPI、流式调试与高性能压测，最多 ${deviceLimit(plan, snapshot)} 台设备`;
  }
  if (trialActive(snapshot)) {
    return `Pro 试用已解锁本地高级调试与无限配额，最多 1 台设备。到期后恢复免费版`;
  }
  if (plan === 'pro') {
    return `Pro 已解锁本地高级调试与无限配额，最多 ${deviceLimit(plan, snapshot)} 台设备。Ultra 另含全量 MCP、LocalAPI 与流式调试`;
  }
  return '升级 Pro 可解锁高级调试、无限配额和多设备；Ultra 另含全量 MCP、LocalAPI 与流式调试';
}

export function planBadgeLabel(plan: SubscriptionPlan, source?: string): string {
  if (source === 'trial' && plan === 'pro') return 'Pro 试用';
  if (plan === 'ultra') return 'Ultra';
  if (plan === 'pro') return 'Pro';
  return '';
}

export function trialStatusLabel(snapshot: EntitlementSnapshot): string {
  if (!trialActive(snapshot)) return '';
  const days = snapshot.remainingDays ?? 0;
  if (days > 0 && days <= 3) return `试用还剩 ${days} 天`;
  if (days > 0) return `剩余 ${days} 天 · 到期后恢复免费版`;
  return '到期后恢复免费版';
}
