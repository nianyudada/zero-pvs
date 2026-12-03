import React, { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, Search, Wrench } from 'lucide-react';
import { TENANTS, computeStationRevenue } from '../data/demoData';
import { AlarmLog, PVStation, SiteStatus, TariffContract } from '../types';
import { AmapStationMap } from './AmapStationMap';
import { InteractiveLegend, useHiddenSeries } from './InteractiveLegend';

interface MultiSiteMonitorProps {
  stations: PVStation[];
  contracts: TariffContract[];
  alarms: AlarmLog[];
  onInspectSite: (siteId: string) => void;
  onJumpToSiteAlarms: (siteId: string) => void;
  onJumpToAlarms: () => void;
  onQuickDispatch: (siteId: string, title: string) => void;
}

const STATUS_LABEL: Record<SiteStatus, { text: string; color: string }> = {
  normal: { text: '正常运行', color: 'text-emerald-700' },
  warning: { text: '预警降额', color: 'text-amber-700' },
  fault: { text: '故障告警', color: 'text-red-700' },
  offline: { text: '通信离线', color: 'text-slate-500' },
};

const CONTRACT_TYPE_LABEL = {
  fixed: '固定电价',
  tou: '分时电价',
};

export const MultiSiteMonitor: React.FC<MultiSiteMonitorProps> = ({
  stations,
  contracts,
  alarms,
  onInspectSite,
  onJumpToSiteAlarms,
  onJumpToAlarms,
  onQuickDispatch,
}) => {
  const [tenantId, setTenantId] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | SiteStatus>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSiteId, setSelectedSiteId] = useState<string>(stations[0]?.id ?? 's-1');
  const [analyticsPeriod, setAnalyticsPeriod] = useState<'day' | 'month' | 'year'>('month');
  const [rankingTab, setRankingTab] = useState<'generation' | 'revenue' | 'selfUse'>('generation');
  const [dispatchSite, setDispatchSite] = useState<PVStation | null>(null);
  const [dispatchTask, setDispatchTask] = useState('');
  const revPieLegend = useHiddenSeries();
  const tenantBarLegend = useHiddenSeries();

  const tenantMap = useMemo(
    () => Object.fromEntries(TENANTS.map((t) => [t.id, t])),
    []
  );
  const contractMap = useMemo(
    () => Object.fromEntries(contracts.map((c) => [c.id, c])),
    [contracts]
  );

  const tenantScopedStations = useMemo(() => {
    if (tenantId === 'all') return stations;
    return stations.filter((s) => s.tenantId === tenantId);
  }, [stations, tenantId]);

  const visibleStations = useMemo(() => {
    return tenantScopedStations.filter((s) => {
      if (statusFilter !== 'all' && s.status !== statusFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const tenantName = tenantMap[s.tenantId]?.name.toLowerCase() ?? '';
        return (
          s.name.toLowerCase().includes(q) ||
          s.code.toLowerCase().includes(q) ||
          s.region.toLowerCase().includes(q) ||
          tenantName.includes(q)
        );
      }
      return true;
    });
  }, [tenantScopedStations, statusFilter, searchQuery, tenantMap]);

  // Keep selected map station valid when tenant filter changes
  useEffect(() => {
    if (
      visibleStations.length > 0 &&
      !visibleStations.some((s) => s.id === selectedSiteId)
    ) {
      setSelectedSiteId(visibleStations[0].id);
    }
  }, [visibleStations, selectedSiteId]);

  const metrics = useMemo(() => {
    const scope = tenantScopedStations;
    const totalCapacity = scope.reduce((acc, s) => acc + s.capacityKw, 0);
    const currentPower = scope.reduce((acc, s) => acc + s.currentPowerKw, 0);
    const dailyGen = scope.reduce((acc, s) => acc + s.dailyGenKwh, 0);
    const monthlyGenMwh = scope.reduce((acc, s) => acc + s.monthlyGenMwh, 0);
    const yearlyGenMwh = scope.reduce((acc, s) => acc + s.yearlyGenMwh, 0);
    const avgPr =
      scope.length > 0
        ? scope.reduce((acc, s) => acc + s.prPercent, 0) / scope.length
        : 0;

    let dailyPvRevenue = 0;
    let monthlyPvRevenue = 0;
    let storagePowerKw = 0;
    let storageCapKwh = 0;
    let storageNowKw = 0;
    let storageDailyDischargeKwh = 0;
    let storageMonthlyDischargeMwh = 0;
    let storageDailyRev = 0;
    let storageMonthlyRev = 0;
    let storageSiteCount = 0;

    scope.forEach((s) => {
      const c = contractMap[s.contractId];
      if (c) {
        dailyPvRevenue += computeStationRevenue(s.dailyGenKwh, s.selfUseRatio, c).grossRevenue;
        const m = computeStationRevenue(s.monthlyGenMwh * 1000, s.selfUseRatio, c);
        monthlyPvRevenue += m.grossRevenue;
      }
      if (s.storage) {
        storageSiteCount += 1;
        storagePowerKw += s.storage.powerKw;
        storageCapKwh += s.storage.capacityKwh;
        storageNowKw += s.storage.currentPowerKw;
        storageDailyDischargeKwh += s.storage.dailyDischargeKwh;
        storageMonthlyDischargeMwh += s.storage.monthlyDischargeMwh;
        storageDailyRev += s.storage.dailyRevenue;
        storageMonthlyRev += s.storage.monthlyRevenue;
      }
    });

    const dailyRevenue = dailyPvRevenue + storageDailyRev;
    const monthlyRevenue = monthlyPvRevenue + storageMonthlyRev;

    const normalCount = scope.filter((s) => s.status === 'normal').length;
    const faultCount = scope.filter(
      (s) => s.status === 'fault' || s.status === 'warning'
    ).length;
    const offlineCount = scope.filter((s) => s.status === 'offline').length;

    const unrecoveredAlarms = alarms.filter(
      (a) =>
        a.status === '未恢复' &&
        (tenantId === 'all' || a.tenantId === tenantId)
    ).length;

    return {
      stationCount: scope.length,
      storageSiteCount,
      totalCapacity,
      currentPower,
      dailyGen,
      monthlyGenMwh,
      yearlyGenMwh,
      avgPr,
      dailyRevenue,
      monthlyRevenue,
      storagePowerKw,
      storageCapKwh,
      storageNowKw,
      storageDailyDischargeKwh,
      storageMonthlyDischargeMwh,
      storageDailyRev,
      storageMonthlyRev,
      normalCount,
      faultCount,
      offlineCount,
      unrecoveredAlarms,
    };
  }, [tenantScopedStations, contractMap, alarms, tenantId]);

  const currentStation = useMemo(() => {
    return (
      visibleStations.find((s) => s.id === selectedSiteId) ??
      tenantScopedStations[0] ??
      stations[0]
    );
  }, [visibleStations, selectedSiteId, tenantScopedStations, stations]);

  const currentStationDetails = useMemo(() => {
    if (!currentStation) return null;
    const tenant = tenantMap[currentStation.tenantId];
    const contract = contractMap[currentStation.contractId] ?? contracts[0];
    const todayRev = computeStationRevenue(
      currentStation.dailyGenKwh,
      currentStation.selfUseRatio,
      contract
    );
    const monthRev = computeStationRevenue(
      currentStation.monthlyGenMwh * 1000,
      currentStation.selfUseRatio,
      contract
    );
    const siteAlarms = alarms.filter(
      (a) => a.siteId === currentStation.id && a.status === '未恢复'
    );
    return { tenant, contract, todayRev, monthRev, siteAlarms };
  }, [currentStation, tenantMap, contractMap, contracts, alarms]);

  // Bottom-of-map Analytics Data (Revenue Share, Tenant Comparison, Unified Rankings)
  const analyticsData = useMemo(() => {
    const stationStats = tenantScopedStations.map((s) => {
      const c = contractMap[s.contractId] ?? contracts[0];
      const genKwh =
        analyticsPeriod === 'day'
          ? s.dailyGenKwh
          : analyticsPeriod === 'month'
          ? s.monthlyGenMwh * 1000
          : s.yearlyGenMwh * 1000;
      const rev = computeStationRevenue(genKwh, s.selfUseRatio, c);
      const storageRev = s.storage
        ? analyticsPeriod === 'day'
          ? s.storage.dailyRevenue
          : analyticsPeriod === 'month'
          ? s.storage.monthlyRevenue
          : s.storage.yearlyRevenue
        : 0;
      const selfUseKwh = genKwh * s.selfUseRatio;
      const gridFeedKwh = genKwh * (1 - s.selfUseRatio);
      const genValue = analyticsPeriod === 'day' ? genKwh : genKwh / 1000;
      const selfUseValue = analyticsPeriod === 'day' ? selfUseKwh : selfUseKwh / 1000;
      const gridFeedValue = analyticsPeriod === 'day' ? gridFeedKwh : gridFeedKwh / 1000;
      const equivalentHours = s.capacityKw > 0 ? genKwh / s.capacityKw : 0;

      return {
        station: s,
        tenantName: tenantMap[s.tenantId]?.name ?? '-',
        genValue, // kWh for day, MWh for month/year
        selfUseValue,
        gridFeedValue,
        selfUsePct: s.selfUseRatio * 100,
        equivalentHours,
        selfRev: rev.selfRevenue,
        gridRev: rev.gridRevenue,
        pvRev: rev.grossRevenue,
        storageRev,
        totalRev: rev.grossRevenue + storageRev,
      };
    });

    const totalSelfRev = stationStats.reduce((a, r) => a + r.selfRev, 0);
    const totalGridRev = stationStats.reduce((a, r) => a + r.gridRev, 0);
    const totalStorageRev = stationStats.reduce((a, r) => a + r.storageRev, 0);
    const totalRev = totalSelfRev + totalGridRev + totalStorageRev;
    const totalGen = stationStats.reduce((a, r) => a + r.genValue, 0);
    const totalSelfUse = stationStats.reduce((a, r) => a + r.selfUseValue, 0);
    const avgSelfUsePct = totalGen > 0 ? (totalSelfUse / totalGen) * 100 : 0;

    const revenueShare = [
      {
        name: '自发自用电费',
        value: Math.round(totalSelfRev),
        color: '#0F766E',
      },
      {
        name: '余电上网电费',
        value: Math.round(totalGridRev),
        color: '#64748B',
      },
      {
        name: '储能套利收益',
        value: Math.round(totalStorageRev),
        color: '#D97706',
      },
    ];

    const genRanking = [...stationStats]
      .sort((a, b) => b.genValue - a.genValue)
      .slice(0, 6);
    const maxGen = genRanking[0]?.genValue || 1;

    const revRanking = [...stationStats]
      .sort((a, b) => b.totalRev - a.totalRev)
      .slice(0, 6);
    const maxRev = revRanking[0]?.totalRev || 1;

    const selfUseRanking = [...stationStats]
      .sort((a, b) => b.selfUsePct - a.selfUsePct || b.selfUseValue - a.selfUseValue)
      .slice(0, 6);

    // Tenant comparison bar chart
    const tenantBars = TENANTS.filter(
      (t) => tenantId === 'all' || t.id === tenantId
    ).map((t) => {
      const rows = stationStats.filter((r) => r.station.tenantId === t.id);
      const revSum = rows.reduce((a, r) => a + r.totalRev, 0);
      const genSum = rows.reduce((a, r) => a + r.genValue, 0);
      return {
        name: t.name.slice(0, 4),
        fullName: t.name,
        revenue:
          analyticsPeriod === 'day'
            ? Math.round(revSum)
            : Number((revSum / 10000).toFixed(2)),
        generation: Number(genSum.toFixed(1)),
      };
    });

    return {
      totalRev,
      totalGen,
      avgSelfUsePct,
      revenueShare,
      genRanking,
      maxGen,
      revRanking,
      maxRev,
      selfUseRanking,
      tenantBars,
    };
  }, [tenantScopedStations, contractMap, contracts, tenantMap, analyticsPeriod, tenantId]);

  const handleConfirmDispatch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!dispatchSite || !dispatchTask.trim()) return;
    onQuickDispatch(dispatchSite.id, dispatchTask.trim());
    setDispatchSite(null);
    setDispatchTask('');
  };

  return (
    <div className="space-y-5">
      {/* Page-Internal Scope Switcher (Tenant / Aggregator Overview) */}
      <div className="bg-white border border-slate-200 rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <span className="text-slate-500 font-medium">统计视角</span>
          <select
            value={tenantId}
            onChange={(e) => setTenantId(e.target.value)}
            className="h-8 border border-slate-200 rounded-md px-2.5 bg-white text-slate-800 font-medium focus:outline-none focus:border-teal-600"
          >
            <option value="all">总览</option>
            {TENANTS.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
          <span className="text-slate-400 hidden sm:inline">
            纳管电站 <span className="font-num font-medium text-slate-700">{metrics.stationCount}</span> 座
            {metrics.storageSiteCount > 0 && (
              <>
                （含光储一体 <span className="font-num font-medium text-teal-700">{metrics.storageSiteCount}</span> 座）
              </>
            )}{' '}
            · 光伏 <span className="font-num font-medium text-slate-700">{(metrics.totalCapacity / 1000).toFixed(2)}</span> MW
            {metrics.storageCapKwh > 0 && (
              <>
                {' '}· 储能 <span className="font-num font-medium text-slate-700">{metrics.storagePowerKw} kW / {(metrics.storageCapKwh / 1000).toFixed(2)} MWh</span>
              </>
            )}
          </span>
        </div>

        <button
          type="button"
          onClick={onJumpToAlarms}
          className="text-xs font-medium text-teal-700 hover:text-teal-800 hover:underline whitespace-nowrap"
        >
          未恢复告警 {metrics.unrecoveredAlarms} 条
        </button>
      </div>

      {/* Top Core Aggregator KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="text-xs font-medium text-slate-500">光储装机与实时出力</div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-num text-2xl font-semibold text-slate-900">
              {((metrics.currentPower + metrics.storageNowKw) / 1000).toFixed(2)}
            </span>
            <span className="text-xs text-slate-500">MW 实时总出力</span>
          </div>
          <div className="mt-2 text-xs text-slate-500 flex flex-wrap items-center gap-1.5">
            <span>光伏 {(metrics.currentPower / 1000).toFixed(2)} MW</span>
            {metrics.storageCapKwh > 0 ? (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-teal-700 font-medium font-num">
                  储能放电 +{(metrics.storageNowKw / 1000).toFixed(2)} MW
                </span>
              </>
            ) : (
              <>
                <span aria-hidden="true">·</span>
                <span>总装机 {(metrics.totalCapacity / 1000).toFixed(2)} MW</span>
              </>
            )}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="text-xs font-medium text-slate-500">当日发电与储能放电量</div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-num text-2xl font-semibold text-slate-900">
              {(metrics.dailyGen / 1000).toFixed(2)}
            </span>
            <span className="text-xs text-slate-500">MWh 光伏</span>
          </div>
          <div className="mt-2 text-xs text-slate-500 flex flex-wrap items-center gap-1.5">
            <span>本月 {metrics.monthlyGenMwh.toFixed(1)} MWh</span>
            {metrics.storageDailyDischargeKwh > 0 ? (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-teal-700 font-medium font-num">
                  储能日放 {(metrics.storageDailyDischargeKwh / 1000).toFixed(2)} MWh
                </span>
              </>
            ) : (
              <>
                <span aria-hidden="true">·</span>
                <span>综合 PR {metrics.avgPr.toFixed(1)}%</span>
              </>
            )}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="text-xs font-medium text-slate-500">本月光储综合总收益</div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-num text-2xl font-semibold text-teal-700">
              ¥{(metrics.monthlyRevenue / 10000).toFixed(2)}
            </span>
            <span className="text-xs text-slate-500">万元/本月</span>
          </div>
          <div className="mt-2 text-xs text-slate-500 flex flex-wrap items-center gap-1.5">
            <span>
              今日 <span className="font-num font-medium text-slate-800">¥{Math.round(metrics.dailyRevenue).toLocaleString()}</span>
            </span>
            {metrics.storageMonthlyRev > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  含储能 <span className="font-num font-medium text-amber-700">¥{(metrics.storageMonthlyRev / 10000).toFixed(2)}万</span>
                </span>
              </>
            )}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="text-xs font-medium text-slate-500">站点运行与告警状态</div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-num text-2xl font-semibold text-slate-900">
              {metrics.normalCount}
              <span className="text-base font-normal text-slate-400">
                {' '}
                / {metrics.stationCount}
              </span>
            </span>
            <span className="text-xs text-slate-500">座正常</span>
          </div>
          <div className="mt-2 text-xs flex items-center gap-2">
            <span className="text-red-700 font-medium">故障 {metrics.faultCount}</span>
            <span className="text-slate-300" aria-hidden="true">·</span>
            <span className="text-slate-500 font-medium">离线 {metrics.offlineCount}</span>
            <span className="text-slate-300" aria-hidden="true">·</span>
            <button
              type="button"
              onClick={onJumpToAlarms}
              className="text-teal-700 hover:underline font-medium"
            >
              告警 {metrics.unrecoveredAlarms}
            </button>
          </div>
        </div>
      </div>

      {/* Center Focal Section: Amap (Left 8 cols) + Selected Station Info Panel (Right 4 cols) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        <div className="xl:col-span-8">
          <AmapStationMap
            stations={visibleStations}
            selectedSiteId={currentStation?.id ?? ''}
            onSelectSite={setSelectedSiteId}
          />
        </div>

        <div className="xl:col-span-4 bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between">
          {currentStation && currentStationDetails ? (
            <>
              <div className="space-y-4">
                {/* Station Header */}
                <div className="pb-3 border-b border-slate-100">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold text-slate-900 truncate">
                        {currentStation.name}
                      </h3>
                      <div className="font-num text-[11px] text-slate-400 mt-0.5">
                        {currentStation.code} · {currentStation.region}
                      </div>
                    </div>
                    <span
                      className={`text-xs font-medium shrink-0 ${
                        STATUS_LABEL[currentStation.status].color
                      }`}
                    >
                      {STATUS_LABEL[currentStation.status].text}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 mt-2 space-y-0.5">
                    <div>所属企业：{currentStationDetails.tenant?.name}</div>
                    <div className="truncate">电站地址：{currentStation.address}</div>
                  </div>
                </div>

                {/* Generation / Consumption / Revenue Grid */}
                <div className="grid grid-cols-2 gap-x-4 gap-y-3 text-xs">
                  <div>
                    <div className="text-slate-400">装机容量 / 实时功率</div>
                    <div className="font-num font-semibold text-slate-900 mt-0.5">
                      {currentStation.currentPowerKw.toFixed(1)} / {currentStation.capacityKw} kW
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400">综合效率 PR / 辐照</div>
                    <div className="font-num font-semibold text-slate-900 mt-0.5">
                      {currentStation.prPercent.toFixed(1)}% · {currentStation.irradiance} W/m²
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400">今日发电 / 今日用电</div>
                    <div className="font-num font-semibold text-slate-900 mt-0.5">
                      {(currentStation.dailyGenKwh / 1000).toFixed(2)} /{' '}
                      {(currentStation.dailyLoadKwh / 1000).toFixed(2)} MWh
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400">自发自用消纳率</div>
                    <div className="font-num font-semibold text-teal-700 mt-0.5">
                      {Math.round(currentStation.selfUseRatio * 100)}%
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400">今日电站综合收益</div>
                    <div className="font-num font-semibold text-slate-900 mt-0.5">
                      ¥
                      {Math.round(
                        currentStationDetails.todayRev.grossRevenue +
                          (currentStation.storage?.dailyRevenue ?? 0)
                      ).toLocaleString()}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400">本月累计综合收益</div>
                    <div className="font-num font-semibold text-teal-700 mt-0.5">
                      ¥
                      {(
                        (currentStationDetails.monthRev.grossRevenue +
                          (currentStation.storage?.monthlyRevenue ?? 0)) /
                        10000
                      ).toFixed(2)}{' '}
                      万元
                    </div>
                  </div>
                </div>

                {/* Inline Storage Telemetry when station has storage */}
                {currentStation.storage && (
                  <div className="pt-3 border-t border-slate-100 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-800">
                        已配储能（{currentStation.storage.powerKw} kW / {currentStation.storage.capacityKwh} kWh）
                      </span>
                      <span className="font-num font-semibold text-teal-700">
                        SOC {currentStation.storage.socPct}%
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[11px]">
                      <div className="flex justify-between">
                        <span className="text-slate-500">实时放电</span>
                        <span className="font-num font-medium text-slate-900">
                          +{currentStation.storage.currentPowerKw.toFixed(1)} kW
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">今日充/放</span>
                        <span className="font-num font-medium text-slate-900">
                          {currentStation.storage.dailyChargeKwh}/{currentStation.storage.dailyDischargeKwh} kWh
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">今日储能收益</span>
                        <span className="font-num font-medium text-teal-700">
                          ¥{currentStation.storage.dailyRevenue.toLocaleString()}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">本月储能收益</span>
                        <span className="font-num font-medium text-teal-700">
                          ¥{(currentStation.storage.monthlyRevenue / 10000).toFixed(2)}万
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                {/* Contract & Alarm Summary */}
                <div className="pt-3 border-t border-slate-100 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">计费协议</span>
                    <span className="text-slate-800 font-medium">
                      {CONTRACT_TYPE_LABEL[currentStationDetails.contract.type]}（
                      <span className="font-num">{currentStationDetails.contract.code}</span>）
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">未恢复告警</span>
                    <span
                      className={`font-num font-semibold ${
                        currentStationDetails.siteAlarms.length > 0
                          ? 'text-red-700'
                          : 'text-emerald-700'
                      }`}
                    >
                      {currentStationDetails.siteAlarms.length} 条
                    </span>
                  </div>
                  {currentStationDetails.siteAlarms[0] && (
                    <div className="pt-1 text-[11px] text-slate-600 line-clamp-1">
                      最新告警：
                      <span className="text-red-700 font-medium">
                        [{currentStationDetails.siteAlarms[0].level}]
                      </span>{' '}
                      {currentStationDetails.siteAlarms[0].title}
                    </div>
                  )}
                </div>
              </div>

              {/* Action Buttons */}
              <div className="pt-4 mt-4 border-t border-slate-100 grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => onJumpToSiteAlarms(currentStation.id)}
                  className="h-8 px-3 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md whitespace-nowrap"
                >
                  查看站点告警
                </button>
                <button
                  type="button"
                  onClick={() => onInspectSite(currentStation.id)}
                  className="h-8 px-3 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-md inline-flex items-center justify-center gap-1 whitespace-nowrap"
                >
                  进入站点监控
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </>
          ) : (
            <div className="py-12 text-center text-xs text-slate-400">
              请在地图中选择一个电站查看实时详情
            </div>
          )}
        </div>
      </div>

      {/* Map-Bottom Analytics Section (AlarmOverview-style 2x2 Grid: Revenue Share, Tenant Revenue, Generation Rank, Revenue Rank) */}
      <div className="space-y-4">
        <div className="bg-white border border-slate-200 rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="text-sm font-semibold text-slate-900">资产经营与排行分析</span>
            <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-md text-xs">
              {(
                [
                  { id: 'day', label: '今日' },
                  { id: 'month', label: '本月' },
                  { id: 'year', label: '本年' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setAnalyticsPeriod(tab.id)}
                  className={`px-3 py-1 font-medium rounded transition-colors whitespace-nowrap ${
                    analyticsPeriod === tab.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="text-xs text-slate-500 flex flex-wrap items-center gap-3">
            <span>
              统计发电{' '}
              <span className="font-num font-semibold text-slate-900">
                {analyticsPeriod === 'day'
                  ? `${Math.round(analyticsData.totalGen).toLocaleString()} kWh`
                  : `${analyticsData.totalGen.toFixed(1)} MWh`}
              </span>
            </span>
            <span className="text-slate-300" aria-hidden="true">|</span>
            <span>
              综合收益{' '}
              <span className="font-num font-semibold text-teal-700">
                {analyticsPeriod === 'day'
                  ? `¥${Math.round(analyticsData.totalRev).toLocaleString()}`
                  : `¥${(analyticsData.totalRev / 10000).toFixed(2)} 万元`}
              </span>
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
          {/* 1. 收益占比分析 (Donut Chart) */}
          {(() => {
            const visibleShare = analyticsData.revenueShare.filter(
              (item) => !revPieLegend.isHidden(item.name)
            );
            const visibleTotal = visibleShare.reduce((acc, item) => acc + item.value, 0);
            return (
              <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-sm font-semibold text-slate-900">收益占比分析</h3>
                  <div className="flex items-center gap-3 text-xs text-slate-400">
                    {revPieLegend.hiddenCount > 0 && (
                      <button
                        type="button"
                        onClick={revPieLegend.reset}
                        className="text-teal-700 hover:underline cursor-pointer"
                      >
                        恢复全部
                      </button>
                    )}
                    <span>单位：{analyticsPeriod === 'day' ? '元' : '万元'}</span>
                  </div>
                </div>
                <div className="h-[232px] flex items-center justify-between gap-4">
                  <div className="flex-1 h-full relative">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={visibleShare}
                          dataKey="value"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          innerRadius={56}
                          outerRadius={84}
                          paddingAngle={2}
                        >
                          {visibleShare.map((entry) => (
                            <Cell key={entry.name} fill={entry.color} />
                          ))}
                        </Pie>
                        <Tooltip
                          formatter={(val) => {
                            const num = Number(val ?? 0);
                            return analyticsPeriod === 'day'
                              ? [`¥${num.toLocaleString()}`, '金额']
                              : [`¥${(num / 10000).toFixed(2)} 万元`, '金额'];
                          }}
                          contentStyle={{
                            backgroundColor: '#ffffff',
                            borderColor: '#cbd5e1',
                            borderRadius: '6px',
                            fontSize: '12px',
                          }}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                      <span className="font-num text-lg font-semibold text-slate-900">
                        {analyticsPeriod === 'day'
                          ? `¥${(visibleTotal / 1000).toFixed(1)}k`
                          : `¥${(visibleTotal / 10000).toFixed(1)}万`}
                      </span>
                      <span className="text-[11px] text-slate-400">总收益</span>
                    </div>
                  </div>

                  <div className="w-48 shrink-0 space-y-2 text-xs">
                    {analyticsData.revenueShare.map((item) => {
                      const hidden = revPieLegend.isHidden(item.name);
                      const pct =
                        !hidden && visibleTotal > 0
                          ? (item.value / visibleTotal) * 100
                          : 0;
                      return (
                        <button
                          key={item.name}
                          type="button"
                          onClick={() => revPieLegend.toggle(item.name)}
                          aria-pressed={!hidden}
                          title={hidden ? `点击显示「${item.name}」` : `点击隐藏「${item.name}」`}
                          className={`w-full text-left px-2 py-1 rounded transition-colors cursor-pointer space-y-0.5 ${
                            hidden
                              ? 'opacity-45 hover:opacity-75 hover:bg-slate-50'
                              : 'hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`flex items-center gap-2 ${
                                hidden
                                  ? 'text-slate-400 line-through'
                                  : 'text-slate-600'
                              }`}
                            >
                              <span
                                className="w-2.5 h-2.5 rounded-xs shrink-0"
                                style={{
                                  backgroundColor: hidden ? '#cbd5e1' : item.color,
                                }}
                              />
                              {item.name}
                            </span>
                            <span className="font-num font-semibold text-slate-900">
                              {hidden ? '—' : `${pct.toFixed(1)}%`}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-400 font-num text-right">
                            {analyticsPeriod === 'day'
                              ? `¥${item.value.toLocaleString()}`
                              : `¥${(item.value / 10000).toFixed(2)} 万元`}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            );
          })()}

          {/* 2. 租户收益贡献对比 (Bar Chart) */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-sm font-semibold text-slate-900">租户收益贡献分布</h3>
              <span className="text-xs text-slate-400">
                单位：{analyticsPeriod === 'day' ? '元' : '万元'}
              </span>
            </div>
            <InteractiveLegend
              items={analyticsData.tenantBars.map((t) => ({
                key: t.name,
                label: t.name,
                color: '#0F766E',
                marker: 'bar',
              }))}
              hiddenKeys={tenantBarLegend.hiddenKeys}
              onToggle={tenantBarLegend.toggle}
              onReset={tenantBarLegend.reset}
              className="mb-2"
            />
            <div className="h-[212px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={analyticsData.tenantBars.filter(
                    (b) => !tenantBarLegend.isHidden(b.name)
                  )}
                  margin={{ top: 20, right: 12, left: -12, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis
                    dataKey="name"
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    tickLine={false}
                    axisLine={{ stroke: '#e2e8f0' }}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    formatter={(val) => {
                      const num = Number(val ?? 0);
                      return analyticsPeriod === 'day'
                        ? [`¥${num.toLocaleString()}`, '综合收益']
                        : [`¥${num.toFixed(2)} 万元`, '综合收益'];
                    }}
                    labelFormatter={(_, payload) =>
                      payload?.[0]?.payload?.fullName ?? ''
                    }
                    contentStyle={{
                      backgroundColor: '#ffffff',
                      borderColor: '#cbd5e1',
                      borderRadius: '6px',
                      fontSize: '12px',
                    }}
                  />
                  <Bar
                    dataKey="revenue"
                    name="综合收益"
                    fill="#0F766E"
                    radius={[3, 3, 0, 0]}
                    barSize={40}
                  >
                    <LabelList
                      dataKey="revenue"
                      position="top"
                      style={{ fontSize: '11px', fill: '#475569' }}
                    />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

        </div>

        {/* 3. Merged Full-Row Station Ranking Card (Generation / Revenue / Self-Consumption) */}
        <div className="bg-white border border-slate-200 rounded-lg flex flex-col">
          <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <h3 className="text-sm font-semibold text-slate-900">电站指标排行</h3>
              <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-md text-xs">
                {(
                  [
                    { id: 'generation', label: '发电排行' },
                    { id: 'revenue', label: '收益排行' },
                    { id: 'selfUse', label: '自消纳排行' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setRankingTab(tab.id)}
                    className={`px-3 py-1 font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                      rankingTab === tab.id
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="text-xs text-slate-400 flex items-center gap-3">
              {rankingTab === 'selfUse' && (
                <span>
                  综合自消纳率{' '}
                  <span className="font-num font-semibold text-teal-700">
                    {analyticsData.avgSelfUsePct.toFixed(1)}%
                  </span>
                </span>
              )}
              <span>
                {rankingTab === 'revenue'
                  ? `单位：${analyticsPeriod === 'day' ? '元' : '万元'}`
                  : `电量单位：${analyticsPeriod === 'day' ? 'kWh' : 'MWh'}`}
              </span>
            </div>
          </div>

          <div className="overflow-x-auto">
            {rankingTab === 'generation' && (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50/80 text-slate-500 font-medium border-b border-slate-200">
                    <th className="py-2.5 px-4 w-14 text-center whitespace-nowrap">排行</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">电站名称</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">所属企业</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">装机容量 (kW)</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">综合 PR</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">等效利用小时</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap w-56">
                      发电量 ({analyticsPeriod === 'day' ? 'kWh' : 'MWh'})
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {analyticsData.genRanking.map((row, idx) => {
                    const pct = (row.genValue / analyticsData.maxGen) * 100;
                    const sharePct =
                      analyticsData.totalGen > 0
                        ? (row.genValue / analyticsData.totalGen) * 100
                        : 0;
                    return (
                      <tr key={row.station.id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-4 text-center font-num">
                          <span
                            className={
                              idx < 3
                                ? 'font-semibold text-teal-700'
                                : 'text-slate-500'
                            }
                          >
                            {idx + 1}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onInspectSite(row.station.id)}
                            className="text-teal-700 hover:text-teal-800 hover:underline font-medium text-left inline-flex items-center gap-1 cursor-pointer"
                          >
                            <span>{row.station.name}</span>
                            {row.station.storage && (
                              <span className="text-[10px] text-amber-700">[光储]</span>
                            )}
                          </button>
                        </td>
                        <td className="py-2.5 px-4 text-slate-600 whitespace-nowrap">
                          {row.tenantName}
                          <span className="text-slate-400 ml-1.5 text-[11px]">
                            {row.station.region}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 text-right font-num text-slate-700 whitespace-nowrap">
                          {row.station.capacityKw.toLocaleString()}
                        </td>
                        <td className="py-2.5 px-4 text-right font-num text-slate-700 whitespace-nowrap">
                          {row.station.prPercent.toFixed(1)}%
                        </td>
                        <td className="py-2.5 px-4 text-right font-num text-slate-600 whitespace-nowrap">
                          {row.equivalentHours.toFixed(1)} h
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <div className="flex items-center justify-end gap-3">
                            <div className="w-24 h-1.5 bg-slate-100 rounded-full overflow-hidden hidden sm:block">
                              <div
                                className="h-full bg-teal-700 rounded-full"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            <span className="font-num font-semibold text-slate-900 min-w-[64px] text-right">
                              {analyticsPeriod === 'day'
                                ? Math.round(row.genValue).toLocaleString()
                                : row.genValue.toFixed(1)}
                            </span>
                            <span className="font-num text-[11px] text-slate-400 min-w-[42px] text-right">
                              {sharePct.toFixed(1)}%
                            </span>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}

            {rankingTab === 'revenue' && (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50/80 text-slate-500 font-medium border-b border-slate-200">
                    <th className="py-2.5 px-4 w-14 text-center whitespace-nowrap">排行</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">电站名称</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">所属企业</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">自发自用电费</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">余电上网电费</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">储能套利</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap w-60">
                      综合收益 / 占比
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {analyticsData.revRanking.map((row, idx) => {
                    const sharePct =
                      analyticsData.totalRev > 0
                        ? (row.totalRev / analyticsData.totalRev) * 100
                        : 0;
                    const barPct = (row.totalRev / analyticsData.maxRev) * 100;
                    const fmtMoney = (v: number) =>
                      analyticsPeriod === 'day'
                        ? `¥${Math.round(v).toLocaleString()}`
                        : `¥${(v / 10000).toFixed(2)}万`;
                    return (
                      <tr key={row.station.id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-4 text-center font-num">
                          <span
                            className={
                              idx < 3
                                ? 'font-semibold text-amber-700'
                                : 'text-slate-500'
                            }
                          >
                            {idx + 1}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onInspectSite(row.station.id)}
                            className="text-teal-700 hover:text-teal-800 hover:underline font-medium text-left inline-flex items-center gap-1 cursor-pointer"
                          >
                            <span>{row.station.name}</span>
                            {row.station.storage && (
                              <span className="text-[10px] text-amber-700">[光储]</span>
                            )}
                          </button>
                        </td>
                        <td className="py-2.5 px-4 text-slate-600 whitespace-nowrap">
                          {row.tenantName}
                        </td>
                        <td className="py-2.5 px-4 text-right font-num text-teal-700 font-medium whitespace-nowrap">
                          {fmtMoney(row.selfRev)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-num text-slate-600 whitespace-nowrap">
                          {fmtMoney(row.gridRev)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-num whitespace-nowrap">
                          {row.storageRev > 0 ? (
                            <span className="text-amber-700 font-medium">
                              {fmtMoney(row.storageRev)}
                            </span>
                          ) : (
                            <span className="text-slate-400">-</span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <div className="flex items-center justify-end gap-3">
                            <div className="w-24 h-1.5 bg-slate-100 rounded-full overflow-hidden hidden sm:block">
                              <div
                                className="h-full bg-amber-600 rounded-full"
                                style={{ width: `${barPct}%` }}
                              />
                            </div>
                            <span className="font-num font-semibold text-slate-900 min-w-[74px] text-right">
                              {fmtMoney(row.totalRev)}
                            </span>
                            <span className="font-num text-[11px] text-slate-400 min-w-[42px] text-right">
                              {sharePct.toFixed(1)}%
                            </span>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}

            {rankingTab === 'selfUse' && (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50/80 text-slate-500 font-medium border-b border-slate-200">
                    <th className="py-2.5 px-4 w-14 text-center whitespace-nowrap">排行</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">电站名称</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">所属企业</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">
                      总发电量 ({analyticsPeriod === 'day' ? 'kWh' : 'MWh'})
                    </th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">
                      自发自用 ({analyticsPeriod === 'day' ? 'kWh' : 'MWh'})
                    </th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">
                      余电上网 ({analyticsPeriod === 'day' ? 'kWh' : 'MWh'})
                    </th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap w-56">
                      自消纳率
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {analyticsData.selfUseRanking.map((row, idx) => {
                    const fmtEnergy = (v: number) =>
                      analyticsPeriod === 'day'
                        ? Math.round(v).toLocaleString()
                        : v.toFixed(1);
                    return (
                      <tr key={row.station.id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-4 text-center font-num">
                          <span
                            className={
                              idx < 3
                                ? 'font-semibold text-emerald-700'
                                : 'text-slate-500'
                            }
                          >
                            {idx + 1}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onInspectSite(row.station.id)}
                            className="text-teal-700 hover:text-teal-800 hover:underline font-medium text-left inline-flex items-center gap-1 cursor-pointer"
                          >
                            <span>{row.station.name}</span>
                            {row.station.storage && (
                              <span className="text-[10px] text-amber-700">[光储]</span>
                            )}
                          </button>
                        </td>
                        <td className="py-2.5 px-4 text-slate-600 whitespace-nowrap">
                          {row.tenantName}
                        </td>
                        <td className="py-2.5 px-4 text-right font-num text-slate-700 whitespace-nowrap">
                          {fmtEnergy(row.genValue)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-num font-medium text-teal-700 whitespace-nowrap">
                          {fmtEnergy(row.selfUseValue)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-num text-slate-500 whitespace-nowrap">
                          {fmtEnergy(row.gridFeedValue)}
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <div className="flex items-center justify-end gap-3">
                            <div className="w-28 h-1.5 bg-slate-100 rounded-full overflow-hidden hidden sm:block">
                              <div
                                className="h-full bg-emerald-600 rounded-full"
                                style={{ width: `${Math.min(100, row.selfUsePct)}%` }}
                              />
                            </div>
                            <span className="font-num font-semibold text-slate-900 min-w-[52px] text-right">
                              {row.selfUsePct.toFixed(1)}%
                            </span>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>

      {/* Station Asset Table (Click Row to Locate on Map) */}
      <div className="bg-white border border-slate-200 rounded-lg">
        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <h2 className="text-sm font-semibold text-slate-900">资产电站列表</h2>
            <span className="text-xs text-slate-500 font-num">
              共 {visibleStations.length} 座
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-md">
              {(
                [
                  { id: 'all', label: '全部状态' },
                  { id: 'normal', label: '正常' },
                  { id: 'fault', label: '故障' },
                  { id: 'offline', label: '离线' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                    statusFilter === tab.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="搜索电站名称、编号或企业..."
                className="h-8 pl-8 pr-3 text-xs bg-white border border-slate-200 rounded-md w-56 focus:outline-none focus:border-teal-600"
              />
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-medium text-slate-500">
                <th className="py-2.5 px-4 whitespace-nowrap">电站名称 / 编号</th>
                <th className="py-2.5 px-4 whitespace-nowrap">所属企业 / 区域</th>
                <th className="py-2.5 px-4 whitespace-nowrap">运行状态</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">装机 (kW)</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">实时功率 (kW)</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">今日发电 (kWh)</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">储能放电 (kWh)</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">今日用电 (kWh)</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">当日收益 (元)</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {visibleStations.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-10 text-center text-slate-500">
                    当前筛选条件下未匹配到电站记录。
                  </td>
                </tr>
              ) : (
                visibleStations.map((site) => {
                  const tenant = tenantMap[site.tenantId];
                  const contract = contractMap[site.contractId];
                  const rev = contract
                    ? computeStationRevenue(site.dailyGenKwh, site.selfUseRatio, contract)
                    : null;
                  const storageDailyRev = site.storage?.dailyRevenue ?? 0;
                  const totalDailyRev = (rev?.grossRevenue ?? 0) + storageDailyRev;
                  const statusMeta = STATUS_LABEL[site.status];
                  const isSelected = currentStation?.id === site.id;
                  return (
                    <tr
                      key={site.id}
                      onClick={() => setSelectedSiteId(site.id)}
                      className={`cursor-pointer transition-colors ${
                        isSelected ? 'bg-teal-50/50' : 'hover:bg-slate-50/80'
                      }`}
                    >
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900 flex items-center gap-1.5">
                          <span>{site.name}</span>
                          {site.storage && (
                            <span className="text-[11px] font-medium text-teal-700">
                              [光储]
                            </span>
                          )}
                        </div>
                        <span className="font-num text-[11px] text-slate-400">
                          {site.code}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <div className="text-slate-800">{tenant?.name}</div>
                        <div className="text-[11px] text-slate-400">{site.region}</div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span className={`font-medium ${statusMeta.color}`}>
                          {statusMeta.text}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right font-num text-slate-700">
                        <div>{site.capacityKw.toLocaleString()}</div>
                        {site.storage && (
                          <div className="text-[11px] text-teal-700">
                            +{site.storage.powerKw}kW 储
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-num font-medium text-slate-900">
                        {site.currentPowerKw.toFixed(1)}
                      </td>
                      <td className="py-3 px-4 text-right font-num text-slate-700">
                        {site.dailyGenKwh.toLocaleString()}
                      </td>
                      <td className="py-3 px-4 text-right font-num text-slate-700">
                        {site.storage ? (
                          <span className="text-teal-700 font-medium">
                            {site.storage.dailyDischargeKwh.toLocaleString()}
                          </span>
                        ) : (
                          <span className="text-slate-400">-</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-num text-slate-700">
                        {site.dailyLoadKwh.toLocaleString()}
                      </td>
                      <td className="py-3 px-4 text-right font-num font-medium text-slate-900">
                        <div>{rev ? Math.round(totalDailyRev).toLocaleString() : '-'}</div>
                        {storageDailyRev > 0 && (
                          <div className="text-[11px] text-teal-700 font-normal">
                            含储能 ¥{storageDailyRev.toLocaleString()}
                          </div>
                        )}
                      </td>
                      <td
                        className="py-3 px-4 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => {
                              setDispatchSite(site);
                              setDispatchTask(`${site.name} 现场巡检与状态核查`);
                            }}
                            className="text-slate-600 hover:text-slate-900 inline-flex items-center gap-1"
                          >
                            <Wrench className="w-3.5 h-3.5" />
                            派单
                          </button>
                          <button
                            type="button"
                            onClick={() => onInspectSite(site.id)}
                            className="text-teal-700 hover:text-teal-800 font-medium inline-flex items-center gap-1"
                          >
                            站点监控
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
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

      {/* Quick Dispatch Modal */}
      {dispatchSite && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <form
            onSubmit={handleConfirmDispatch}
            className="bg-white border border-slate-200 rounded-lg w-full max-w-md p-5 space-y-4"
          >
            <div>
              <h3 className="text-sm font-semibold text-slate-900">发起运维调度工单</h3>
              <p className="text-xs text-slate-500 mt-1">
                目标电站：{dispatchSite.name}（{dispatchSite.code}）
              </p>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                工单任务内容
              </label>
              <input
                type="text"
                required
                value={dispatchTask}
                onChange={(e) => setDispatchTask(e.target.value)}
                className="h-8 w-full px-2.5 text-xs border border-slate-200 rounded-md focus:outline-none focus:border-teal-600"
              />
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDispatchSite(null)}
                className="h-8 px-3.5 text-xs font-medium text-slate-600 hover:text-slate-900 rounded-md"
              >
                取消
              </button>
              <button
                type="submit"
                className="h-8 px-4 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-md"
              >
                确认派发
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
