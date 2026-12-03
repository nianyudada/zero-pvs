import React, { useCallback, useState } from 'react';
import { RotateCcw } from 'lucide-react';

export type LegendMarkerType =
  | 'bar'
  | 'line'
  | 'dashed'
  | 'dotted'
  | 'area'
  | 'dot'
  | 'band';

export interface LegendItemConfig {
  key: string;
  label: string;
  color: string;
  marker?: LegendMarkerType;
  labelClassName?: string;
}

export function useHiddenSeries(initialHidden: string[] = []) {
  const [hiddenKeys, setHiddenKeys] = useState<Set<string>>(
    () => new Set(initialHidden)
  );

  const toggle = useCallback((key: string) => {
    setHiddenKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  }, []);

  const isHidden = useCallback(
    (key: string) => hiddenKeys.has(key),
    [hiddenKeys]
  );

  const reset = useCallback(() => {
    setHiddenKeys(new Set());
  }, []);

  return {
    hiddenKeys,
    toggle,
    isHidden,
    reset,
    hiddenCount: hiddenKeys.size,
  };
}

interface InteractiveLegendProps {
  items: LegendItemConfig[];
  hiddenKeys: Set<string>;
  onToggle: (key: string) => void;
  onReset?: () => void;
  prefixLabel?: string;
  className?: string;
  showHint?: boolean;
}

function LegendSwatch({
  marker = 'bar',
  color,
  hidden,
}: {
  marker?: LegendMarkerType;
  color: string;
  hidden: boolean;
}) {
  const activeColor = hidden ? '#cbd5e1' : color;

  if (marker === 'line') {
    return (
      <span
        className="w-3.5 h-0.5 rounded-full inline-block shrink-0 transition-colors"
        style={{ backgroundColor: activeColor }}
      />
    );
  }
  if (marker === 'dashed') {
    return (
      <span
        className="w-3.5 h-0 border-t-2 border-dashed inline-block shrink-0 transition-colors"
        style={{ borderColor: activeColor }}
      />
    );
  }
  if (marker === 'dotted') {
    return (
      <span
        className="w-3.5 h-0 border-t-2 border-dotted inline-block shrink-0 transition-colors"
        style={{ borderColor: activeColor }}
      />
    );
  }
  if (marker === 'area') {
    return (
      <span
        className="w-3 h-2.5 rounded-xs inline-block shrink-0 border transition-colors"
        style={{
          backgroundColor: hidden ? '#f1f5f9' : `${color}33`,
          borderColor: activeColor,
        }}
      />
    );
  }
  if (marker === 'band') {
    return (
      <span
        className="w-3 h-2.5 rounded-xs inline-block shrink-0 border transition-colors"
        style={{
          backgroundColor: hidden ? '#f1f5f9' : `${color}2e`,
          borderColor: activeColor,
        }}
      />
    );
  }
  if (marker === 'dot') {
    return (
      <span
        className="w-2.5 h-2.5 rounded-full inline-block shrink-0 transition-colors"
        style={{ backgroundColor: activeColor }}
      />
    );
  }
  return (
    <span
      className="w-2.5 h-2.5 rounded-xs inline-block shrink-0 transition-colors"
      style={{ backgroundColor: activeColor }}
    />
  );
}

export const InteractiveLegend: React.FC<InteractiveLegendProps> = ({
  items,
  hiddenKeys,
  onToggle,
  onReset,
  prefixLabel,
  className = '',
  showHint = false,
}) => {
  const visibleHiddenCount = items.filter((item) =>
    hiddenKeys.has(item.key)
  ).length;

  return (
    <div
      className={`flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-xs ${className}`}
    >
      {prefixLabel && (
        <span className="text-[11px] font-medium text-slate-400 mr-0.5 select-none">
          {prefixLabel}
        </span>
      )}
      {items.map((item) => {
        const hidden = hiddenKeys.has(item.key);
        return (
          <button
            key={item.key}
            type="button"
            onClick={() => onToggle(item.key)}
            aria-pressed={!hidden}
            title={hidden ? `点击显示「${item.label}」` : `点击隐藏「${item.label}」`}
            className={`inline-flex items-center gap-1.5 px-1.5 py-0.5 rounded transition-colors cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/40 whitespace-nowrap ${
              hidden
                ? 'text-slate-400 line-through decoration-slate-300 hover:bg-slate-100 hover:text-slate-600'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <LegendSwatch
              marker={item.marker}
              color={item.color}
              hidden={hidden}
            />
            <span className={!hidden && item.labelClassName ? item.labelClassName : ''}>
              {item.label}
            </span>
          </button>
        );
      })}
      {visibleHiddenCount > 0 && onReset && (
        <button
          type="button"
          onClick={onReset}
          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] text-teal-700 hover:bg-teal-50 transition-colors cursor-pointer whitespace-nowrap"
        >
          <RotateCcw className="w-3 h-3" />
          恢复全部
        </button>
      )}
      {showHint && visibleHiddenCount === 0 && (
        <span className="text-[11px] text-slate-400 ml-auto hidden sm:inline select-none">
          点击指标可隐藏/显示
        </span>
      )}
    </div>
  );
};
