import React, { useEffect, useState } from 'react';

export const CountdownTimer: React.FC<{ targetIso: string; label?: string }> = ({ targetIso, label }) => {
  const [remaining, setRemaining] = useState(() => Math.max(0, new Date(targetIso).getTime() - Date.now()));

  useEffect(() => {
    const update = () => setRemaining(Math.max(0, new Date(targetIso).getTime() - Date.now()));
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [targetIso]);

  const totalSeconds = Math.floor(remaining / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const pad = (n: number) => String(n).padStart(2, '0');

  return (
    <div className="flex flex-wrap items-center gap-2.5">
      {label && <span className="text-xs font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">{label}</span>}
      <div className="flex items-center gap-1 font-mono tabular-nums text-xs sm:text-sm font-semibold text-slate-900 dark:text-white">
        <span className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800/90 border border-slate-200 dark:border-slate-700">
          {pad(days)}d
        </span>
        <span className="text-slate-400">:</span>
        <span className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800/90 border border-slate-200 dark:border-slate-700">
          {pad(hours)}h
        </span>
        <span className="text-slate-400">:</span>
        <span className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800/90 border border-slate-200 dark:border-slate-700">
          {pad(minutes)}m
        </span>
        <span className="text-slate-400">:</span>
        <span className="px-2 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/70 border border-blue-200 dark:border-blue-800 text-[#1D4ED8] dark:text-blue-300">
          {pad(seconds)}s
        </span>
      </div>
    </div>
  );
};
