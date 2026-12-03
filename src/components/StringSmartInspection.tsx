import React, { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  CheckCircle2,
  Search,
  Wrench,
} from 'lucide-react';
import { TENANTS, getStringBranchesForInverter } from '../data/demoData';
import { InverterUnit, PVStation, StringBranch } from '../types';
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

interface StringSmartInspectionProps {
  stations: PVStation[];
  initialSiteId?: string | null;
  onInspectDevice: (siteId: string, deviceKey: string) => void;
  onQuickDispatch: (siteId: string, title: string) => void;
}

type LossLevel = 'high' | 'medium' | 'low' | 'normal';

interface InspectedStringRecord extends StringBranch {
  uid: string;
  siteId: string;
  tenantId: string;
  siteName: string;
  tenantName: string;
  inverterId: string;
  inverterCode: string;
  inverterModel: string;
  inverterMeanCurrentA: number;
  lossLevel: LossLevel;
  dailyLossKwh: number;
  dailyLossYuan: number;
}

interface InverterInspectionGroup {
  siteId: string;
  tenantId: string;
  siteName: string;
  inverter: InverterUnit;
  strings: InspectedStringRecord[];
  meanCurrentA: number;
  highCount: number;
  mediumCount: number;
  lowCount: number;
  abnormalCount: number;
  normalCount: number;
  healthRatePct: number;
  totalDailyLossKwh: number;
  totalDailyLossYuan: number;
}

interface SiteInspectionSummary {
  siteId: string;
  tenantId: string;
  siteName: string;
  shortName: string;
  tenantName: string;
  inverterCount: number;
  totalStrings: number;
  normalCount: number;
  highCount: number;
  mediumCount: number;
  lowCount: number;
  abnormalCount: number;
  healthRatePct: number;
  totalDailyLossKwh: number;
  totalDailyLossYuan: number;
}

const LOSS_LEVEL_META: Record<
  LossLevel,
  {
    label: string;
    fullLabel: string;
    rangeHint: string;
    color: string;
    textClass: string;
    barColor: string;
  }
> = {
  high: {
    label: '重度损失',
    fullLabel: '发现异常 · 重度损失',
    rangeHint: '偏差 ≤ -50%',
    color: '#DC2626',
    textClass: 'text-red-700',
    barColor: 'bg-red-600',
  },
  medium: {
    label: '中度损失',
    fullLabel: '发现异常 · 中度损失',
    rangeHint: '偏差 -50% ~ -20%',
    color: '#EA580C',
    textClass: 'text-orange-700',
    barColor: 'bg-orange-500',
  },
  low: {
    label: '轻度损失',
    fullLabel: '发现异常 · 轻度损失',
    rangeHint: '偏差 -20% ~ 0%',
    color: '#D97706',
    textClass: 'text-amber-700',
    barColor: 'bg-amber-500',
  },
  normal: {
    label: '运行正常',
    fullLabel: '运行正常',
    rangeHint: '出力正常',
    color: '#0F766E',
    textClass: 'text-emerald-700',
    barColor: 'bg-teal-600',
  },
};

const ABNORMAL_LEVEL_ORDER: LossLevel[] = ['high', 'medium', 'low'];

function classifyLossLevel(branch: StringBranch): LossLevel {
  if (branch.diagnosis === '正常') {
    return 'normal';
  }
  if (branch.deviationPct <= -50) {
    return 'high';
  }
  if (branch.deviationPct <= -20) {
    return 'medium';
  }
  return 'low';
}

interface FiveMinTrendPoint {
  time: string;
  meanCurrentA: number;
  actualCurrentA: number;
  actualVoltageV: number;
  meanPowerKw: number;
  actualPowerKw: number;
}

interface FiveMinTrendResult {
  points: FiveMinTrendPoint[];
  peakCurrentA: number;
  voltageMinV: number;
  voltageMaxV: number;
  dailyGenKwh: number;
  integralLossKwh: number;
}

