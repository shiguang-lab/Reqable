import { api } from '../services/api';
import type { BillingPlan } from '../types/models';

const PLAN_CACHE_TTL_MS = 5 * 60 * 1000;
let cachedPlans: BillingPlan[] | null = null;
let cachedPlansAt = 0;
let inflightPlans: Promise<BillingPlan[] | null> | null = null;

export function getCachedBillingPlans(): BillingPlan[] | null {
  return cachedPlans;
}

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
