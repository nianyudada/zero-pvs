import React, { useMemo, useState } from 'react';
import {
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Download,
  ScanSearch,
  Wrench,
} from 'lucide-react';
import {
  MONTHLY_REVENUE_SERIES,
  QUARTER_HOUR_POWER_CURVE,
  TENANTS,
  computeStationRevenue,
} from '../data/demoData';
import { AlarmLog, PVStation, TariffContract } from '../types';
import {
  InteractiveLegend,
  LegendItemConfig,
  useHiddenSeries,
} from './InteractiveLegend';

interface EnergyEfficiencyAnalysisProps {
  stations: PVStation[];
  contracts: TariffContract[];
  alarms: AlarmLog[];
  onInspectSite: (siteId: string) => void;
  onJumpToStringInspection: (siteId: string) => void;
  onQuickDispatch: (siteId: string, title: string) => void;
  onExportClick?: (label: string) => void;
}

type PeriodDimension = 'day' | 'month' | 'year';
type SortOrder = 'desc' | 'asc';
type BenchmarkMode = 'mean' | 'p80';
type EfficiencyTier = 'excellent' | 'normal' | 'low' | 'poor';
type LossLevel = 'high' | 'medium' | 'low' | 'none';

const MONTH_SEASON_FACTOR = [
  0.66, 0.74, 0.91, 1.05, 1.18, 1.24, 1.28, 1.21, 1.07, 0.96, 1.0, 0.71,
];
const LATEST_DAY = '2026-11-30';
const MIN_DAY = '2024-01-01';
const LATEST_MONTH = '2026-11';
const MIN_MONTH = '2024-01';
const AVAILABLE_YEARS = [2026, 2025, 2024];

const TIER_META: Record<
  EfficiencyTier,
  { label: string; color: string; textClass: string }
> = {
  excellent: { label: '优秀标杆', color: '#0F766E', textClass: 'text-teal-700' },
  normal: { label: '正常水平', color: '#0284C7', textClass: 'text-sky-700' },
  low: { label: '中损异常', color: '#EA580C', textClass: 'text-orange-700' },
  poor: { label: '高损异常', color: '#DC2626', textClass: 'text-red-700' },
};

const LOSS_LEVEL_META: Record<
  LossLevel,
  { label: string; statusText: string; textClass: string }
> = {
  high: {
    label: '重度损失（一级）',
    statusText: '发现异常 · 重度损失',
    textClass: 'text-red-700 font-semibold',
  },
  medium: {
    label: '中度损失（二级）',
    statusText: '发现异常 · 中度损失',
    textClass: 'text-orange-700 font-medium',
  },
  low: {
    label: '轻度损失（三级）',
    statusText: '发现异常 · 轻度损失',
    textClass: 'text-amber-700 font-medium',
  },
  none: {
    label: '无异常',
    statusText: '运行正常',
    textClass: 'text-emerald-700 font-medium',
  },
};

const TREND_COLORS = [
  '#0F766E',
  '#0284C7',
  '#10B981',
  '#6366F1',
  '#8B5CF6',
  '#64748B',
  '#D97706',
  '#EA580C',
  '#DC2626',
];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function getDaysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

