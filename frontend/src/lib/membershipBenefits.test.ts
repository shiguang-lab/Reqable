import { describe, expect, it } from 'vitest';
import { membershipBenefits, membershipFooter, planBadgeLabel } from './membershipBenefits';
import type { EntitlementSnapshot } from '../types/models';

function snap(plan: EntitlementSnapshot['plan'], extra: Partial<EntitlementSnapshot> = {}): EntitlementSnapshot {
  return {
    plan,
    verified: plan !== 'free',
    deviceId: 'dev',
    features: {},
    quotas: {},
    ...extra,
  };
}

describe('membershipBenefits', () => {
  it('describes free quotas and locks paid capabilities', () => {
    const benefits = membershipBenefits(snap('free'));
    expect(benefits.find((item) => item.id === 'devices')?.desc).toContain('1 台');
    expect(benefits.find((item) => item.id === 'history')?.desc).toContain('14 天');
    expect(benefits.find((item) => item.id === 'mcp')?.desc).toContain('20');
    expect(benefits.find((item) => item.id === 'toolbox')?.unlocked).toBe(false);
    expect(benefits.find((item) => item.id === 'automation')?.unlocked).toBe(false);
    expect(planBadgeLabel('free')).toBe('');
  });

  it('unlocks pro debugging capabilities and keeps ultra automation locked', () => {
    const benefits = membershipBenefits(snap('pro'));
    expect(benefits.find((item) => item.id === 'advanced')?.unlocked).toBe(true);
    expect(benefits.find((item) => item.id === 'devices')?.desc).toContain('6 台');
    expect(benefits.find((item) => item.id === 'toolbox')?.desc).toContain('27 项');
    expect(benefits.find((item) => item.id === 'history')?.desc).toContain('30 天');
    expect(benefits.find((item) => item.id === 'mcp')?.desc).toContain('200');
    expect(benefits.find((item) => item.id === 'automation')?.unlocked).toBe(false);
    expect(membershipFooter(snap('pro'))).toContain('6 台');
  });

  it('unlocks every ultra capability from the live snapshot', () => {
    const benefits = membershipBenefits(
      snap('ultra', {
        features: {
          'proxy.turbo_mode': true,
          'grpc.reflection': true,
          'grpc.stream': true,
          'toolbox.advanced': true,
          'replay.loop': true,
          'mcp.write': true,
          'mcp.full': true,
          'local_api.rewrite': true,
          'report.server': true,
          'replay.performance': true,
        },
        quotas: {
          'devices.max': 10,
          'rewrite.active_rules': -1,
          'history.retention_days': -1,
          'export.har_max': -1,
          'mcp.daily_calls': -1,
        },
      }),
    );
    expect(benefits.every((item) => item.unlocked)).toBe(true);
    expect(benefits.find((item) => item.id === 'devices')?.desc).toContain('10 台');
    expect(benefits.find((item) => item.id === 'protocol')?.desc).toContain('双向流');
    expect(benefits.find((item) => item.id === 'history')?.desc).toContain('永久保留');
    expect(benefits.find((item) => item.id === 'mcp')?.desc).toContain('全量');
    expect(planBadgeLabel('ultra')).toBe('Ultra');
    expect(membershipFooter(snap('ultra', { quotas: { 'devices.max': 10 } }))).toContain('10 台');
  });

  it('labels a pro trial and keeps ultra cards exclusive', () => {
    const trial = snap('pro', {
      source: 'trial',
      remainingDays: 3,
      quotas: { 'devices.max': 1 },
      features: {
        'proxy.turbo_mode': true,
        'grpc.reflection': true,
        'toolbox.advanced': true,
        'replay.loop': true,
        'mcp.write': true,
        'grpc.stream': false,
        'mcp.full': false,
        'local_api.rewrite': false,
        'report.server': false,
        'replay.performance': false,
      },
    });
    const benefits = membershipBenefits(trial);
    expect(planBadgeLabel('pro', 'trial')).toBe('Pro 试用');
    expect(benefits.find((item) => item.id === 'advanced')?.badge).toBe('试用中');
    expect(benefits.find((item) => item.id === 'devices')?.badge).toBe('试用仅 1 台');
    expect(benefits.find((item) => item.id === 'automation')?.badge).toBe('Ultra 专享');
    expect(membershipFooter(trial)).toContain('1 台');
  });
});
