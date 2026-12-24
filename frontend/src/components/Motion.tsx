import React, { useEffect, useState } from "react";
import { animate, motion, useReducedMotion } from "framer-motion";
import { AlertCircle, Inbox, RefreshCw } from "lucide-react";

export function PageTransition({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      initial={reduce ? false : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reduce ? 0 : 0.24, ease: [0.22, 1, 0.36, 1] }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function CountUpNumber({
  value,
  decimals = 0,
  suffix = "",
  prefix = "",
  duration = 0.75,
}: {
  value: number;
  decimals?: number;
  suffix?: string;
  prefix?: string;
  duration?: number;
}) {
  const reduce = useReducedMotion();
  const [display, setDisplay] = useState(reduce ? value : 0);

  useEffect(() => {
    if (reduce) {
      setDisplay(value);
      return;
    }
    const controls = animate(0, value, {
      duration,
      ease: [0.22, 1, 0.36, 1],
      onUpdate: (latest) => setDisplay(latest),
    });
    return () => controls.stop();
  }, [value, duration, reduce]);

  const formatted =
    decimals > 0
      ? display.toFixed(decimals)
      : Math.round(display).toLocaleString("en-US");
  return (
    <span>
      {prefix}
      {formatted}
      {suffix}
    </span>
  );
}

export function HorizontalProgressBar({
  pct,
  color = "#1E5E3F",
  delay = 0,
  height = 8,
}: {
  pct: number;
  color?: string;
  delay?: number;
  height?: number;
}) {
  const reduce = useReducedMotion();
  const clamped = Math.max(0, Math.min(100, pct));
  return (
    <div
      className="w-full overflow-hidden rounded-full bg-[#ECECE8]"
      style={{ height }}
    >
      <motion.div
        className="h-full rounded-full"
        style={{ backgroundColor: clamped === 0 ? "#D1D5DB" : color }}
        initial={reduce ? false : { width: 0 }}
        animate={{ width: `${clamped}%` }}
        transition={{
          duration: reduce ? 0 : 0.65,
          delay: reduce ? 0 : delay,
          ease: [0.22, 1, 0.36, 1],
        }}
      />
    </div>
  );
}

export function VerticalBarChart({
  data,
  maxValue = 100,
  highlightIndex,
  height = 170,
}: {
  data: { label: string; value: number; sublabel?: string; color?: string }[];
  maxValue?: number;
  highlightIndex?: number;
  height?: number;
}) {
  const reduce = useReducedMotion();
  const denom = maxValue > 0 ? maxValue : 1;
  return (
    <div className="flex items-end gap-3 w-full" style={{ height }}>
      {data.map((item, idx) => {
        const pct = Math.max(0, Math.min(100, (item.value / denom) * 100));
        const isZero = item.value <= 0;
        const fill = isZero
          ? "#D1D5DB"
          : item.color || (highlightIndex === idx ? "#1E5E3F" : "#7DD8B0");
        return (
          <div
            key={`${item.label}-${idx}`}
            className="flex-1 flex flex-col items-center h-full justify-end group"
          >
            <span className="text-[11px] font-medium text-[#6B7280] mb-1.5 opacity-80 group-hover:opacity-100 group-hover:text-[#1E3A2F] transition-opacity">
              {item.sublabel ?? `${Math.round(item.value)}%`}
            </span>
            <div className="w-full flex-1 flex items-end justify-center">
              <motion.div
                className="w-full max-w-[44px] rounded-[10px]"
                style={{ backgroundColor: fill, transformOrigin: "bottom" }}
                initial={reduce ? false : { scaleY: 0, height: `${Math.max(4, pct)}%` }}
                animate={{ scaleY: 1, height: `${Math.max(4, pct)}%` }}
                transition={{
                  duration: reduce ? 0 : 0.65,
                  delay: reduce ? 0 : idx * 0.05,
                  ease: [0.22, 1, 0.36, 1],
                }}
              />
            </div>
            <span className="text-[12px] text-[#6B7280] mt-2 font-medium truncate max-w-full">
              {item.label}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export function SkeletonCard({ rows = 3 }: { rows?: number }) {
  return (
    <div className="ao-card space-y-3" aria-busy="true">
      <div className="ao-skeleton h-4 w-1/3" />
      <div className="ao-skeleton h-8 w-1/2" />
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="ao-skeleton h-3.5 w-full" />
      ))}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  actionLabel,
  onAction,
}: {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="ao-card flex flex-col items-center justify-center text-center py-12">
      <div className="w-14 h-14 rounded-2xl bg-[#E3F7EE] flex items-center justify-center text-[#1E3A2F] mb-4">
        <Inbox className="w-6 h-6" />
      </div>
      <h3 className="text-base font-semibold text-[#111827]">{title}</h3>
      <p className="text-sm text-[#6B7280] mt-1 max-w-sm">{description}</p>
      {actionLabel && onAction && (
        <button type="button" onClick={onAction} className="ao-btn-primary mt-5">
          {actionLabel}
        </button>
      )}
    </div>
  );
}

export function ErrorBanner({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="rounded-[14px] border border-[#F5A46B] bg-[#FEF0E6] px-4 py-3 flex items-center justify-between gap-4 text-sm text-[#7C3A0E]"
    >
      <div className="flex items-center gap-2.5">
        <AlertCircle className="w-4 h-4 shrink-0" />
        <span>{message}</span>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex items-center gap-1.5 rounded-[10px] bg-white border border-[#F5A46B] px-3 py-1.5 text-xs font-semibold text-[#7C3A0E] hover:bg-[#FFF7F2] shrink-0"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Retry
        </button>
      )}
    </div>
  );
}
