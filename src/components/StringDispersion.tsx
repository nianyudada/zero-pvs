import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Line,
  LineChart,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from 'recharts';
import {
  BarChart3,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Download,
  SlidersHorizontal,
  Table2,
  X,
} from 'lucide-react';
import { getStringBranchesForInverter } from '../data/demoData';
import { PVStation } from '../types';
import {
  AssetTreePanel,
  AssetTreeSelection,
  getSelectionLabel,
} from './AssetTreePanel';
import { InteractiveLegend, useHiddenSeries } from './InteractiveLegend';

interface StringDispersionProps {
  stations: PVStation[];
  onExportClick?: (label: string) => void;
}

interface DispersionStandards {
  excellentMax: number; // default 5%
  goodMax: number; // default 10%
  qualifiedMax: number; // default 20%
}

type RatingKey = 'excellent' | 'good' | 'qualified' | 'poor';

interface StationInverterDiag {
  id: string;
  code: string;
  model: string;
  ratedKw: number;
  stringCapacityKwp: number;
  dailyKwh: number;
  eqHours: number;
  branches: Array<{
    branchId: string;
    currentA: number;
    diagnosis: string;
  }>;
  meanCurrentA: number;
  dcDispersionPct: number;
}

interface StationDispersionDiag {
  site: PVStation;
  shortName: string;
  dailyGenKwh: number;
  capacityKwp: number;
  inverters: StationInverterDiag[];
  meanEqHours: number;
  dispersionPct: number;
  maxEqHours: number;
  minEqHours: number;
  hourlyTrend: Array<{ time: string; value: number }>;
  monthlyTrend: Array<{ date: string; value: number }>;
  peakHourlyVal: number;
  peakHourlyTime: string;
  peakMonthlyVal: number;
  peakMonthlyDate: string;
}

const AVAILABLE_DATES = [
  '2026-11-25',
  '2026-11-26',
  '2026-11-27',
  '2026-11-28',
  '2026-11-29',
];

const LINE_PALETTE = [
  '#0f766e',
  '#0284c7',
  '#d97706',
  '#7c3aed',
  '#10b981',
  '#dc2626',
  '#475569',
  '#0891b2',
  '#ea580c',
];

const RATING_COLORS: Record<RatingKey, { hex: string; textClass: string; label: string }> = {
  excellent: { hex: '#10b981', textClass: 'text-emerald-700', label: '优秀' },
  good: { hex: '#0284c7', textClass: 'text-sky-700', label: '良好' },
  qualified: { hex: '#d97706', textClass: 'text-amber-700', label: '合格' },
  poor: { hex: '#dc2626', textClass: 'text-red-700', label: '较差' },
};

function getRatingKey(val: number, std: DispersionStandards): RatingKey {
  if (val < std.excellentMax) return 'excellent';
  if (val < std.goodMax) return 'good';
  if (val < std.qualifiedMax) return 'qualified';
  return 'poor';
}

// Deterministic station-level inverter profile factors (keeps dispersion isolated to this value-added view)
const SITE_INV_PROFILES: Record<string, number[]> = {
  's-1': [1.04, 1.01, 0.87, 1.05], // ~6.8% (良好)
  's-2': [1.02, 0.99, 1.04, 0.95], // ~3.4% (优秀)
  's-3': [1.09, 0.74, 1.11, 1.03], // ~14.7% (合格)
  's-4': [1.01, 1.0, 0.98, 1.02], // ~1.6% (优秀)
  's-5': [1.12, 0.24, 1.08, 0.98], // ~41.2% (较差)
  's-6': [1.03, 0.99, 0.96, 1.02], // ~2.8% (优秀)
  's-7': [1.08, 0.52, 0.98, 0.64], // ~28.6% (较差)
  's-8': [1.06, 0.95, 0.88, 1.04], // ~7.4% (良好)
  's-9': [1.1, 0.76, 0.94, 0.78], // ~15.4% (合格)
};

function calcDispersion(values: number[]): { mean: number; dispersionPct: number } {
  if (values.length === 0) return { mean: 0, dispersionPct: 0 };
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  if (mean <= 0) return { mean: 0, dispersionPct: 0 };
  const variance =
    values.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / values.length;
  const stdDev = Math.sqrt(variance);
  return {
    mean,
    dispersionPct: (stdDev / mean) * 100,
  };
}

