import React, { useState } from 'react';
import { RefreshCw } from 'lucide-react';

interface RefreshButtonProps {
  onRefresh: () => Promise<void> | void;
  label?: string;
  compact?: boolean;
  className?: string;
}

export const RefreshButton: React.FC<RefreshButtonProps> = ({
  onRefresh,
  label = 'Refresh',
  compact = false,
  className = '',
}) => {
  const [spinning, setSpinning] = useState(false);

  const handleClick = async () => {
    if (spinning) return;
    setSpinning(true);
    try {
      await Promise.resolve(onRefresh());
    } finally {
      setTimeout(() => setSpinning(false), 320);
    }
  };

  return (
    <button
      type="button"
      onClick={() => void handleClick()}
      disabled={spinning}
      aria-label={label}
      title={label}
      className={`inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#101B33] hover:bg-slate-50 dark:hover:bg-slate-800/80 text-slate-700 dark:text-slate-200 text-xs font-medium whitespace-nowrap shrink-0 disabled:opacity-70 ${
        compact ? 'p-2' : 'px-3 py-2'
      } ${className}`}
    >
      <RefreshCw className={`w-3.5 h-3.5 text-[#1D4ED8] dark:text-blue-400 ${spinning ? 'animate-spin' : ''}`} />
      {!compact && <span>{spinning ? 'Refreshing…' : label}</span>}
    </button>
  );
};