function shiftDay(dayStr: string, delta: number): string {
  const [y, m, d] = dayStr.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, (d || 1) + delta);
  const next = `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
  if (next < MIN_DAY) return MIN_DAY;
  if (next > LATEST_DAY) return LATEST_DAY;
  return next;
}

function shiftMonth(monthStr: string, delta: number): string {
  const [y, m] = monthStr.split('-').map(Number);
  const total = y * 12 + ((m || 1) - 1) + delta;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const next = `${ny}-${pad2(nm)}`;
  if (next < MIN_MONTH) return MIN_MONTH;
  if (next > LATEST_MONTH) return LATEST_MONTH;
  return next;
}

function computeDailyWeatherFactor(year: number, month: number, day: number): number {
  const seed = year * 372 + month * 31 + day;
  const wave = Math.sin(seed * 1.37) * 0.13 + Math.cos(seed * 0.63) * 0.08;
  return Number(Math.max(0.68, Math.min(1.22, 1 + wave)).toFixed(3));
}

export const EnergyEfficiencyAnalysis: React.FC<EnergyEfficiencyAnalysisProps> = ({
  stations,
  contracts,
  onInspectSite,
  onJumpToStringInspection,
  onQuickDispatch,
  onExportClick,
}) => {
  const [tenantFilter, setTenantFilter] = useState<string>('all');
  const [periodMode, setPeriodMode] = useState<PeriodDimension>('day');
  const [selectedDay, setSelectedDay] = useState<string>(LATEST_DAY);
  const [selectedMonth, setSelectedMonth] = useState<string>(LATEST_MONTH);
  const [selectedYear, setSelectedYear] = useState<number>(2026);
  const [sortOrder, setSortOrder] = useState<SortOrder>('asc');
  const [benchmarkMode, setBenchmarkMode] = useState<BenchmarkMode>('mean');
  const [chartTab, setChartTab] = useState<'ranking' | 'trend'>('ranking');
  const [dispatchedIds, setDispatchedIds] = useState<Record<string, boolean>>({});

  const barLegend = useHiddenSeries();
  const trendLegend = useHiddenSeries();

  const tenantMap = useMemo(
    () => Object.fromEntries(TENANTS.map((t) => [t.id, t])),
    []
  );
  const contractMap = useMemo(
    () => Object.fromEntries(contracts.map((c) => [c.id, c])),
    [contracts]
  );

  const scopedStations = useMemo(() => {
    if (tenantFilter === 'all') return stations;
    return stations.filter((s) => s.tenantId === tenantFilter);
  }, [stations, tenantFilter]);

  const [selMonthYear, selMonthNum] = useMemo(() => {
    const parts = selectedMonth.split('-').map(Number);
    return [parts[0] || 2026, parts[1] || 11];
  }, [selectedMonth]);

  const activeMonthDayCount = useMemo(
    () => getDaysInMonth(selMonthYear, selMonthNum),
    [selMonthYear, selMonthNum]
  );

  const periodFactor = useMemo(() => {
    if (periodMode === 'day') {
      if (selectedDay === LATEST_DAY) return 1;
      const [y, m, d] = selectedDay.split('-').map(Number);
      const season = MONTH_SEASON_FACTOR[(m - 1) % 12] ?? 1;
      return Number((season * computeDailyWeatherFactor(y, m, d)).toFixed(3));
    }
    if (periodMode === 'month') {
      if (selectedMonth === LATEST_MONTH) return 1;
      const [y, m] = selectedMonth.split('-').map(Number);
      const season = MONTH_SEASON_FACTOR[(m - 1) % 12] ?? 1;
      const yearAdj = y === 2026 ? 1 : y === 2025 ? 0.96 : 0.92;
      return Number((season * yearAdj).toFixed(3));
    }
    if (selectedYear === 2026) return 1;
    return selectedYear === 2025 ? 1.06 : 1.01;
  }, [periodMode, selectedDay, selectedMonth, selectedYear]);

  const activeRangeLabel = useMemo(() => {
    if (periodMode === 'day') {
      return selectedDay === LATEST_DAY ? `${selectedDay}（今日）` : selectedDay;
    }
    if (periodMode === 'month') {
      return `${selMonthYear}年${selMonthNum}月${selectedMonth === LATEST_MONTH ? '（本月）' : ''}`;
    }
    return `${selectedYear}年${selectedYear === 2026 ? '（1-11月）' : '（全年）'}`;
  }, [periodMode, selectedDay, selectedMonth, selMonthYear, selMonthNum, selectedYear]);

  const isLatestSelected =
    (periodMode === 'day' && selectedDay === LATEST_DAY) ||
    (periodMode === 'month' && selectedMonth === LATEST_MONTH) ||
    (periodMode === 'year' && selectedYear === 2026);

  const handleResetToLatest = () => {
    if (periodMode === 'day') setSelectedDay(LATEST_DAY);
    else if (periodMode === 'month') setSelectedMonth(LATEST_MONTH);
    else setSelectedYear(2026);
  };

  // Core normalized efficiency metrics per station: 发电量 / 光伏装机容量 (kWh/kWp)
  const efficiencyRows = useMemo(() => {
    const raw = scopedStations.map((site) => {
      const genKwh =
        (periodMode === 'day'
          ? site.dailyGenKwh
          : periodMode === 'month'
          ? site.monthlyGenMwh * 1000
          : site.yearlyGenMwh * 1000) * periodFactor;
      const normalizedYield = site.capacityKw > 0 ? genKwh / site.capacityKw : 0;

      const contract = contractMap[site.contractId] ?? contracts[0];
      const unitRev =
        genKwh > 0
          ? computeStationRevenue(genKwh, site.selfUseRatio, contract).grossRevenue /
            genKwh
          : 0.68;

      return {
        site,
        shortName: site.name
          .replace(/屋顶光伏|分布式光伏|光储一体站|光伏电站|电站|站/g, '')
          .slice(0, 7),
        tenantName: tenantMap[site.tenantId]?.name ?? '-',
        genKwh,
        normalizedYield: Number(normalizedYield.toFixed(2)),
        prPercent: site.prPercent,
        unitRev,
      };
    });

    const totalGenKwh = raw.reduce((a, r) => a + r.genKwh, 0);
    const totalCapKw = raw.reduce((a, r) => a + r.site.capacityKw, 0);
    const weightedMean = totalCapKw > 0 ? totalGenKwh / totalCapKw : 0;
    const simpleMean =
      raw.length > 0
        ? raw.reduce((a, r) => a + r.normalizedYield, 0) / raw.length
        : 0;

    const sortedDesc = [...raw].sort((a, b) => b.normalizedYield - a.normalizedYield);
    const p80Idx = Math.max(0, Math.floor((sortedDesc.length - 1) * 0.2));
    const p80Value = sortedDesc[p80Idx]?.normalizedYield ?? simpleMean;
    const benchmarkVal = benchmarkMode === 'mean' ? simpleMean : p80Value;

    const enriched = raw.map((r) => {
      const diffFromMean = r.normalizedYield - simpleMean;
      const diffPct = simpleMean > 0 ? (diffFromMean / simpleMean) * 100 : 0;
      const diffFromBenchmark = r.normalizedYield - benchmarkVal;
      let tier: EfficiencyTier = 'normal';
      if (diffPct >= 5) tier = 'excellent';
      else if (diffPct < -18) tier = 'poor';
      else if (diffPct < -8) tier = 'low';

      let lossLevel: LossLevel = 'none';
      if (diffPct < -18) lossLevel = 'high';
      else if (diffPct < -8) lossLevel = 'medium';
      else if (diffPct < 0) lossLevel = 'low';

      const lossKwh =
        r.normalizedYield < simpleMean
          ? Math.max(0, (simpleMean - r.normalizedYield) * r.site.capacityKw)
          : 0;
      const lossYuan = lossKwh * r.unitRev;

      return {
        ...r,
        diffFromMean: Number(diffFromMean.toFixed(2)),
        diffPct: Number(diffPct.toFixed(1)),
        diffFromBenchmark: Number(diffFromBenchmark.toFixed(2)),
        tier,
        lossLevel,
        lossKwh,
        lossYuan,
      };
    });

    const sorted = [...enriched].sort((a, b) =>
      sortOrder === 'asc'
        ? a.normalizedYield - b.normalizedYield
        : b.normalizedYield - a.normalizedYield
    );

    const best =
      [...enriched].sort((a, b) => b.normalizedYield - a.normalizedYield)[0] ?? null;
    const worst =
      [...enriched].sort((a, b) => a.normalizedYield - b.normalizedYield)[0] ?? null;
    const belowMeanCount = enriched.filter((r) => r.normalizedYield < simpleMean).length;
    const totalLossKwh = enriched.reduce((a, r) => a + r.lossKwh, 0);
    const totalLossYuan = enriched.reduce((a, r) => a + r.lossYuan, 0);

    return {
      rows: sorted,
      simpleMean: Number(simpleMean.toFixed(2)),
      weightedMean: Number(weightedMean.toFixed(2)),
      p80Value: Number(p80Value.toFixed(2)),
      benchmarkVal: Number(benchmarkVal.toFixed(2)),
      best,
      worst,
      belowMeanCount,
      totalLossKwh,
      totalLossYuan,
    };
  }, [
    scopedStations,
    periodMode,
    periodFactor,
    contractMap,
    contracts,
    tenantMap,
    benchmarkMode,
    sortOrder,
  ]);

  // Multi-site normalized trend curves (kWh/kWp per slot)
  const trendData = useMemo(() => {
    const sites = efficiencyRows.rows;
    if (sites.length === 0) return [];

    if (periodMode === 'day') {
      // Daylight hours 06:00 - 18:00 hourly cumulative / slot kWh/kWp
      const hours = Array.from({ length: 13 }, (_, i) => i + 6);
      const weights = hours.map((h) => {
        const slice = QUARTER_HOUR_POWER_CURVE.slice(h * 4, h * 4 + 4);
        return slice.reduce((a, p) => a + p.powerKw, 0);
      });
      const wSum = weights.reduce((a, w) => a + w, 0) || 1;
      return hours.map((h, idx) => {
        const entry: Record<string, string | number> = {
          label: `${pad2(h)}:00`,
        };
        const baseW = weights[idx] / wSum;
        sites.forEach((r, sIdx) => {
          const jitter =
            1 + Math.sin((idx + 1) * 0.9 + (sIdx + 1) * 1.4) * 0.04;
          entry[r.site.id] = Number((r.normalizedYield * baseW * jitter).toFixed(3));
        });
        return entry;
      });
    }

    if (periodMode === 'month') {
      const weights = Array.from({ length: activeMonthDayCount }, (_, i) =>
        computeDailyWeatherFactor(selMonthYear, selMonthNum, i + 1)
      );
      const wSum = weights.reduce((a, w) => a + w, 0) || 1;
      const mPrefix = pad2(selMonthNum);
      return weights.map((w, idx) => {
        const entry: Record<string, string | number> = {
          label: `${mPrefix}-${pad2(idx + 1)}`,
        };
        const baseW = w / wSum;
        sites.forEach((r, sIdx) => {
          const jitter =
            1 + Math.cos((idx + 1) * 0.7 + (sIdx + 1) * 1.2) * 0.05;
          entry[r.site.id] = Number((r.normalizedYield * baseW * jitter).toFixed(2));
        });
        return entry;
      });
    }

    const yearMonths =
      selectedYear < 2026
        ? [
            ...MONTHLY_REVENUE_SERIES,
            { month: '12月', genMwh: 1090, selfUseRev: 68.4, feedInRev: 7.2, storageRev: 14.8 },
          ]
        : MONTHLY_REVENUE_SERIES;
    const gSum = yearMonths.reduce((a, m) => a + m.genMwh, 0) || 1;
    return yearMonths.map((m, idx) => {
      const entry: Record<string, string | number> = { label: m.month };
      const baseW = m.genMwh / gSum;
      sites.forEach((r, sIdx) => {
        const jitter = 1 + Math.sin((idx + 1) * 0.8 + sIdx) * 0.035;
        entry[r.site.id] = Number((r.normalizedYield * baseW * jitter).toFixed(1));
      });
      return entry;
    });
  }, [
    efficiencyRows.rows,
    periodMode,
    activeMonthDayCount,
    selMonthYear,
    selMonthNum,
    selectedYear,
  ]);

  const visibleBarRows = useMemo(
    () =>
      efficiencyRows.rows.filter(
        (r) => !barLegend.isHidden(`tier:${r.tier}`)
      ),
    [efficiencyRows.rows, barLegend]
  );

  const barLegendItems: LegendItemConfig[] = [
    { key: 'tier:excellent', label: '优秀标杆 (≥均值+5%)', color: TIER_META.excellent.color, marker: 'bar' },
    { key: 'tier:normal', label: '正常水平', color: TIER_META.normal.color, marker: 'bar' },
    { key: 'tier:low', label: '中损异常 (<-8%)', color: TIER_META.low.color, marker: 'bar' },
    { key: 'tier:poor', label: '高损异常 (<-18%)', color: TIER_META.poor.color, marker: 'bar' },
    { key: 'prPercent', label: '综合效率 PR (%)', color: '#475569', marker: 'line' },
    {
      key: 'benchmark',
      label: benchmarkMode === 'mean' ? `群体均值 (${efficiencyRows.simpleMean})` : `P80 标杆 (${efficiencyRows.p80Value})`,
      color: '#0F766E',
      marker: 'dashed',
    },
  ];

  const trendLegendItems: LegendItemConfig[] = useMemo(
    () =>
      efficiencyRows.rows.map((r, idx) => ({
        key: r.site.id,
        label: `${r.shortName} (${r.normalizedYield})`,
        color: TREND_COLORS[idx % TREND_COLORS.length],
        marker: 'line',
      })),
    [efficiencyRows.rows]
  );

  const isDay = periodMode === 'day';
  const genUnit = isDay ? 'kWh' : 'MWh';

  return (
    <div className="space-y-5">
      {/* Top Filter & Period Bar */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <select
            aria-label="按租户筛选"
            value={tenantFilter}
            onChange={(e) => setTenantFilter(e.target.value)}
            className="h-8 px-2.5 border border-slate-200 rounded-md bg-white text-slate-800 focus:outline-none focus:border-teal-600 cursor-pointer"
          >
            <option value="all">全部</option>
            {TENANTS.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>

          <span className="text-slate-300 hidden sm:inline" aria-hidden="true">|</span>

          <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-md">
            <button
              type="button"
              onClick={() => setSortOrder('asc')}
              className={`px-2.5 py-1 text-xs font-medium rounded inline-flex items-center gap-1 whitespace-nowrap cursor-pointer transition-colors ${
                sortOrder === 'asc'
                  ? 'bg-white text-red-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ArrowUpNarrowWide className="w-3.5 h-3.5" />
              短板优先
            </button>
            <button
              type="button"
              onClick={() => setSortOrder('desc')}
              className={`px-2.5 py-1 text-xs font-medium rounded inline-flex items-center gap-1 whitespace-nowrap cursor-pointer transition-colors ${
                sortOrder === 'desc'
                  ? 'bg-white text-teal-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ArrowDownWideNarrow className="w-3.5 h-3.5" />
              标杆降序
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {/* Day / Month / Year Switch */}
          <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-md">
            {(
              [
                { id: 'day', label: '日' },
                { id: 'month', label: '月' },
                { id: 'year', label: '年' },
              ] as const
            ).map((btn) => (
              <button
                key={btn.id}
                type="button"
                onClick={() => setPeriodMode(btn.id)}
                className={`px-3 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                  periodMode === btn.id
                    ? 'bg-white text-teal-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {btn.label}
              </button>
            ))}
          </div>

          {/* Date Picker */}
          <div className="inline-flex items-center h-8 border border-slate-200 rounded-md bg-white px-1">
            <button
              type="button"
              aria-label="上一周期"
              disabled={
                (periodMode === 'day' && selectedDay <= MIN_DAY) ||
                (periodMode === 'month' && selectedMonth <= MIN_MONTH) ||
                (periodMode === 'year' &&
                  selectedYear <= AVAILABLE_YEARS[AVAILABLE_YEARS.length - 1])
              }
              onClick={() => {
                if (periodMode === 'day') setSelectedDay((d) => shiftDay(d, -1));
                else if (periodMode === 'month')
                  setSelectedMonth((m) => shiftMonth(m, -1));
                else setSelectedYear((y) => Math.max(2024, y - 1));
              }}
              className="p-1 text-slate-500 hover:text-slate-900 disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>

            <div className="inline-flex items-center gap-1.5 px-1.5">
              <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              {periodMode === 'day' ? (
                <input
                  type="date"
                  aria-label="选择单日"
                  value={selectedDay}
                  min={MIN_DAY}
                  max={LATEST_DAY}
                  onChange={(e) => {
                    if (e.target.value) setSelectedDay(e.target.value);
                  }}
                  className="font-num text-xs text-slate-800 bg-transparent focus:outline-none cursor-pointer"
                />
              ) : periodMode === 'month' ? (
                <input
                  type="month"
                  aria-label="选择月份"
                  value={selectedMonth}
                  min={MIN_MONTH}
                  max={LATEST_MONTH}
                  onChange={(e) => {
                    if (e.target.value) setSelectedMonth(e.target.value);
                  }}
                  className="font-num text-xs text-slate-800 bg-transparent focus:outline-none cursor-pointer"
                />
              ) : (
                <select
                  aria-label="选择年份"
                  value={selectedYear}
                  onChange={(e) => setSelectedYear(Number(e.target.value))}
                  className="font-num text-xs text-slate-800 bg-transparent pr-1 focus:outline-none cursor-pointer"
                >
                  {AVAILABLE_YEARS.map((yr) => (
                    <option key={yr} value={yr}>
                      {yr}年
                    </option>
                  ))}
                </select>
              )}
            </div>

            <button
              type="button"
              aria-label="下一周期"
              disabled={isLatestSelected}
              onClick={() => {
                if (periodMode === 'day') setSelectedDay((d) => shiftDay(d, 1));
                else if (periodMode === 'month')
                  setSelectedMonth((m) => shiftMonth(m, 1));
                else setSelectedYear((y) => Math.min(2026, y + 1));
              }}
              className="p-1 text-slate-500 hover:text-slate-900 disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {!isLatestSelected && (
            <button
              type="button"
              onClick={handleResetToLatest}
              className="h-8 px-2.5 text-xs font-medium text-teal-700 bg-teal-50 hover:bg-teal-100 rounded-md whitespace-nowrap cursor-pointer"
            >
              {periodMode === 'day' ? '今日' : periodMode === 'month' ? '本月' : '今年'}
            </button>
          )}

          {onExportClick && (
            <button
              type="button"
              onClick={() =>
                onExportClick(`多站归一化能效对比-${activeRangeLabel}`)
              }
              className="h-8 px-3 text-xs font-medium text-teal-700 bg-teal-50 hover:bg-teal-100 rounded-md inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              导出对比表
            </button>
          )}
        </div>
      </div>

      {/* 4 Summary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="text-xs text-slate-500">群体归一化发电均值</div>
          <div className="font-num text-2xl font-semibold text-slate-900 mt-1.5">
            {efficiencyRows.simpleMean.toFixed(2)}
            <span className="text-xs font-normal text-slate-500 ml-1">kWh/kWp</span>
          </div>
          <div className="text-xs text-slate-500 mt-1.5">
            装机加权 <span className="font-num text-slate-800">{efficiencyRows.weightedMean.toFixed(2)}</span> · P80标杆{' '}
            <span className="font-num text-teal-700 font-medium">{efficiencyRows.p80Value.toFixed(2)}</span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="text-xs text-slate-500">最优标杆电站</div>
          <div className="font-num text-2xl font-semibold text-teal-700 mt-1.5">
            {efficiencyRows.best ? efficiencyRows.best.normalizedYield.toFixed(2) : '-'}
            <span className="text-xs font-normal text-slate-500 ml-1">kWh/kWp</span>
          </div>
          <div className="text-xs text-slate-500 mt-1.5 flex items-center justify-between gap-2">
            <span className="truncate text-slate-800 font-medium">
              {efficiencyRows.best?.site.name ?? '-'}
            </span>
            {efficiencyRows.best && (
              <span className="font-num text-emerald-700 font-medium shrink-0">
                +{efficiencyRows.best.diffPct.toFixed(1)}%
              </span>
            )}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>最弱短板电站</span>
            {efficiencyRows.worst && (
              <button
                type="button"
                onClick={() => onJumpToStringInspection(efficiencyRows.worst!.site.id)}
                className="text-red-700 hover:underline font-medium cursor-pointer"
              >
                组串排查 →
              </button>
            )}
          </div>
          <div className="font-num text-2xl font-semibold text-red-700 mt-1.5">
            {efficiencyRows.worst ? efficiencyRows.worst.normalizedYield.toFixed(2) : '-'}
            <span className="text-xs font-normal text-slate-500 ml-1">kWh/kWp</span>
          </div>
          <div className="text-xs text-slate-500 mt-1.5 flex items-center justify-between gap-2">
            <span className="truncate text-slate-800 font-medium">
              {efficiencyRows.worst?.site.name ?? '-'}
            </span>
            {efficiencyRows.worst && (
              <span className="font-num text-red-700 font-semibold shrink-0">
                {efficiencyRows.worst.diffPct.toFixed(1)}%
              </span>
            )}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="text-xs text-slate-500">低于均值电站与估算损失</div>
          <div className="font-num text-2xl font-semibold text-amber-700 mt-1.5">
            {efficiencyRows.belowMeanCount}
            <span className="text-sm font-normal text-slate-400">
              {' '}
              / {efficiencyRows.rows.length} 座
            </span>
          </div>
          <div className="text-xs text-slate-500 mt-1.5">
            较均值少发{' '}
            <span className="font-num text-slate-800 font-medium">
              {isDay
                ? `${Math.round(efficiencyRows.totalLossKwh).toLocaleString()} kWh`
                : `${(efficiencyRows.totalLossKwh / 1000).toFixed(1)} MWh`}
            </span>
            {' '}· 约{' '}
            <span className="font-num text-amber-700 font-medium">
              ¥
              {isDay
                ? Math.round(efficiencyRows.totalLossYuan).toLocaleString()
                : `${(efficiencyRows.totalLossYuan / 10000).toFixed(2)}万`}
            </span>
          </div>
        </div>
      </div>

      {/* Main Normalized Efficiency Comparison Chart */}
      <div className="bg-white border border-slate-200 rounded-lg p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              多站归一化能效对比（发电量 / 光伏装机容量，单位：kWh/kWp）
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {activeRangeLabel}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            {chartTab === 'ranking' && (
              <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-md">
                <button
                  type="button"
                  onClick={() => setBenchmarkMode('mean')}
                  className={`px-2.5 py-1 text-xs font-medium rounded cursor-pointer whitespace-nowrap ${
                    benchmarkMode === 'mean'
                      ? 'bg-white text-teal-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  基准：群体均值
                </button>
                <button
                  type="button"
                  onClick={() => setBenchmarkMode('p80')}
                  className={`px-2.5 py-1 text-xs font-medium rounded cursor-pointer whitespace-nowrap ${
                    benchmarkMode === 'p80'
                      ? 'bg-white text-teal-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  基准：P80标杆
                </button>
              </div>
            )}

            <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-md">
              <button
                type="button"
                onClick={() => setChartTab('ranking')}
                className={`px-3 py-1 text-xs font-medium rounded cursor-pointer whitespace-nowrap ${
                  chartTab === 'ranking'
                    ? 'bg-white text-teal-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                排序柱状对比
              </button>
              <button
                type="button"
                onClick={() => setChartTab('trend')}
                className={`px-3 py-1 text-xs font-medium rounded cursor-pointer whitespace-nowrap ${
                  chartTab === 'trend'
                    ? 'bg-white text-teal-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                分时段趋势对比
              </button>
            </div>
          </div>
        </div>

        {chartTab === 'ranking' ? (
          <>
            <InteractiveLegend
              items={barLegendItems}
              hiddenKeys={barLegend.hiddenKeys}
              onToggle={barLegend.toggle}
              onReset={barLegend.reset}
              showHint
              className="mb-3"
            />
            <div className="h-[300px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={visibleBarRows}
                  margin={{ top: 12, right: 16, left: -4, bottom: 8 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="#e2e8f0"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="shortName"
                    tick={{ fontSize: 11, fill: '#475569' }}
                    tickLine={false}
                  />
                  <YAxis
                    yAxisId="left"
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    axisLine={false}
                    tickLine={false}
                    unit=" h"
                  />
                  <YAxis
                    yAxisId="right"
                    orientation="right"
                    domain={[60, 95]}
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    axisLine={false}
                    tickLine={false}
                    unit="%"
                  />
                  <Tooltip
                    formatter={(value, name) => {
                      if (String(name).includes('PR')) {
                        return [`${Number(value ?? 0).toFixed(1)}%`, '综合效率 PR'];
                      }
                      return [`${Number(value ?? 0).toFixed(2)} kWh/kWp`, '归一化发电量'];
                    }}
                    labelFormatter={(_, payload) =>
                      payload?.[0]?.payload?.site?.name ?? ''
                    }
                    contentStyle={{
                      backgroundColor: '#ffffff',
                      borderColor: '#cbd5e1',
                      borderRadius: '6px',
                      fontSize: '12px',
                    }}
                  />
                  {!barLegend.isHidden('benchmark') && (
                    <ReferenceLine
                      yAxisId="left"
                      y={efficiencyRows.benchmarkVal}
                      stroke="#0F766E"
                      strokeDasharray="5 4"
                      strokeWidth={1.5}
                      label={{
                        value: `${
                          benchmarkMode === 'mean' ? '群体均值' : 'P80标杆'
                        } ${efficiencyRows.benchmarkVal.toFixed(2)}`,
                        position: 'insideTopRight',
                        fill: '#0F766E',
                        fontSize: 11,
                      }}
                    />
                  )}
                  <Bar
                    yAxisId="left"
                    dataKey="normalizedYield"
                    name="归一化发电量 (kWh/kWp)"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={42}
                  >
                    {visibleBarRows.map((entry) => (
                      <Cell
                        key={entry.site.id}
                        fill={TIER_META[entry.tier].color}
                      />
                    ))}
                  </Bar>
                  <Line
                    yAxisId="right"
                    type="monotone"
                    dataKey="prPercent"
                    name="综合效率 PR (%)"
                    stroke="#475569"
                    strokeWidth={2}
                    dot={{ r: 3.5, fill: '#ffffff', stroke: '#475569', strokeWidth: 2 }}
                    hide={barLegend.isHidden('prPercent')}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </>
        ) : (
          <>
            <InteractiveLegend
              items={trendLegendItems}
              hiddenKeys={trendLegend.hiddenKeys}
              onToggle={trendLegend.toggle}
              onReset={trendLegend.reset}
              showHint
              className="mb-3"
            />
            <div className="h-[300px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={trendData}
                  margin={{ top: 10, right: 16, left: -4, bottom: 4 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="#e2e8f0"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    tickLine={false}
                    interval={periodMode === 'month' ? 2 : 0}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    formatter={(val, name) => [`${Number(val ?? 0)} kWh/kWp`, String(name)]}
                    contentStyle={{
                      backgroundColor: '#ffffff',
                      borderColor: '#cbd5e1',
                      borderRadius: '6px',
                      fontSize: '12px',
                    }}
                  />
                  {efficiencyRows.rows.map((r, idx) => (
                    <Line
                      key={r.site.id}
                      type="monotone"
                      dataKey={r.site.id}
                      name={r.site.name}
                      stroke={TREND_COLORS[idx % TREND_COLORS.length]}
                      strokeWidth={r.tier === 'poor' || r.tier === 'excellent' ? 2.4 : 1.5}
                      strokeDasharray={r.tier === 'poor' ? '5 3' : undefined}
                      dot={false}
                      hide={trendLegend.isHidden(r.site.id)}
                    />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            </div>
          </>
        )}
      </div>

      {/* Full-Width Efficiency Ranking & Loss Level Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900">
            各电站归一化能效排行与异常损失清单（{activeRangeLabel}）
          </h3>
          <span className="text-xs text-slate-500">
            归一化发电量 = 统计期发电量 ÷ 光伏装机容量 · 共 {efficiencyRows.rows.length} 座电站
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500 font-medium">
                <th className="py-2.5 px-4 text-center w-14 whitespace-nowrap">序号</th>
                <th className="py-2.5 px-4 whitespace-nowrap">电站名称 / 区域</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">装机容量 (kWp)</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">
                  统计期发电量 ({genUnit})
                </th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">
                  归一化发电量 (kWh/kWp)
                </th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">较均值偏差</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">综合效率 PR</th>
                <th className="py-2.5 px-4 whitespace-nowrap">异常损失等级</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">估算损失</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">快捷操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {efficiencyRows.rows.map((row, idx) => {
                const lossMeta = LOSS_LEVEL_META[row.lossLevel];
                const isAbnormal = row.lossLevel === 'high' || row.lossLevel === 'medium';
                const alreadyDispatched = !!dispatchedIds[row.site.id];
                return (
                  <tr
                    key={row.site.id}
                    className={`hover:bg-slate-50/80 transition-colors ${
                      row.lossLevel === 'high' ? 'bg-red-50/25' : ''
                    }`}
                  >
                    <td className="py-3 px-4 text-center font-num text-slate-500">
                      {idx + 1}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onInspectSite(row.site.id)}
                        className="font-medium text-slate-900 hover:text-teal-700 hover:underline text-left cursor-pointer"
                      >
                        {row.site.name}
                      </button>
                      <div className="text-[11px] text-slate-400">
                        {row.tenantName} · {row.site.region}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right font-num text-slate-700 whitespace-nowrap">
                      {row.site.capacityKw.toLocaleString()}
                    </td>
                    <td className="py-3 px-4 text-right font-num text-slate-800 whitespace-nowrap">
                      {isDay
                        ? Math.round(row.genKwh).toLocaleString()
                        : (row.genKwh / 1000).toFixed(1)}
                    </td>
                    <td className="py-3 px-4 text-right font-num whitespace-nowrap">
                      <span
                        className={`font-semibold text-[13px] ${
                          row.tier === 'poor'
                            ? 'text-red-700'
                            : row.tier === 'low'
                            ? 'text-orange-700'
                            : row.tier === 'excellent'
                            ? 'text-teal-700'
                            : 'text-slate-900'
                        }`}
                      >
                        {row.normalizedYield.toFixed(2)}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right font-num whitespace-nowrap">
                      <span
                        className={
                          row.diffPct >= 0
                            ? 'text-emerald-700 font-medium'
                            : row.diffPct < -18
                            ? 'text-red-700 font-semibold'
                            : row.diffPct < -8
                            ? 'text-orange-700 font-medium'
                            : 'text-amber-700 font-medium'
                        }
                      >
                        {row.diffPct >= 0 ? `+${row.diffPct.toFixed(1)}%` : `${row.diffPct.toFixed(1)}%`}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right font-num text-slate-700 whitespace-nowrap">
                      {row.prPercent.toFixed(1)}%
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className={lossMeta.textClass}>
                        {lossMeta.statusText}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right font-num whitespace-nowrap">
                      {row.lossKwh > 0 ? (
                        <span
                          className={
                            row.lossLevel === 'high'
                              ? 'text-red-700 font-medium'
                              : row.lossLevel === 'medium'
                              ? 'text-orange-700 font-medium'
                              : 'text-amber-700'
                          }
                        >
                          {isDay
                            ? `${Math.round(row.lossKwh).toLocaleString()} kWh / ¥${Math.round(row.lossYuan).toLocaleString()}`
                            : `${(row.lossKwh / 1000).toFixed(1)} MWh / ¥${(row.lossYuan / 10000).toFixed(2)}万`}
                        </span>
                      ) : (
                        <span className="text-slate-400">-</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => onJumpToStringInspection(row.site.id)}
                          className="text-teal-700 hover:underline font-medium inline-flex items-center gap-1 cursor-pointer"
                        >
                          <ScanSearch className="w-3.5 h-3.5" />
                          组串检测
                        </button>
                        {isAbnormal && (
                          <button
                            type="button"
                            disabled={alreadyDispatched}
                            onClick={() => {
                              setDispatchedIds((prev) => ({
                                ...prev,
                                [row.site.id]: true,
                              }));
                              onQuickDispatch(
                                row.site.id,
                                `能效异常排查：${row.site.name}（${lossMeta.label}，归一化发电量 ${row.normalizedYield} kWh/kWp）`
                              );
                            }}
                            className={`inline-flex items-center gap-1 font-medium cursor-pointer ${
                              alreadyDispatched
                                ? 'text-slate-400 cursor-default'
                                : 'text-red-700 hover:underline'
                            }`}
                          >
                            <Wrench className="w-3 h-3" />
                            {alreadyDispatched ? '已派单' : '派单排查'}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
