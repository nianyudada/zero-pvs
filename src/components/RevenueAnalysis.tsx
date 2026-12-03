import React, { useMemo, useState } from 'react';
import { Calendar, ChevronLeft, ChevronRight, Download } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  MONTHLY_REVENUE_SERIES,
  QUARTER_HOUR_POWER_CURVE,
  QUARTER_HOUR_TICKS,
  TENANTS,
  computeStationRevenue,
} from '../data/demoData';
import { ContractType, PVStation, TariffContract } from '../types';
import {
  AssetTreePanel,
  AssetTreeSelection,
  getSelectionLabel,
} from './AssetTreePanel';
import { InteractiveLegend, useHiddenSeries } from './InteractiveLegend';

interface RevenueAnalysisProps {
  stations: PVStation[];
  contracts: TariffContract[];
  onInspectSite: (siteId: string) => void;
  onExportClick?: (label: string) => void;
}

type PeriodDimension = 'day' | 'month' | 'year' | 'custom';

const CONTRACT_TYPE_NAME: Record<ContractType, string> = {
  fixed: '固定电价',
  tou: '分时电价',
};

const MONTH_SEASON_FACTOR = [
  0.66, 0.74, 0.91, 1.05, 1.18, 1.24, 1.28, 1.21, 1.07, 0.96, 1.0, 0.71,
];
const LATEST_DAY = '2026-11-30';
const MIN_DAY = '2024-01-01';
const LATEST_MONTH = '2026-11';
const MIN_MONTH = '2024-01';
const AVAILABLE_YEARS = [2026, 2025, 2024];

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

function enumerateRangeDates(startStr: string, endStr: string): string[] {
  const [sy, sm, sd] = startStr.split('-').map(Number);
  const [ey, em, ed] = endStr.split('-').map(Number);
  const start = new Date(sy, (sm || 1) - 1, sd || 1);
  const end = new Date(ey, (em || 1) - 1, ed || 1);
  const result: string[] = [];
  const cursor = new Date(start);
  let guard = 0;
  while (cursor <= end && guard < 1100) {
    result.push(
      `${cursor.getFullYear()}-${pad2(cursor.getMonth() + 1)}-${pad2(cursor.getDate())}`
    );
    cursor.setDate(cursor.getDate() + 1);
    guard += 1;
  }
  return result.length > 0 ? result : [startStr];
}

