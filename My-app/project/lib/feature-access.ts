import type { Tier } from '@/lib/tiers';

const TIER_RANK: Record<Tier, number> = {
  free: 0,
  pro: 1,
  expert: 2,
};

export function hasMinimumTier(currentTier: Tier, requiredTier: Tier): boolean {
  return TIER_RANK[currentTier] >= TIER_RANK[requiredTier];
}
