'use client';

import { Info } from 'lucide-react';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';

export function PortfolioImportInfo() {
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label="How portfolio import protects your brokerage account"
            className="inline-flex h-7 w-7 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Info className="h-4 w-4" />
          </button>
        </TooltipTrigger>
        <TooltipContent side="bottom" className="max-w-xs text-left leading-relaxed">
          <p>
            Your brokerage account stays untouched: TradeSignal never connects to it, sees
            your brokerage login, or places trades. You choose a CSV or Excel export from your
            device. Your browser reads that file and sends its transaction rows and file name
            to TradeSignal to save in your portfolio; the original file itself is not uploaded.
          </p>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