export const RevenueAnalysis: React.FC<RevenueAnalysisProps> = ({
  stations,
  contracts,
  onInspectSite,
  onExportClick,
}) => {
  const [treeSelection, setTreeSelection] = useState<AssetTreeSelection>({
    type: 'all',
  });
  const [periodMode, setPeriodMode] = useState<PeriodDimension>('month');
  const [selectedDay, setSelectedDay] = useState<string>(LATEST_DAY);
  const [selectedMonth, setSelectedMonth] = useState<string>(LATEST_MONTH);
  const [selectedYear, setSelectedYear] = useState<number>(2026);
  const [rangeStart, setRangeStart] = useState<string>('2026-11-01');
  const [rangeEnd, setRangeEnd] = useState<string>(LATEST_DAY);
  const chartLegend = useHiddenSeries();

  const contractMap = useMemo(
    () => Object.fromEntries(contracts.map((c) => [c.id, c])),
    [contracts]
  );
  const tenantMap = useMemo(
    () => Object.fromEntries(TENANTS.map((t) => [t.id, t])),
    []
  );

  const activeStations = useMemo(() => {
    if (treeSelection.type === 'all') return stations;
    if (treeSelection.type === 'tenant') {
      return stations.filter((s) => s.tenantId === treeSelection.tenantId);
    }
    const match = stations.find((s) => s.id === treeSelection.siteId);
    return match ? [match] : stations;
  }, [stations, treeSelection]);

  const [selMonthYear, selMonthNum] = useMemo(() => {
    const parts = selectedMonth.split('-').map(Number);
    return [parts[0] || 2026, parts[1] || 11];
  }, [selectedMonth]);

  const activeMonthDayCount = useMemo(
    () => getDaysInMonth(selMonthYear, selMonthNum),
    [selMonthYear, selMonthNum]
  );

  const customRangeDates = useMemo(
    () =>
      periodMode === 'custom'
        ? enumerateRangeDates(
            rangeStart <= rangeEnd ? rangeStart : rangeEnd,
            rangeStart <= rangeEnd ? rangeEnd : rangeStart
          )
        : [],
    [periodMode, rangeStart, rangeEnd]
  );

  // Deterministic scale multipliers relative to the base period unit (day / month / year)
  const periodFactors = useMemo(() => {
    if (periodMode === 'day') {
      if (selectedDay === LATEST_DAY) {
        return { pvFactor: 1, storageFactor: 1 };
      }
      const [y, m, d] = selectedDay.split('-').map(Number);
      const season = MONTH_SEASON_FACTOR[(m - 1) % 12] ?? 1;
      const weather = computeDailyWeatherFactor(y, m, d);
      const storageFactor = Number((0.92 + Math.cos((m * 19 + d) * 0.7) * 0.12).toFixed(3));
      return { pvFactor: Number((season * weather).toFixed(3)), storageFactor };
    }

    if (periodMode === 'month') {
      if (selectedMonth === LATEST_MONTH) {
        return { pvFactor: 1, storageFactor: 1 };
      }
      const [y, m] = selectedMonth.split('-').map(Number);
      const season = MONTH_SEASON_FACTOR[(m - 1) % 12] ?? 1;
      const yearAdj = y === 2026 ? 1 : y === 2025 ? 0.96 : 0.92;
      return {
        pvFactor: Number((season * yearAdj).toFixed(3)),
        storageFactor: Number(((0.94 + Math.cos(m * 0.6) * 0.08) * yearAdj).toFixed(3)),
      };
    }

    if (periodMode === 'year') {
      if (selectedYear === 2026) {
        return { pvFactor: 1, storageFactor: 1 };
      }
      const yearFullScale = selectedYear === 2025 ? 1.06 : 1.01;
      return {
        pvFactor: yearFullScale,
        storageFactor: Number((yearFullScale * 0.99).toFixed(3)),
      };
    }

    // Custom date range: sum weighted daily factors relative to a single baseline day
    let pvSum = 0;
    let storageSum = 0;
    customRangeDates.forEach((ds) => {
      const [y, m, d] = ds.split('-').map(Number);
      const season = MONTH_SEASON_FACTOR[(m - 1) % 12] ?? 1;
      const weather = computeDailyWeatherFactor(y, m, d);
      pvSum += season * weather;
      storageSum += 0.94 + Math.cos((m * 19 + d) * 0.7) * 0.08;
    });
    return {
      pvFactor: Number(pvSum.toFixed(3)),
      storageFactor: Number(storageSum.toFixed(3)),
    };
  }, [periodMode, selectedDay, selectedMonth, selectedYear, customRangeDates]);

  const activeRangeLabel = useMemo(() => {
    if (periodMode === 'day') {
      return selectedDay === LATEST_DAY ? `${selectedDay}（今日）` : selectedDay;
    }
    if (periodMode === 'month') {
      return `${selMonthYear}年${selMonthNum}月${selectedMonth === LATEST_MONTH ? '（本月）' : ''}`;
    }
    if (periodMode === 'year') {
      return `${selectedYear}年${selectedYear === 2026 ? '（1-11月）' : '（全年）'}`;
    }
    const s = rangeStart <= rangeEnd ? rangeStart : rangeEnd;
    const e = rangeStart <= rangeEnd ? rangeEnd : rangeStart;
    return `${s} 至 ${e}（共 ${customRangeDates.length} 天）`;
  }, [
    periodMode,
    selectedDay,
    selectedMonth,
    selMonthYear,
    selMonthNum,
    selectedYear,
    rangeStart,
    rangeEnd,
    customRangeDates.length,
  ]);

  const isLatestSelected =
    (periodMode === 'day' && selectedDay === LATEST_DAY) ||
    (periodMode === 'month' && selectedMonth === LATEST_MONTH) ||
    (periodMode === 'year' && selectedYear === 2026) ||
    (periodMode === 'custom' && rangeStart === '2026-11-01' && rangeEnd === LATEST_DAY);

  const handleResetToLatest = () => {
    if (periodMode === 'day') setSelectedDay(LATEST_DAY);
    else if (periodMode === 'month') setSelectedMonth(LATEST_MONTH);
    else if (periodMode === 'year') setSelectedYear(2026);
    else {
      setRangeStart('2026-11-01');
      setRangeEnd(LATEST_DAY);
    }
  };

  const rows = useMemo(() => {
    const { pvFactor, storageFactor } = periodFactors;
    return activeStations.map((site) => {
      const contract = contractMap[site.contractId] ?? contracts[0];
      const genKwh =
        periodMode === 'day'
          ? site.dailyGenKwh * pvFactor
          : periodMode === 'month'
          ? site.monthlyGenMwh * 1000 * pvFactor
          : periodMode === 'year'
          ? site.yearlyGenMwh * 1000 * pvFactor
          : site.dailyGenKwh * pvFactor;
      const calc = computeStationRevenue(genKwh, site.selfUseRatio, contract);
      const storageDischargeKwh = site.storage
        ? periodMode === 'day'
          ? site.storage.dailyDischargeKwh * storageFactor
          : periodMode === 'month'
          ? site.storage.monthlyDischargeMwh * 1000 * storageFactor
          : periodMode === 'year'
          ? site.storage.yearlyDischargeMwh * 1000 * storageFactor
          : site.storage.dailyDischargeKwh * storageFactor
        : 0;
      const storageRevenue = site.storage
        ? periodMode === 'day'
          ? site.storage.dailyRevenue * storageFactor
          : periodMode === 'month'
          ? site.storage.monthlyRevenue * storageFactor
          : periodMode === 'year'
          ? site.storage.yearlyRevenue * storageFactor
          : site.storage.dailyRevenue * storageFactor
        : 0;
      return {
        site,
        tenant: tenantMap[site.tenantId],
        contract,
        genKwh,
        genMwh: genKwh / 1000,
        storageDischargeKwh,
        storageDischargeMwh: storageDischargeKwh / 1000,
        storageRevenue,
        totalGrossRevenue: calc.grossRevenue + storageRevenue,
        ...calc,
      };
    });
  }, [activeStations, contractMap, contracts, periodMode, tenantMap, periodFactors]);

  const summary = useMemo(() => {
    const totalGross = rows.reduce((a, r) => a + r.totalGrossRevenue, 0);
    const totalPvGross = rows.reduce((a, r) => a + r.grossRevenue, 0);
    const totalStorageRev = rows.reduce((a, r) => a + r.storageRevenue, 0);
    const totalStorageDischargeKwh = rows.reduce(
      (a, r) => a + r.storageDischargeKwh,
      0
    );
    const totalSelf = rows.reduce((a, r) => a + r.selfRevenue, 0);
    const totalGrid = rows.reduce((a, r) => a + r.gridRevenue, 0);
    const totalKwh = rows.reduce((a, r) => a + r.genKwh, 0);
    const avgPrice = totalKwh > 0 ? totalPvGross / totalKwh : 0;
    return {
      totalGross,
      totalPvGross,
      totalStorageRev,
      totalStorageDischargeKwh,
      totalStorageDischargeMwh: totalStorageDischargeKwh / 1000,
      totalSelf,
      totalGrid,
      totalKwh,
      totalMwh: totalKwh / 1000,
      avgPrice,
    };
  }, [rows]);

  const hasStorageInScope = activeStations.some((s) => !!s.storage);
  const isSmallScaleMoney =
    periodMode === 'day' || (periodMode === 'custom' && customRangeDates.length <= 5);

  // Chart data dynamically switches across Day (15-min), Month (daily), Year (monthly), and Custom Range
  const chartMeta = useMemo(() => {
    if (periodMode === 'day') {
      const powerSum =
        QUARTER_HOUR_POWER_CURVE.reduce((a, p) => a + p.powerKw, 0) || 1;
      const storageDischargeSum =
        QUARTER_HOUR_POWER_CURVE.reduce(
          (a, p) => a + Math.max(0, p.bessFactor),
          0
        ) || 1;
      const data = QUARTER_HOUR_POWER_CURVE.map((pt) => {
        const w = pt.powerKw / powerSum;
        const sw = Math.max(0, pt.bessFactor) / storageDischargeSum;
        const selfUseRev = Number((summary.totalSelf * w).toFixed(1));
        const feedInRev = Number((summary.totalGrid * w).toFixed(1));
        const storageRev = hasStorageInScope
          ? Number((summary.totalStorageRev * sw).toFixed(1))
          : 0;
        return {
          label: pt.time,
          selfUseRev,
          feedInRev,
          storageRev,
        };
      });
      return {
        title: '日维度 · 15分钟分时段收益构成趋势（元）',
        subtitle: `${activeRangeLabel} · 15分钟粒度（96点）自发自用电费、余电上网电费与储能峰谷套利收益拆解`,
        unit: '元',
        barSize: 5,
        xInterval: 0,
        data,
      };
    }

    if (periodMode === 'month') {
      const monthFactors = Array.from({ length: activeMonthDayCount }, (_, i) =>
        computeDailyWeatherFactor(selMonthYear, selMonthNum, i + 1)
      );
      const factorSum = monthFactors.reduce((a, f) => a + f, 0) || 1;
      const mPrefix = pad2(selMonthNum);
      const data = monthFactors.map((f, idx) => {
        const w = f / factorSum;
        const dayStr = `${mPrefix}-${pad2(idx + 1)}`;
        const selfUseRev = Number(((summary.totalSelf * w) / 10000).toFixed(2));
        const feedInRev = Number(((summary.totalGrid * w) / 10000).toFixed(2));
        const storageRev = hasStorageInScope
          ? Number(
              (
                (summary.totalStorageRev * (0.88 + ((idx * 7) % 5) * 0.06)) /
                (activeMonthDayCount * 10000)
              ).toFixed(2)
            )
          : 0;
        return {
          label: dayStr,
          selfUseRev,
          feedInRev,
          storageRev,
        };
      });
      return {
        title: '月维度 · 逐日收益构成趋势（万元）',
        subtitle: `${activeRangeLabel} · 每日自发自用电费、余电上网电费与储能峰谷套利收益分层统计`,
        unit: '万元',
        barSize: 12,
        xInterval: 2,
        data,
      };
    }

    if (periodMode === 'year') {
      const yearMonths =
        selectedYear < 2026
          ? [
              ...MONTHLY_REVENUE_SERIES,
              {
                month: '12月',
                genMwh: 1090,
                selfUseRev: 68.4,
                feedInRev: 7.2,
                storageRev: 14.8,
              },
            ]
          : MONTHLY_REVENUE_SERIES;
      const genSum = yearMonths.reduce((a, m) => a + m.genMwh, 0) || 1;
      const storageSum = yearMonths.reduce((a, m) => a + m.storageRev, 0) || 1;
      const data = yearMonths.map((m) => {
        const w = m.genMwh / genSum;
        const sw = m.storageRev / storageSum;
        const selfUseRev = Number(((summary.totalSelf * w) / 10000).toFixed(2));
        const feedInRev = Number(((summary.totalGrid * w) / 10000).toFixed(2));
        const storageRev = hasStorageInScope
          ? Number(((summary.totalStorageRev * sw) / 10000).toFixed(2))
          : 0;
        return {
          label: m.month,
          selfUseRev,
          feedInRev,
          storageRev,
        };
      });
      return {
        title: '年维度 · 逐月收益构成趋势（万元）',
        subtitle: `${activeRangeLabel} · 各月自发自用协议电费、余电上网电费与储能峰谷套利收益分层统计`,
        unit: '万元',
        barSize: 24,
        xInterval: 0,
        data,
      };
    }

    // Custom Date Range: Daily bars if <= 45 days, otherwise grouped by YYYY-MM
    const unitDivisor = isSmallScaleMoney ? 1 : 10000;
    const unitLabel = isSmallScaleMoney ? '元' : '万元';
    const dayWeights = customRangeDates.map((ds) => {
      const [y, m, d] = ds.split('-').map(Number);
      const pvW = (MONTH_SEASON_FACTOR[(m - 1) % 12] ?? 1) * computeDailyWeatherFactor(y, m, d);
      const stW = 0.94 + Math.cos((m * 19 + d) * 0.7) * 0.08;
      return { ds, ym: ds.slice(0, 7), pvW, stW };
    });
    const pvWeightSum = dayWeights.reduce((a, x) => a + x.pvW, 0) || 1;
    const stWeightSum = dayWeights.reduce((a, x) => a + x.stW, 0) || 1;

    if (customRangeDates.length <= 45) {
      const data = dayWeights.map((item) => {
        const w = item.pvW / pvWeightSum;
        const sw = item.stW / stWeightSum;
        return {
          label: item.ds.slice(5),
          selfUseRev: Number(((summary.totalSelf * w) / unitDivisor).toFixed(isSmallScaleMoney ? 0 : 2)),
          feedInRev: Number(((summary.totalGrid * w) / unitDivisor).toFixed(isSmallScaleMoney ? 0 : 2)),
          storageRev: hasStorageInScope
            ? Number(((summary.totalStorageRev * sw) / unitDivisor).toFixed(isSmallScaleMoney ? 0 : 2))
            : 0,
        };
      });
      return {
        title: `自定义区间 · 逐日收益构成趋势（${unitLabel}）`,
        subtitle: `${activeRangeLabel} · 逐日自发自用电费、余电上网电费与储能峰谷套利收益统计`,
        unit: unitLabel,
        barSize: customRangeDates.length <= 10 ? 24 : 12,
        xInterval: customRangeDates.length > 20 ? 2 : 0,
        data,
      };
    }

    const monthMap = new Map<string, { pvW: number; stW: number }>();
    dayWeights.forEach((item) => {
      const cur = monthMap.get(item.ym) ?? { pvW: 0, stW: 0 };
      cur.pvW += item.pvW;
      cur.stW += item.stW;
      monthMap.set(item.ym, cur);
    });
    const data = Array.from(monthMap.entries()).map(([ym, agg]) => {
      const w = agg.pvW / pvWeightSum;
      const sw = agg.stW / stWeightSum;
      return {
        label: ym,
        selfUseRev: Number(((summary.totalSelf * w) / 10000).toFixed(2)),
        feedInRev: Number(((summary.totalGrid * w) / 10000).toFixed(2)),
        storageRev: hasStorageInScope
          ? Number(((summary.totalStorageRev * sw) / 10000).toFixed(2))
          : 0,
      };
    });
    return {
      title: '自定义区间 · 按月汇总收益构成趋势（万元）',
      subtitle: `${activeRangeLabel} · 跨月按自然月汇总自发自用电费、余电上网与储能套利收益`,
      unit: '万元',
      barSize: 22,
      xInterval: 0,
      data,
    };
  }, [
    periodMode,
    summary,
    hasStorageInScope,
    activeRangeLabel,
    activeMonthDayCount,
    selMonthYear,
    selMonthNum,
    selectedYear,
    customRangeDates,
    isSmallScaleMoney,
  ]);

  const scopeLabel = getSelectionLabel(treeSelection, stations);
  const isDay = isSmallScaleMoney;

  const formatMoneyHero = (val: number) =>
    isDay
      ? { num: Math.round(val).toLocaleString(), unit: '元' }
      : { num: (val / 10000).toFixed(2), unit: '万元' };

  const formatMoneyInline = (val: number) =>
    isDay
      ? `¥${Math.round(val).toLocaleString()}`
      : `¥${(val / 10000).toFixed(2)}万`;

  const grossHero = formatMoneyHero(summary.totalGross);
  const selfHero = formatMoneyHero(summary.totalSelf);
  const gridHero = formatMoneyHero(summary.totalGrid);
  const storageHero = formatMoneyHero(summary.totalStorageRev);

  const periodButtons = (
    <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-md">
      {(
        [
          { id: 'day', label: '日' },
          { id: 'month', label: '月' },
          { id: 'year', label: '年' },
          { id: 'custom', label: '区间' },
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
  );

  const periodPicker =
    periodMode === 'custom' ? (
      <div className="inline-flex items-center gap-1.5 h-8 border border-slate-200 rounded-md bg-white px-2">
        <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
        <input
          type="date"
          aria-label="开始日期"
          value={rangeStart}
          min={MIN_DAY}
          max={rangeEnd || LATEST_DAY}
          onChange={(e) => {
            if (e.target.value) setRangeStart(e.target.value);
          }}
          className="font-num text-xs text-slate-800 bg-transparent focus:outline-none cursor-pointer"
        />
        <span className="text-slate-400">至</span>
        <input
          type="date"
          aria-label="结束日期"
          value={rangeEnd}
          min={rangeStart || MIN_DAY}
          max={LATEST_DAY}
          onChange={(e) => {
            if (e.target.value) setRangeEnd(e.target.value);
          }}
          className="font-num text-xs text-slate-800 bg-transparent focus:outline-none cursor-pointer"
        />
      </div>
    ) : (
      <div className="inline-flex items-center h-8 border border-slate-200 rounded-md bg-white px-1">
        <button
          type="button"
          aria-label={
            periodMode === 'day'
              ? '前一日'
              : periodMode === 'month'
              ? '上一月'
              : '上一年'
          }
          disabled={
            (periodMode === 'day' && selectedDay <= MIN_DAY) ||
            (periodMode === 'month' && selectedMonth <= MIN_MONTH) ||
            (periodMode === 'year' &&
              selectedYear <= AVAILABLE_YEARS[AVAILABLE_YEARS.length - 1])
          }
          onClick={() => {
            if (periodMode === 'day') {
              setSelectedDay((d) => shiftDay(d, -1));
            } else if (periodMode === 'month') {
              setSelectedMonth((m) => shiftMonth(m, -1));
            } else {
              setSelectedYear((y) => Math.max(2024, y - 1));
            }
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
              aria-label="选择单日查询"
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
              aria-label="选择月份查询"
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
              aria-label="选择年份查询"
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
          aria-label={
            periodMode === 'day'
              ? '后一日'
              : periodMode === 'month'
              ? '下一月'
              : '下一年'
          }
          disabled={isLatestSelected}
          onClick={() => {
            if (periodMode === 'day') {
              setSelectedDay((d) => shiftDay(d, 1));
            } else if (periodMode === 'month') {
              setSelectedMonth((m) => shiftMonth(m, 1));
            } else {
              setSelectedYear((y) => Math.min(2026, y + 1));
            }
          }}
          className="p-1 text-slate-500 hover:text-slate-900 disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
        >
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>
    );

  return (
    <div className="flex flex-col lg:flex-row gap-5 items-start">
      <AssetTreePanel
        stations={stations}
        selection={treeSelection}
        onSelect={setTreeSelection}
      />

      <div className="flex-1 min-w-0 w-full space-y-5">
        {/* Scope Header & Day/Month/Year/Range Control Bar */}
        <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-sm font-semibold text-slate-900">{scopeLabel}</span>
            <span className="text-slate-300" aria-hidden="true">·</span>
            <span className="text-slate-500 font-num">
              统计范围 {activeStations.length} 座电站
            </span>
            <span className="text-slate-300" aria-hidden="true">·</span>
            <span className="text-slate-500 font-num">{activeRangeLabel}</span>
            {hasStorageInScope && (
              <>
                <span className="text-slate-300" aria-hidden="true">·</span>
                <span className="text-teal-700 font-medium">含光储一体站</span>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            {periodButtons}
            {periodPicker}
            {!isLatestSelected && (
              <button
                type="button"
                onClick={handleResetToLatest}
                className="h-8 px-2.5 text-xs font-medium text-teal-700 bg-teal-50 hover:bg-teal-100 rounded-md whitespace-nowrap cursor-pointer transition-colors"
              >
                {periodMode === 'day'
                  ? '今日'
                  : periodMode === 'month'
                  ? '本月'
                  : periodMode === 'year'
                  ? '今年'
                  : '重置本月'}
              </button>
            )}
          </div>
        </div>

        {/* KPI Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <div className="text-xs text-slate-500">光储综合总收益</div>
            <div className="font-num text-2xl font-semibold text-slate-900 mt-2">
              ¥{grossHero.num}
              <span className="text-xs font-normal text-slate-500 ml-1">
                {grossHero.unit}
              </span>
            </div>
            <div className="text-xs text-slate-500 mt-2">
              光伏 <span className="font-num text-slate-800">{formatMoneyInline(summary.totalPvGross)}</span>
              {summary.totalStorageRev > 0 && (
                <>
                  {' '}· 储能{' '}
                  <span className="font-num text-amber-700 font-medium">
                    {formatMoneyInline(summary.totalStorageRev)}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <div className="text-xs text-slate-500">自发自用电费收益</div>
            <div className="font-num text-2xl font-semibold text-teal-700 mt-2">
              ¥{selfHero.num}
              <span className="text-xs font-normal text-slate-500 ml-1">
                {selfHero.unit}
              </span>
            </div>
            <div className="text-xs text-slate-500 mt-2">
              占光伏电费{' '}
              <span className="font-num text-slate-800">
                {summary.totalPvGross > 0
                  ? ((summary.totalSelf / summary.totalPvGross) * 100).toFixed(1)
                  : '0.0'}
                %
              </span>
              {' '}· 均价 <span className="font-num text-slate-800">¥{summary.avgPrice.toFixed(3)}</span>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <div className="text-xs text-slate-500">余电上网电费收益</div>
            <div className="font-num text-2xl font-semibold text-slate-900 mt-2">
              ¥{gridHero.num}
              <span className="text-xs font-normal text-slate-500 ml-1">
                {gridHero.unit}
              </span>
            </div>
            <div className="text-xs text-slate-500 mt-2">
              光伏总发电{' '}
              <span className="font-num text-slate-800">
                {isDay
                  ? `${Math.round(summary.totalKwh).toLocaleString()} kWh`
                  : `${summary.totalMwh.toFixed(1)} MWh`}
              </span>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <div className="text-xs text-slate-500">
              {hasStorageInScope ? '储能峰谷套利收益' : '光伏综合度电收益'}
            </div>
            {hasStorageInScope ? (
              <>
                <div className="font-num text-2xl font-semibold text-amber-700 mt-2">
                  ¥{storageHero.num}
                  <span className="text-xs font-normal text-slate-500 ml-1">
                    {storageHero.unit}
                  </span>
                </div>
                <div className="text-xs text-slate-500 mt-2">
                  储能放电{' '}
                  <span className="font-num text-slate-800">
                    {isDay
                      ? `${Math.round(summary.totalStorageDischargeKwh).toLocaleString()} kWh`
                      : `${summary.totalStorageDischargeMwh.toFixed(1)} MWh`}
                  </span>
                </div>
              </>
            ) : (
              <>
                <div className="font-num text-2xl font-semibold text-emerald-700 mt-2">
                  ¥{summary.avgPrice.toFixed(3)}
                  <span className="text-xs font-normal text-slate-500 ml-1">/kWh</span>
                </div>
                <div className="text-xs text-slate-500 mt-2">
                  按签约协议电价加权核算
                </div>
              </>
            )}
          </div>
        </div>

        {/* Stacked Revenue Trend Chart with Day / Month / Year Switcher */}
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                {chartMeta.title}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">{chartMeta.subtitle}</p>
            </div>
            <span className="text-xs text-slate-500 font-num">{activeRangeLabel}</span>
          </div>
          <InteractiveLegend
            items={[
              {
                key: 'selfUseRev',
                label: `自发自用电费 (${chartMeta.unit})`,
                color: '#0f766e',
                marker: 'bar',
              },
              {
                key: 'feedInRev',
                label: `余电上网电费 (${chartMeta.unit})`,
                color: '#94a3b8',
                marker: 'bar',
              },
              ...(hasStorageInScope
                ? [
                    {
                      key: 'storageRev',
                      label: `储能套利收益 (${chartMeta.unit})`,
                      color: '#d97706',
                      marker: 'bar' as const,
                    },
                  ]
                : []),
            ]}
            hiddenKeys={chartLegend.hiddenKeys}
            onToggle={chartLegend.toggle}
            onReset={chartLegend.reset}
            showHint
            className="mb-3"
          />
          <div className="h-[260px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={chartMeta.data}
                margin={{ top: 8, right: 12, left: -8, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="label"
                  ticks={periodMode === 'day' ? QUARTER_HOUR_TICKS : undefined}
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  tickLine={false}
                  interval={chartMeta.xInterval}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#ffffff',
                    borderColor: '#cbd5e1',
                    borderRadius: '6px',
                    fontSize: '12px',
                  }}
                />
                <Bar
                  dataKey="selfUseRev"
                  name={`自发自用电费 (${chartMeta.unit})`}
                  stackId="rev"
                  fill="#0f766e"
                  radius={[0, 0, 0, 0]}
                  barSize={chartMeta.barSize}
                  hide={chartLegend.isHidden('selfUseRev')}
                />
                <Bar
                  dataKey="feedInRev"
                  name={`余电上网电费 (${chartMeta.unit})`}
                  stackId="rev"
                  fill="#94a3b8"
                  radius={hasStorageInScope ? [0, 0, 0, 0] : [3, 3, 0, 0]}
                  barSize={chartMeta.barSize}
                  hide={chartLegend.isHidden('feedInRev')}
                />
                {hasStorageInScope && (
                  <Bar
                    dataKey="storageRev"
                    name={`储能套利收益 (${chartMeta.unit})`}
                    stackId="rev"
                    fill="#d97706"
                    radius={[3, 3, 0, 0]}
                    barSize={chartMeta.barSize}
                    hide={chartLegend.isHidden('storageRev')}
                  />
                )}
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Site Revenue Settlement Table */}
        <div className="bg-white border border-slate-200 rounded-lg">
          <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold text-slate-900">
                各站点光储电费与收益结算明细（{activeRangeLabel}）
              </h3>
              <span className="text-xs text-slate-400">· 点击站点可钻取监控</span>
            </div>
            {onExportClick && (
              <button
                type="button"
                onClick={() => onExportClick(`光储电费与收益结算明细（${activeRangeLabel}）`)}
                className="h-8 px-3 text-xs font-medium text-teal-700 bg-teal-50 hover:bg-teal-100 rounded-md inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                导出结算明细
              </button>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500 font-medium">
                  <th className="py-2.5 px-4 whitespace-nowrap">电站名称</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">所属企业 / 计费协议</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">
                    光伏发电 ({isDay ? 'kWh' : 'MWh'})
                  </th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">自消纳率</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">自发自用电费 (元)</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">余电上网电费 (元)</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">储能套利收益 (元)</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">综合总收益 (元)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => (
                  <tr key={r.site.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => onInspectSite(r.site.id)}
                        className="font-medium text-slate-900 hover:text-teal-700 text-left inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <span>{r.site.name}</span>
                        {r.site.storage && (
                          <span className="text-[11px] font-medium text-teal-700">[光储]</span>
                        )}
                      </button>
                    </td>
                    <td className="py-3 px-4">
                      <div className="text-slate-800">{r.tenant?.name}</div>
                      <div className="text-[11px] text-slate-400">
                        {CONTRACT_TYPE_NAME[r.contract.type]} · {r.contract.code}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right font-num text-slate-700">
                      {isDay
                        ? Math.round(r.genKwh).toLocaleString()
                        : r.genMwh.toFixed(1)}
                    </td>
                    <td className="py-3 px-4 text-right font-num text-teal-700 font-medium">
                      {(r.site.selfUseRatio * 100).toFixed(1)}%
                    </td>
                    <td className="py-3 px-4 text-right font-num text-slate-800">
                      {Math.round(r.selfRevenue).toLocaleString()}
                    </td>
                    <td className="py-3 px-4 text-right font-num text-slate-600">
                      {Math.round(r.gridRevenue).toLocaleString()}
                    </td>
                    <td className="py-3 px-4 text-right font-num">
                      {r.storageRevenue > 0 ? (
                        <span className="text-amber-700 font-medium">
                          {Math.round(r.storageRevenue).toLocaleString()}
                        </span>
                      ) : (
                        <span className="text-slate-400">-</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-num font-semibold text-slate-900">
                      {Math.round(r.totalGrossRevenue).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
