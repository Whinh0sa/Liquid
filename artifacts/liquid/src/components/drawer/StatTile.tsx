import type { ReactNode } from "react";

interface StatTileProps {
  icon: ReactNode;
  label: string;
  value: string;
  sub: string;
  valueColor?: string;
  valueClassName?: string;
}

export function StatTile({
  icon,
  label,
  value,
  sub,
  valueColor,
  valueClassName,
}: StatTileProps) {
  return (
    <div className="bg-slate-50 dark:bg-[#1A1F2E] rounded-xl p-3.5 border border-slate-200/80 dark:border-slate-800">
      <div className="flex items-center gap-1.5 mb-2">{icon}</div>
      <p className="text-[10px] text-muted-foreground font-medium uppercase tracking-wider mb-1">
        {label}
      </p>
      <p
        className={`font-bold text-sm leading-tight ${valueClassName ?? "text-slate-900 dark:text-slate-100"}`}
        style={valueColor ? { color: valueColor } : undefined}
      >
        {value}
      </p>
      <p className="text-[10px] text-muted-foreground mt-0.5 leading-tight">{sub}</p>
    </div>
  );
}
