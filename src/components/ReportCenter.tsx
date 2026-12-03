import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Calendar, ChevronLeft, ChevronRight, Download } from 'lucide-react';
import {
  MONTHLY_REVENUE_SERIES,
  QUARTER_HOUR_POWER_CURVE,
  TENANTS,
  computeStationRevenue,
} from '../data/demoData';
import { PVStation, TariffContract } from '../types';
import {
  AssetTreePanel,
  AssetTreeSelection,
  getSelectionLabel,
} from './AssetTreePanel';
import {
  InteractiveLegend,
  LegendItemConfig,
  useHiddenSeries,
} from './InteractiveLegend';

export type SystemReportType = 'consumption' | 'generation' | 'storage';

type PeriodDimension = 'day' | 'month' | 'year';

interface ReportCenterProps {
  reportType: SystemReportType;
  stations: PVStation[];
  contracts: TariffContract[];
  onExportClick?: (reportTitle: string) => void;
}

const REPORT_META: Record<SystemReportType, { title: string; subtitle: string }> = {
  consumption: {
    title: '消纳报表',
    subtitle: '统计光伏发电量、园区总用电量、自发自用电量、余电上网电量及消纳率',
  },
  generation: {
    title: '发电报表',
    subtitle: '统计光伏电站发电量、等效利用小时、综合效率 PR 与发电电费收益',
  },
  storage: {
    title: '储能报表',
    subtitle: '统计储能电站充电量、放电量、综合转换效率与峰谷套利收益',
  },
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

function getPeriodScaleFactors(
  periodMode: PeriodDimension,
  selectedDay: string,
  selectedMonth: string,
  selectedYear: number
): { pvFactor: number; loadFactor: number; storageFactor: number } {
  if (periodMode === 'day') {
    if (selectedDay === LATEST_DAY) {
      return { pvFactor: 1, loadFactor: 1, storageFactor: 1 };
    }
    const [y, m, d] = selectedDay.split('-').map(Number);
    const season = MONTH_SEASON_FACTOR[(m - 1) % 12] ?? 1;
    const weather = computeDailyWeatherFactor(y, m, d);
    const weekday = new Date(y, m - 1, d).getDay();
    const isWeekend = weekday === 0 || weekday === 6;
    const loadBase = isWeekend
      ? 0.88
      : 1.0 + Math.sin((y * 31 + m * 17 + d) * 0.9) * 0.06;
    const pvFactor = Number((season * weather).toFixed(3));
    const storageFactor = Number(
      (0.92 + Math.cos((m * 19 + d) * 0.7) * 0.12).toFixed(3)
    );
    return { pvFactor, loadFactor: Number(loadBase.toFixed(3)), storageFactor };
  }

  if (periodMode === 'month') {
    if (selectedMonth === LATEST_MONTH) {
      return { pvFactor: 1, loadFactor: 1, storageFactor: 1 };
    }
    const [y, m] = selectedMonth.split('-').map(Number);
    const season = MONTH_SEASON_FACTOR[(m - 1) % 12] ?? 1;
    const yearAdj = y === 2026 ? 1 : y === 2025 ? 0.96 : 0.92;
    const loadSeason = 0.92 + Math.abs(Math.sin((m - 2) * 0.55)) * 0.14;
    return {
      pvFactor: Number((season * yearAdj).toFixed(3)),
      loadFactor: Number((loadSeason * yearAdj).toFixed(3)),
      storageFactor: Number(
        ((0.94 + Math.cos(m * 0.6) * 0.08) * yearAdj).toFixed(3)
      ),
    };
  }

  if (selectedYear === 2026) {
    return { pvFactor: 1, loadFactor: 1, storageFactor: 1 };
  }
  const yearFullScale = selectedYear === 2025 ? 1.06 : 1.01;
  return {
    pvFactor: yearFullScale,
    loadFactor: Number((yearFullScale * 1.01).toFixed(3)),
    storageFactor: Number((yearFullScale * 0.99).toFixed(3)),
  };
}

interface SingleSiteSeriesPoint {
  label: string;
  rangeLabel: string;
  pvEnergy: number; // kWh (day) or MWh (month/year)
  loadEnergy: number;
  selfEnergy: number;
  feedInEnergy: number;
  gridImportEnergy: number;
  selfRatioPct: number;
  chargeEnergy: number;
  dischargeEnergy: number;
  effPct: number;
  eqHours: number;
  prPct: number;
  pvGrossRevYuan: number;
  storageRevYuan: number;
}

export const ReportCenter: React.FC<ReportCenterProps> = ({
  reportType,
  stations,
  contracts,
  onExportClick,
}) => {
  const [treeSelection, setTreeSelection] = useState<AssetTreeSelection>({
    type: 'all',
  });
  const [periodMode, setPeriodMode] = useState<PeriodDimension>('month');
  const [selectedDay, setSelectedDay] = useState<string>(LATEST_DAY);
  const [selectedMonth, setSelectedMonth] = useState<string>(LATEST_MONTH);
  const [selectedYear, setSelectedYear] = useState<number>(2026);
  const singleChartLegend = useHiddenSeries();
  const multiChartLegend = useHiddenSeries();

  const tenantMap = useMemo(
    () => Object.fromEntries(TENANTS.map((t) => [t.id, t])),
    []
  );
  const contractMap = useMemo(
    () => Object.fromEntries(contracts.map((c) => [c.id, c])),
    [contracts]
  );

  const scopedStations = useMemo(() => {
    if (treeSelection.type === 'all') return stations;
    if (treeSelection.type === 'tenant') {
      return stations.filter((s) => s.tenantId === treeSelection.tenantId);
    }
    return stations.filter((s) => s.id === treeSelection.siteId);
  }, [stations, treeSelection]);

  const isSingleSite = treeSelection.type === 'site' && scopedStations.length === 1;
  const singleSite = isSingleSite ? scopedStations[0] : null;
  const isDay = periodMode === 'day';
  const energyUnit = isDay ? 'kWh' : 'MWh';
  const reportMeta = REPORT_META[reportType];

  const [selMonthYear, selMonthNum] = useMemo(() => {
    const parts = selectedMonth.split('-').map(Number);
    return [parts[0] || 2026, parts[1] || 11];
  }, [selectedMonth]);

  const activeMonthDayCount = useMemo(
    () => getDaysInMonth(selMonthYear, selMonthNum),
    [selMonthYear, selMonthNum]
  );

  const periodFactors = useMemo(
    () => getPeriodScaleFactors(periodMode, selectedDay, selectedMonth, selectedYear),
    [periodMode, selectedDay, selectedMonth, selectedYear]
  );

  const activeRangeLabel = useMemo(() => {
    if (periodMode === 'day') {
      return selectedDay === LATEST_DAY ? `${selectedDay}（今日）` : selectedDay;
    }
    if (periodMode === 'month') {
      return `${selMonthYear}年${selMonthNum}月${selectedMonth === LATEST_MONTH ? '（本月）' : ''}`;
    }
    return `${selectedYear}年${selectedYear === 2026 ? '（1-11月）' : '（全年）'}`;
  }, [periodMode, selectedDay, selectedMonth, selMonthYear, selMonthNum, selectedYear]);

  const activeGranularityLabel = useMemo(() => {
    if (periodMode === 'day') return '逐小时（24时段）';
    if (periodMode === 'month') return `逐日（${activeMonthDayCount}天）`;
    return selectedYear === 2026 ? '逐月（1-11月）' : '逐月（1-12月）';
  }, [periodMode, activeMonthDayCount, selectedYear]);

  const isLatestSelected =
    (periodMode === 'day' && selectedDay === LATEST_DAY) ||
    (periodMode === 'month' && selectedMonth === LATEST_MONTH) ||
    (periodMode === 'year' && selectedYear === 2026);

  const handleResetToLatest = () => {
    if (periodMode === 'day') setSelectedDay(LATEST_DAY);
    else if (periodMode === 'month') setSelectedMonth(LATEST_MONTH);
    else setSelectedYear(2026);
  };

  // Multi-site aggregated rows (pure energy & revenue metrics)
  const siteRows = useMemo(() => {
    const { pvFactor, loadFactor, storageFactor } = periodFactors;
    return scopedStations.map((site) => {
      const contract = contractMap[site.contractId] ?? contracts[0];
      const genKwh =
        (periodMode === 'day'
          ? site.dailyGenKwh
          : periodMode === 'month'
          ? site.monthlyGenMwh * 1000
          : site.yearlyGenMwh * 1000) * pvFactor;

      const rev = computeStationRevenue(genKwh, site.selfUseRatio, contract);
      const selfKwh = rev.selfKwh;
      const feedInKwh = rev.gridKwh;

      const parkLoadKwh = Math.round((selfKwh / 0.56) * loadFactor);
      const gridImportKwh = Math.max(0, parkLoadKwh - selfKwh);
      const greenSharePct = parkLoadKwh > 0 ? (selfKwh / parkLoadKwh) * 100 : 0;

      const eqHours = site.capacityKw > 0 ? genKwh / site.capacityKw : 0;

      const chargeKwh = site.storage
        ? (periodMode === 'day'
            ? site.storage.dailyChargeKwh
            : periodMode === 'month'
            ? site.storage.monthlyChargeMwh * 1000
            : (site.storage.yearlyDischargeMwh / (site.storage.efficiencyPct / 100)) *
              1000) * storageFactor
        : 0;
      const dischargeKwh = site.storage
        ? (periodMode === 'day'
            ? site.storage.dailyDischargeKwh
            : periodMode === 'month'
            ? site.storage.monthlyDischargeMwh * 1000
            : site.storage.yearlyDischargeMwh * 1000) * storageFactor
        : 0;
      const storageRev = site.storage
        ? (periodMode === 'day'
            ? site.storage.dailyRevenue
            : periodMode === 'month'
            ? site.storage.monthlyRevenue
            : site.storage.yearlyRevenue) * storageFactor
        : 0;
      const effPct =
        chargeKwh > 0
          ? Number(((dischargeKwh / chargeKwh) * 100).toFixed(1))
          : site.storage?.efficiencyPct ?? 0;

      const toEnergy = (kwh: number) =>
        isDay ? Math.round(kwh) : Number((kwh / 1000).toFixed(2));

      return {
        site,
        shortName: site.name
          .replace(/屋顶光伏|分布式光伏|光储电站|光伏电站/g, '')
          .slice(0, 7),
        tenantName: tenantMap[site.tenantId]?.name ?? '-',
        genKwh,
        genEnergy: toEnergy(genKwh),
        selfKwh,
        selfEnergy: toEnergy(selfKwh),
        feedInKwh,
        feedInEnergy: toEnergy(feedInKwh),
        parkLoadKwh,
        parkLoadEnergy: toEnergy(parkLoadKwh),
        gridImportKwh,
        gridImportEnergy: toEnergy(gridImportKwh),
        selfRatioPct: site.selfUseRatio * 100,
        greenSharePct,
        eqHours,
        prPct: site.prPercent,
        pvGrossRev: rev.grossRevenue,
        chargeKwh,
        chargeEnergy: toEnergy(chargeKwh),
        dischargeKwh,
        dischargeEnergy: toEnergy(dischargeKwh),
        effPct,
        storageRev,
      };
    });
  }, [scopedStations, contractMap, contracts, periodMode, isDay, tenantMap, periodFactors]);

  // Single-site time-series (Day: 24 hourly slots, Month: daily, Year: monthly)
  const singleSiteSeries: SingleSiteSeriesPoint[] = useMemo(() => {
    if (!singleSite) return [];
    const contract = contractMap[singleSite.contractId] ?? contracts[0];
    const baseRow = siteRows[0];
    if (!baseRow) return [];

    if (periodMode === 'day') {
      // Aggregate 96 quarter-hour points into 24 hourly buckets
      const hourlyBuckets = Array.from({ length: 24 }, (_, h) => {
        const slice = QUARTER_HOUR_POWER_CURVE.slice(h * 4, h * 4 + 4);
        const pvWeight = slice.reduce((a, p) => a + p.powerKw, 0);
        const loadWeight = slice.reduce((a, p) => a + p.loadFactor, 0);
        const bessChgWeight = slice.reduce((a, p) => a + Math.max(0, -p.bessFactor), 0);
        const bessDisWeight = slice.reduce((a, p) => a + Math.max(0, p.bessFactor), 0);
        return { h, pvWeight, loadWeight, bessChgWeight, bessDisWeight };
      });

      const pvSum = hourlyBuckets.reduce((a, b) => a + b.pvWeight, 0) || 1;
      const loadSum = hourlyBuckets.reduce((a, b) => a + b.loadWeight, 0) || 1;
      const chgSum = hourlyBuckets.reduce((a, b) => a + b.bessChgWeight, 0) || 1;
      const disSum = hourlyBuckets.reduce((a, b) => a + b.bessDisWeight, 0) || 1;

      return hourlyBuckets.map((b) => {
        const pvKwh = Number(((baseRow.genKwh * b.pvWeight) / pvSum).toFixed(1));
        const loadKwh = Number(((baseRow.parkLoadKwh * b.loadWeight) / loadSum).toFixed(1));
        const selfKwh = Number(Math.min(pvKwh, loadKwh * 0.96).toFixed(1));
        const feedInKwh = Number(Math.max(0, pvKwh - selfKwh).toFixed(1));
        const gridImportKwh = Number(Math.max(0, loadKwh - selfKwh).toFixed(1));
        const selfRatioPct = pvKwh > 0 ? Number(((selfKwh / pvKwh) * 100).toFixed(1)) : 0;
        const chargeKwh = singleSite.storage
          ? Number(((baseRow.chargeKwh * b.bessChgWeight) / chgSum).toFixed(1))
          : 0;
        const dischargeKwh = singleSite.storage
          ? Number(((baseRow.dischargeKwh * b.bessDisWeight) / disSum).toFixed(1))
          : 0;
        const rev = computeStationRevenue(
          pvKwh,
          pvKwh > 0 ? selfKwh / pvKwh : singleSite.selfUseRatio,
          contract
        );
        const storageRevYuan = singleSite.storage
          ? Number(((baseRow.storageRev * b.bessDisWeight) / disSum).toFixed(1))
          : 0;

        return {
          label: `${pad2(b.h)}:00`,
          rangeLabel: `${pad2(b.h)}:00-${pad2(b.h + 1)}:00`,
          pvEnergy: pvKwh,
          loadEnergy: loadKwh,
          selfEnergy: selfKwh,
          feedInEnergy: feedInKwh,
          gridImportEnergy: gridImportKwh,
          selfRatioPct,
          chargeEnergy: chargeKwh,
          dischargeEnergy: dischargeKwh,
          effPct: singleSite.storage?.efficiencyPct ?? 0,
          eqHours: singleSite.capacityKw > 0 ? Number((pvKwh / singleSite.capacityKw).toFixed(2)) : 0,
          prPct: pvKwh > 0 ? Number((singleSite.prPercent + ((b.h % 5) - 2) * 0.4).toFixed(1)) : 0,
          pvGrossRevYuan: Number(rev.grossRevenue.toFixed(1)),
          storageRevYuan,
        };
      });
    }

    if (periodMode === 'month') {
      const weights = Array.from({ length: activeMonthDayCount }, (_, i) =>
        computeDailyWeatherFactor(selMonthYear, selMonthNum, i + 1)
      );
      const wSum = weights.reduce((a, w) => a + w, 0) || 1;
      const loadWeights = weights.map((_, i) => 0.92 + ((i * 5) % 4) * 0.05);
      const loadSum = loadWeights.reduce((a, w) => a + w, 0) || 1;
      const mPrefix = pad2(selMonthNum);

      return weights.map((w, idx) => {
        const pvMwh = Number(((baseRow.genEnergy * w) / wSum).toFixed(2));
        const loadMwh = Number(((baseRow.parkLoadEnergy * loadWeights[idx]) / loadSum).toFixed(2));
        const selfMwh = Number(
          Math.min(pvMwh, pvMwh * singleSite.selfUseRatio * (0.97 + (idx % 3) * 0.02)).toFixed(2)
        );
        const feedInMwh = Number(Math.max(0, pvMwh - selfMwh).toFixed(2));
        const gridImportMwh = Number(Math.max(0, loadMwh - selfMwh).toFixed(2));
        const selfRatioPct = pvMwh > 0 ? Number(((selfMwh / pvMwh) * 100).toFixed(1)) : 0;

        const stWeight = (0.9 + ((idx * 7) % 5) * 0.05) / activeMonthDayCount;
        const chargeMwh = singleSite.storage
          ? Number((baseRow.chargeEnergy * stWeight).toFixed(2))
          : 0;
        const dischargeMwh = singleSite.storage
          ? Number((baseRow.dischargeEnergy * stWeight).toFixed(2))
          : 0;
        const effPct =
          chargeMwh > 0
            ? Number(((dischargeMwh / chargeMwh) * 100).toFixed(1))
            : singleSite.storage?.efficiencyPct ?? 0;

        const rev = computeStationRevenue(
          pvMwh * 1000,
          pvMwh > 0 ? selfMwh / pvMwh : singleSite.selfUseRatio,
          contract
        );
        const storageRevYuan = singleSite.storage
          ? Math.round(baseRow.storageRev * stWeight)
          : 0;

        return {
          label: `${mPrefix}-${pad2(idx + 1)}`,
          rangeLabel: `${selMonthYear}-${mPrefix}-${pad2(idx + 1)}`,
          pvEnergy: pvMwh,
          loadEnergy: loadMwh,
          selfEnergy: selfMwh,
          feedInEnergy: feedInMwh,
          gridImportEnergy: gridImportMwh,
          selfRatioPct,
          chargeEnergy: chargeMwh,
          dischargeEnergy: dischargeMwh,
          effPct,
          eqHours:
            singleSite.capacityKw > 0
              ? Number(((pvMwh * 1000) / singleSite.capacityKw).toFixed(2))
              : 0,
          prPct: Number((singleSite.prPercent + ((idx % 5) - 2) * 0.5).toFixed(1)),
          pvGrossRevYuan: Math.round(rev.grossRevenue),
          storageRevYuan,
        };
      });
    }

    // Year: monthly series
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
    const stSum = yearMonths.reduce((a, m) => a + m.storageRev, 0) || 1;

    return yearMonths.map((m, idx) => {
      const w = m.genMwh / genSum;
      const sw = m.storageRev / stSum;
      const pvMwh = Number((baseRow.genEnergy * w).toFixed(2));
      const loadMwh = Number(
        (baseRow.parkLoadEnergy * ((0.94 + Math.sin(idx * 0.6) * 0.08) / yearMonths.length)).toFixed(2)
      );
      const selfMwh = Number((pvMwh * singleSite.selfUseRatio).toFixed(2));
      const feedInMwh = Number(Math.max(0, pvMwh - selfMwh).toFixed(2));
      const gridImportMwh = Number(Math.max(0, loadMwh - selfMwh).toFixed(2));
      const chargeMwh = singleSite.storage
        ? Number((baseRow.chargeEnergy * sw).toFixed(2))
        : 0;
      const dischargeMwh = singleSite.storage
        ? Number((baseRow.dischargeEnergy * sw).toFixed(2))
        : 0;
      const effPct =
        chargeMwh > 0
          ? Number(((dischargeMwh / chargeMwh) * 100).toFixed(1))
          : singleSite.storage?.efficiencyPct ?? 0;
      const rev = computeStationRevenue(pvMwh * 1000, singleSite.selfUseRatio, contract);
      const storageRevYuan = singleSite.storage ? Math.round(baseRow.storageRev * sw) : 0;

      return {
        label: m.month,
        rangeLabel: `${selectedYear}年${m.month}`,
        pvEnergy: pvMwh,
        loadEnergy: loadMwh,
        selfEnergy: selfMwh,
        feedInEnergy: feedInMwh,
        gridImportEnergy: gridImportMwh,
        selfRatioPct: Number((singleSite.selfUseRatio * 100).toFixed(1)),
        chargeEnergy: chargeMwh,
        dischargeEnergy: dischargeMwh,
        effPct,
        eqHours:
          singleSite.capacityKw > 0
            ? Number(((pvMwh * 1000) / singleSite.capacityKw).toFixed(1))
            : 0,
        prPct: Number((singleSite.prPercent + Math.cos(idx * 0.7) * 1.1).toFixed(1)),
        pvGrossRevYuan: Math.round(rev.grossRevenue),
        storageRevYuan,
      };
    });
  }, [
    singleSite,
    contractMap,
    contracts,
    siteRows,
    periodMode,
    activeMonthDayCount,
    selMonthYear,
    selMonthNum,
    selectedYear,
  ]);

  const storageRows = useMemo(
    () => siteRows.filter((r) => !!r.site.storage),
    [siteRows]
  );

  // Summary metrics across scoped stations
  const summary = useMemo(() => {
    const totalGenKwh = siteRows.reduce((a, r) => a + r.genKwh, 0);
    const totalSelfKwh = siteRows.reduce((a, r) => a + r.selfKwh, 0);
    const totalFeedInKwh = siteRows.reduce((a, r) => a + r.feedInKwh, 0);
    const totalLoadKwh = siteRows.reduce((a, r) => a + r.parkLoadKwh, 0);
    const totalGridImportKwh = siteRows.reduce((a, r) => a + r.gridImportKwh, 0);
    const totalCapKw = siteRows.reduce((a, r) => a + r.site.capacityKw, 0);
    const totalPvGrossRev = siteRows.reduce((a, r) => a + r.pvGrossRev, 0);
    const avgPr =
      siteRows.length > 0
        ? siteRows.reduce((a, r) => a + r.prPct, 0) / siteRows.length
        : 0;
    const avgSelfRatioPct =
      totalGenKwh > 0 ? (totalSelfKwh / totalGenKwh) * 100 : 0;
    const greenSharePct =
      totalLoadKwh > 0 ? (totalSelfKwh / totalLoadKwh) * 100 : 0;
    const avgEqHours = totalCapKw > 0 ? totalGenKwh / totalCapKw : 0;

    const totalChargeKwh = storageRows.reduce((a, r) => a + r.chargeKwh, 0);
    const totalDischargeKwh = storageRows.reduce((a, r) => a + r.dischargeKwh, 0);
    const totalStorageRev = storageRows.reduce((a, r) => a + r.storageRev, 0);
    const avgEffPct =
      totalChargeKwh > 0 ? (totalDischargeKwh / totalChargeKwh) * 100 : 0;

    return {
      totalGen: isDay ? Math.round(totalGenKwh) : totalGenKwh / 1000,
      totalSelf: isDay ? Math.round(totalSelfKwh) : totalSelfKwh / 1000,
      totalFeedIn: isDay ? Math.round(totalFeedInKwh) : totalFeedInKwh / 1000,
      totalLoad: isDay ? Math.round(totalLoadKwh) : totalLoadKwh / 1000,
      totalGridImport: isDay
        ? Math.round(totalGridImportKwh)
        : totalGridImportKwh / 1000,
      totalCapKw,
      totalPvGrossRev,
      avgPr,
      avgSelfRatioPct,
      greenSharePct,
      avgEqHours,
      totalCharge: isDay ? Math.round(totalChargeKwh) : totalChargeKwh / 1000,
      totalDischarge: isDay
        ? Math.round(totalDischargeKwh)
        : totalDischargeKwh / 1000,
      totalStorageRev,
      avgEffPct,
    };
  }, [siteRows, storageRows, isDay]);

  const fmtEnergy = (val: number) =>
    isDay ? Math.round(val).toLocaleString() : val.toFixed(2);

  const fmtMoneyHero = (yuan: number) =>
    isDay
      ? { num: Math.round(yuan).toLocaleString(), unit: '元' }
      : { num: (yuan / 10000).toFixed(2), unit: '万元' };

  const scopeLabel = getSelectionLabel(treeSelection, stations);
  const noStorageInScope = reportType === 'storage' && storageRows.length === 0;

  const singleChartLegendItems: LegendItemConfig[] = useMemo(() => {
    if (reportType === 'consumption') {
      return [
        { key: 'selfEnergy', label: `自发自用 (${energyUnit})`, color: '#0f766e', marker: 'bar' },
        { key: 'feedInEnergy', label: `余电上网 (${energyUnit})`, color: '#94a3b8', marker: 'bar' },
        { key: 'loadEnergy', label: `园区用电 (${energyUnit})`, color: '#0284c7', marker: 'line' },
      ];
    }
    if (reportType === 'generation') {
      return [
        { key: 'pvEnergy', label: `光伏发电量 (${energyUnit})`, color: '#0f766e', marker: 'bar' },
        { key: 'prPct', label: '综合效率 PR (%)', color: '#d97706', marker: 'line' },
      ];
    }
    return [
      { key: 'chargeEnergy', label: `充电量 (${energyUnit})`, color: '#0284c7', marker: 'bar' },
      { key: 'dischargeEnergy', label: `放电量 (${energyUnit})`, color: '#0f766e', marker: 'bar' },
      { key: 'effPct', label: '转换效率 (%)', color: '#d97706', marker: 'line' },
    ];
  }, [reportType, energyUnit]);

  const multiChartLegendItems: LegendItemConfig[] = useMemo(() => {
    if (reportType === 'consumption') {
      return [
        { key: 'selfEnergy', label: `自发自用 (${energyUnit})`, color: '#0f766e', marker: 'bar' },
        { key: 'feedInEnergy', label: `余电上网 (${energyUnit})`, color: '#94a3b8', marker: 'bar' },
        { key: 'selfRatioPct', label: '自消纳率 (%)', color: '#d97706', marker: 'line' },
      ];
    }
    if (reportType === 'generation') {
      return [
        { key: 'genEnergy', label: `光伏发电量 (${energyUnit})`, color: '#0f766e', marker: 'bar' },
        { key: 'prPct', label: '综合效率 PR (%)', color: '#d97706', marker: 'line' },
      ];
    }
    return [
      { key: 'chargeEnergy', label: `充电量 (${energyUnit})`, color: '#0284c7', marker: 'bar' },
      { key: 'dischargeEnergy', label: `放电量 (${energyUnit})`, color: '#0f766e', marker: 'bar' },
    ];
  }, [reportType, energyUnit]);

  return (
    <div className="flex flex-col lg:flex-row gap-5 items-start">
      <AssetTreePanel
        stations={stations}
        selection={treeSelection}
        onSelect={setTreeSelection}
      />

      <div className="flex-1 min-w-0 w-full space-y-5">
        {/* Control Bar */}
        <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-sm font-semibold text-slate-900">
                {reportMeta.title}
              </span>
              <span className="text-slate-300" aria-hidden="true">·</span>
              <span className="text-slate-700 font-medium">{scopeLabel}</span>
              <span className="text-slate-300" aria-hidden="true">·</span>
              <span className="text-slate-500 font-num">{activeRangeLabel}</span>
              {isSingleSite && (
                <>
                  <span className="text-slate-300" aria-hidden="true">·</span>
                  <span className="text-teal-700 font-medium">
                    {activeGranularityLabel}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            {/* Period Dimension Switch */}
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

            {/* Period Picker */}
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
                className="h-8 px-2.5 text-xs font-medium text-teal-700 bg-teal-50 hover:bg-teal-100 rounded-md whitespace-nowrap cursor-pointer transition-colors"
              >
                {periodMode === 'day' ? '今日' : periodMode === 'month' ? '本月' : '今年'}
              </button>
            )}

            {onExportClick && (
              <button
                type="button"
                onClick={() =>
                  onExportClick(`${reportMeta.title}-${scopeLabel}-${activeRangeLabel}`)
                }
                className="h-8 px-3 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-md inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                导出 Excel
              </button>
            )}
          </div>
        </div>

        {/* Empty State if storage report selected on PV-only scope */}
        {noStorageInScope ? (
          <div className="bg-white border border-slate-200 rounded-lg p-12 text-center">
            <div className="text-sm font-medium text-slate-800">
              当前所选范围内暂无已配置储能系统的站点
            </div>
            <div className="text-xs text-slate-500 mt-1.5">
              请在左侧资产树中选择“全部电站”或含光储一体化的站点（如：青松科技园一期光储电站）查看储能充放电报表。
            </div>
          </div>
        ) : (
          <>
            {/* KPI Summary Row */}
            {reportType === 'consumption' && (
              <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
                <div className="bg-white border border-slate-200 rounded-lg p-4">
                  <div className="text-xs text-slate-500">光伏总发电量</div>
                  <div className="font-num text-2xl font-semibold text-slate-900 mt-1.5">
                    {fmtEnergy(summary.totalGen)}
                    <span className="text-xs font-normal text-slate-500 ml-1">
                      {energyUnit}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 mt-1.5">
                    统计电站 <span className="font-num text-slate-800">{siteRows.length}</span> 座
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg p-4">
                  <div className="text-xs text-slate-500">自发自用电量</div>
                  <div className="font-num text-2xl font-semibold text-teal-700 mt-1.5">
                    {fmtEnergy(summary.totalSelf)}
                    <span className="text-xs font-normal text-slate-500 ml-1">
                      {energyUnit}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 mt-1.5">
                    综合自消纳率{' '}
                    <span className="font-num text-teal-700 font-medium">
                      {summary.avgSelfRatioPct.toFixed(1)}%
                    </span>
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg p-4">
                  <div className="text-xs text-slate-500">余电上网电量</div>
                  <div className="font-num text-2xl font-semibold text-slate-900 mt-1.5">
                    {fmtEnergy(summary.totalFeedIn)}
                    <span className="text-xs font-normal text-slate-500 ml-1">
                      {energyUnit}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 mt-1.5">
                    上网占比{' '}
                    <span className="font-num text-slate-700">
                      {(100 - summary.avgSelfRatioPct).toFixed(1)}%
                    </span>
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg p-4">
                  <div className="text-xs text-slate-500">园区总用电量 / 绿电占比</div>
                  <div className="font-num text-2xl font-semibold text-slate-900 mt-1.5">
                    {fmtEnergy(summary.totalLoad)}
                    <span className="text-xs font-normal text-slate-500 ml-1">
                      {energyUnit}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 mt-1.5">
                    绿电替代率{' '}
                    <span className="font-num text-emerald-700 font-medium">
                      {summary.greenSharePct.toFixed(1)}%
                    </span>{' '}
                    · 下网 {fmtEnergy(summary.totalGridImport)}
                  </div>
                </div>
              </div>
            )}

            {reportType === 'generation' && (
              <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
                <div className="bg-white border border-slate-200 rounded-lg p-4">
                  <div className="text-xs text-slate-500">光伏总发电量</div>
                  <div className="font-num text-2xl font-semibold text-teal-700 mt-1.5">
                    {fmtEnergy(summary.totalGen)}
                    <span className="text-xs font-normal text-slate-500 ml-1">
                      {energyUnit}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 mt-1.5">
                    并网装机{' '}
                    <span className="font-num text-slate-800">
                      {(summary.totalCapKw / 1000).toFixed(2)} MW
                    </span>
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg p-4">
                  <div className="text-xs text-slate-500">等效满发利用小时</div>
                  <div className="font-num text-2xl font-semibold text-slate-900 mt-1.5">
                    {summary.avgEqHours.toFixed(1)}
                    <span className="text-xs font-normal text-slate-500 ml-1">h</span>
                  </div>
                  <div className="text-xs text-slate-500 mt-1.5">
                    周期平均等效小时
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg p-4">
                  <div className="text-xs text-slate-500">系统综合效率 PR</div>
                  <div className="font-num text-2xl font-semibold text-emerald-700 mt-1.5">
                    {summary.avgPr.toFixed(1)}
                    <span className="text-xs font-normal text-slate-500 ml-1">%</span>
                  </div>
                  <div className="text-xs text-slate-500 mt-1.5">
                    范围电站算术平均 PR
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg p-4">
                  <div className="text-xs text-slate-500">光伏电费收益</div>
                  <div className="font-num text-2xl font-semibold text-slate-900 mt-1.5">
                    ¥{fmtMoneyHero(summary.totalPvGrossRev).num}
                    <span className="text-xs font-normal text-slate-500 ml-1">
                      {fmtMoneyHero(summary.totalPvGrossRev).unit}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 mt-1.5">
                    按签约协议电价测算
                  </div>
                </div>
              </div>
            )}

            {reportType === 'storage' && (
              <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
                <div className="bg-white border border-slate-200 rounded-lg p-4">
                  <div className="text-xs text-slate-500">储能累计充电量</div>
                  <div className="font-num text-2xl font-semibold text-slate-900 mt-1.5">
                    {fmtEnergy(summary.totalCharge)}
                    <span className="text-xs font-normal text-slate-500 ml-1">
                      {energyUnit}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 mt-1.5">
                    覆盖配储站点 <span className="font-num text-slate-800">{storageRows.length}</span> 座
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg p-4">
                  <div className="text-xs text-slate-500">储能累计放电量</div>
                  <div className="font-num text-2xl font-semibold text-teal-700 mt-1.5">
                    {fmtEnergy(summary.totalDischarge)}
                    <span className="text-xs font-normal text-slate-500 ml-1">
                      {energyUnit}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 mt-1.5">
                    两充两放策略执行
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg p-4">
                  <div className="text-xs text-slate-500">综合充放转换效率</div>
                  <div className="font-num text-2xl font-semibold text-emerald-700 mt-1.5">
                    {summary.avgEffPct.toFixed(1)}
                    <span className="text-xs font-normal text-slate-500 ml-1">%</span>
                  </div>
                  <div className="text-xs text-slate-500 mt-1.5">
                    放电量 / 充电量综合效率
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg p-4">
                  <div className="text-xs text-slate-500">峰谷套利收益</div>
                  <div className="font-num text-2xl font-semibold text-amber-700 mt-1.5">
                    ¥{fmtMoneyHero(summary.totalStorageRev).num}
                    <span className="text-xs font-normal text-slate-500 ml-1">
                      {fmtMoneyHero(summary.totalStorageRev).unit}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 mt-1.5">
                    谷充峰放价差套利净收益
                  </div>
                </div>
              </div>
            )}

            {/* Chart Card */}
            <div className="bg-white border border-slate-200 rounded-lg p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <h3 className="text-sm font-semibold text-slate-900">
                  {isSingleSite
                    ? `${singleSite?.name} · ${reportMeta.title}趋势（${activeGranularityLabel}）`
                    : `${scopeLabel} · 各电站${reportMeta.title}对比（${activeRangeLabel}）`}
                </h3>
                <span className="text-xs text-slate-500 font-num">
                  电量单位：{energyUnit}
                </span>
              </div>

              <InteractiveLegend
                items={isSingleSite ? singleChartLegendItems : multiChartLegendItems}
                hiddenKeys={
                  isSingleSite
                    ? singleChartLegend.hiddenKeys
                    : multiChartLegend.hiddenKeys
                }
                onToggle={
                  isSingleSite ? singleChartLegend.toggle : multiChartLegend.toggle
                }
                onReset={
                  isSingleSite ? singleChartLegend.reset : multiChartLegend.reset
                }
                showHint
                className="mb-3"
              />

              <div className="h-[270px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  {isSingleSite ? (
                    <ComposedChart
                      data={singleSiteSeries}
                      margin={{ top: 8, right: 12, left: -8, bottom: 0 }}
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
                        yAxisId="left"
                        tick={{ fontSize: 11, fill: '#64748b' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      {reportType !== 'consumption' && (
                        <YAxis
                          yAxisId="right"
                          orientation="right"
                          domain={[0, 100]}
                          tick={{ fontSize: 11, fill: '#d97706' }}
                          axisLine={false}
                          tickLine={false}
                          unit="%"
                        />
                      )}
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#ffffff',
                          borderColor: '#cbd5e1',
                          borderRadius: '6px',
                          fontSize: '12px',
                        }}
                      />
                      {reportType === 'consumption' && (
                        <>
                          <Bar
                            yAxisId="left"
                            dataKey="selfEnergy"
                            name={`自发自用 (${energyUnit})`}
                            stackId="gen"
                            fill="#0f766e"
                            maxBarSize={20}
                            hide={singleChartLegend.isHidden('selfEnergy')}
                          />
                          <Bar
                            yAxisId="left"
                            dataKey="feedInEnergy"
                            name={`余电上网 (${energyUnit})`}
                            stackId="gen"
                            fill="#94a3b8"
                            radius={[3, 3, 0, 0]}
                            maxBarSize={20}
                            hide={singleChartLegend.isHidden('feedInEnergy')}
                          />
                          <Line
                            yAxisId="left"
                            type="monotone"
                            dataKey="loadEnergy"
                            name={`园区用电 (${energyUnit})`}
                            stroke="#0284c7"
                            strokeWidth={2}
                            dot={false}
                            hide={singleChartLegend.isHidden('loadEnergy')}
                          />
                        </>
                      )}
                      {reportType === 'generation' && (
                        <>
                          <Bar
                            yAxisId="left"
                            dataKey="pvEnergy"
                            name={`光伏发电量 (${energyUnit})`}
                            fill="#0f766e"
                            radius={[3, 3, 0, 0]}
                            maxBarSize={22}
                            hide={singleChartLegend.isHidden('pvEnergy')}
                          />
                          <Line
                            yAxisId="right"
                            type="monotone"
                            dataKey="prPct"
                            name="综合效率 PR (%)"
                            stroke="#d97706"
                            strokeWidth={2}
                            dot={false}
                            hide={singleChartLegend.isHidden('prPct')}
                          />
                        </>
                      )}
                      {reportType === 'storage' && (
                        <>
                          <Bar
                            yAxisId="left"
                            dataKey="chargeEnergy"
                            name={`充电量 (${energyUnit})`}
                            fill="#0284c7"
                            radius={[3, 3, 0, 0]}
                            maxBarSize={18}
                            hide={singleChartLegend.isHidden('chargeEnergy')}
                          />
                          <Bar
                            yAxisId="left"
                            dataKey="dischargeEnergy"
                            name={`放电量 (${energyUnit})`}
                            fill="#0f766e"
                            radius={[3, 3, 0, 0]}
                            maxBarSize={18}
                            hide={singleChartLegend.isHidden('dischargeEnergy')}
                          />
                          <Line
                            yAxisId="right"
                            type="monotone"
                            dataKey="effPct"
                            name="转换效率 (%)"
                            stroke="#d97706"
                            strokeWidth={2}
                            dot={false}
                            hide={singleChartLegend.isHidden('effPct')}
                          />
                        </>
                      )}
                    </ComposedChart>
                  ) : reportType === 'storage' ? (
                    <BarChart
                      data={storageRows}
                      margin={{ top: 8, right: 12, left: -8, bottom: 0 }}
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
                        dataKey="chargeEnergy"
                        name={`充电量 (${energyUnit})`}
                        fill="#0284c7"
                        radius={[3, 3, 0, 0]}
                        barSize={32}
                        hide={multiChartLegend.isHidden('chargeEnergy')}
                      />
                      <Bar
                        dataKey="dischargeEnergy"
                        name={`放电量 (${energyUnit})`}
                        fill="#0f766e"
                        radius={[3, 3, 0, 0]}
                        barSize={32}
                        hide={multiChartLegend.isHidden('dischargeEnergy')}
                      />
                    </BarChart>
                  ) : (
                    <ComposedChart
                      data={siteRows}
                      margin={{ top: 8, right: 12, left: -8, bottom: 0 }}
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
                      />
                      <YAxis
                        yAxisId="left"
                        tick={{ fontSize: 11, fill: '#64748b' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        yAxisId="right"
                        orientation="right"
                        domain={[0, 100]}
                        tick={{ fontSize: 11, fill: '#d97706' }}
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
                      {reportType === 'consumption' ? (
                        <>
                          <Bar
                            yAxisId="left"
                            dataKey="selfEnergy"
                            name={`自发自用 (${energyUnit})`}
                            stackId="gen"
                            fill="#0f766e"
                            barSize={28}
                            hide={multiChartLegend.isHidden('selfEnergy')}
                          />
                          <Bar
                            yAxisId="left"
                            dataKey="feedInEnergy"
                            name={`余电上网 (${energyUnit})`}
                            stackId="gen"
                            fill="#94a3b8"
                            radius={[3, 3, 0, 0]}
                            barSize={28}
                            hide={multiChartLegend.isHidden('feedInEnergy')}
                          />
                          <Line
                            yAxisId="right"
                            type="monotone"
                            dataKey="selfRatioPct"
                            name="自消纳率 (%)"
                            stroke="#d97706"
                            strokeWidth={2}
                            dot={{ r: 3 }}
                            hide={multiChartLegend.isHidden('selfRatioPct')}
                          />
                        </>
                      ) : (
                        <>
                          <Bar
                            yAxisId="left"
                            dataKey="genEnergy"
                            name={`光伏发电量 (${energyUnit})`}
                            fill="#0f766e"
                            radius={[3, 3, 0, 0]}
                            barSize={28}
                            hide={multiChartLegend.isHidden('genEnergy')}
                          />
                          <Line
                            yAxisId="right"
                            type="monotone"
                            dataKey="prPct"
                            name="综合效率 PR (%)"
                            stroke="#d97706"
                            strokeWidth={2}
                            dot={{ r: 3 }}
                            hide={multiChartLegend.isHidden('prPct')}
                          />
                        </>
                      )}
                    </ComposedChart>
                  )}
                </ResponsiveContainer>
              </div>
            </div>

            {/* Data Table */}
            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900">
                  {isSingleSite
                    ? `${singleSite?.name} · 分时段数据明细（${activeRangeLabel}）`
                    : `各电站${reportMeta.title}明细（${activeRangeLabel}）`}
                </h3>
                <span className="text-xs text-slate-500 font-num">
                  共{' '}
                  {isSingleSite
                    ? singleSiteSeries.length
                    : reportType === 'storage'
                    ? storageRows.length
                    : siteRows.length}{' '}
                  条记录
                </span>
              </div>

              <div className="overflow-x-auto">
                {isSingleSite ? (
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500 font-medium">
                        <th className="py-2.5 px-4 whitespace-nowrap">统计时段</th>
                        {reportType === 'consumption' && (
                          <>
                            <th className="py-2.5 px-4 text-right whitespace-nowrap">
                              光伏发电 ({energyUnit})
                            </th>
                            <th className="py-2.5 px-4 text-right whitespace-nowrap">
                              自发自用 ({energyUnit})
                            </th>
                            <th className="py-2.5 px-4 text-right whitespace-nowrap">
                              余电上网 ({energyUnit})
                            </th>
                            <th className="py-2.5 px-4 text-right whitespace-nowrap">
                              园区用电 ({energyUnit})
                            </th>
                            <th className="py-2.5 px-4 text-right whitespace-nowrap">
                              市电下网 ({energyUnit})
                            </th>
                            <th className="py-2.5 px-4 text-right whitespace-nowrap">
                              自消纳率
                            </th>
                          </>
                        )}
                        {reportType === 'generation' && (
                          <>
                            <th className="py-2.5 px-4 text-right whitespace-nowrap">
                              光伏发电 ({energyUnit})
                            </th>
                            <th className="py-2.5 px-4 text-right whitespace-nowrap">
                              等效利用小时 (h)
                            </th>
                            <th className="py-2.5 px-4 text-right whitespace-nowrap">
                              综合效率 PR
                            </th>
                            <th className="py-2.5 px-4 text-right whitespace-nowrap">
                              光伏电费收益 (元)
                            </th>
                          </>
                        )}
                        {reportType === 'storage' && (
                          <>
                            <th className="py-2.5 px-4 text-right whitespace-nowrap">
                              充电量 ({energyUnit})
                            </th>
                            <th className="py-2.5 px-4 text-right whitespace-nowrap">
                              放电量 ({energyUnit})
                            </th>
                            <th className="py-2.5 px-4 text-right whitespace-nowrap">
                              转换效率
                            </th>
                            <th className="py-2.5 px-4 text-right whitespace-nowrap">
                              峰谷套利收益 (元)
                            </th>
                          </>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {singleSiteSeries.map((pt) => (
                        <tr key={pt.label} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-4 font-num font-medium text-slate-800 whitespace-nowrap">
                            {pt.rangeLabel}
                          </td>
                          {reportType === 'consumption' && (
                            <>
                              <td className="py-2.5 px-4 text-right font-num text-slate-800">
                                {pt.pvEnergy.toLocaleString()}
                              </td>
                              <td className="py-2.5 px-4 text-right font-num text-teal-700 font-medium">
                                {pt.selfEnergy.toLocaleString()}
                              </td>
                              <td className="py-2.5 px-4 text-right font-num text-slate-600">
                                {pt.feedInEnergy.toLocaleString()}
                              </td>
                              <td className="py-2.5 px-4 text-right font-num text-slate-800">
                                {pt.loadEnergy.toLocaleString()}
                              </td>
                              <td className="py-2.5 px-4 text-right font-num text-slate-600">
                                {pt.gridImportEnergy.toLocaleString()}
                              </td>
                              <td className="py-2.5 px-4 text-right font-num text-emerald-700 font-medium">
                                {pt.pvEnergy > 0 ? `${pt.selfRatioPct.toFixed(1)}%` : '-'}
                              </td>
                            </>
                          )}
                          {reportType === 'generation' && (
                            <>
                              <td className="py-2.5 px-4 text-right font-num font-medium text-teal-700">
                                {pt.pvEnergy.toLocaleString()}
                              </td>
                              <td className="py-2.5 px-4 text-right font-num text-slate-700">
                                {pt.eqHours.toFixed(2)}
                              </td>
                              <td className="py-2.5 px-4 text-right font-num text-slate-700">
                                {pt.prPct > 0 ? `${pt.prPct.toFixed(1)}%` : '-'}
                              </td>
                              <td className="py-2.5 px-4 text-right font-num font-medium text-slate-900">
                                {Math.round(pt.pvGrossRevYuan).toLocaleString()}
                              </td>
                            </>
                          )}
                          {reportType === 'storage' && (
                            <>
                              <td className="py-2.5 px-4 text-right font-num text-sky-700">
                                {pt.chargeEnergy.toLocaleString()}
                              </td>
                              <td className="py-2.5 px-4 text-right font-num text-teal-700 font-medium">
                                {pt.dischargeEnergy.toLocaleString()}
                              </td>
                              <td className="py-2.5 px-4 text-right font-num text-slate-700">
                                {pt.effPct > 0 ? `${pt.effPct.toFixed(1)}%` : '-'}
                              </td>
                              <td className="py-2.5 px-4 text-right font-num font-medium text-amber-700">
                                {Math.round(pt.storageRevYuan).toLocaleString()}
                              </td>
                            </>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500 font-medium">
                        <th className="py-2.5 px-4 whitespace-nowrap">电站名称 / 所属企业</th>
                        {reportType === 'consumption' && (
                          <>
                            <th className="py-2.5 px-4 text-right whitespace-nowrap">
                              光伏发电 ({energyUnit})
                            </th>
                            <th className="py-2.5 px-4 text-right whitespace-nowrap">
                              自发自用 ({energyUnit})
                            </th>
                            <th className="py-2.5 px-4 text-right whitespace-nowrap">
                              余电上网 ({energyUnit})
                            </th>
                            <th className="py-2.5 px-4 text-right whitespace-nowrap">
                              园区用电 ({energyUnit})
                            </th>
                            <th className="py-2.5 px-4 text-right whitespace-nowrap">
                              自消纳率
                            </th>
                            <th className="py-2.5 px-4 text-right whitespace-nowrap">
                              绿电占比
                            </th>
                          </>
                        )}
                        {reportType === 'generation' && (
                          <>
                            <th className="py-2.5 px-4 text-right whitespace-nowrap">
                              装机容量 (kW)
                            </th>
                            <th className="py-2.5 px-4 text-right whitespace-nowrap">
                              光伏发电 ({energyUnit})
                            </th>
                            <th className="py-2.5 px-4 text-right whitespace-nowrap">
                              等效小时 (h)
                            </th>
                            <th className="py-2.5 px-4 text-right whitespace-nowrap">
                              综合效率 PR
                            </th>
                            <th className="py-2.5 px-4 text-right whitespace-nowrap">
                              光伏电费收益 (元)
                            </th>
                          </>
                        )}
                        {reportType === 'storage' && (
                          <>
                            <th className="py-2.5 px-4 text-right whitespace-nowrap">
                              储能配置
                            </th>
                            <th className="py-2.5 px-4 text-right whitespace-nowrap">
                              充电量 ({energyUnit})
                            </th>
                            <th className="py-2.5 px-4 text-right whitespace-nowrap">
                              放电量 ({energyUnit})
                            </th>
                            <th className="py-2.5 px-4 text-right whitespace-nowrap">
                              转换效率
                            </th>
                            <th className="py-2.5 px-4 text-right whitespace-nowrap">
                              峰谷套利收益 (元)
                            </th>
                          </>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(reportType === 'storage' ? storageRows : siteRows).map((row) => (
                        <tr key={row.site.id} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4">
                            <div className="font-medium text-slate-900">{row.site.name}</div>
                            <div className="text-[11px] text-slate-400">
                              {row.tenantName} · {row.site.region}
                            </div>
                          </td>
                          {reportType === 'consumption' && (
                            <>
                              <td className="py-3 px-4 text-right font-num text-slate-800">
                                {fmtEnergy(row.genEnergy)}
                              </td>
                              <td className="py-3 px-4 text-right font-num text-teal-700 font-medium">
                                {fmtEnergy(row.selfEnergy)}
                              </td>
                              <td className="py-3 px-4 text-right font-num text-slate-600">
                                {fmtEnergy(row.feedInEnergy)}
                              </td>
                              <td className="py-3 px-4 text-right font-num text-slate-800">
                                {fmtEnergy(row.parkLoadEnergy)}
                              </td>
                              <td className="py-3 px-4 text-right font-num text-teal-700 font-semibold">
                                {row.selfRatioPct.toFixed(1)}%
                              </td>
                              <td className="py-3 px-4 text-right font-num text-emerald-700">
                                {row.greenSharePct.toFixed(1)}%
                              </td>
                            </>
                          )}
                          {reportType === 'generation' && (
                            <>
                              <td className="py-3 px-4 text-right font-num text-slate-700">
                                {row.site.capacityKw.toLocaleString()}
                              </td>
                              <td className="py-3 px-4 text-right font-num font-semibold text-teal-700">
                                {fmtEnergy(row.genEnergy)}
                              </td>
                              <td className="py-3 px-4 text-right font-num text-slate-700">
                                {row.eqHours.toFixed(1)}
                              </td>
                              <td className="py-3 px-4 text-right font-num text-emerald-700 font-medium">
                                {row.prPct.toFixed(1)}%
                              </td>
                              <td className="py-3 px-4 text-right font-num font-medium text-slate-900">
                                {Math.round(row.pvGrossRev).toLocaleString()}
                              </td>
                            </>
                          )}
                          {reportType === 'storage' && (
                            <>
                              <td className="py-3 px-4 text-right font-num text-slate-600 whitespace-nowrap">
                                {row.site.storage
                                  ? `${row.site.storage.powerKw} kW / ${row.site.storage.capacityKwh} kWh`
                                  : '-'}
                              </td>
                              <td className="py-3 px-4 text-right font-num text-sky-700">
                                {fmtEnergy(row.chargeEnergy)}
                              </td>
                              <td className="py-3 px-4 text-right font-num font-semibold text-teal-700">
                                {fmtEnergy(row.dischargeEnergy)}
                              </td>
                              <td className="py-3 px-4 text-right font-num text-emerald-700 font-medium">
                                {row.effPct.toFixed(1)}%
                              </td>
                              <td className="py-3 px-4 text-right font-num font-semibold text-amber-700">
                                {Math.round(row.storageRev).toLocaleString()}
                              </td>
                            </>
                          )}
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="border-t border-slate-200 bg-slate-50/80 font-semibold text-slate-900">
                        <td className="py-3 px-4">合计 / 平均</td>
                        {reportType === 'consumption' && (
                          <>
                            <td className="py-3 px-4 text-right font-num">
                              {fmtEnergy(summary.totalGen)}
                            </td>
                            <td className="py-3 px-4 text-right font-num text-teal-700">
                              {fmtEnergy(summary.totalSelf)}
                            </td>
                            <td className="py-3 px-4 text-right font-num">
                              {fmtEnergy(summary.totalFeedIn)}
                            </td>
                            <td className="py-3 px-4 text-right font-num">
                              {fmtEnergy(summary.totalLoad)}
                            </td>
                            <td className="py-3 px-4 text-right font-num text-teal-700">
                              {summary.avgSelfRatioPct.toFixed(1)}%
                            </td>
                            <td className="py-3 px-4 text-right font-num text-emerald-700">
                              {summary.greenSharePct.toFixed(1)}%
                            </td>
                          </>
                        )}
                        {reportType === 'generation' && (
                          <>
                            <td className="py-3 px-4 text-right font-num">
                              {summary.totalCapKw.toLocaleString()}
                            </td>
                            <td className="py-3 px-4 text-right font-num text-teal-700">
                              {fmtEnergy(summary.totalGen)}
                            </td>
                            <td className="py-3 px-4 text-right font-num">
                              {summary.avgEqHours.toFixed(1)}
                            </td>
                            <td className="py-3 px-4 text-right font-num text-emerald-700">
                              {summary.avgPr.toFixed(1)}%
                            </td>
                            <td className="py-3 px-4 text-right font-num">
                              {Math.round(summary.totalPvGrossRev).toLocaleString()}
                            </td>
                          </>
                        )}
                        {reportType === 'storage' && (
                          <>
                            <td className="py-3 px-4 text-right font-num text-slate-500 font-normal">
                              {storageRows.length} 座光储站
                            </td>
                            <td className="py-3 px-4 text-right font-num text-sky-700">
                              {fmtEnergy(summary.totalCharge)}
                            </td>
                            <td className="py-3 px-4 text-right font-num text-teal-700">
                              {fmtEnergy(summary.totalDischarge)}
                            </td>
                            <td className="py-3 px-4 text-right font-num text-emerald-700">
                              {summary.avgEffPct.toFixed(1)}%
                            </td>
                            <td className="py-3 px-4 text-right font-num text-amber-700">
                              {Math.round(summary.totalStorageRev).toLocaleString()}
                            </td>
                          </>
                        )}
                      </tr>
                    </tfoot>
                  </table>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