export const StringDispersion: React.FC<StringDispersionProps> = ({
  stations,
  onExportClick,
}) => {
  const [treeSelection, setTreeSelection] = useState<AssetTreeSelection>({
    type: 'all',
  });
  const [dateIndex, setDateIndex] = useState<number>(AVAILABLE_DATES.length - 1);
  const [standards, setStandards] = useState<DispersionStandards>({
    excellentMax: 5,
    goodMax: 10,
    qualifiedMax: 20,
  });
  const [standardsModalOpen, setStandardsModalOpen] = useState(false);
  const [draftStandards, setDraftStandards] = useState<DispersionStandards>(standards);

  // Multi-site controls
  const [statTab, setStatTab] = useState<'distribution' | 'ranking'>('distribution');
  const [statViewMode, setStatViewMode] = useState<'chart' | 'table'>('chart');
  const [showStatNotes, setShowStatNotes] = useState(true);

  const [trendPeriod, setTrendPeriod] = useState<'day' | 'month'>('day');
  const [trendViewMode, setTrendViewMode] = useState<'chart' | 'table'>('chart');
  const [showAllPeakCards, setShowAllPeakCards] = useState(false);
  const [showTrendNotes, setShowTrendNotes] = useState(true);

  const [expandedSiteIds, setExpandedSiteIds] = useState<Record<string, boolean>>({
    's-5': true,
  });

  // Single-site controls
  const [scatterInverterFilter, setScatterInverterFilter] = useState<string>('all');
  const [scatterPeriod, setScatterPeriod] = useState<'day' | 'month'>('day');
  const [scatterViewMode, setScatterViewMode] = useState<'chart' | 'table'>('chart');
  const [expandedInverterCodes, setExpandedInverterCodes] = useState<Record<string, boolean>>({});

  // Interactive chart series visibility toggles
  const statLegend = useHiddenSeries();
  const trendLegend = useHiddenSeries();
  const scatterInverterLegend = useHiddenSeries();
  const scatterBandLegend = useHiddenSeries();

  const selectedDate = AVAILABLE_DATES[dateIndex] ?? AVAILABLE_DATES[AVAILABLE_DATES.length - 1];
  const dayOffset = dateIndex - (AVAILABLE_DATES.length - 1); // -4 .. 0

  const scopedStations = useMemo(() => {
    if (treeSelection.type === 'all') return stations;
    if (treeSelection.type === 'tenant') {
      return stations.filter((s) => s.tenantId === treeSelection.tenantId);
    }
    return stations.filter((s) => s.id === treeSelection.siteId);
  }, [stations, treeSelection]);

  const isSingleSite =
    (treeSelection.type === 'site' || treeSelection.type === 'inverter') &&
    scopedStations.length === 1;

  // Build consistent mathematical dispersion diagnostics for all scoped stations
  const stationDiags: StationDispersionDiag[] = useMemo(() => {
    const dateFactor = 1 + dayOffset * 0.035;

    return scopedStations.map((site, siteIdx) => {
      const profile = SITE_INV_PROFILES[site.id] ?? [1.02, 0.98, 0.96, 1.01];
      const baseInv = site.inverters[0];
      const ratedKw = baseInv?.ratedKw ?? 110;
      const model = baseInv?.model ?? 'XN-110K-G3';
      const baseEqH = Math.max(2.6, site.eqHoursToday * (0.96 + (siteIdx % 3) * 0.03));

      const inverters: StationInverterDiag[] = profile.map((factor, invIdx) => {
        const realInv = site.inverters[invIdx];
        const code =
          realInv?.code ??
          `${(baseInv?.code ?? 'INV-X01').slice(0, 5)}${String(invIdx + 1).padStart(2, '0')}`;
        const invRatedKw = realInv?.ratedKw ?? ratedKw;
        const jitter = 1 + Math.sin((siteIdx + 1) * 2.1 + invIdx * 1.7 + dayOffset * 0.9) * 0.03;
        const eqHours = Number(Math.max(0.2, baseEqH * factor * jitter * dateFactor).toFixed(2));
        const dailyKwh = Number((eqHours * invRatedKw).toFixed(1));
        const stringCapacityKwp = Number((invRatedKw * 1.16).toFixed(1));

        // Build branch DC currents for this inverter (12 branches)
        const rawBranches = getStringBranchesForInverter(code).slice(0, 12);
        const branches = rawBranches.map((b, bIdx) => {
          // Make degraded inverters show realistic string current spread
          let cur = b.currentA * (0.96 + Math.sin(dayOffset + bIdx * 0.8 + invIdx) * 0.025);
          let diag: string = b.diagnosis;
          if (factor < 0.78 && (bIdx === 2 || bIdx === 6 || bIdx === 9)) {
            cur = cur * (factor < 0.55 ? 0.35 : 0.68);
            diag = factor < 0.55 ? '支路熔丝异常' : '遮挡/积灰偏低';
          } else if (factor < 0.92 && (bIdx === 4 || bIdx === 7)) {
            cur = cur * 0.81;
            diag = '积灰偏低';
          }
          return {
            branchId: b.branchId,
            currentA: Number(Math.max(0.4, cur).toFixed(2)),
            diagnosis: diag,
          };
        });

        const dcCalc = calcDispersion(branches.map((b) => b.currentA));

        return {
          id: realInv?.id ?? `${site.id}-inv-${invIdx + 1}`,
          code,
          model: realInv?.model ?? model,
          ratedKw: invRatedKw,
          stringCapacityKwp,
          dailyKwh,
          eqHours,
          branches,
          meanCurrentA: Number(dcCalc.mean.toFixed(2)),
          dcDispersionPct: Number(dcCalc.dispersionPct.toFixed(1)),
        };
      });

      const eqList = inverters.map((i) => i.eqHours);
      const stCalc = calcDispersion(eqList);
      const dispersionPct = Number(stCalc.dispersionPct.toFixed(1));
      const meanEqHours = Number(stCalc.mean.toFixed(2));
      const maxEqHours = Math.max(...eqList);
      const minEqHours = Math.min(...eqList);

      // Hourly dispersion trend (10:00 ~ 14:00 as per reference analysis logic)
      const hourlyTimes = ['10:00', '11:00', '12:00', '13:00', '14:00'];
      const hourlyTrend = hourlyTimes.map((t, tIdx) => {
        const wave = 1 + Math.sin(siteIdx * 1.4 + tIdx * 1.15 + dayOffset) * 0.18;
        const val = Number(Math.max(0.8, dispersionPct * wave).toFixed(1));
        return { time: t, value: val };
      });
      const peakHourPt = hourlyTrend.reduce(
        (best, cur) => (cur.value > best.value ? cur : best),
        hourlyTrend[0]
      );

      // Monthly daily trend (11-01 ~ 11-29)
      const monthlyTrend = Array.from({ length: 29 }, (_, dIdx) => {
        const dStr = `11-${String(dIdx + 1).padStart(2, '0')}`;
        const wave = 1 + Math.sin(siteIdx * 1.7 + dIdx * 0.55) * 0.22;
        const val = Number(Math.max(0.8, dispersionPct * wave).toFixed(1));
        return { date: dStr, value: val };
      });
      const peakMonthPt = monthlyTrend.reduce(
        (best, cur) => (cur.value > best.value ? cur : best),
        monthlyTrend[0]
      );

      return {
        site,
        shortName: site.name.replace(/屋顶站|光伏站|一体站|示范站|电站/g, ''),
        dailyGenKwh: Number(inverters.reduce((a, i) => a + i.dailyKwh, 0).toFixed(1)),
        capacityKwp: Number(
          inverters.reduce((a, i) => a + i.stringCapacityKwp, 0).toFixed(1)
        ),
        inverters,
        meanEqHours,
        dispersionPct,
        maxEqHours,
        minEqHours,
        hourlyTrend,
        monthlyTrend,
        peakHourlyVal: peakHourPt.value,
        peakHourlyTime: peakHourPt.time,
        peakMonthlyVal: peakMonthPt.value,
        peakMonthlyDate: peakMonthPt.date,
      };
    });
  }, [scopedStations, dayOffset]);

  const singleDiag = isSingleSite ? stationDiags[0] ?? null : null;

  // Multi-site distribution buckets
  const distributionBuckets = useMemo(() => {
    const groups: Record<RatingKey, StationDispersionDiag[]> = {
      excellent: [],
      good: [],
      qualified: [],
      poor: [],
    };
    stationDiags.forEach((d) => {
      groups[getRatingKey(d.dispersionPct, standards)].push(d);
    });
    return [
      {
        key: 'excellent' as RatingKey,
        label: `0%≤优秀<${standards.excellentMax}%`,
        shortLabel: '优秀',
        count: groups.excellent.length,
        color: RATING_COLORS.excellent.hex,
        sites: groups.excellent,
      },
      {
        key: 'good' as RatingKey,
        label: `${standards.excellentMax}%≤良好<${standards.goodMax}%`,
        shortLabel: '良好',
        count: groups.good.length,
        color: RATING_COLORS.good.hex,
        sites: groups.good,
      },
      {
        key: 'qualified' as RatingKey,
        label: `${standards.goodMax}%≤合格<${standards.qualifiedMax}%`,
        shortLabel: '合格',
        count: groups.qualified.length,
        color: RATING_COLORS.qualified.hex,
        sites: groups.qualified,
      },
      {
        key: 'poor' as RatingKey,
        label: `较差≥${standards.qualifiedMax}%`,
        shortLabel: '较差',
        count: groups.poor.length,
        color: RATING_COLORS.poor.hex,
        sites: groups.poor,
      },
    ];
  }, [stationDiags, standards]);

  const rankedDiags = useMemo(
    () => [...stationDiags].sort((a, b) => b.dispersionPct - a.dispersionPct),
    [stationDiags]
  );

  const avgStationDispersion = useMemo(() => {
    if (stationDiags.length === 0) return 0;
    return (
      stationDiags.reduce((acc, d) => acc + d.dispersionPct, 0) / stationDiags.length
    );
  }, [stationDiags]);

  const poorStations = useMemo(
    () => rankedDiags.filter((d) => d.dispersionPct >= standards.qualifiedMax),
    [rankedDiags, standards.qualifiedMax]
  );

  // Multi-site trend chart series
  const multiTrendChartData = useMemo(() => {
    if (trendPeriod === 'day') {
      const times = ['10:00', '11:00', '12:00', '13:00', '14:00'];
      return times.map((time, idx) => {
        const row: Record<string, string | number> = { time };
        stationDiags.forEach((d) => {
          row[d.site.id] = d.hourlyTrend[idx]?.value ?? 0;
        });
        return row;
      });
    }
    return Array.from({ length: 29 }, (_, idx) => {
      const date = `11-${String(idx + 1).padStart(2, '0')}`;
      const row: Record<string, string | number> = { time: date };
      stationDiags.forEach((d) => {
        row[d.site.id] = d.monthlyTrend[idx]?.value ?? 0;
      });
      return row;
    });
  }, [stationDiags, trendPeriod]);

  // Single-site 2D scatter series (X: average input current A, Y: DC dispersion %)
  const singleScatterSeries = useMemo(() => {
    if (!singleDiag) return [];
    const targetInverters =
      scatterInverterFilter === 'all'
        ? singleDiag.inverters
        : singleDiag.inverters.filter((inv) => inv.code === scatterInverterFilter);

    return targetInverters.map((inv, idx) => {
      const color = LINE_PALETTE[idx % LINE_PALETTE.length];
      if (scatterPeriod === 'day') {
        return {
          code: inv.code,
          color,
          points: [
            {
              code: inv.code,
              date: selectedDate,
              meanCurrentA: inv.meanCurrentA,
              dispersionPct: inv.dcDispersionPct,
              branchCount: inv.branches.length,
            },
          ],
        };
      }
      // Month mode: 10 sampled days across November per inverter for crisp 2D clustering
      const sampleDays = [1, 4, 7, 10, 13, 16, 19, 22, 25, 29];
      const points = sampleDays.map((day, dIdx) => {
        const curJitter = Number(
          (inv.meanCurrentA * (0.91 + Math.sin(idx * 1.8 + dIdx * 0.9) * 0.08)).toFixed(2)
        );
        const dispJitter = Number(
          Math.max(
            0.8,
            inv.dcDispersionPct * (0.88 + Math.cos(idx * 1.3 + dIdx * 1.1) * 0.2)
          ).toFixed(1)
        );
        return {
          code: inv.code,
          date: `2026-11-${String(day).padStart(2, '0')}`,
          meanCurrentA: curJitter,
          dispersionPct: dispJitter,
          branchCount: inv.branches.length,
        };
      });
      return { code: inv.code, color, points };
    });
  }, [singleDiag, scatterInverterFilter, scatterPeriod, selectedDate]);

  const scatterFlatRows = useMemo(
    () => singleScatterSeries.flatMap((s) => s.points),
    [singleScatterSeries]
  );

  const scatterYMax = useMemo(() => {
    const maxVal = scatterFlatRows.reduce((m, p) => Math.max(m, p.dispersionPct), 0);
    return Math.max(standards.qualifiedMax + 10, Math.ceil((maxVal + 5) / 5) * 5);
  }, [scatterFlatRows, standards.qualifiedMax]);

  const toggleSiteRow = (siteId: string) => {
    setExpandedSiteIds((prev) => ({ ...prev, [siteId]: !prev[siteId] }));
  };

  const toggleInverterRow = (code: string) => {
    setExpandedInverterCodes((prev) => ({ ...prev, [code]: !prev[code] }));
  };

  const handleSelectTree = (next: AssetTreeSelection) => {
    setTreeSelection(next);
    trendLegend.reset();
    scatterInverterLegend.reset();
    if (next.type === 'inverter') {
      setScatterInverterFilter(next.inverterCode);
      setExpandedInverterCodes({ [next.inverterCode]: true });
    } else if (next.type === 'site') {
      setScatterInverterFilter('all');
      const target = stations.find((s) => s.id === next.siteId);
      const firstCode = target?.inverters[0]?.code;
      if (firstCode) {
        setExpandedInverterCodes({ [firstCode]: true });
      }
    } else {
      setScatterInverterFilter('all');
    }
  };

  const handleSaveStandards = (e: React.FormEvent) => {
    e.preventDefault();
    const exc = Math.max(1, Math.min(draftStandards.excellentMax, 15));
    const good = Math.max(exc + 1, Math.min(draftStandards.goodMax, 25));
    const qual = Math.max(good + 1, Math.min(draftStandards.qualifiedMax, 50));
    setStandards({ excellentMax: exc, goodMax: good, qualifiedMax: qual });
    setStandardsModalOpen(false);
  };

  const datePickerControl = (
    <div className="inline-flex items-center border border-slate-200 rounded-md bg-white h-8 px-1 text-xs">
      <button
        type="button"
        disabled={dateIndex <= 0}
        onClick={() => setDateIndex((i) => Math.max(0, i - 1))}
        aria-label="前一天"
        className="p-1 text-slate-500 hover:text-slate-900 disabled:opacity-30"
      >
        <ChevronLeft className="w-3.5 h-3.5" />
      </button>
      <span className="font-num text-slate-800 px-1.5 select-none">
        {selectedDate}
      </span>
      <button
        type="button"
        disabled={dateIndex >= AVAILABLE_DATES.length - 1}
        onClick={() => setDateIndex((i) => Math.min(AVAILABLE_DATES.length - 1, i + 1))}
        aria-label="后一天"
        className="p-1 text-slate-500 hover:text-slate-900 disabled:opacity-30"
      >
        <ChevronRight className="w-3.5 h-3.5" />
      </button>
    </div>
  );

  const scopeLabel = getSelectionLabel(treeSelection, stations);

  return (
    <div className="space-y-5">
      <div className="flex flex-col lg:flex-row gap-5 items-start">
        {/* Left Asset Structure Tree */}
        <AssetTreePanel
          stations={stations}
          selection={treeSelection}
          onSelect={handleSelectTree}
          showInverters
        />

        {/* Right Main Content */}
        <div className="flex-1 min-w-0 w-full space-y-5">
          {/* Top Scope & Evaluation Standards Bar */}
          <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-xs min-w-0">
              <h2 className="text-sm font-semibold text-slate-900">离散率分析</h2>
              <span className="text-slate-300" aria-hidden="true">·</span>
              <span className="text-slate-700 font-medium">{scopeLabel}</span>
              <span className="text-slate-300" aria-hidden="true">·</span>
              <span className="text-slate-500">
                {treeSelection.type === 'inverter'
                  ? '单台逆变器支路电流与离散率诊断'
                  : isSingleSite
                  ? '单站逆变器及组串支路诊断'
                  : `多站等效利用小时离散率总览（${stationDiags.length} 座电站）`}
              </span>
            </div>

            <button
              type="button"
              onClick={() => {
                setDraftStandards(standards);
                setStandardsModalOpen(true);
              }}
              className="h-8 px-3 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-teal-700" />
              评价标准设置
            </button>
          </div>

          {/* ============================================================== */}
          {/* VIEW A: MULTI-SITE / TENANT LEVEL (Screenshots 1, 2, 3 logic)  */}
          {/* ============================================================== */}
          {!isSingleSite && (
            <>
              {/* 1. 电站离散率统计 (分布 / 排行 + 图表/表格 + 分析要点) */}
              <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <h3 className="text-sm font-semibold text-slate-900">
                      电站离散率统计
                    </h3>
                    <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-md">
                      {(
                        [
                          { id: 'distribution', label: '离散率分布' },
                          { id: 'ranking', label: '离散率排行' },
                        ] as const
                      ).map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setStatTab(tab.id)}
                          className={`px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                            statTab === tab.id
                              ? 'bg-white text-teal-700 shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {datePickerControl}
                    <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-md">
                      <button
                        type="button"
                        onClick={() => setStatViewMode('chart')}
                        title="图表视图"
                        className={`p-1.5 rounded ${
                          statViewMode === 'chart'
                            ? 'bg-white text-teal-700 shadow-xs'
                            : 'text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        <BarChart3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setStatViewMode('table')}
                        title="表格视图"
                        className={`p-1.5 rounded ${
                          statViewMode === 'table'
                            ? 'bg-white text-teal-700 shadow-xs'
                            : 'text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        <Table2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => onExportClick?.('电站离散率统计')}
                      className="h-8 px-3 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md inline-flex items-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5" />
                      导出
                    </button>
                  </div>
                </div>

                {/* Key Metrics Strip */}
                <div className="flex flex-wrap items-center justify-between gap-4 py-2.5 border-y border-slate-100 text-xs">
                  <div className="flex items-center gap-8">
                    <div>
                      <span className="text-slate-500">分析电站总数</span>
                      <div className="font-num text-lg font-semibold text-slate-900 mt-0.5">
                        {stationDiags.length}{' '}
                        <span className="text-xs font-normal text-slate-500">个</span>
                      </div>
                    </div>
                    <div className="h-8 w-px bg-slate-200" />
                    <div>
                      <span className="text-slate-500">电站平均离散率</span>
                      <div className="font-num text-lg font-semibold text-slate-900 mt-0.5">
                        {avgStationDispersion.toFixed(1)}{' '}
                        <span className="text-xs font-normal text-slate-500">%</span>
                      </div>
                    </div>
                  </div>

                  <InteractiveLegend
                    prefixLabel="评价区间"
                    items={distributionBuckets.map((b) => ({
                      key: b.key,
                      label: b.label,
                      color: b.color,
                      marker: 'bar',
                    }))}
                    hiddenKeys={statLegend.hiddenKeys}
                    onToggle={statLegend.toggle}
                    onReset={statLegend.reset}
                    showHint
                  />
                </div>

                {/* Chart or Table Body */}
                {statViewMode === 'chart' ? (
                  <div className="h-[252px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      {statTab === 'distribution' ? (
                        <BarChart
                          data={distributionBuckets.filter(
                            (b) => !statLegend.isHidden(b.key)
                          )}
                          margin={{ top: 22, right: 16, left: -12, bottom: 4 }}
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
                            axisLine={{ stroke: '#e2e8f0' }}
                          />
                          <YAxis
                            allowDecimals={false}
                            tick={{ fontSize: 11, fill: '#64748b' }}
                            axisLine={false}
                            tickLine={false}
                          />
                          <Tooltip
                            cursor={{ fill: '#f8fafc' }}
                            contentStyle={{
                              backgroundColor: '#ffffff',
                              borderColor: '#cbd5e1',
                              borderRadius: '6px',
                              fontSize: '12px',
                            }}
                          />
                          <Bar
                            dataKey="count"
                            name="电站数量 (个)"
                            barSize={52}
                            radius={[4, 4, 0, 0]}
                          >
                            {distributionBuckets
                              .filter((b) => !statLegend.isHidden(b.key))
                              .map((entry) => (
                                <Cell key={entry.key} fill={entry.color} />
                              ))}
                            <LabelList
                              dataKey="count"
                              position="top"
                              style={{ fontSize: 11, fill: '#475569', fontWeight: 600 }}
                            />
                          </Bar>
                        </BarChart>
                      ) : (
                        <BarChart
                          data={rankedDiags.filter(
                            (d) =>
                              !statLegend.isHidden(
                                getRatingKey(d.dispersionPct, standards)
                              )
                          )}
                          margin={{ top: 22, right: 16, left: -12, bottom: 4 }}
                        >
                          <CartesianGrid
                            strokeDasharray="3 3"
                            stroke="#e2e8f0"
                            vertical={false}
                          />
                          <XAxis
                            dataKey="shortName"
                            tick={{ fontSize: 11, fill: '#64748b' }}
                            tickLine={false}
                            axisLine={{ stroke: '#e2e8f0' }}
                          />
                          <YAxis
                            tick={{ fontSize: 11, fill: '#64748b' }}
                            axisLine={false}
                            tickLine={false}
                            unit="%"
                          />
                          <Tooltip
                            cursor={{ fill: '#f8fafc' }}
                            contentStyle={{
                              backgroundColor: '#ffffff',
                              borderColor: '#cbd5e1',
                              borderRadius: '6px',
                              fontSize: '12px',
                            }}
                          />
                          <ReferenceLine
                            y={standards.qualifiedMax}
                            stroke="#ef4444"
                            strokeDasharray="4 4"
                            strokeOpacity={0.55}
                            label={{
                              value: `较差阈值 ${standards.qualifiedMax}%`,
                              position: 'insideTopRight',
                              fill: '#dc2626',
                              fontSize: 10,
                            }}
                          />
                          <Bar
                            dataKey="dispersionPct"
                            name="等效利用小时离散率 (%)"
                            barSize={30}
                            radius={[4, 4, 0, 0]}
                          >
                            {rankedDiags
                              .filter(
                                (d) =>
                                  !statLegend.isHidden(
                                    getRatingKey(d.dispersionPct, standards)
                                  )
                              )
                              .map((entry) => (
                                <Cell
                                  key={entry.site.id}
                                  fill={
                                    RATING_COLORS[
                                      getRatingKey(entry.dispersionPct, standards)
                                    ].hex
                                  }
                                />
                              ))}
                            <LabelList
                              dataKey="dispersionPct"
                              position="top"
                              formatter={(v) => `${v}%`}
                              style={{ fontSize: 11, fill: '#475569' }}
                            />
                          </Bar>
                        </BarChart>
                      )}
                    </ResponsiveContainer>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    {statTab === 'distribution' ? (
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500 font-medium">
                            <th className="py-2.5 px-4">评价区间</th>
                            <th className="py-2.5 px-4 text-right">电站数量 (个)</th>
                            <th className="py-2.5 px-4 text-right">占比</th>
                            <th className="py-2.5 px-4">包含电站</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {distributionBuckets.map((b) => (
                            <tr key={b.key}>
                              <td className="py-2.5 px-4 font-medium text-slate-800">
                                {b.label}
                              </td>
                              <td className="py-2.5 px-4 text-right font-num font-semibold text-slate-900">
                                {b.count}
                              </td>
                              <td className="py-2.5 px-4 text-right font-num text-slate-600">
                                {stationDiags.length > 0
                                  ? `${((b.count / stationDiags.length) * 100).toFixed(1)}%`
                                  : '0.0%'}
                              </td>
                              <td className="py-2.5 px-4 text-slate-600">
                                {b.sites.length > 0
                                  ? b.sites.map((s) => s.site.name).join('、')
                                  : '-'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : (
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500 font-medium">
                            <th className="py-2.5 px-4">排名</th>
                            <th className="py-2.5 px-4">电站名称</th>
                            <th className="py-2.5 px-4 text-right">等效利用小时离散率</th>
                            <th className="py-2.5 px-4">评价等级</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {rankedDiags.map((d, idx) => {
                            const rk = getRatingKey(d.dispersionPct, standards);
                            return (
                              <tr key={d.site.id}>
                                <td className="py-2.5 px-4 font-num text-slate-500">
                                  {idx + 1}
                                </td>
                                <td className="py-2.5 px-4 font-medium text-slate-900">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleSelectTree({
                                        type: 'site',
                                        siteId: d.site.id,
                                        tenantId: d.site.tenantId,
                                      })
                                    }
                                    className="hover:text-teal-700"
                                  >
                                    {d.site.name}
                                  </button>
                                </td>
                                <td
                                  className={`py-2.5 px-4 text-right font-num font-semibold ${RATING_COLORS[rk].textClass}`}
                                >
                                  {d.dispersionPct.toFixed(1)}%
                                </td>
                                <td className={`py-2.5 px-4 font-medium ${RATING_COLORS[rk].textClass}`}>
                                  {RATING_COLORS[rk].label}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    )}
                  </div>
                )}

                {/* Collapsible 分析要点 */}
                <div className="pt-3 border-t border-slate-100 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-800">分析要点</span>
                    <button
                      type="button"
                      onClick={() => setShowStatNotes((v) => !v)}
                      className="text-teal-700 hover:underline inline-flex items-center gap-0.5"
                    >
                      {showStatNotes ? '收起' : '展开'}
                      {showStatNotes ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                  {showStatNotes && (
                    <p className="text-slate-600 mt-1.5 leading-relaxed">
                      <span className="font-medium text-slate-800">电站发电一致性评估：</span>
                      {poorStations.length > 0 ? (
                        <>
                          {poorStations.map((s) => s.site.name).join('、')} 的逆变器等效利用小时数离散率大于或等于{' '}
                          <span className="font-num font-medium text-red-700">
                            {standards.qualifiedMax}%
                          </span>
                          ，表明电站逆变器发电一致性较差，建议进行全站设备巡检，重点关注低效或故障逆变器运行参数；若因设备选型或屋面安装朝向固有差异导致，可忽略此提示。
                        </>
                      ) : (
                        <>
                          当前筛选范围内所有电站等效利用小时数离散率均低于{' '}
                          <span className="font-num font-medium text-emerald-700">
                            {standards.qualifiedMax}%
                          </span>
                          ，整体发电一致性处于受控水平。
                        </>
                      )}
                    </p>
                  )}
                </div>
              </div>

              {/* 2. 电站离散率趋势 (日 10:00~14:00 / 月逐日 + 最大值摘要 + 分析要点) */}
              <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      电站离散率趋势
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {trendPeriod === 'day'
                        ? '逐日数据时间范围为 10:00~14:00（排除早晚弱光与阴影客观干扰）'
                        : '2026年11月逐日电站离散率变化曲线'}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-md">
                      {(
                        [
                          { id: 'day', label: '日' },
                          { id: 'month', label: '月' },
                        ] as const
                      ).map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setTrendPeriod(tab.id)}
                          className={`px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                            trendPeriod === tab.id
                              ? 'bg-white text-teal-700 shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>
                    {trendPeriod === 'day' && datePickerControl}
                    <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-md">
                      <button
                        type="button"
                        onClick={() => setTrendViewMode('chart')}
                        title="图表视图"
                        className={`p-1.5 rounded ${
                          trendViewMode === 'chart'
                            ? 'bg-white text-teal-700 shadow-xs'
                            : 'text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        <BarChart3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setTrendViewMode('table')}
                        title="表格视图"
                        className={`p-1.5 rounded ${
                          trendViewMode === 'table'
                            ? 'bg-white text-teal-700 shadow-xs'
                            : 'text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        <Table2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => onExportClick?.('电站离散率趋势')}
                      className="h-8 px-3 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md inline-flex items-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5" />
                      导出
                    </button>
                  </div>
                </div>

                {/* Peak Dispersion Summary Strip */}
                <div className="flex flex-wrap items-center justify-between gap-3 py-2.5 border-y border-slate-100">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-2.5 flex-1">
                    {(showAllPeakCards ? rankedDiags : rankedDiags.slice(0, 4)).map(
                      (d) => {
                        const peakVal =
                          trendPeriod === 'day' ? d.peakHourlyVal : d.peakMonthlyVal;
                        const peakTime =
                          trendPeriod === 'day' ? d.peakHourlyTime : d.peakMonthlyDate;
                        const rk = getRatingKey(peakVal, standards);
                        return (
                          <div key={d.site.id} className="text-xs">
                            <div className="text-slate-500 truncate">
                              {d.shortName}最大值
                            </div>
                            <div className="flex items-baseline gap-1.5 mt-0.5">
                              <span
                                className={`font-num text-base font-semibold ${RATING_COLORS[rk].textClass}`}
                              >
                                {peakVal.toFixed(1)}%
                              </span>
                              <span className="font-num text-[11px] text-slate-400">
                                {peakTime}
                              </span>
                            </div>
                          </div>
                        );
                      }
                    )}
                  </div>
                  {rankedDiags.length > 4 && (
                    <button
                      type="button"
                      onClick={() => setShowAllPeakCards((v) => !v)}
                      className="text-xs text-teal-700 hover:underline inline-flex items-center gap-0.5 shrink-0"
                    >
                      {showAllPeakCards ? '收起' : `展开全部 (${rankedDiags.length})`}
                      {showAllPeakCards ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>
                  )}
                </div>

                {trendViewMode === 'chart' ? (
                  <div className="space-y-3">
                    <InteractiveLegend
                      prefixLabel="电站曲线"
                      items={stationDiags.map((d, idx) => ({
                        key: d.site.id,
                        label: d.shortName,
                        color: LINE_PALETTE[idx % LINE_PALETTE.length],
                        marker: 'line',
                      }))}
                      hiddenKeys={trendLegend.hiddenKeys}
                      onToggle={trendLegend.toggle}
                      onReset={trendLegend.reset}
                      showHint
                    />
                    <div className="h-[268px] w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart
                          data={multiTrendChartData}
                          margin={{ top: 12, right: 16, left: -12, bottom: 4 }}
                        >
                          <CartesianGrid
                            strokeDasharray="3 3"
                            stroke="#e2e8f0"
                            vertical={false}
                          />
                          <XAxis
                            dataKey="time"
                            interval={trendPeriod === 'month' ? 3 : 0}
                            tick={{ fontSize: 11, fill: '#64748b' }}
                            tickLine={false}
                            axisLine={{ stroke: '#e2e8f0' }}
                          />
                          <YAxis
                            tick={{ fontSize: 11, fill: '#64748b' }}
                            axisLine={false}
                            tickLine={false}
                            unit="%"
                          />
                          <Tooltip
                            contentStyle={{
                              backgroundColor: '#ffffff',
                              borderColor: '#cbd5e1',
                              borderRadius: '6px',
                              fontSize: '12px',
                            }}
                          />
                          <ReferenceLine
                            y={standards.qualifiedMax}
                            stroke="#ef4444"
                            strokeDasharray="4 4"
                            strokeOpacity={0.55}
                            label={{
                              value: `较差阈值 ${standards.qualifiedMax}%`,
                              position: 'insideTopRight',
                              fill: '#dc2626',
                              fontSize: 10,
                            }}
                          />
                          {stationDiags.map((d, idx) => (
                            <Line
                              key={d.site.id}
                              type="monotone"
                              dataKey={d.site.id}
                              name={d.shortName}
                              stroke={LINE_PALETTE[idx % LINE_PALETTE.length]}
                              strokeWidth={2}
                              dot={trendPeriod === 'day' ? { r: 3, strokeWidth: 1.5 } : false}
                              activeDot={{ r: 4.5 }}
                              hide={trendLegend.isHidden(d.site.id)}
                            />
                          ))}
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                ) : (
                  <div className="overflow-x-auto max-h-[260px] overflow-y-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="sticky top-0 bg-slate-50 border-b border-slate-200">
                        <tr className="text-slate-500 font-medium">
                          <th className="py-2 px-3 whitespace-nowrap">时间</th>
                          {stationDiags.map((d) => (
                            <th
                              key={d.site.id}
                              className="py-2 px-3 text-right whitespace-nowrap"
                            >
                              {d.shortName} (%)
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {multiTrendChartData.map((row) => (
                          <tr key={String(row.time)}>
                            <td className="py-2 px-3 font-num text-slate-800 whitespace-nowrap">
                              {row.time}
                            </td>
                            {stationDiags.map((d) => (
                              <td
                                key={d.site.id}
                                className="py-2 px-3 text-right font-num text-slate-700"
                              >
                                {Number(row[d.site.id] ?? 0).toFixed(1)}%
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Collapsible Trend Notes */}
                <div className="pt-3 border-t border-slate-100 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-800">分析要点</span>
                    <button
                      type="button"
                      onClick={() => setShowTrendNotes((v) => !v)}
                      className="text-teal-700 hover:underline inline-flex items-center gap-0.5"
                    >
                      {showTrendNotes ? '收起' : '展开'}
                      {showTrendNotes ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                  {showTrendNotes && (
                    <ul className="list-disc pl-4 mt-1.5 space-y-1 text-slate-600 leading-relaxed">
                      <li>
                        电站小时离散率 = 电站的逆变器小时等效利用小时数标准差 / 电站的逆变器小时等效利用小时数平均值；为排除外部客观因素影响，逐日数据时间范围为 10:00~14:00。
                      </li>
                      <li>
                        离散率处于 {standards.goodMax}%~{standards.qualifiedMax}% 的电站发电一致性有待提高，需进一步排查潜在问题；大于等于 {standards.qualifiedMax}% 的电站需立即整改。可在左侧结构树选择对应电站进一步定位异常逆变器与组串。
                      </li>
                    </ul>
                  )}
                </div>
              </div>

              {/* 3. 电站离散率详细数据 (Expandable Station -> Inverter Equivalent Hours Grid) */}
              <div className="bg-white border border-slate-200 rounded-lg">
                <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      电站离散率详细数据
                    </h3>
                  </div>
                  <div className="flex items-center gap-2">
                    {datePickerControl}
                    <button
                      type="button"
                      onClick={() => onExportClick?.('电站离散率详细数据')}
                      className="h-8 px-3 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md inline-flex items-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5" />
                      导出
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500 font-medium">
                        <th className="py-2.5 pl-4 pr-2 w-8" />
                        <th className="py-2.5 px-3 whitespace-nowrap">电站名称</th>
                        <th className="py-2.5 px-3 text-right whitespace-nowrap">发电量 (kWh)</th>
                        <th className="py-2.5 px-3 text-right whitespace-nowrap">装机容量 (kWp)</th>
                        <th className="py-2.5 px-3 text-right whitespace-nowrap">等效利用小时数离散率</th>
                        <th className="py-2.5 px-3 whitespace-nowrap">逆变器日等效利用小时数</th>
                        <th className="py-2.5 px-4 text-right whitespace-nowrap">操作</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {rankedDiags.map((d) => {
                        const isExpanded = !!expandedSiteIds[d.site.id];
                        const rk = getRatingKey(d.dispersionPct, standards);
                        return (
                          <React.Fragment key={d.site.id}>
                            <tr
                              className={
                                isExpanded ? 'bg-teal-50/40' : 'hover:bg-slate-50/70'
                              }
                            >
                              <td className="py-2.5 pl-4 pr-2">
                                <button
                                  type="button"
                                  onClick={() => toggleSiteRow(d.site.id)}
                                  aria-label={isExpanded ? '收起逆变器明细' : '展开逆变器明细'}
                                  className="p-1 text-slate-500 hover:text-slate-900"
                                >
                                  {isExpanded ? (
                                    <ChevronDown className="w-3.5 h-3.5" />
                                  ) : (
                                    <ChevronRight className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              </td>
                              <td className="py-2.5 px-3 font-medium text-slate-900">
                                {d.site.name}
                              </td>
                              <td className="py-2.5 px-3 text-right font-num text-slate-800">
                                {d.dailyGenKwh.toLocaleString()}
                              </td>
                              <td className="py-2.5 px-3 text-right font-num text-slate-700">
                                {d.capacityKwp.toLocaleString()}
                              </td>
                              <td
                                className={`py-2.5 px-3 text-right font-num font-semibold ${RATING_COLORS[rk].textClass}`}
                              >
                                {d.dispersionPct.toFixed(1)}%
                              </td>
                              <td className="py-2.5 px-3 font-num text-slate-700 whitespace-nowrap">
                                平均值：
                                <span className="font-semibold text-slate-900">
                                  {d.meanEqHours.toFixed(2)}h
                                </span>{' '}
                                <span className="text-slate-500">
                                  （{d.inverters.length}台）
                                </span>
                              </td>
                              <td className="py-2.5 px-4 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleSelectTree({
                                      type: 'site',
                                      siteId: d.site.id,
                                      tenantId: d.site.tenantId,
                                    })
                                  }
                                  className="text-teal-700 hover:underline font-medium"
                                >
                                  单站诊断
                                </button>
                              </td>
                            </tr>

                            {isExpanded && (
                              <tr className="bg-slate-50/50">
                                <td colSpan={7} className="px-6 py-3.5">
                                  <div className="text-xs font-semibold text-slate-700 mb-2.5">
                                    逆变器详细数据（等效利用小时数）
                                  </div>
                                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                                    {d.inverters.map((inv, idx) => {
                                      const isMax = inv.eqHours === d.maxEqHours;
                                      const isMin = inv.eqHours === d.minEqHours;
                                      return (
                                        <div
                                          key={inv.id}
                                          className="bg-white border border-slate-200 rounded-md px-3.5 py-2 flex items-center justify-between gap-2 text-xs"
                                        >
                                          <div className="flex items-center gap-2 min-w-0">
                                            <span className="font-semibold text-slate-900">
                                              逆变器{idx + 1}
                                            </span>
                                            <span className="font-num text-slate-500">
                                              {inv.code}
                                            </span>
                                            {isMax && (
                                              <span className="font-num text-[11px] font-semibold text-red-600">
                                                ↑ MAX
                                              </span>
                                            )}
                                            {isMin && !isMax && (
                                              <span className="font-num text-[11px] font-semibold text-emerald-700">
                                                ↓ MIN
                                              </span>
                                            )}
                                          </div>
                                          <div className="text-slate-500 shrink-0">
                                            等效小时数：
                                            <span className="font-num font-semibold text-slate-900">
                                              {inv.eqHours.toFixed(2)} h
                                            </span>
                                          </div>
                                        </div>
                                      );
                                    })}
                                  </div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}

          {/* ============================================================== */}
          {/* VIEW B: SINGLE-SITE LEVEL (Screenshots 4 & 5 logic)            */}
          {/* ============================================================== */}
          {isSingleSite && singleDiag && (
            <>
              {/* 1. 逆变器离散率详细数据 (Expandable Inverter -> Branch DC Input Current Grid) */}
              <div className="bg-white border border-slate-200 rounded-lg">
                <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      逆变器离散率详细数据
                    </h3>
                  </div>
                  <div className="flex items-center gap-2">
                    {datePickerControl}
                    <button
                      type="button"
                      onClick={() => onExportClick?.(`${singleDiag.site.name}逆变器离散率详细数据`)}
                      className="h-8 px-3 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md inline-flex items-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5" />
                      导出
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500 font-medium">
                        <th className="py-2.5 pl-4 pr-2 w-8" />
                        <th className="py-2.5 px-3 whitespace-nowrap">逆变器编号 (SN)</th>
                        <th className="py-2.5 px-3 text-right whitespace-nowrap">发电量 (kWh)</th>
                        <th className="py-2.5 px-3 text-right whitespace-nowrap">逆变器组串总容量 (kWp)</th>
                        <th className="py-2.5 px-3 text-right whitespace-nowrap">直流输入电流离散率</th>
                        <th className="py-2.5 px-4 whitespace-nowrap">各支路直流输入电流 (A)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(treeSelection.type === 'inverter'
                        ? singleDiag.inverters.filter(
                            (inv) => inv.code === treeSelection.inverterCode
                          )
                        : singleDiag.inverters
                      ).map((inv, invIdx) => {
                        const isExpanded =
                          treeSelection.type === 'inverter'
                            ? true
                            : expandedInverterCodes[inv.code] ?? invIdx === 0;
                        const rk = getRatingKey(inv.dcDispersionPct, standards);
                        const branchMax = Math.max(
                          ...inv.branches.map((b) => b.currentA)
                        );
                        const branchMin = Math.min(
                          ...inv.branches.map((b) => b.currentA)
                        );

                        return (
                          <React.Fragment key={inv.id}>
                            <tr
                              className={
                                isExpanded ? 'bg-teal-50/40' : 'hover:bg-slate-50/70'
                              }
                            >
                              <td className="py-2.5 pl-4 pr-2">
                                <button
                                  type="button"
                                  onClick={() => toggleInverterRow(inv.code)}
                                  aria-label={isExpanded ? '收起支路数据' : '展开支路数据'}
                                  className="p-1 text-slate-500 hover:text-slate-900"
                                >
                                  {isExpanded ? (
                                    <ChevronDown className="w-3.5 h-3.5" />
                                  ) : (
                                    <ChevronRight className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              </td>
                              <td className="py-2.5 px-3 font-num font-medium text-slate-900">
                                {inv.code}
                                <span className="text-[11px] font-normal text-slate-400 ml-2">
                                  {inv.model}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 text-right font-num text-slate-800">
                                {inv.dailyKwh.toFixed(1)}
                              </td>
                              <td className="py-2.5 px-3 text-right font-num text-slate-700">
                                {inv.stringCapacityKwp.toFixed(1)}
                              </td>
                              <td
                                className={`py-2.5 px-3 text-right font-num font-semibold ${RATING_COLORS[rk].textClass}`}
                              >
                                {inv.dcDispersionPct.toFixed(1)}%
                              </td>
                              <td className="py-2.5 px-4 font-num text-slate-700 whitespace-nowrap">
                                平均值：
                                <span className="font-semibold text-slate-900">
                                  {inv.meanCurrentA.toFixed(2)}A
                                </span>{' '}
                                <span className="text-slate-500">
                                  （{inv.branches.length} 路）
                                </span>
                              </td>
                            </tr>

                            {isExpanded && (
                              <tr className="bg-slate-50/50">
                                <td colSpan={6} className="px-6 py-3.5">
                                  <div className="text-xs font-semibold text-slate-700 mb-2.5">
                                    各支路直流输入电流详细数据
                                  </div>
                                  <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-2.5">
                                    {inv.branches.map((b) => {
                                      const isMax = b.currentA === branchMax;
                                      const isMin = b.currentA === branchMin;
                                      return (
                                        <div
                                          key={b.branchId}
                                          className="bg-white border border-slate-200 rounded-md px-3 py-2 flex items-center justify-between gap-2 text-xs"
                                        >
                                          <div className="flex items-center gap-1.5 min-w-0">
                                            <span className="font-num text-slate-600 font-medium">
                                              {b.branchId}
                                            </span>
                                            {isMax && (
                                              <span className="font-num text-[10px] font-semibold text-red-600">
                                                ↑ MAX
                                              </span>
                                            )}
                                            {isMin && !isMax && (
                                              <span className="font-num text-[10px] font-semibold text-emerald-700">
                                                ↓ MIN
                                              </span>
                                            )}
                                            {b.diagnosis !== '正常' && !isMin && (
                                              <span className="text-[10px] text-amber-700 truncate">
                                                {b.diagnosis}
                                              </span>
                                            )}
                                          </div>
                                          <span className="font-num font-semibold text-slate-900 shrink-0">
                                            {b.currentA.toFixed(2)} A
                                          </span>
                                        </div>
                                      );
                                    })}
                                  </div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* 2. 逆变器平均输入电流与离散率分析 (2D Scatter with Evaluation Standard Zones) */}
              <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      逆变器平均输入电流与离散率分析
                    </h3>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {treeSelection.type !== 'inverter' && (
                      <select
                        value={scatterInverterFilter}
                        onChange={(e) => setScatterInverterFilter(e.target.value)}
                        className="h-8 bg-white border border-slate-200 rounded-md px-2.5 text-xs text-slate-800 focus:outline-none focus:border-teal-600"
                      >
                        <option value="all">全部逆变器</option>
                        {singleDiag.inverters.map((inv) => (
                          <option key={inv.id} value={inv.code}>
                            {inv.code}
                          </option>
                        ))}
                      </select>
                    )}

                    <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-md">
                      {(
                        [
                          { id: 'day', label: '日' },
                          { id: 'month', label: '月' },
                        ] as const
                      ).map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setScatterPeriod(tab.id)}
                          className={`px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                            scatterPeriod === tab.id
                              ? 'bg-white text-teal-700 shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>

                    {scatterPeriod === 'day' && datePickerControl}

                    <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-md">
                      <button
                        type="button"
                        onClick={() => setScatterViewMode('chart')}
                        title="散点图视图"
                        className={`p-1.5 rounded ${
                          scatterViewMode === 'chart'
                            ? 'bg-white text-teal-700 shadow-xs'
                            : 'text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        <BarChart3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setScatterViewMode('table')}
                        title="表格视图"
                        className={`p-1.5 rounded ${
                          scatterViewMode === 'table'
                            ? 'bg-white text-teal-700 shadow-xs'
                            : 'text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        <Table2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => onExportClick?.(`${singleDiag.site.name}逆变器离散率散点分析`)}
                      className="h-8 px-3 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md inline-flex items-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5" />
                      导出
                    </button>
                  </div>
                </div>

                {/* Top Indicator Bars: Inverter Series + Evaluation Color Bands */}
                <div className="space-y-2 py-2.5 border-y border-slate-100">
                  <InteractiveLegend
                    prefixLabel="逆变器"
                    items={singleScatterSeries.map((series) => ({
                      key: series.code,
                      label: series.code,
                      color: series.color,
                      marker: 'dot',
                    }))}
                    hiddenKeys={scatterInverterLegend.hiddenKeys}
                    onToggle={scatterInverterLegend.toggle}
                    onReset={scatterInverterLegend.reset}
                    showHint
                  />
                  <InteractiveLegend
                    prefixLabel="评价区间"
                    items={distributionBuckets.map((b) => ({
                      key: b.key,
                      label: b.label,
                      color: b.color,
                      marker: 'band',
                    }))}
                    hiddenKeys={scatterBandLegend.hiddenKeys}
                    onToggle={scatterBandLegend.toggle}
                    onReset={scatterBandLegend.reset}
                  />
                </div>

                {scatterViewMode === 'chart' ? (
                  <div className="h-[310px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <ScatterChart
                        margin={{ top: 14, right: 20, left: 4, bottom: 26 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        {!scatterBandLegend.isHidden('excellent') && (
                          <ReferenceArea
                            y1={0}
                            y2={standards.excellentMax}
                            fill="#10b981"
                            fillOpacity={0.08}
                          />
                        )}
                        {!scatterBandLegend.isHidden('good') && (
                          <ReferenceArea
                            y1={standards.excellentMax}
                            y2={standards.goodMax}
                            fill="#0284c7"
                            fillOpacity={0.08}
                          />
                        )}
                        {!scatterBandLegend.isHidden('qualified') && (
                          <ReferenceArea
                            y1={standards.goodMax}
                            y2={standards.qualifiedMax}
                            fill="#f59e0b"
                            fillOpacity={0.09}
                          />
                        )}
                        {!scatterBandLegend.isHidden('poor') && (
                          <ReferenceArea
                            y1={standards.qualifiedMax}
                            y2={scatterYMax}
                            fill="#ef4444"
                            fillOpacity={0.08}
                          />
                        )}
                        <ReferenceLine
                          y={standards.excellentMax}
                          stroke="#10b981"
                          strokeDasharray="3 3"
                          strokeOpacity={0.4}
                        />
                        <ReferenceLine
                          y={standards.goodMax}
                          stroke="#0284c7"
                          strokeDasharray="3 3"
                          strokeOpacity={0.4}
                        />
                        <ReferenceLine
                          y={standards.qualifiedMax}
                          stroke="#ef4444"
                          strokeDasharray="4 4"
                          strokeOpacity={0.5}
                        />
                        <XAxis
                          type="number"
                          dataKey="meanCurrentA"
                          name="平均电流"
                          unit=" A"
                          domain={[0, 14]}
                          tick={{ fontSize: 11, fill: '#64748b' }}
                          tickLine={false}
                          axisLine={{ stroke: '#cbd5e1' }}
                          label={{
                            value: '平均输入电流 (A)',
                            position: 'insideBottom',
                            offset: -14,
                            fontSize: 11,
                            fill: '#64748b',
                          }}
                        />
                        <YAxis
                          type="number"
                          dataKey="dispersionPct"
                          name="逆变器离散率"
                          unit="%"
                          domain={[0, scatterYMax]}
                          tick={{ fontSize: 11, fill: '#64748b' }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <ZAxis range={[76, 76]} />
                        <Tooltip
                          cursor={{ strokeDasharray: '3 3', stroke: '#94a3b8' }}
                          content={({ active, payload }) => {
                            if (!active || !payload || payload.length === 0) return null;
                            const pt = payload[0].payload as {
                              code: string;
                              date: string;
                              meanCurrentA: number;
                              dispersionPct: number;
                              branchCount: number;
                            };
                            const rk = getRatingKey(pt.dispersionPct, standards);
                            return (
                              <div className="bg-white border border-slate-200 rounded-md px-3 py-2 shadow-sm text-xs space-y-1">
                                <div className="font-semibold text-slate-900 font-num">
                                  {pt.code} · {pt.date}
                                </div>
                                <div className="text-slate-600">
                                  日平均输入电流：
                                  <span className="font-num font-medium text-slate-900">
                                    {pt.meanCurrentA.toFixed(2)} A
                                  </span>
                                </div>
                                <div className="text-slate-600">
                                  直流电流离散率：
                                  <span
                                    className={`font-num font-semibold ${RATING_COLORS[rk].textClass}`}
                                  >
                                    {pt.dispersionPct.toFixed(1)}%（{RATING_COLORS[rk].label}）
                                  </span>
                                </div>
                              </div>
                            );
                          }}
                        />
                        {singleScatterSeries
                          .filter((series) => !scatterInverterLegend.isHidden(series.code))
                          .map((series) => {
                            const visiblePoints = series.points.filter(
                              (pt) =>
                                !scatterBandLegend.isHidden(
                                  getRatingKey(pt.dispersionPct, standards)
                                )
                            );
                            return (
                              <Scatter
                                key={series.code}
                                name={series.code}
                                data={visiblePoints}
                                fill={series.color}
                              />
                            );
                          })}
                      </ScatterChart>
                    </ResponsiveContainer>
                  </div>
                ) : (
                  <div className="overflow-x-auto max-h-[290px] overflow-y-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="sticky top-0 bg-slate-50 border-b border-slate-200">
                        <tr className="text-slate-500 font-medium">
                          <th className="py-2 px-4">逆变器编号</th>
                          <th className="py-2 px-4">日期</th>
                          <th className="py-2 px-4 text-right">平均输入电流 (A)</th>
                          <th className="py-2 px-4 text-right">直流电流离散率</th>
                          <th className="py-2 px-4">评价等级</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {scatterFlatRows.map((pt, idx) => {
                          const rk = getRatingKey(pt.dispersionPct, standards);
                          return (
                            <tr key={`${pt.code}-${pt.date}-${idx}`}>
                              <td className="py-2 px-4 font-num font-medium text-slate-900">
                                {pt.code}
                              </td>
                              <td className="py-2 px-4 font-num text-slate-600">
                                {pt.date}
                              </td>
                              <td className="py-2 px-4 text-right font-num text-slate-800">
                                {pt.meanCurrentA.toFixed(2)}
                              </td>
                              <td
                                className={`py-2 px-4 text-right font-num font-semibold ${RATING_COLORS[rk].textClass}`}
                              >
                                {pt.dispersionPct.toFixed(1)}%
                              </td>
                              <td className={`py-2 px-4 font-medium ${RATING_COLORS[rk].textClass}`}>
                                {RATING_COLORS[rk].label}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Evaluation Standard Settings Modal */}
      {standardsModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4">
          <div className="bg-white border border-slate-200 rounded-lg w-full max-w-md shadow-lg">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">
                离散率评价标准设置
              </h3>
              <button
                type="button"
                onClick={() => setStandardsModalOpen(false)}
                aria-label="关闭弹窗"
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveStandards} className="p-5 space-y-4 text-xs">
              <p className="text-slate-500 leading-relaxed">
                调整以下离散率分级阈值后，电站分布统计、排行评级以及单站逆变器二维散点图分区将同步实时更新。
              </p>

              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <label className="text-slate-700 font-medium">
                    优秀上限（0% ≤ 优秀 &lt; X%）
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={15}
                    value={draftStandards.excellentMax}
                    onChange={(e) =>
                      setDraftStandards((s) => ({
                        ...s,
                        excellentMax: Number(e.target.value),
                      }))
                    }
                    className="w-24 h-8 border border-slate-200 rounded-md px-2.5 text-right font-num text-slate-900 focus:outline-none focus:border-teal-600"
                  />
                </div>

                <div className="flex items-center justify-between gap-3">
                  <label className="text-slate-700 font-medium">
                    良好上限（{draftStandards.excellentMax}% ≤ 良好 &lt; X%）
                  </label>
                  <input
                    type="number"
                    min={2}
                    max={25}
                    value={draftStandards.goodMax}
                    onChange={(e) =>
                      setDraftStandards((s) => ({
                        ...s,
                        goodMax: Number(e.target.value),
                      }))
                    }
                    className="w-24 h-8 border border-slate-200 rounded-md px-2.5 text-right font-num text-slate-900 focus:outline-none focus:border-teal-600"
                  />
                </div>

                <div className="flex items-center justify-between gap-3">
                  <label className="text-slate-700 font-medium">
                    合格上限（较差 ≥ X%）
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={50}
                    value={draftStandards.qualifiedMax}
                    onChange={(e) =>
                      setDraftStandards((s) => ({
                        ...s,
                        qualifiedMax: Number(e.target.value),
                      }))
                    }
                    className="w-24 h-8 border border-slate-200 rounded-md px-2.5 text-right font-num text-slate-900 focus:outline-none focus:border-teal-600"
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setDraftStandards({
                      excellentMax: 5,
                      goodMax: 10,
                      qualifiedMax: 20,
                    })
                  }
                  className="h-8 px-3 text-slate-600 hover:text-slate-900"
                >
                  恢复默认
                </button>
                <button
                  type="button"
                  onClick={() => setStandardsModalOpen(false)}
                  className="h-8 px-3.5 text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="h-8 px-4 text-white bg-teal-700 hover:bg-teal-800 font-medium rounded-md"
                >
                  应用标准
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