function buildFiveMinTrend(record: InspectedStringRecord | null): FiveMinTrendResult {
  // 06:00 to 18:30 at 5-minute intervals (151 points)
  const startMin = 6 * 60;
  const endMin = 18 * 60 + 30;
  const stepMin = 5;
  const totalSpan = endMin - startMin;

  const baseMeanPeakA = record?.inverterMeanCurrentA ?? 11.2;
  const baseActualPeakA = record?.currentA ?? baseMeanPeakA;
  const baseRatio = baseMeanPeakA > 0 ? baseActualPeakA / baseMeanPeakA : 1;
  const baseVoltageV = record?.voltageV ?? 740;
  const isZeroOffline = baseActualPeakA <= 0.05 && baseVoltageV <= 5;
  const seed = record
    ? record.branchId.charCodeAt(record.branchId.length - 1) +
      record.inverterCode.charCodeAt(record.inverterCode.length - 1)
    : 7;

  const points: FiveMinTrendPoint[] = [];
  let peakCurrentA = 0;
  let voltageMinV = Infinity;
  let voltageMaxV = 0;
  let dailyGenKwh = 0;
  let integralLossKwh = 0;

  for (let m = startMin; m <= endMin; m += stepMin) {
    const h = Math.floor(m / 60);
    const min = m % 60;
    const time = `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
    const progress = (m - startMin) / totalSpan; // 0..1

    // Bell-shaped daylight irradiance envelope peaking around 12:15
    const solar = Math.pow(Math.max(0, Math.sin(progress * Math.PI)), 1.35);
    const cloudRipple =
      1 +
      Math.sin(progress * 19 + seed * 0.4) * 0.035 +
      Math.cos(progress * 31 + seed * 0.7) * 0.02;
    const irradiance = Math.max(0, Math.min(1.04, solar * cloudRipple));

    const meanCurrentA = Number((baseMeanPeakA * irradiance).toFixed(2));
    const meanVoltageV =
      irradiance > 0.03
        ? Number((708 + 44 * Math.pow(irradiance, 0.35) - 18 * irradiance * irradiance).toFixed(1))
        : 0;

    let actualCurrentA = meanCurrentA;
    let actualVoltageV = meanVoltageV;

    if (record) {
      if (isZeroOffline) {
        actualCurrentA = 0;
        actualVoltageV = 0;
      } else if (record.lossLevel === 'high') {
        actualCurrentA = Number((meanCurrentA * Math.min(0.18, baseRatio)).toFixed(2));
        actualVoltageV =
          meanVoltageV > 0 ? Number((meanVoltageV * 0.94).toFixed(1)) : 0;
      } else if (record.lossLevel === 'medium' || record.lossLevel === 'low') {
        // Slight time-of-day variation around the measured branch ratio
        const windowDip =
          progress > 0.35 && progress < 0.78
            ? 0.94 - Math.sin(((progress - 0.35) / 0.43) * Math.PI) * 0.08
            : 1.03;
        const effectiveRatio = Math.max(0.15, Math.min(0.99, baseRatio * windowDip));
        actualCurrentA = Number((meanCurrentA * effectiveRatio).toFixed(2));
        actualVoltageV =
          meanVoltageV > 0
            ? Number((meanVoltageV - (1 - effectiveRatio) * 32).toFixed(1))
            : 0;
      } else {
        const jitter = 1 + Math.sin(progress * 23 + seed) * 0.008;
        actualCurrentA = Number((meanCurrentA * baseRatio * jitter).toFixed(2));
        actualVoltageV = meanVoltageV;
      }
    }

    const meanPowerKw = Number(((meanCurrentA * meanVoltageV) / 1000).toFixed(2));
    const actualPowerKw = Number(((actualCurrentA * actualVoltageV) / 1000).toFixed(2));

    if (actualCurrentA > peakCurrentA) peakCurrentA = actualCurrentA;
    if (actualVoltageV > 50) {
      if (actualVoltageV < voltageMinV) voltageMinV = actualVoltageV;
      if (actualVoltageV > voltageMaxV) voltageMaxV = actualVoltageV;
    }

    // 5-minute energy integration (kWh = kW * 5 / 60)
    dailyGenKwh += (actualPowerKw * stepMin) / 60;
    if (record && record.lossLevel !== 'normal') {
      integralLossKwh += (Math.max(0, meanPowerKw - actualPowerKw) * stepMin) / 60;
    }

    points.push({
      time,
      meanCurrentA,
      actualCurrentA,
      actualVoltageV,
      meanPowerKw,
      actualPowerKw,
    });
  }

  return {
    points,
    peakCurrentA: Number(peakCurrentA.toFixed(2)),
    voltageMinV: voltageMinV === Infinity ? 0 : Math.round(voltageMinV),
    voltageMaxV: Math.round(voltageMaxV),
    dailyGenKwh: Number(dailyGenKwh.toFixed(1)),
    integralLossKwh: Number(integralLossKwh.toFixed(1)),
  };
}

function getDefaultSelection(
  stations: PVStation[],
  initialSiteId?: string | null
): AssetTreeSelection {
  if (initialSiteId) {
    const match = stations.find((s) => s.id === initialSiteId);
    if (match) {
      return { type: 'site', siteId: match.id, tenantId: match.tenantId };
    }
  }
  return { type: 'all' };
}

export const StringSmartInspection: React.FC<StringSmartInspectionProps> = ({
  stations,
  initialSiteId,
  onInspectDevice,
  onQuickDispatch,
}) => {
  const [treeSelection, setTreeSelection] = useState<AssetTreeSelection>(() =>
    getDefaultSelection(stations, initialSiteId)
  );
  const [statusFilter, setStatusFilter] = useState<'all' | LossLevel>('all');
  const [inverterTableTab, setInverterTableTab] = useState<'abnormal' | 'all'>('all');
  const [overviewTab, setOverviewTab] = useState<'sites' | 'inverters' | 'abnormal'>('sites');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedStringUid, setSelectedStringUid] = useState<string>('');
  const [dispatchedUids, setDispatchedUids] = useState<Record<string, boolean>>({});

  const [trendMetric, setTrendMetric] = useState<'iv' | 'power'>('iv');

  const overviewLegend = useHiddenSeries();
  const branchLegend = useHiddenSeries();
  const trendLegend = useHiddenSeries();

  useEffect(() => {
    if (initialSiteId) {
      const match = stations.find((s) => s.id === initialSiteId);
      if (match) {
        setTreeSelection({
          type: 'site',
          siteId: match.id,
          tenantId: match.tenantId,
        });
        setOverviewTab('inverters');
      }
    }
  }, [initialSiteId, stations]);

  const tenantMap = useMemo(
    () => Object.fromEntries(TENANTS.map((t) => [t.id, t])),
    []
  );

  const scopedStations = useMemo(() => {
    if (treeSelection.type === 'all') return stations;
    if (treeSelection.type === 'tenant') {
      return stations.filter((s) => s.tenantId === treeSelection.tenantId);
    }
    return stations.filter((s) => s.id === treeSelection.siteId);
  }, [stations, treeSelection]);

  const inspectionData = useMemo(() => {
    const groups: InverterInspectionGroup[] = [];
    const siteSummaries: SiteInspectionSummary[] = [];
    const allStrings: InspectedStringRecord[] = [];

    scopedStations.forEach((site) => {
      const tenantName = tenantMap[site.tenantId]?.name ?? '-';
      const targetInverters =
        treeSelection.type === 'inverter'
          ? site.inverters.filter((inv) => inv.id === treeSelection.inverterId)
          : site.inverters;

      let siteTotalStrings = 0;
      let siteNormal = 0;
      let siteHigh = 0;
      let siteMedium = 0;
      let siteLow = 0;
      let siteLossKwh = 0;
      let siteLossYuan = 0;

      targetInverters.forEach((inv) => {
        const rawBranches = getStringBranchesForInverter(inv.code).slice(
          0,
          inv.stringCount
        );

        const normalizedBranches: StringBranch[] = rawBranches.map((b, idx) => {
          if (inv.status === 'offline') {
            return {
              ...b,
              currentA: 0,
              voltageV: 0,
              powerKw: 0,
              deviationPct: -100,
              diagnosis: '支路熔丝异常',
            };
          }
          if (inv.code === 'INV-H01' && idx === 8) {
            return {
              ...b,
              currentA: 8.65,
              voltageV: 731.4,
              powerKw: 6.33,
              deviationPct: -22.8,
              diagnosis: '积灰偏低',
            };
          }
          return b;
        });

        const normalCurrList = normalizedBranches
          .filter((b) => b.diagnosis === '正常' && b.currentA > 0)
          .map((b) => b.currentA);
        const meanCurrentA =
          normalCurrList.length > 0
            ? Number(
                (
                  normalCurrList.reduce((a, b) => a + b, 0) / normalCurrList.length
                ).toFixed(2)
              )
            : 11.2;

        const records: InspectedStringRecord[] = normalizedBranches.map((b) => {
          const lossLevel = classifyLossLevel(b);
          const deficitKw =
            lossLevel === 'normal'
              ? 0
              : Math.max(0, ((meanCurrentA - b.currentA) * 740) / 1000);
          const dailyLossKwh = Number((deficitKw * 4.4).toFixed(1));
          const dailyLossYuan = Number((dailyLossKwh * 0.72).toFixed(1));
          return {
            ...b,
            uid: `${site.id}:${inv.id}:${b.branchId}`,
            siteId: site.id,
            tenantId: site.tenantId,
            siteName: site.name,
            tenantName,
            inverterId: inv.id,
            inverterCode: inv.code,
            inverterModel: inv.model,
            inverterMeanCurrentA: meanCurrentA,
            lossLevel,
            dailyLossKwh,
            dailyLossYuan,
          };
        });

        const highCount = records.filter((r) => r.lossLevel === 'high').length;
        const mediumCount = records.filter((r) => r.lossLevel === 'medium').length;
        const lowCount = records.filter((r) => r.lossLevel === 'low').length;
        const abnormalCount = highCount + mediumCount + lowCount;
        const normalCount = records.filter((r) => r.lossLevel === 'normal').length;
        const totalDailyLossKwh = Number(
          records.reduce((a, r) => a + r.dailyLossKwh, 0).toFixed(1)
        );
        const totalDailyLossYuan = Number(
          records.reduce((a, r) => a + r.dailyLossYuan, 0).toFixed(1)
        );

        siteTotalStrings += records.length;
        siteNormal += normalCount;
        siteHigh += highCount;
        siteMedium += mediumCount;
        siteLow += lowCount;
        siteLossKwh += totalDailyLossKwh;
        siteLossYuan += totalDailyLossYuan;

        groups.push({
          siteId: site.id,
          tenantId: site.tenantId,
          siteName: site.name,
          inverter: inv,
          strings: records,
          meanCurrentA,
          highCount,
          mediumCount,
          lowCount,
          abnormalCount,
          normalCount,
          healthRatePct:
            records.length > 0 ? (normalCount / records.length) * 100 : 100,
          totalDailyLossKwh,
          totalDailyLossYuan,
        });
        allStrings.push(...records);
      });

      siteSummaries.push({
        siteId: site.id,
        tenantId: site.tenantId,
        siteName: site.name,
        shortName: site.name.length > 6 ? `${site.name.slice(0, 6)}…` : site.name,
        tenantName,
        inverterCount: targetInverters.length,
        totalStrings: siteTotalStrings,
        normalCount: siteNormal,
        highCount: siteHigh,
        mediumCount: siteMedium,
        lowCount: siteLow,
        abnormalCount: siteHigh + siteMedium + siteLow,
        healthRatePct:
          siteTotalStrings > 0 ? (siteNormal / siteTotalStrings) * 100 : 100,
        totalDailyLossKwh: Number(siteLossKwh.toFixed(1)),
        totalDailyLossYuan: Number(siteLossYuan.toFixed(1)),
      });
    });

    groups.sort((a, b) => {
      const scoreA = a.highCount * 100 + a.mediumCount * 10 + a.lowCount;
      const scoreB = b.highCount * 100 + b.mediumCount * 10 + b.lowCount;
      return scoreB - scoreA || b.totalDailyLossKwh - a.totalDailyLossKwh;
    });

    siteSummaries.sort((a, b) => {
      const scoreA = a.highCount * 100 + a.mediumCount * 10 + a.lowCount;
      const scoreB = b.highCount * 100 + b.mediumCount * 10 + b.lowCount;
      return scoreB - scoreA || b.totalDailyLossKwh - a.totalDailyLossKwh;
    });

    const totalStrings = allStrings.length;
    const highStrings = allStrings.filter((s) => s.lossLevel === 'high');
    const mediumStrings = allStrings.filter((s) => s.lossLevel === 'medium');
    const lowStrings = allStrings.filter((s) => s.lossLevel === 'low');
    const normalStrings = allStrings.filter((s) => s.lossLevel === 'normal');
    const abnormalStrings = [...highStrings, ...mediumStrings, ...lowStrings];
    const healthRatePct =
      totalStrings > 0 ? (normalStrings.length / totalStrings) * 100 : 100;
    const totalDailyLossKwh = allStrings.reduce((a, s) => a + s.dailyLossKwh, 0);
    const totalDailyLossYuan = allStrings.reduce((a, s) => a + s.dailyLossYuan, 0);

    const lossLevelBreakdown = ABNORMAL_LEVEL_ORDER.map((level) => {
      const meta = LOSS_LEVEL_META[level];
      const matched = abnormalStrings.filter((s) => s.lossLevel === level);
      const lossKwh = matched.reduce((acc, s) => acc + s.dailyLossKwh, 0);
      return {
        level,
        label: meta.label,
        rangeHint: meta.rangeHint,
        textClass: meta.textClass,
        barColor: meta.barColor,
        count: matched.length,
        sharePct:
          abnormalStrings.length > 0
            ? (matched.length / abnormalStrings.length) * 100
            : 0,
        lossKwh: Number(lossKwh.toFixed(1)),
      };
    });

    return {
      groups,
      siteSummaries,
      allStrings,
      highStrings,
      mediumStrings,
      lowStrings,
      normalStrings,
      abnormalStrings,
      totalStrings,
      healthRatePct,
      totalDailyLossKwh,
      totalDailyLossYuan,
      lossLevelBreakdown,
    };
  }, [scopedStations, tenantMap, treeSelection]);

  const isInverterView = treeSelection.type === 'inverter';
  const isSiteView = treeSelection.type === 'site';

  const handleSelectTree = (next: AssetTreeSelection) => {
    setTreeSelection(next);
    setSelectedStringUid('');
    setSearchQuery('');
    setStatusFilter('all');
    overviewLegend.reset();
    branchLegend.reset();
    trendLegend.reset();
    if (next.type === 'site') {
      setOverviewTab('inverters');
    } else if (next.type === 'all' || next.type === 'tenant') {
      setOverviewTab('sites');
    } else if (next.type === 'inverter') {
      setInverterTableTab('all');
    }
  };

  const drillToInverter = (
    siteId: string,
    tenantId: string,
    inverterId: string,
    inverterCode: string,
    branchUid?: string
  ) => {
    setTreeSelection({
      type: 'inverter',
      siteId,
      tenantId,
      inverterId,
      inverterCode,
    });
    setSelectedStringUid(branchUid ?? '');
    setInverterTableTab('all');
    setSearchQuery('');
    setStatusFilter('all');
  };

  // Single-inverter active group & active branch
  const activeGroup = useMemo(() => {
    if (!isInverterView) return null;
    return inspectionData.groups[0] ?? null;
  }, [isInverterView, inspectionData.groups]);

  const activeString = useMemo(() => {
    if (!activeGroup) return null;
    const exact = activeGroup.strings.find((s) => s.uid === selectedStringUid);
    if (exact) return exact;
    return (
      activeGroup.strings.find((s) => s.lossLevel !== 'normal') ??
      activeGroup.strings[0] ??
      null
    );
  }, [activeGroup, selectedStringUid]);

  const fiveMinTrend = useMemo(
    () => buildFiveMinTrend(activeString),
    [activeString]
  );

  const filteredInverterStrings = useMemo(() => {
    if (!activeGroup) return [];
    const base =
      inverterTableTab === 'abnormal'
        ? activeGroup.strings.filter((s) => s.lossLevel !== 'normal')
        : activeGroup.strings;
    return base.filter((row) => {
      if (statusFilter !== 'all' && row.lossLevel !== statusFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        return (
          row.branchId.toLowerCase().includes(q) ||
          LOSS_LEVEL_META[row.lossLevel].fullLabel.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [activeGroup, inverterTableTab, statusFilter, searchQuery]);

  const filteredOverviewAbnormal = useMemo(() => {
    return inspectionData.abnormalStrings.filter((row) => {
      if (statusFilter !== 'all' && row.lossLevel !== statusFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        return (
          row.siteName.toLowerCase().includes(q) ||
          row.inverterCode.toLowerCase().includes(q) ||
          row.branchId.toLowerCase().includes(q) ||
          LOSS_LEVEL_META[row.lossLevel].fullLabel.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [inspectionData.abnormalStrings, statusFilter, searchQuery]);

  const scopeLabel = getSelectionLabel(treeSelection, stations);

  // Overview chart data (station-level for all/tenant, inverter-level for site)
  const overviewChartData = useMemo(() => {
    if (isSiteView) {
      return inspectionData.groups.map((g) => ({
        key: g.inverter.id,
        label: g.inverter.code,
        fullName: `${g.siteName} / ${g.inverter.code}`,
        siteId: g.siteId,
        tenantId: g.tenantId,
        inverterId: g.inverter.id,
        inverterCode: g.inverter.code,
        highCount: g.highCount,
        mediumCount: g.mediumCount,
        lowCount: g.lowCount,
        dailyLossKwh: g.totalDailyLossKwh,
      }));
    }
    return inspectionData.siteSummaries.map((s) => ({
      key: s.siteId,
      label: s.shortName,
      fullName: s.siteName,
      siteId: s.siteId,
      tenantId: s.tenantId,
      inverterId: '',
      inverterCode: '',
      highCount: s.highCount,
      mediumCount: s.mediumCount,
      lowCount: s.lowCount,
      dailyLossKwh: s.totalDailyLossKwh,
    }));
  }, [isSiteView, inspectionData.groups, inspectionData.siteSummaries]);

  const overviewLegendItems: LegendItemConfig[] = [
    { key: 'highCount', label: '重度损失 (路)', color: LOSS_LEVEL_META.high.color, marker: 'bar' },
    { key: 'mediumCount', label: '中度损失 (路)', color: LOSS_LEVEL_META.medium.color, marker: 'bar' },
    { key: 'lowCount', label: '轻度损失 (路)', color: LOSS_LEVEL_META.low.color, marker: 'bar' },
    { key: 'dailyLossKwh', label: '估算日损失 (kWh)', color: '#0F766E', marker: 'line' },
  ];

  const visibleBranchBars = useMemo(() => {
    if (!activeGroup) return [];
    return activeGroup.strings.filter(
      (s) => !branchLegend.isHidden(`lvl:${s.lossLevel}`)
    );
  }, [activeGroup, branchLegend]);

  const branchLegendItems: LegendItemConfig[] = [
    { key: 'lvl:normal', label: '运行正常', color: LOSS_LEVEL_META.normal.color, marker: 'bar' },
    { key: 'lvl:low', label: '轻度损失', color: LOSS_LEVEL_META.low.color, marker: 'bar' },
    { key: 'lvl:medium', label: '中度损失', color: LOSS_LEVEL_META.medium.color, marker: 'bar' },
    { key: 'lvl:high', label: '重度损失', color: LOSS_LEVEL_META.high.color, marker: 'bar' },
    {
      key: 'meanLine',
      label: `同机正常均值 (${activeGroup?.meanCurrentA.toFixed(2) ?? '-'} A)`,
      color: '#475569',
      marker: 'dashed',
    },
  ];

  const trendLegendItems: LegendItemConfig[] =
    trendMetric === 'iv'
      ? [
          { key: 'meanCurrentA', label: '同机正常均值 (A)', color: '#94A3B8', marker: 'dashed' },
          {
            key: 'actualCurrentA',
            label: '本支路电流 (A)',
            color: activeString ? LOSS_LEVEL_META[activeString.lossLevel].color : '#0F766E',
            marker: 'line',
          },
          { key: 'actualVoltageV', label: '直流电压 (V)', color: '#0284C7', marker: 'line' },
        ]
      : [
          { key: 'meanPowerKw', label: '同机均值功率 (kW)', color: '#94A3B8', marker: 'dashed' },
          {
            key: 'actualPowerKw',
            label: '本支路功率 (kW)',
            color: activeString ? LOSS_LEVEL_META[activeString.lossLevel].color : '#0F766E',
            marker: 'line',
          },
        ];

  return (
    <div className="flex flex-col lg:flex-row gap-5 items-start">
      <AssetTreePanel
        stations={stations}
        selection={treeSelection}
        onSelect={handleSelectTree}
        showInverters
      />

      <div className="flex-1 min-w-0 w-full space-y-5">
        {/* Static Scope Header Bar */}
        <div className="bg-white border border-slate-200 rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-sm font-semibold text-slate-900">
              组串检测 · {scopeLabel}
            </span>
            <span className="text-slate-300" aria-hidden="true">·</span>
            {isInverterView && activeGroup ? (
              <span className="text-slate-500 font-num">
                {activeGroup.inverter.model} · 组串 {inspectionData.totalStrings} 路 · 离散率{' '}
                {activeGroup.inverter.dispersionRate.toFixed(1)}%
              </span>
            ) : (
              <span className="text-slate-500 font-num">
                {isSiteView ? '单站组串概览' : `覆盖 ${scopedStations.length} 座电站`} · 逆变器{' '}
                {inspectionData.groups.length} 台 / 组串 {inspectionData.totalStrings} 路
              </span>
            )}
          </div>

          {isInverterView && activeGroup && (
            <button
              type="button"
              onClick={() =>
                onInspectDevice(activeGroup.siteId, activeGroup.inverter.id)
              }
              className="text-xs text-teal-700 hover:underline font-medium whitespace-nowrap cursor-pointer"
            >
              查看 {activeGroup.inverter.code} 测点 →
            </button>
          )}
        </div>

        {/* 4 Summary KPI Cards */}
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <div className="text-xs text-slate-500">纳入检测组串总数</div>
            <div className="font-num text-2xl font-semibold text-slate-900 mt-1.5">
              {inspectionData.totalStrings}
              <span className="text-xs font-normal text-slate-500 ml-1">路</span>
            </div>
            <div className="text-xs text-slate-500 mt-1.5">
              {isInverterView && activeGroup
                ? `${activeGroup.siteName} · ${activeGroup.inverter.code}`
                : `覆盖 ${scopedStations.length} 座电站 · ${inspectionData.groups.length} 台逆变器`}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <div className="text-xs text-slate-500">组串健康率</div>
            <div className="font-num text-2xl font-semibold text-emerald-700 mt-1.5">
              {inspectionData.healthRatePct.toFixed(1)}
              <span className="text-xs font-normal text-slate-500 ml-1">%</span>
            </div>
            <div className="text-xs text-slate-500 mt-1.5">
              正常 <span className="font-num text-emerald-700 font-medium">{inspectionData.normalStrings.length}</span> 路 · 异常{' '}
              <span className="font-num text-red-700 font-medium">{inspectionData.abnormalStrings.length}</span> 路
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <div className="text-xs text-slate-500">检出异常支路</div>
            <div className="font-num text-2xl font-semibold text-red-700 mt-1.5">
              {inspectionData.abnormalStrings.length}
              <span className="text-xs font-normal text-slate-500 ml-1">路</span>
            </div>
            <div className="text-xs text-slate-500 mt-1.5">
              重度 <span className="font-num text-red-700 font-semibold">{inspectionData.highStrings.length}</span> · 中度{' '}
              <span className="font-num text-orange-700 font-semibold">{inspectionData.mediumStrings.length}</span> · 轻度{' '}
              <span className="font-num text-amber-700 font-semibold">{inspectionData.lowStrings.length}</span>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <div className="text-xs text-slate-500">异常组串估算日损失</div>
            <div className="font-num text-2xl font-semibold text-amber-700 mt-1.5">
              {inspectionData.totalDailyLossKwh.toFixed(1)}
              <span className="text-xs font-normal text-slate-500 ml-1">kWh/日</span>
            </div>
            <div className="text-xs text-slate-500 mt-1.5">
              折合电费损失约{' '}
              <span className="font-num text-slate-800 font-medium">
                ¥{Math.round(inspectionData.totalDailyLossYuan).toLocaleString()}/日
              </span>
            </div>
          </div>
        </div>

        {/* ================================================================ */}
        {/* VIEW A: MULTI-SITE / TENANT / SINGLE-SITE AGGREGATE OVERVIEW     */}
        {/* ================================================================ */}
        {!isInverterView && (
          <>
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
              {/* Left: Station or Inverter Anomaly & Loss Comparison Chart */}
              <div className="xl:col-span-7 bg-white border border-slate-200 rounded-lg p-5 flex flex-col">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <h3 className="text-sm font-semibold text-slate-900">
                    {isSiteView
                      ? '本站各逆变器异常组串与日损失对比'
                      : '各电站组串异常分布与日损失对比'}
                  </h3>
                  <span className="text-xs text-slate-400">
                    {isSiteView ? '点击柱体进入逆变器组串详情' : '点击柱体下钻至单站概览'}
                  </span>
                </div>

                <InteractiveLegend
                  items={overviewLegendItems}
                  hiddenKeys={overviewLegend.hiddenKeys}
                  onToggle={overviewLegend.toggle}
                  onReset={overviewLegend.reset}
                  showHint
                  className="mb-3"
                />

                <div className="h-[250px] w-full flex-1">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart
                      data={overviewChartData}
                      margin={{ top: 8, right: 12, left: -12, bottom: 0 }}
                      onClick={(state) => {
                        const label = state?.activeLabel;
                        if (typeof label !== 'string') return;
                        const matched = overviewChartData.find((d) => d.label === label);
                        if (!matched) return;
                        if (isSiteView && matched.inverterId) {
                          drillToInverter(
                            matched.siteId,
                            matched.tenantId,
                            matched.inverterId,
                            matched.inverterCode
                          );
                        } else {
                          handleSelectTree({
                            type: 'site',
                            siteId: matched.siteId,
                            tenantId: matched.tenantId,
                          });
                        }
                      }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                      <XAxis
                        dataKey="label"
                        tick={{ fontSize: 11, fill: '#64748b' }}
                        tickLine={false}
                      />
                      <YAxis
                        yAxisId="left"
                        allowDecimals={false}
                        tick={{ fontSize: 11, fill: '#64748b' }}
                        axisLine={false}
                        tickLine={false}
                        unit="路"
                      />
                      <YAxis
                        yAxisId="right"
                        orientation="right"
                        tick={{ fontSize: 11, fill: '#0f766e' }}
                        axisLine={false}
                        tickLine={false}
                        unit="kWh"
                      />
                      <Tooltip
                        labelFormatter={(label) => {
                          const found = overviewChartData.find((d) => d.label === label);
                          return found ? found.fullName : String(label);
                        }}
                        contentStyle={{
                          backgroundColor: '#ffffff',
                          borderColor: '#cbd5e1',
                          borderRadius: '6px',
                          fontSize: '12px',
                        }}
                      />
                      <Bar
                        yAxisId="left"
                        dataKey="highCount"
                        name="重度损失 (路)"
                        stackId="anom"
                        fill={LOSS_LEVEL_META.high.color}
                        radius={[0, 0, 0, 0]}
                        maxBarSize={28}
                        className="cursor-pointer"
                        hide={overviewLegend.isHidden('highCount')}
                      />
                      <Bar
                        yAxisId="left"
                        dataKey="mediumCount"
                        name="中度损失 (路)"
                        stackId="anom"
                        fill={LOSS_LEVEL_META.medium.color}
                        radius={[0, 0, 0, 0]}
                        maxBarSize={28}
                        className="cursor-pointer"
                        hide={overviewLegend.isHidden('mediumCount')}
                      />
                      <Bar
                        yAxisId="left"
                        dataKey="lowCount"
                        name="轻度损失 (路)"
                        stackId="anom"
                        fill={LOSS_LEVEL_META.low.color}
                        radius={[3, 3, 0, 0]}
                        maxBarSize={28}
                        className="cursor-pointer"
                        hide={overviewLegend.isHidden('lowCount')}
                      />
                      <Line
                        yAxisId="right"
                        type="monotone"
                        dataKey="dailyLossKwh"
                        name="估算日损失 (kWh)"
                        stroke="#0F766E"
                        strokeWidth={2}
                        dot={{ r: 3.5, fill: '#0F766E' }}
                        hide={overviewLegend.isHidden('dailyLossKwh')}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Right: Loss Level Distribution & Priority Drill-Down */}
              <div className="xl:col-span-5 bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between gap-4">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 mb-3">
                    异常损失等级分布
                  </h3>
                  <div className="space-y-3">
                    {inspectionData.lossLevelBreakdown.map((item) => (
                      <div key={item.level} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium text-slate-800">
                            {item.label}
                            <span className="text-[11px] font-normal text-slate-400 ml-1.5 font-num">
                              {item.rangeHint}
                            </span>
                          </span>
                          <span className="font-num text-slate-600">
                            <strong
                              className={
                                item.count > 0 ? item.textClass : 'text-slate-400'
                              }
                            >
                              {item.count} 路
                            </strong>
                            <span className="text-slate-300 mx-1.5">|</span>
                            {item.sharePct.toFixed(0)}% · {item.lossKwh} kWh/日
                          </span>
                        </div>
                        <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${item.barColor}`}
                            style={{ width: `${Math.min(100, item.sharePct)}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Priority Affected Inverters Quick Drill-Down */}
                <div className="pt-3 border-t border-slate-100">
                  <div className="flex items-center justify-between text-xs mb-2">
                    <span className="font-semibold text-slate-800">
                      重点异常逆变器
                    </span>
                    <span className="text-[11px] text-slate-400">按日损降序</span>
                  </div>
                  <div className="space-y-1.5">
                    {inspectionData.groups
                      .filter((g) => g.abnormalCount > 0)
                      .slice(0, 3)
                      .map((grp) => (
                        <div
                          key={grp.inverter.id}
                          className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-md bg-slate-50/80 border border-slate-100 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-num font-semibold text-slate-900 truncate">
                              {grp.inverter.code}
                              <span className="font-normal text-slate-500 ml-1.5">
                                {grp.siteName}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500 font-num mt-0.5">
                              重度 {grp.highCount} · 中度 {grp.mediumCount} · 轻度 {grp.lowCount} · 日损{' '}
                              {grp.totalDailyLossKwh} kWh
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              drillToInverter(
                                grp.siteId,
                                grp.tenantId,
                                grp.inverter.id,
                                grp.inverter.code
                              )
                            }
                            className="text-teal-700 hover:underline font-medium whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            组串详情 →
                          </button>
                        </div>
                      ))}
                    {inspectionData.groups.every((g) => g.abnormalCount === 0) && (
                      <div className="py-3 text-center text-xs text-emerald-700 bg-emerald-50/50 rounded-md">
                        当前范围内所有逆变器组串运行正常
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Aggregate Summary & Abnormal Ledger Table */}
            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-md text-xs">
                  {!isSiteView && (
                    <button
                      type="button"
                      onClick={() => setOverviewTab('sites')}
                      className={`px-3 py-1 font-medium rounded cursor-pointer whitespace-nowrap ${
                        overviewTab === 'sites'
                          ? 'bg-white text-teal-700 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      按电站汇总 ({inspectionData.siteSummaries.length})
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setOverviewTab('inverters')}
                    className={`px-3 py-1 font-medium rounded cursor-pointer whitespace-nowrap ${
                      overviewTab === 'inverters' || (isSiteView && overviewTab === 'sites')
                        ? 'bg-white text-teal-700 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {isSiteView ? '本站逆变器汇总' : '按逆变器汇总'} ({inspectionData.groups.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setOverviewTab('abnormal')}
                    className={`px-3 py-1 font-medium rounded cursor-pointer whitespace-nowrap ${
                      overviewTab === 'abnormal'
                        ? 'bg-white text-red-700 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    异常支路清单 ({inspectionData.abnormalStrings.length})
                  </button>
                </div>

                {overviewTab === 'abnormal' && (
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <select
                      aria-label="按损失等级筛选"
                      value={statusFilter}
                      onChange={(e) =>
                        setStatusFilter(e.target.value as 'all' | LossLevel)
                      }
                      className="h-8 px-2.5 border border-slate-200 rounded-md bg-white text-slate-700 focus:outline-none focus:border-teal-600 cursor-pointer"
                    >
                      <option value="all">全部异常</option>
                      <option value="high">重度损失</option>
                      <option value="medium">中度损失</option>
                      <option value="low">轻度损失</option>
                    </select>

                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="搜索电站 / 逆变器 / 支路..."
                        className="h-8 pl-8 pr-3 w-48 border border-slate-200 rounded-md text-xs focus:outline-none focus:border-teal-600"
                      />
                    </div>
                  </div>
                )}
              </div>

              <div className="overflow-x-auto max-h-[380px] overflow-y-auto">
                {!isSiteView && overviewTab === 'sites' && (
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
                      <tr>
                        <th className="py-2.5 px-4 whitespace-nowrap">电站名称</th>
                        <th className="py-2.5 px-4 whitespace-nowrap">所属企业</th>
                        <th className="py-2.5 px-4 text-right whitespace-nowrap">逆变器 (台)</th>
                        <th className="py-2.5 px-4 text-right whitespace-nowrap">组串总数 (路)</th>
                        <th className="py-2.5 px-4 text-right whitespace-nowrap">组串健康率</th>
                        <th className="py-2.5 px-4 text-right whitespace-nowrap">重度损失</th>
                        <th className="py-2.5 px-4 text-right whitespace-nowrap">中度损失</th>
                        <th className="py-2.5 px-4 text-right whitespace-nowrap">轻度损失</th>
                        <th className="py-2.5 px-4 text-right whitespace-nowrap">估算日损</th>
                        <th className="py-2.5 px-4 text-right whitespace-nowrap">操作</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {inspectionData.siteSummaries.map((row) => (
                        <tr
                          key={row.siteId}
                          onClick={() =>
                            handleSelectTree({
                              type: 'site',
                              siteId: row.siteId,
                              tenantId: row.tenantId,
                            })
                          }
                          className="hover:bg-slate-50/80 transition-colors cursor-pointer"
                        >
                          <td className="py-2.5 px-4 font-medium text-slate-900 whitespace-nowrap">
                            {row.siteName}
                          </td>
                          <td className="py-2.5 px-4 text-slate-600 whitespace-nowrap">
                            {row.tenantName}
                          </td>
                          <td className="py-2.5 px-4 text-right font-num text-slate-700">
                            {row.inverterCount}
                          </td>
                          <td className="py-2.5 px-4 text-right font-num text-slate-700">
                            {row.totalStrings}
                          </td>
                          <td className="py-2.5 px-4 text-right font-num font-semibold text-emerald-700">
                            {row.healthRatePct.toFixed(1)}%
                          </td>
                          <td className="py-2.5 px-4 text-right font-num">
                            <span
                              className={
                                row.highCount > 0
                                  ? 'text-red-700 font-semibold'
                                  : 'text-slate-400'
                              }
                            >
                              {row.highCount}
                            </span>
                          </td>
                          <td className="py-2.5 px-4 text-right font-num">
                            <span
                              className={
                                row.mediumCount > 0
                                  ? 'text-orange-700 font-semibold'
                                  : 'text-slate-400'
                              }
                            >
                              {row.mediumCount}
                            </span>
                          </td>
                          <td className="py-2.5 px-4 text-right font-num">
                            <span
                              className={
                                row.lowCount > 0
                                  ? 'text-amber-700 font-semibold'
                                  : 'text-slate-400'
                              }
                            >
                              {row.lowCount}
                            </span>
                          </td>
                          <td className="py-2.5 px-4 text-right font-num whitespace-nowrap">
                            {row.totalDailyLossKwh > 0 ? (
                              <span className="text-amber-700 font-medium">
                                {row.totalDailyLossKwh} kWh / ¥{Math.round(row.totalDailyLossYuan)}
                              </span>
                            ) : (
                              <span className="text-slate-400">-</span>
                            )}
                          </td>
                          <td className="py-2.5 px-4 text-right whitespace-nowrap">
                            <span className="text-teal-700 font-medium">进入电站 →</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}

                {(overviewTab === 'inverters' || (isSiteView && overviewTab === 'sites')) && (
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
                      <tr>
                        <th className="py-2.5 px-4 whitespace-nowrap">逆变器编号</th>
                        <th className="py-2.5 px-4 whitespace-nowrap">所属电站</th>
                        <th className="py-2.5 px-4 text-right whitespace-nowrap">组串路数</th>
                        <th className="py-2.5 px-4 text-right whitespace-nowrap">健康率</th>
                        <th className="py-2.5 px-4 text-right whitespace-nowrap">离散率</th>
                        <th className="py-2.5 px-4 text-right whitespace-nowrap">重度损失</th>
                        <th className="py-2.5 px-4 text-right whitespace-nowrap">中度损失</th>
                        <th className="py-2.5 px-4 text-right whitespace-nowrap">轻度损失</th>
                        <th className="py-2.5 px-4 text-right whitespace-nowrap">估算日损</th>
                        <th className="py-2.5 px-4 text-right whitespace-nowrap">操作</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {inspectionData.groups.map((grp) => (
                        <tr
                          key={grp.inverter.id}
                          onClick={() =>
                            drillToInverter(
                              grp.siteId,
                              grp.tenantId,
                              grp.inverter.id,
                              grp.inverter.code
                            )
                          }
                          className="hover:bg-slate-50/80 transition-colors cursor-pointer"
                        >
                          <td className="py-2.5 px-4 whitespace-nowrap">
                            <div className="font-num font-semibold text-slate-900">
                              {grp.inverter.code}
                            </div>
                            <div className="text-[11px] text-slate-400 font-num">
                              {grp.inverter.model}
                            </div>
                          </td>
                          <td className="py-2.5 px-4 text-slate-700 whitespace-nowrap">
                            {grp.siteName}
                          </td>
                          <td className="py-2.5 px-4 text-right font-num text-slate-700">
                            {grp.strings.length}
                          </td>
                          <td className="py-2.5 px-4 text-right font-num font-semibold text-emerald-700">
                            {grp.healthRatePct.toFixed(1)}%
                          </td>
                          <td className="py-2.5 px-4 text-right font-num">
                            <span
                              className={
                                grp.inverter.dispersionRate >= 5
                                  ? 'text-red-700 font-semibold'
                                  : grp.inverter.dispersionRate >= 3
                                  ? 'text-amber-700 font-medium'
                                  : 'text-slate-700'
                              }
                            >
                              {grp.inverter.dispersionRate.toFixed(1)}%
                            </span>
                          </td>
                          <td className="py-2.5 px-4 text-right font-num">
                            <span
                              className={
                                grp.highCount > 0
                                  ? 'text-red-700 font-semibold'
                                  : 'text-slate-400'
                              }
                            >
                              {grp.highCount}
                            </span>
                          </td>
                          <td className="py-2.5 px-4 text-right font-num">
                            <span
                              className={
                                grp.mediumCount > 0
                                  ? 'text-orange-700 font-semibold'
                                  : 'text-slate-400'
                              }
                            >
                              {grp.mediumCount}
                            </span>
                          </td>
                          <td className="py-2.5 px-4 text-right font-num">
                            <span
                              className={
                                grp.lowCount > 0
                                  ? 'text-amber-700 font-semibold'
                                  : 'text-slate-400'
                              }
                            >
                              {grp.lowCount}
                            </span>
                          </td>
                          <td className="py-2.5 px-4 text-right font-num whitespace-nowrap">
                            {grp.totalDailyLossKwh > 0 ? (
                              <span className="text-amber-700 font-medium">
                                {grp.totalDailyLossKwh} kWh / ¥{Math.round(grp.totalDailyLossYuan)}
                              </span>
                            ) : (
                              <span className="text-slate-400">-</span>
                            )}
                          </td>
                          <td className="py-2.5 px-4 text-right whitespace-nowrap">
                            <span className="text-teal-700 font-medium">组串详情 →</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}

                {overviewTab === 'abnormal' && (
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
                      <tr>
                        <th className="py-2.5 px-4 whitespace-nowrap">电站 / 逆变器</th>
                        <th className="py-2.5 px-4 whitespace-nowrap">支路号</th>
                        <th className="py-2.5 px-4 text-right whitespace-nowrap">实测电流 (A)</th>
                        <th className="py-2.5 px-4 text-right whitespace-nowrap">同机均值 (A)</th>
                        <th className="py-2.5 px-4 text-right whitespace-nowrap">电流偏差</th>
                        <th className="py-2.5 px-4 whitespace-nowrap">异常损失等级</th>
                        <th className="py-2.5 px-4 text-right whitespace-nowrap">估算日损</th>
                        <th className="py-2.5 px-4 text-right whitespace-nowrap">操作</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredOverviewAbnormal.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="py-10 text-center text-slate-500">
                            <CheckCircle2 className="w-5 h-5 text-emerald-600 mx-auto mb-1.5" />
                            当前范围内无异常组串记录
                          </td>
                        </tr>
                      ) : (
                        filteredOverviewAbnormal.map((row) => {
                          const dispatched = !!dispatchedUids[row.uid];
                          const levelMeta = LOSS_LEVEL_META[row.lossLevel];
                          return (
                            <tr
                              key={row.uid}
                              onClick={() =>
                                drillToInverter(
                                  row.siteId,
                                  row.tenantId,
                                  row.inverterId,
                                  row.inverterCode,
                                  row.uid
                                )
                              }
                              className="hover:bg-slate-50/80 transition-colors cursor-pointer"
                            >
                              <td className="py-2.5 px-4 whitespace-nowrap">
                                <div className="font-medium text-slate-900">
                                  {row.siteName}
                                </div>
                                <div className="text-[11px] text-slate-400 font-num">
                                  {row.inverterCode} · {row.inverterModel}
                                </div>
                              </td>
                              <td className="py-2.5 px-4 font-num font-semibold text-slate-900 whitespace-nowrap">
                                {row.branchId}
                              </td>
                              <td className="py-2.5 px-4 text-right font-num font-medium text-slate-800">
                                {row.currentA.toFixed(2)}
                              </td>
                              <td className="py-2.5 px-4 text-right font-num text-slate-500">
                                {row.inverterMeanCurrentA.toFixed(2)}
                              </td>
                              <td className="py-2.5 px-4 text-right font-num">
                                <span className={`font-semibold ${levelMeta.textClass}`}>
                                  {row.deviationPct.toFixed(1)}%
                                </span>
                              </td>
                              <td className="py-2.5 px-4 whitespace-nowrap">
                                <span className={`font-medium ${levelMeta.textClass}`}>
                                  {levelMeta.fullLabel}
                                </span>
                              </td>
                              <td className="py-2.5 px-4 text-right font-num whitespace-nowrap">
                                <span className="text-amber-700 font-medium">
                                  {row.dailyLossKwh} kWh / ¥{Math.round(row.dailyLossYuan)}
                                </span>
                              </td>
                              <td
                                className="py-2.5 px-4 text-right whitespace-nowrap"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <div className="inline-flex items-center gap-2.5">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      drillToInverter(
                                        row.siteId,
                                        row.tenantId,
                                        row.inverterId,
                                        row.inverterCode,
                                        row.uid
                                      )
                                    }
                                    className="text-teal-700 hover:underline font-medium cursor-pointer"
                                  >
                                    趋势曲线
                                  </button>
                                  <button
                                    type="button"
                                    disabled={dispatched}
                                    onClick={() => {
                                      setDispatchedUids((prev) => ({
                                        ...prev,
                                        [row.uid]: true,
                                      }));
                                      onQuickDispatch(
                                        row.siteId,
                                        `组串异常排查：${row.inverterCode} ${row.branchId}（${levelMeta.label}，电流偏差 ${row.deviationPct}%）`
                                      );
                                    }}
                                    className={`font-medium cursor-pointer ${
                                      dispatched
                                        ? 'text-slate-400 cursor-default'
                                        : 'text-red-700 hover:underline'
                                    }`}
                                  >
                                    {dispatched ? '已派单' : '派单'}
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          </>
        )}

        {/* ================================================================ */}
        {/* VIEW B: SINGLE-INVERTER STRING DETAIL & I-V DIAGNOSIS            */}
        {/* ================================================================ */}
        {isInverterView && activeGroup && activeString && (
          <>
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
              {/* Left: Inverter String Branch Current Distribution */}
              <div className="xl:col-span-7 bg-white border border-slate-200 rounded-lg p-5 flex flex-col">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 font-num">
                      {activeGroup.inverter.code} 各支路直流电流对比（{activeGroup.siteName}）
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5 font-num">
                      当前支路 {activeString.branchId} · {activeGroup.inverter.model}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onInspectDevice(activeGroup.siteId, activeGroup.inverter.id)
                    }
                    className="text-xs text-teal-700 hover:underline font-medium whitespace-nowrap cursor-pointer"
                  >
                    设备测点回看 →
                  </button>
                </div>

                <InteractiveLegend
                  items={branchLegendItems}
                  hiddenKeys={branchLegend.hiddenKeys}
                  onToggle={branchLegend.toggle}
                  onReset={branchLegend.reset}
                  showHint
                  className="mb-3"
                />

                <div className="h-[260px] w-full flex-1">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={visibleBranchBars}
                      margin={{ top: 10, right: 12, left: -12, bottom: 0 }}
                      onClick={(state) => {
                        const label = state?.activeLabel;
                        if (typeof label === 'string') {
                          const clicked = visibleBranchBars.find(
                            (b) => b.branchId === label
                          );
                          if (clicked) setSelectedStringUid(clicked.uid);
                        }
                      }}
                    >
                      <CartesianGrid
                        strokeDasharray="3 3"
                        stroke="#e2e8f0"
                        vertical={false}
                      />
                      <XAxis
                        dataKey="branchId"
                        tick={{ fontSize: 11, fill: '#64748b' }}
                        tickLine={false}
                      />
                      <YAxis
                        tick={{ fontSize: 11, fill: '#64748b' }}
                        axisLine={false}
                        tickLine={false}
                        unit="A"
                      />
                      <Tooltip
                        formatter={(val) => [`${Number(val ?? 0).toFixed(2)} A`, '支路实测电流']}
                        labelFormatter={(label) => `支路 ${label}`}
                        contentStyle={{
                          backgroundColor: '#ffffff',
                          borderColor: '#cbd5e1',
                          borderRadius: '6px',
                          fontSize: '12px',
                        }}
                      />
                      {!branchLegend.isHidden('meanLine') && (
                        <ReferenceLine
                          y={activeGroup.meanCurrentA}
                          stroke="#475569"
                          strokeDasharray="4 4"
                          label={{
                            value: `均值 ${activeGroup.meanCurrentA.toFixed(1)}A`,
                            position: 'insideTopRight',
                            fill: '#475569',
                            fontSize: 11,
                          }}
                        />
                      )}
                      <Bar
                        dataKey="currentA"
                        name="支路电流 (A)"
                        radius={[3, 3, 0, 0]}
                        maxBarSize={26}
                        className="cursor-pointer"
                      >
                        {visibleBranchBars.map((entry) => {
                          const isSelected = entry.uid === activeString.uid;
                          return (
                            <Cell
                              key={entry.uid}
                              fill={LOSS_LEVEL_META[entry.lossLevel].color}
                              stroke={isSelected ? '#0F172A' : 'none'}
                              strokeWidth={isSelected ? 2 : 0}
                            />
                          );
                        })}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Right: Selected String 5-Minute Time-Series Comparison */}
              <div className="xl:col-span-5 bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between">
                <div>
                  <div className="flex flex-wrap items-start justify-between gap-2 mb-2.5">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900 font-num">
                        {activeString.inverterCode} · {activeString.branchId} 5分钟趋势对比
                      </h3>
                      <div className="text-xs mt-0.5 flex items-center gap-2">
                        <span className={`font-medium ${LOSS_LEVEL_META[activeString.lossLevel].textClass}`}>
                          {LOSS_LEVEL_META[activeString.lossLevel].fullLabel}
                        </span>
                        <span className="text-slate-300" aria-hidden="true">·</span>
                        <span className="text-slate-500 font-num">
                          电流偏差 {activeString.deviationPct >= 0 ? `+${activeString.deviationPct}%` : `${activeString.deviationPct}%`}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-md text-[11px]">
                        <button
                          type="button"
                          onClick={() => {
                            setTrendMetric('iv');
                            trendLegend.reset();
                          }}
                          className={`px-2 py-0.5 font-medium rounded cursor-pointer whitespace-nowrap ${
                            trendMetric === 'iv'
                              ? 'bg-white text-teal-700 shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          电流/电压
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setTrendMetric('power');
                            trendLegend.reset();
                          }}
                          className={`px-2 py-0.5 font-medium rounded cursor-pointer whitespace-nowrap ${
                            trendMetric === 'power'
                              ? 'bg-white text-teal-700 shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          功率
                        </button>
                      </div>

                      {activeString.lossLevel !== 'normal' && (
                        <button
                          type="button"
                          disabled={!!dispatchedUids[activeString.uid]}
                          onClick={() => {
                            setDispatchedUids((prev) => ({
                              ...prev,
                              [activeString.uid]: true,
                            }));
                            onQuickDispatch(
                              activeString.siteId,
                              `组串异常排查：${activeString.inverterCode} ${activeString.branchId}（${LOSS_LEVEL_META[activeString.lossLevel].label}，电流 ${activeString.currentA}A）`
                            );
                          }}
                          className={`h-7 px-2.5 text-xs font-medium rounded-md inline-flex items-center gap-1 whitespace-nowrap cursor-pointer ${
                            dispatchedUids[activeString.uid]
                              ? 'bg-slate-100 text-slate-400 cursor-default'
                              : 'bg-red-50 text-red-700 hover:bg-red-100'
                          }`}
                        >
                          <Wrench className="w-3 h-3" />
                          {dispatchedUids[activeString.uid] ? '已派单' : '派单消缺'}
                        </button>
                      )}
                    </div>
                  </div>

                  <InteractiveLegend
                    items={trendLegendItems}
                    hiddenKeys={trendLegend.hiddenKeys}
                    onToggle={trendLegend.toggle}
                    onReset={trendLegend.reset}
                    className="mb-2"
                  />

                  <div className="h-[195px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart
                        data={fiveMinTrend.points}
                        margin={{ top: 6, right: 6, left: -16, bottom: 0 }}
                      >
                        <CartesianGrid
                          strokeDasharray="3 3"
                          stroke="#e2e8f0"
                          vertical={false}
                        />
                        <XAxis
                          dataKey="time"
                          tick={{ fontSize: 10, fill: '#64748b' }}
                          tickLine={false}
                          interval={23}
                        />
                        {trendMetric === 'iv' ? (
                          <>
                            <YAxis
                              yAxisId="left"
                              tick={{ fontSize: 10, fill: '#64748b' }}
                              axisLine={false}
                              tickLine={false}
                              domain={[0, 14]}
                              unit="A"
                            />
                            <YAxis
                              yAxisId="right"
                              orientation="right"
                              tick={{ fontSize: 10, fill: '#0284c7' }}
                              axisLine={false}
                              tickLine={false}
                              domain={[0, 900]}
                              unit="V"
                            />
                            <Tooltip
                              labelFormatter={(t) => `采样时间 ${t}（5分钟粒度）`}
                              contentStyle={{
                                backgroundColor: '#ffffff',
                                borderColor: '#cbd5e1',
                                borderRadius: '6px',
                                fontSize: '12px',
                              }}
                            />
                            <Line
                              yAxisId="left"
                              type="monotone"
                              dataKey="meanCurrentA"
                              name="同机正常均值 (A)"
                              stroke="#94A3B8"
                              strokeWidth={1.6}
                              strokeDasharray="4 4"
                              dot={false}
                              hide={trendLegend.isHidden('meanCurrentA')}
                            />
                            <Line
                              yAxisId="left"
                              type="monotone"
                              dataKey="actualCurrentA"
                              name="本支路电流 (A)"
                              stroke={LOSS_LEVEL_META[activeString.lossLevel].color}
                              strokeWidth={2.2}
                              dot={false}
                              hide={trendLegend.isHidden('actualCurrentA')}
                            />
                            <Line
                              yAxisId="right"
                              type="monotone"
                              dataKey="actualVoltageV"
                              name="直流电压 (V)"
                              stroke="#0284C7"
                              strokeWidth={1.5}
                              dot={false}
                              hide={trendLegend.isHidden('actualVoltageV')}
                            />
                          </>
                        ) : (
                          <>
                            <YAxis
                              yAxisId="left"
                              tick={{ fontSize: 10, fill: '#64748b' }}
                              axisLine={false}
                              tickLine={false}
                              domain={[0, 10]}
                              unit="kW"
                            />
                            <Tooltip
                              labelFormatter={(t) => `采样时间 ${t}（5分钟粒度）`}
                              contentStyle={{
                                backgroundColor: '#ffffff',
                                borderColor: '#cbd5e1',
                                borderRadius: '6px',
                                fontSize: '12px',
                              }}
                            />
                            <Line
                              yAxisId="left"
                              type="monotone"
                              dataKey="meanPowerKw"
                              name="同机均值功率 (kW)"
                              stroke="#94A3B8"
                              strokeWidth={1.6}
                              strokeDasharray="4 4"
                              dot={false}
                              hide={trendLegend.isHidden('meanPowerKw')}
                            />
                            <Line
                              yAxisId="left"
                              type="monotone"
                              dataKey="actualPowerKw"
                              name="本支路功率 (kW)"
                              stroke={LOSS_LEVEL_META[activeString.lossLevel].color}
                              strokeWidth={2.2}
                              dot={false}
                              hide={trendLegend.isHidden('actualPowerKw')}
                            />
                          </>
                        )}
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {/* Real 5-Min Telemetry Summary & Loss Level Bar */}
                <div className="pt-3 mt-3 border-t border-slate-100 space-y-2.5 text-xs">
                  <div className="grid grid-cols-4 gap-2">
                    <div>
                      <div className="text-[11px] text-slate-400">当日峰值电流</div>
                      <div className="font-num font-semibold text-slate-900 mt-0.5">
                        {fiveMinTrend.peakCurrentA.toFixed(2)} A
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-400">工作电压区间</div>
                      <div className="font-num font-semibold text-slate-900 mt-0.5">
                        {fiveMinTrend.voltageMaxV > 0
                          ? `${fiveMinTrend.voltageMinV}~${fiveMinTrend.voltageMaxV} V`
                          : '0 V'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-400">当日累计发电</div>
                      <div className="font-num font-semibold text-teal-700 mt-0.5">
                        {fiveMinTrend.dailyGenKwh.toFixed(1)} kWh
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-400">当前实测功率</div>
                      <div className="font-num font-semibold text-slate-900 mt-0.5">
                        {activeString.powerKw.toFixed(2)} kW
                      </div>
                    </div>
                  </div>
                  <div className="text-[11px] bg-slate-50 rounded-md px-3 py-2 flex items-center justify-between gap-2">
                    <span>
                      <span className="text-slate-500">异常损失等级：</span>
                      <span className={`font-medium ${LOSS_LEVEL_META[activeString.lossLevel].textClass}`}>
                        {LOSS_LEVEL_META[activeString.lossLevel].fullLabel}
                      </span>
                    </span>
                    <span className="font-num text-slate-600">
                      {activeString.lossLevel !== 'normal'
                        ? `5分钟积分日损 ${fiveMinTrend.integralLossKwh} kWh / ¥${Math.round(fiveMinTrend.integralLossKwh * 0.72)}`
                        : '无电量损失'}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Single-Inverter Branch Ledger Table */}
            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-md text-xs">
                  <button
                    type="button"
                    onClick={() => setInverterTableTab('all')}
                    className={`px-3 py-1 font-medium rounded cursor-pointer whitespace-nowrap ${
                      inverterTableTab === 'all'
                        ? 'bg-white text-teal-700 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    本机全部支路 ({activeGroup.strings.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setInverterTableTab('abnormal')}
                    className={`px-3 py-1 font-medium rounded cursor-pointer whitespace-nowrap ${
                      inverterTableTab === 'abnormal'
                        ? 'bg-white text-red-700 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    异常支路 ({activeGroup.abnormalCount})
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <select
                    aria-label="按损失等级筛选"
                    value={statusFilter}
                    onChange={(e) =>
                      setStatusFilter(e.target.value as 'all' | LossLevel)
                    }
                    className="h-8 px-2.5 border border-slate-200 rounded-md bg-white text-slate-700 focus:outline-none focus:border-teal-600 cursor-pointer"
                  >
                    <option value="all">全部状态</option>
                    <option value="high">重度损失</option>
                    <option value="medium">中度损失</option>
                    <option value="low">轻度损失</option>
                    <option value="normal">运行正常</option>
                  </select>

                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="搜索支路号 / 损失等级..."
                      className="h-8 pl-8 pr-3 w-44 border border-slate-200 rounded-md text-xs focus:outline-none focus:border-teal-600"
                    />
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto max-h-[360px] overflow-y-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
                    <tr>
                      <th className="py-2.5 px-4 whitespace-nowrap">支路号</th>
                      <th className="py-2.5 px-4 text-right whitespace-nowrap">实测电流 (A)</th>
                      <th className="py-2.5 px-4 text-right whitespace-nowrap">同机均值 (A)</th>
                      <th className="py-2.5 px-4 text-right whitespace-nowrap">电流偏差</th>
                      <th className="py-2.5 px-4 text-right whitespace-nowrap">直流电压 (V)</th>
                      <th className="py-2.5 px-4 text-right whitespace-nowrap">实测功率 (kW)</th>
                      <th className="py-2.5 px-4 whitespace-nowrap">异常损失等级</th>
                      <th className="py-2.5 px-4 text-right whitespace-nowrap">估算日损</th>
                      <th className="py-2.5 px-4 text-right whitespace-nowrap">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredInverterStrings.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="py-10 text-center text-slate-500">
                          <CheckCircle2 className="w-5 h-5 text-emerald-600 mx-auto mb-1.5" />
                          当前筛选条件下无匹配支路记录
                        </td>
                      </tr>
                    ) : (
                      filteredInverterStrings.map((row) => {
                        const isSelected = activeString.uid === row.uid;
                        const dispatched = !!dispatchedUids[row.uid];
                        const levelMeta = LOSS_LEVEL_META[row.lossLevel];
                        return (
                          <tr
                            key={row.uid}
                            onClick={() => setSelectedStringUid(row.uid)}
                            className={`hover:bg-slate-50/80 transition-colors cursor-pointer ${
                              isSelected ? 'bg-teal-50/40' : ''
                            }`}
                          >
                            <td className="py-2.5 px-4 font-num font-semibold text-slate-900 whitespace-nowrap">
                              {row.branchId}
                            </td>
                            <td className="py-2.5 px-4 text-right font-num font-medium text-slate-800">
                              {row.currentA.toFixed(2)}
                            </td>
                            <td className="py-2.5 px-4 text-right font-num text-slate-500">
                              {row.inverterMeanCurrentA.toFixed(2)}
                            </td>
                            <td className="py-2.5 px-4 text-right font-num">
                              <span
                                className={
                                  row.lossLevel !== 'normal'
                                    ? `${levelMeta.textClass} font-semibold`
                                    : 'text-slate-600'
                                }
                              >
                                {row.deviationPct >= 0
                                  ? `+${row.deviationPct.toFixed(1)}%`
                                  : `${row.deviationPct.toFixed(1)}%`}
                              </span>
                            </td>
                            <td className="py-2.5 px-4 text-right font-num text-slate-700">
                              {row.voltageV.toFixed(1)}
                            </td>
                            <td className="py-2.5 px-4 text-right font-num text-slate-700">
                              {row.powerKw.toFixed(2)}
                            </td>
                            <td className="py-2.5 px-4 whitespace-nowrap">
                              <span className={`font-medium ${levelMeta.textClass}`}>
                                {levelMeta.fullLabel}
                              </span>
                            </td>
                            <td className="py-2.5 px-4 text-right font-num whitespace-nowrap">
                              {row.dailyLossKwh > 0 ? (
                                <span className="text-amber-700 font-medium">
                                  {row.dailyLossKwh} kWh / ¥{Math.round(row.dailyLossYuan)}
                                </span>
                              ) : (
                                <span className="text-slate-400">-</span>
                              )}
                            </td>
                            <td
                              className="py-2.5 px-4 text-right whitespace-nowrap"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <div className="inline-flex items-center gap-2.5">
                                <button
                                  type="button"
                                  onClick={() => setSelectedStringUid(row.uid)}
                                  className="text-teal-700 hover:underline font-medium cursor-pointer"
                                >
                                  趋势曲线
                                </button>
                                {row.lossLevel !== 'normal' && (
                                  <button
                                    type="button"
                                    disabled={dispatched}
                                    onClick={() => {
                                      setDispatchedUids((prev) => ({
                                        ...prev,
                                        [row.uid]: true,
                                      }));
                                      onQuickDispatch(
                                        row.siteId,
                                        `组串异常排查：${row.inverterCode} ${row.branchId}（${levelMeta.label}，电流偏差 ${row.deviationPct}%）`
                                      );
                                    }}
                                    className={`font-medium cursor-pointer ${
                                      dispatched
                                        ? 'text-slate-400 cursor-default'
                                        : 'text-red-700 hover:underline'
                                    }`}
                                  >
                                    {dispatched ? '已派单' : '派单'}
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
