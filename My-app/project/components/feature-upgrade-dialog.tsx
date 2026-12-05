'use client';

import Link from 'next/link';
import { Lock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { Tier } from '@/lib/tiers';
import { TIERS } from '@/lib/tiers';

export function FeatureUpgradeDialog({
  open,
  onOpenChange,
  feature,
  requiredTier,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  feature: string;
  requiredTier: Tier;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <div className="mb-1 flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Lock className="h-5 w-5" />
          </div>
          <DialogTitle>{feature} is on the {TIERS[requiredTier].name} plan</DialogTitle>
          <DialogDescription>
            Upgrade your plan to unlock this feature. Your current watchlist and portfolio data remain unchanged.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Not now</Button>
          <Button asChild>
            <Link href="/plans" onClick={() => onOpenChange(false)}>View plans</Link>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
