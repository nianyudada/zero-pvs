import React, { useMemo, useState } from 'react';
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  ArrowLeft,
  BarChart3,
  Cpu,
  Network,
  Table2,
  Wrench,
} from 'lucide-react';
import {
  QUARTER_HOUR_POWER_CURVE,
  QUARTER_HOUR_TICKS,
  TENANTS,
  computeStationRevenue,
} from '../data/demoData';
import { AlarmLog, ContractType, PVStation, SiteStatus, TariffContract, WorkOrder } from '../types';
import { AssetTreePanel } from './AssetTreePanel';
import { SiteEnergyFlowDiagram } from './SiteEnergyFlowDiagram';
import { InteractiveLegend, LegendItemConfig, useHiddenSeries } from './InteractiveLegend';

interface SingleSiteMonitorProps {
  stations: PVStation[];
  contracts: TariffContract[];
  alarms: AlarmLog[];
  workOrders: WorkOrder[];
  selectedSiteId: string;
  onChangeSite: (siteId: string) => void;
  onBackOverview: () => void;
  onJumpToTopology: () => void;
  onInspectDevice: (siteId: string, deviceKey: string) => void;
  onJumpToSiteAlarms: (siteId: string) => void;
  onRecoverAlarms: (ids: string[]) => void;
  onQuickDispatch: (siteId: string, title: string) => void;
}

const CONTRACT_TYPE_LABEL: Record<ContractType, string> = {
  fixed: '固定电价协议',
  tou: '分时电价协议',
};

const SITE_STATUS_META: Record<SiteStatus, { label: string; color: string }> = {
  normal: { label: '正常运行', color: 'text-emerald-700' },
  warning: { label: '预警降额', color: 'text-amber-700' },
  fault: { label: '故障告警', color: 'text-red-700' },
  offline: { label: '通信离线', color: 'text-slate-500' },
};

export const SingleSiteMonitor: React.FC<SingleSiteMonitorProps> = ({
  stations,
  contracts,
  alarms,
  workOrders,
  selectedSiteId,
  onChangeSite,
  onBackOverview,
  onJumpToTopology,
  onInspectDevice,
  onJumpToSiteAlarms,
  onRecoverAlarms,
  onQuickDispatch,
}) => {
  const [chartTab, setChartTab] = useState<'power' | 'energy'>('power');
  const [curveViewMode, setCurveViewMode] = useState<'chart' | 'list'>('chart');
  const powerLegend = useHiddenSeries();
  const energyLegend = useHiddenSeries();

  const site = useMemo(() => {
    return stations.find((s) => s.id === selectedSiteId) ?? stations[0];
  }, [selectedSiteId, stations]);

  const tenant = TENANTS.find((t) => t.id === site.tenantId);
  const contract = contracts.find((c) => c.id === site.contractId) ?? contracts[0];

  const todayRev = useMemo(
    () => computeStationRevenue(site.dailyGenKwh, site.selfUseRatio, contract),
    [site, contract]
  );
  const monthRev = useMemo(
    () => computeStationRevenue(site.monthlyGenMwh * 1000, site.selfUseRatio, contract),
    [site, contract]
  );

  const siteAlarms = useMemo(
    () => alarms.filter((a) => a.siteId === site.id),
    [alarms, site.id]
  );

  const unrecoveredAlarms = useMemo(
    () => siteAlarms.filter((a) => a.status === '未恢复'),
    [siteAlarms]
  );

  const urgentCount = unrecoveredAlarms.filter((a) => a.level === '紧急').length;
  const importantCount = unrecoveredAlarms.filter((a) => a.level === '重要').length;

  // 15-minute (96-point) power, energy, theoretical PV, and BESS SOC curves
  const siteQuarterHourCurve = useMemo(() => {
    const ratio = site.capacityKw / 16000;
    const statusFactor =
      site.status === 'offline'
        ? 0.15
        : site.status === 'fault'
        ? 0.72
        : site.status === 'warning'
        ? 0.91
        : 1;
    const loadFactorIntegral = QUARTER_HOUR_POWER_CURVE.reduce(
      (acc, pt) => acc + pt.loadFactor * 0.25,
      0
    );
    const loadBase = site.dailyLoadKwh / (loadFactorIntegral || 17);
    const theoreticalPrBoost = 91 / Math.max(74, site.prPercent);

    let runningSoc = 18;

    return QUARTER_HOUR_POWER_CURVE.map((pt) => {
      const pvKw = Number((pt.powerKw * ratio * statusFactor).toFixed(1));
      const theoreticalPvKw = Number((pt.planKw * ratio * theoreticalPrBoost).toFixed(1));
      const loadKw = Number((loadBase * pt.loadFactor).toFixed(1));
      const selfConsumeKw = Number(Math.min(pvKw, loadKw).toFixed(1));
      const storageKw = site.storage
        ? Number((site.storage.powerKw * pt.bessFactor).toFixed(1))
        : 0;

      if (site.storage) {
        const effFactor = pt.bessFactor < 0 ? 0.95 : 1 / 0.95;
        runningSoc = Math.min(
          95,
          Math.max(10, runningSoc - pt.bessFactor * 0.25 * 20 * effFactor)
        );
      }
      const storageSoc = site.storage ? Number(runningSoc.toFixed(1)) : null;

      // Each 15-minute interval corresponds to 0.25 hours for kWh integration
      const pvKwh = Number((pvKw * 0.25).toFixed(1));
      const theoreticalPvKwh = Number((theoreticalPvKw * 0.25).toFixed(1));
      const selfConsumeKwh = Number((selfConsumeKw * 0.25).toFixed(1));
      const feedInKwh = Number(Math.max(0, pvKwh - selfConsumeKwh).toFixed(1));
      const loadKwh = Number((loadKw * 0.25).toFixed(1));
      const storageDischargeKwh =
        storageKw > 0 ? Number((storageKw * 0.25).toFixed(1)) : 0;

      return {
        time: pt.time,
        powerKw: pvKw,
        theoreticalPvKw,
        loadKw,
        selfConsumeKw,
        storageKw,
        storageSoc,
        irradiance: Math.round(pt.irradiance * (site.irradiance / 820)),
        pvKwh,
        theoreticalPvKwh,
        selfConsumeKwh,
        feedInKwh,
        loadKwh,
        storageDischargeKwh,
      };
    });
  }, [site]);

  const siteOrders = useMemo(
    () => workOrders.filter((w) => w.siteId === site.id),
    [workOrders, site.id]
  );

  const storageTodayDischarge = site.storage?.dailyDischargeKwh ?? 0;
  const gridImportTodayKwh = Math.max(
    0,
    Math.round(site.dailyLoadKwh - site.dailyGenKwh * site.selfUseRatio - storageTodayDischarge)
  );
  const pvSubstitutionPct =
    site.dailyLoadKwh > 0
      ? Math.min(
          100,
          ((site.dailyGenKwh * site.selfUseRatio + storageTodayDischarge) /
            site.dailyLoadKwh) *
            100
        )
      : 0;

  const totalTodayRev = todayRev.grossRevenue + (site.storage?.dailyRevenue ?? 0);
  const totalMonthRev = monthRev.grossRevenue + (site.storage?.monthlyRevenue ?? 0);
  const avgMonthUnitPrice =
    site.monthlyGenMwh > 0 ? monthRev.grossRevenue / (site.monthlyGenMwh * 1000) : 0;

  const statusMeta = SITE_STATUS_META[site.status];

  return (
    <div className="flex flex-col lg:flex-row gap-5 items-start">
      <AssetTreePanel
        stations={stations}
        selection={{ type: 'site', siteId: site.id, tenantId: site.tenantId }}
        onSelect={(next) => {
          if (next.type === 'site') {
            onChangeSite(next.siteId);
          }
        }}
        allowAll={false}
        allowTenantSelect={false}
        alarms={alarms}
      />

      <div className="flex-1 min-w-0 w-full space-y-5">
        {/* Station Meta Header */}
        <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2.5 text-xs">
              <button
                type="button"
                onClick={onBackOverview}
                className="inline-flex items-center gap-1 font-medium text-slate-500 hover:text-slate-900"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                返回资产总览
              </button>
              <span className="text-slate-300" aria-hidden="true">/</span>
              <span className="text-sm font-semibold text-slate-900">{site.name}</span>
              <span className="font-num text-slate-500">（{site.code}）</span>
              <span className={`font-medium ${statusMeta.color}`}>{statusMeta.label}</span>
              {site.storage && (
                <span className="font-medium text-teal-700">
                  已配储能 {site.storage.powerKw} kW / {site.storage.capacityKwh} kWh
                </span>
              )}
            </div>

            <div className="text-xs text-slate-500 flex flex-wrap items-center gap-2">
              <span>所属企业：{tenant?.name}</span>
              <span aria-hidden="true">·</span>
              <span>地址：{site.address}</span>
              <span aria-hidden="true">·</span>
              <span>并网日期：{site.commissionDate}</span>
              <span aria-hidden="true">·</span>
              <span>
                合同：{CONTRACT_TYPE_LABEL[contract.type]}（{contract.code}）
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onJumpToTopology}
              className="h-8 px-3 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:border-teal-400 hover:text-teal-700 rounded-md inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Network className="w-3.5 h-3.5" />
              站点拓扑
            </button>
            <button
              type="button"
              onClick={() =>
                onInspectDevice(site.id, site.inverters[0]?.id ?? 'meter-m0')
              }
              className="h-8 px-3 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:border-teal-400 hover:text-teal-700 rounded-md inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Activity className="w-3.5 h-3.5" />
              设备测点
            </button>
            <button
              type="button"
              onClick={() =>
                onQuickDispatch(site.id, `${site.name} 专项运行状态巡检`)
              }
              className="h-8 px-3.5 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-md inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Wrench className="w-3.5 h-3.5" />
              派发巡检
            </button>
          </div>
        </div>

        {/* 5 Core KPI Cards: Generation, Consumption, Revenue, Efficiency, Alarm Status */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">
            {site.storage ? '光储出力与日发电量' : '发电功率与日发电量'}
          </div>
          <div className="font-num text-xl font-semibold text-slate-900 mt-1.5">
            {site.currentPowerKw.toFixed(1)}{' '}
            <span className="text-xs font-normal text-slate-500">kW 光伏</span>
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            日发 <span className="font-num text-slate-700">{site.dailyGenKwh.toLocaleString()}</span> kWh
            {site.storage ? (
              <>
                {' '}· 储能日放 <span className="font-num text-teal-700 font-medium">{site.storage.dailyDischargeKwh.toLocaleString()}</span> kWh
              </>
            ) : (
              <>
                {' '}· <span className="font-num">{site.eqHoursToday.toFixed(2)}</span> h
              </>
            )}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">园区用电与绿电替代</div>
          <div className="font-num text-xl font-semibold text-slate-900 mt-1.5">
            {site.dailyLoadKwh.toLocaleString()}{' '}
            <span className="text-xs font-normal text-slate-500">kWh</span>
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {site.storage ? '光储替代' : '光伏替代'}{' '}
            <span className="font-num text-teal-700 font-medium">{pvSubstitutionPct.toFixed(1)}%</span> ·
            市电 <span className="font-num">{gridImportTodayKwh.toLocaleString()}</span> kWh
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">
            {site.storage ? '当日与本月光储综合收益' : '当日与本月电费收益'}
          </div>
          <div className="font-num text-xl font-semibold text-teal-700 mt-1.5">
            ¥{Math.round(totalTodayRev).toLocaleString()}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            本月 <span className="font-num text-slate-700">¥{(totalMonthRev / 10000).toFixed(2)}</span> 万
            {site.storage && (
              <>
                {' '}· 含储能 <span className="font-num text-teal-700 font-medium">¥{site.storage.dailyRevenue.toLocaleString()}</span>/日
              </>
            )}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">综合效率 PR / 辐照</div>
          <div className="font-num text-xl font-semibold text-slate-900 mt-1.5">
            {site.prPercent.toFixed(1)}%
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            辐照 <span className="font-num">{site.irradiance}</span> W/m² · 气温{' '}
            <span className="font-num">{site.ambientTemp}</span>℃
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">站点告警状态</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span
              className={`font-num text-xl font-semibold ${
                unrecoveredAlarms.length > 0 ? 'text-red-700' : 'text-emerald-700'
              }`}
            >
              {unrecoveredAlarms.length}
            </span>
            <span className="text-xs text-slate-500">条未恢复</span>
          </div>
          <div className="text-[11px] text-slate-500 mt-1 flex items-center gap-1.5">
            <span className="text-red-700 font-num">紧急 {urgentCount}</span>
            <span aria-hidden="true">·</span>
            <span className="text-amber-700 font-num">重要 {importantCount}</span>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => onJumpToSiteAlarms(site.id)}
              className="text-teal-700 hover:underline font-medium"
            >
              明细
            </button>
          </div>
        </div>
      </div>

      {/* Real-Time Animated SVG Running Status & Energy Flow Diagram (Includes Storage / 未配储) */}
      <SiteEnergyFlowDiagram site={site} />

      {/* Full-Width 15-Min Power / Energy Curve with Chart & List Toggle */}
      <div className="bg-white border border-slate-200 rounded-lg p-5">
        <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              {chartTab === 'power'
                ? site.storage
                  ? '单站光储功率、理论发电、SOC 与负荷曲线'
                  : '单站光伏功率、理论发电与园区负荷曲线'
                : site.storage
                ? '单站分时光伏消纳、理论发电量与储能 SOC 监测'
                : '单站分时光伏消纳、理论发电量与园区用电监测'}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {chartTab === 'power'
                ? site.storage
                  ? '15分钟粒度（96点） · 左轴：功率（储能正放负充）(kW) · 右轴：储能 SOC (%) · 绿色高亮区：就地消纳'
                  : '15分钟粒度（96点） · 左轴：功率 (kW) · 绿色高亮区：就地消纳 · 右轴：辐照度 (W/m²)'
                : site.storage
                ? `15分钟粒度（96点） · 左轴：分时电量 (kWh) · 右轴：储能 SOC (%) · 当日消纳率 ${(site.selfUseRatio * 100).toFixed(1)}%`
                : `15分钟粒度（96点，每时段 kWh） · 绿色高亮为光伏自消纳电量（当日消纳率 ${(site.selfUseRatio * 100).toFixed(1)}%）`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {/* Power / Energy Switch */}
            <div className="inline-flex items-center gap-0.5 bg-slate-100 p-0.5 rounded-md">
              {(
                [
                  { id: 'power', label: '功率' },
                  { id: 'energy', label: '电量' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setChartTab(tab.id)}
                  className={`px-3 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                    chartTab === tab.id
                      ? 'bg-white text-teal-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Chart / List View Toggle */}
            <div className="inline-flex items-center gap-0.5 bg-slate-100 p-0.5 rounded-md">
              <button
                type="button"
                onClick={() => setCurveViewMode('chart')}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors inline-flex items-center gap-1 whitespace-nowrap ${
                  curveViewMode === 'chart'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <BarChart3 className="w-3.5 h-3.5" />
                图表
              </button>
              <button
                type="button"
                onClick={() => setCurveViewMode('list')}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors inline-flex items-center gap-1 whitespace-nowrap ${
                  curveViewMode === 'list'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Table2 className="w-3.5 h-3.5" />
                列表
              </button>
            </div>
          </div>
        </div>

        {curveViewMode === 'chart' ? (
          <>
            {(() => {
              const powerItems: LegendItemConfig[] = [
                { key: 'powerKw', label: '光伏发电功率', color: '#0284c7', marker: 'line' },
                { key: 'theoreticalPvKw', label: '光伏理论发电功率', color: '#4f46e5', marker: 'dashed' },
                {
                  key: 'selfConsumeKw',
                  label: '就地消纳部分',
                  color: '#10b981',
                  marker: 'area',
                  labelClassName: 'text-emerald-700 font-medium',
                },
                { key: 'loadKw', label: '园区用电负荷', color: '#f97316', marker: 'line' },
                ...(site.storage
                  ? [
                      { key: 'storageKw', label: '储能充放功率', color: '#7c3aed', marker: 'line' as const },
                      {
                        key: 'storageSoc',
                        label: '储能 SOC (%)',
                        color: '#e11d48',
                        marker: 'line' as const,
                        labelClassName: 'text-rose-700 font-medium',
                      },
                    ]
                  : []),
                { key: 'irradiance', label: '辐照度', color: '#eab308', marker: 'dotted' },
              ];

              const energyItems: LegendItemConfig[] = [
                {
                  key: 'selfConsumeKwh',
                  label: '光伏消纳电量',
                  color: '#10b981',
                  marker: 'bar',
                  labelClassName: 'text-emerald-700 font-medium',
                },
                { key: 'feedInKwh', label: '余电上网电量', color: '#cbd5e1', marker: 'bar' },
                { key: 'theoreticalPvKwh', label: '光伏理论发电量', color: '#4f46e5', marker: 'dashed' },
                ...(site.storage
                  ? [{ key: 'storageDischargeKwh', label: '储能放电量', color: '#7c3aed', marker: 'bar' as const }]
                  : []),
                { key: 'loadKwh', label: '园区用电量', color: '#f97316', marker: 'line' },
                ...(site.storage
                  ? [
                      {
                        key: 'storageSoc',
                        label: '储能 SOC (%)',
                        color: '#e11d48',
                        marker: 'line' as const,
                        labelClassName: 'text-rose-700 font-medium',
                      },
                    ]
                  : []),
              ];

              const activeLegend = chartTab === 'power' ? powerLegend : energyLegend;
              return (
                <InteractiveLegend
                  items={chartTab === 'power' ? powerItems : energyItems}
                  hiddenKeys={activeLegend.hiddenKeys}
                  onToggle={activeLegend.toggle}
                  onReset={activeLegend.reset}
                  showHint
                  className="mb-3"
                />
              );
            })()}

            <div className="h-[310px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                {chartTab === 'power' ? (
                  <ComposedChart
                    data={siteQuarterHourCurve}
                    margin={{ top: 8, right: 8, left: -10, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient id="selfConsumePowerFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#10b981" stopOpacity={0.42} />
                        <stop offset="95%" stopColor="#10b981" stopOpacity={0.08} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis
                      dataKey="time"
                      ticks={QUARTER_HOUR_TICKS}
                      tick={{ fontSize: 11, fill: '#64748b' }}
                      tickLine={false}
                    />
                    <YAxis
                      yAxisId="left"
                      tick={{ fontSize: 11, fill: '#64748b' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    {site.storage ? (
                      <>
                        <YAxis
                          yAxisId="soc"
                          orientation="right"
                          domain={[0, 100]}
                          tickFormatter={(v) => `${v}%`}
                          tick={{ fontSize: 11, fill: '#e11d48' }}
                          axisLine={false}
                          tickLine={false}
                          width={40}
                        />
                        <YAxis yAxisId="irradiance" orientation="right" hide />
                      </>
                    ) : (
                      <YAxis
                        yAxisId="irradiance"
                        orientation="right"
                        tick={{ fontSize: 11, fill: '#94a3b8' }}
                        axisLine={false}
                        tickLine={false}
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
                    <Area
                      yAxisId="left"
                      type="monotone"
                      dataKey="selfConsumeKw"
                      name="就地消纳功率 (kW)"
                      stroke="#10b981"
                      strokeWidth={1.5}
                      fill="url(#selfConsumePowerFill)"
                      isAnimationActive={false}
                      hide={powerLegend.isHidden('selfConsumeKw')}
                    />
                    <Line
                      yAxisId="left"
                      type="monotone"
                      dataKey="powerKw"
                      name="光伏发电功率 (kW)"
                      stroke="#0284c7"
                      strokeWidth={2.2}
                      dot={false}
                      hide={powerLegend.isHidden('powerKw')}
                    />
                    <Line
                      yAxisId="left"
                      type="monotone"
                      dataKey="theoreticalPvKw"
                      name="光伏理论发电功率 (kW)"
                      stroke="#4f46e5"
                      strokeWidth={1.8}
                      strokeDasharray="5 3"
                      dot={false}
                      hide={powerLegend.isHidden('theoreticalPvKw')}
                    />
                    <Line
                      yAxisId="left"
                      type="monotone"
                      dataKey="loadKw"
                      name="园区用电负荷 (kW)"
                      stroke="#f97316"
                      strokeWidth={2}
                      dot={false}
                      hide={powerLegend.isHidden('loadKw')}
                    />
                    {site.storage && (
                      <>
                        <Line
                          yAxisId="left"
                          type="stepAfter"
                          dataKey="storageKw"
                          name="储能充放功率 (kW)"
                          stroke="#7c3aed"
                          strokeWidth={1.8}
                          dot={false}
                          hide={powerLegend.isHidden('storageKw')}
                        />
                        <Line
                          yAxisId="soc"
                          type="monotone"
                          dataKey="storageSoc"
                          name="储能 SOC (%)"
                          stroke="#e11d48"
                          strokeWidth={2}
                          dot={false}
                          hide={powerLegend.isHidden('storageSoc')}
                        />
                      </>
                    )}
                    <Line
                      yAxisId="irradiance"
                      type="monotone"
                      dataKey="irradiance"
                      name="辐照度 (W/m²)"
                      stroke="#eab308"
                      strokeWidth={1.5}
                      strokeDasharray="2 3"
                      dot={false}
                      hide={powerLegend.isHidden('irradiance')}
                    />
                  </ComposedChart>
                ) : (
                  <ComposedChart
                    data={siteQuarterHourCurve}
                    margin={{ top: 8, right: 8, left: -10, bottom: 0 }}
                    barGap={0}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis
                      dataKey="time"
                      ticks={QUARTER_HOUR_TICKS}
                      tick={{ fontSize: 11, fill: '#64748b' }}
                      tickLine={false}
                    />
                    <YAxis
                      yAxisId="left"
                      tick={{ fontSize: 11, fill: '#64748b' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    {site.storage && (
                      <YAxis
                        yAxisId="soc"
                        orientation="right"
                        domain={[0, 100]}
                        tickFormatter={(v) => `${v}%`}
                        tick={{ fontSize: 11, fill: '#e11d48' }}
                        axisLine={false}
                        tickLine={false}
                        width={40}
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
                    <Bar
                      yAxisId="left"
                      dataKey="selfConsumeKwh"
                      name="光伏消纳电量 (kWh)"
                      stackId="pvEnergy"
                      fill="#10b981"
                      maxBarSize={8}
                      radius={[0, 0, 0, 0]}
                      hide={energyLegend.isHidden('selfConsumeKwh')}
                    />
                    <Bar
                      yAxisId="left"
                      dataKey="feedInKwh"
                      name="余电上网电量 (kWh)"
                      stackId="pvEnergy"
                      fill="#cbd5e1"
                      maxBarSize={8}
                      radius={[2, 2, 0, 0]}
                      hide={energyLegend.isHidden('feedInKwh')}
                    />
                    {site.storage && (
                      <Bar
                        yAxisId="left"
                        dataKey="storageDischargeKwh"
                        name="储能放电量 (kWh)"
                        fill="#7c3aed"
                        maxBarSize={5}
                        radius={[2, 2, 0, 0]}
                        hide={energyLegend.isHidden('storageDischargeKwh')}
                      />
                    )}
                    <Line
                      yAxisId="left"
                      type="monotone"
                      dataKey="theoreticalPvKwh"
                      name="光伏理论发电量 (kWh)"
                      stroke="#4f46e5"
                      strokeWidth={1.9}
                      strokeDasharray="5 3"
                      dot={false}
                      hide={energyLegend.isHidden('theoreticalPvKwh')}
                    />
                    <Line
                      yAxisId="left"
                      type="monotone"
                      dataKey="loadKwh"
                      name="园区用电量 (kWh)"
                      stroke="#f97316"
                      strokeWidth={2}
                      dot={false}
                      hide={energyLegend.isHidden('loadKwh')}
                    />
                    {site.storage && (
                      <Line
                        yAxisId="soc"
                        type="monotone"
                        dataKey="storageSoc"
                        name="储能 SOC (%)"
                        stroke="#e11d48"
                        strokeWidth={2}
                        dot={false}
                        hide={energyLegend.isHidden('storageSoc')}
                      />
                    )}
                  </ComposedChart>
                )}
              </ResponsiveContainer>
            </div>
          </>
        ) : (
          <div className="max-h-[346px] overflow-auto border border-slate-200 rounded-md">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
                {chartTab === 'power' ? (
                  <tr>
                    <th className="py-2.5 px-4 whitespace-nowrap">采集时间</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">光伏发电功率 (kW)</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">光伏理论功率 (kW)</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">就地消纳功率 (kW)</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">园区用电负荷 (kW)</th>
                    {site.storage && (
                      <>
                        <th className="py-2.5 px-4 text-right whitespace-nowrap">储能充放功率 (kW)</th>
                        <th className="py-2.5 px-4 text-right whitespace-nowrap">储能 SOC (%)</th>
                      </>
                    )}
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">辐照度 (W/m²)</th>
                  </tr>
                ) : (
                  <tr>
                    <th className="py-2.5 px-4 whitespace-nowrap">统计时段</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">光伏发电量 (kWh)</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">光伏理论发电量 (kWh)</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">光伏消纳电量 (kWh)</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">余电上网电量 (kWh)</th>
                    {site.storage && (
                      <>
                        <th className="py-2.5 px-4 text-right whitespace-nowrap">储能放电量 (kWh)</th>
                        <th className="py-2.5 px-4 text-right whitespace-nowrap">储能 SOC (%)</th>
                      </>
                    )}
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">园区用电量 (kWh)</th>
                  </tr>
                )}
              </thead>
              <tbody className="divide-y divide-slate-100">
                {siteQuarterHourCurve.map((row) =>
                  chartTab === 'power' ? (
                    <tr key={row.time} className="hover:bg-slate-50/70">
                      <td className="py-2 px-4 font-num text-slate-700 whitespace-nowrap">
                        {row.time}
                      </td>
                      <td className="py-2 px-4 text-right font-num font-medium text-sky-700">
                        {row.powerKw.toFixed(1)}
                      </td>
                      <td className="py-2 px-4 text-right font-num text-indigo-700">
                        {row.theoreticalPvKw.toFixed(1)}
                      </td>
                      <td className="py-2 px-4 text-right font-num text-emerald-700">
                        {row.selfConsumeKw.toFixed(1)}
                      </td>
                      <td className="py-2 px-4 text-right font-num text-orange-600 font-medium">
                        {row.loadKw.toFixed(1)}
                      </td>
                      {site.storage && (
                        <>
                          <td className="py-2 px-4 text-right font-num text-violet-700">
                            {row.storageKw > 0 ? `+${row.storageKw.toFixed(1)}` : row.storageKw.toFixed(1)}
                          </td>
                          <td className="py-2 px-4 text-right font-num text-rose-700 font-medium">
                            {row.storageSoc !== null ? `${row.storageSoc.toFixed(1)}%` : '-'}
                          </td>
                        </>
                      )}
                      <td className="py-2 px-4 text-right font-num text-slate-600">
                        {row.irradiance}
                      </td>
                    </tr>
                  ) : (
                    <tr key={row.time} className="hover:bg-slate-50/70">
                      <td className="py-2 px-4 font-num text-slate-700 whitespace-nowrap">
                        {row.time}
                      </td>
                      <td className="py-2 px-4 text-right font-num font-medium text-slate-900">
                        {row.pvKwh.toFixed(1)}
                      </td>
                      <td className="py-2 px-4 text-right font-num text-indigo-700">
                        {row.theoreticalPvKwh.toFixed(1)}
                      </td>
                      <td className="py-2 px-4 text-right font-num text-emerald-700">
                        {row.selfConsumeKwh.toFixed(1)}
                      </td>
                      <td className="py-2 px-4 text-right font-num text-slate-600">
                        {row.feedInKwh.toFixed(1)}
                      </td>
                      {site.storage && (
                        <>
                          <td className="py-2 px-4 text-right font-num text-violet-700">
                            {row.storageDischargeKwh.toFixed(1)}
                          </td>
                          <td className="py-2 px-4 text-right font-num text-rose-700 font-medium">
                            {row.storageSoc !== null ? `${row.storageSoc.toFixed(1)}%` : '-'}
                          </td>
                        </>
                      )}
                      <td className="py-2 px-4 text-right font-num text-orange-600 font-medium">
                        {row.loadKwh.toFixed(1)}
                      </td>
                    </tr>
                  )
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Dedicated Storage Running & Revenue Section (Placed Below Curve Chart) */}
      {site.storage && (
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3.5 border-b border-slate-100">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                储能系统运行工况与峰谷套利收益
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                装机规模 {site.storage.powerKw} kW / {site.storage.capacityKwh} kWh · 两充两放峰谷套利 + 需量协同策略
              </p>
            </div>
            <span className="text-xs font-semibold text-teal-700 font-num">
              当前状态：峰段放电 +{site.storage.currentPowerKw.toFixed(1)} kW
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 pt-4 text-xs">
            <div>
              <div className="text-slate-500">当前荷电状态 SOC</div>
              <div className="font-num text-lg font-semibold text-slate-900 mt-1">
                {site.storage.socPct}%
              </div>
              <div className="w-full h-1.5 bg-slate-100 rounded-full mt-1.5 overflow-hidden">
                <div
                  className="h-full bg-teal-700 rounded-full"
                  style={{ width: `${site.storage.socPct}%` }}
                />
              </div>
            </div>
            <div>
              <div className="text-slate-500">今日充电 / 放电量</div>
              <div className="font-num text-lg font-semibold text-slate-900 mt-1">
                {site.storage.dailyChargeKwh.toLocaleString()} / {site.storage.dailyDischargeKwh.toLocaleString()}
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">kWh（当日）</div>
            </div>
            <div>
              <div className="text-slate-500">本月累计放电量</div>
              <div className="font-num text-lg font-semibold text-slate-900 mt-1">
                {site.storage.monthlyDischargeMwh.toFixed(1)}
                <span className="text-xs font-normal text-slate-500 ml-1">MWh</span>
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                充电 {site.storage.monthlyChargeMwh.toFixed(1)} MWh
              </div>
            </div>
            <div>
              <div className="text-slate-500">系统综合效率</div>
              <div className="font-num text-lg font-semibold text-slate-900 mt-1">
                {site.storage.efficiencyPct.toFixed(1)}%
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                日均循环 {site.storage.cyclesPerDay} 次
              </div>
            </div>
            <div>
              <div className="text-slate-500">今日 / 本月储能收益</div>
              <div className="font-num text-lg font-semibold text-teal-700 mt-1">
                ¥{site.storage.dailyRevenue.toLocaleString()}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                本月 <span className="font-num font-medium text-teal-700">¥{site.storage.monthlyRevenue.toLocaleString()}</span>
              </div>
            </div>
            <div>
              <div className="text-slate-500">本年累计储能收益</div>
              <div className="font-num text-lg font-semibold text-emerald-700 mt-1">
                ¥{(site.storage.yearlyRevenue / 10000).toFixed(2)}万
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5 font-num">
                年放 {site.storage.yearlyDischargeMwh.toFixed(1)} MWh
              </div>
            </div>
          </div>
        </div>
      )}

      {/* PV Inverter Runtime Status Grid */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <h3 className="text-sm font-semibold text-slate-900">
              光伏逆变器运行监控
            </h3>
            <span className="text-xs text-slate-500 font-num">
              逆变器 {site.inverters.length} 台
            </span>
          </div>
        </div>

        {/* Inverter Cards Grid with Direct Telemetry Jump */}
        <div className="p-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
            {site.inverters.map((inv) => {
              const loadRatio = inv.ratedKw > 0 ? (inv.currentKw / inv.ratedKw) * 100 : 0;
              const st = SITE_STATUS_META[inv.status];
              return (
                <div
                  key={inv.id}
                  onClick={() => onInspectDevice(site.id, inv.id)}
                  className="rounded-lg border border-slate-200 bg-white hover:border-teal-500 p-3.5 text-xs transition-colors cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900 font-num">
                      <Cpu className="w-3.5 h-3.5 text-teal-700" />
                      {inv.code}
                    </span>
                    <span className={`font-medium ${st.color}`}>{st.label}</span>
                  </div>
                  <div className="text-[11px] text-slate-400 font-num mt-0.5">
                    {inv.model} · {inv.ratedKw} kW
                  </div>
                  <div className="mt-2.5 pt-2 border-t border-slate-100 grid grid-cols-2 gap-y-1.5 text-[11px]">
                    <div className="text-slate-500">
                      实时功率{' '}
                      <span className="font-num font-semibold text-slate-900">
                        {inv.currentKw.toFixed(1)} kW
                      </span>
                    </div>
                    <div className="text-right text-slate-500">
                      负载率{' '}
                      <span className="font-num font-medium text-slate-800">
                        {loadRatio.toFixed(0)}%
                      </span>
                    </div>
                    <div className="text-slate-500">
                      转换效率{' '}
                      <span className="font-num font-medium text-emerald-700">
                        {inv.efficiency.toFixed(1)}%
                      </span>
                    </div>
                    <div className="text-right text-slate-500">
                      机温{' '}
                      <span className="font-num text-slate-700">
                        {inv.temperature.toFixed(1)}℃
                      </span>
                    </div>
                  </div>
                  <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center justify-between text-[11px]">
                    <span className="text-slate-400 font-num">日发 {inv.dailyKwh} kWh</span>
                    <span className="text-teal-700 font-medium">测点监控 →</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Single-Row Full-Width Monthly Energy & Revenue Breakdown */}
      <div className="bg-white border border-slate-200 rounded-lg p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3.5 border-b border-slate-100">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              {site.storage ? '单站月度光储电量与收益拆解' : '单站月度发用电与收益拆解'}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              合同 {contract.code} · {CONTRACT_TYPE_LABEL[contract.type]} · 结算周期：{contract.billingCycle}
            </p>
          </div>
          <span className="text-xs font-semibold text-teal-700 font-num">
            本月综合总收益：¥{Math.round(totalMonthRev).toLocaleString()}
          </span>
        </div>

        <div
          className={`grid grid-cols-2 sm:grid-cols-3 ${
            site.storage ? 'lg:grid-cols-5' : 'lg:grid-cols-4'
          } gap-4 pt-4 text-xs`}
        >
          <div>
            <div className="text-slate-500">本月光伏发电 / 园区用电</div>
            <div className="font-num text-lg font-semibold text-slate-900 mt-1">
              {site.monthlyGenMwh.toFixed(1)} / {site.monthlyLoadMwh.toFixed(1)}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">MWh（月累计）</div>
          </div>

          <div>
            <div className="text-slate-500">自发自用电费</div>
            <div className="font-num text-lg font-semibold text-slate-900 mt-1">
              ¥{Math.round(monthRev.selfRevenue).toLocaleString()}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5 font-num">
              自用均价 ¥{monthRev.unitSelfPrice.toFixed(3)}/kWh
            </div>
          </div>

          <div>
            <div className="text-slate-500">余电上网电费</div>
            <div className="font-num text-lg font-semibold text-slate-900 mt-1">
              ¥{Math.round(monthRev.gridRevenue).toLocaleString()}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5 font-num">
              上网价 ¥{contract.gridFeedInPrice.toFixed(3)}/kWh
            </div>
          </div>

          {site.storage && (
            <div>
              <div className="text-slate-500">储能峰谷套利收益</div>
              <div className="font-num text-lg font-semibold text-amber-700 mt-1">
                ¥{site.storage.monthlyRevenue.toLocaleString()}
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5 font-num">
                月放电 {site.storage.monthlyDischargeMwh.toFixed(1)} MWh
              </div>
            </div>
          )}

          <div>
            <div className="text-slate-500">光伏综合度电均价</div>
            <div className="font-num text-lg font-semibold text-teal-700 mt-1">
              ¥{avgMonthUnitPrice.toFixed(3)}
              <span className="text-xs font-normal text-slate-500 ml-0.5">/kWh</span>
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5 font-num">
              自消纳率 {(site.selfUseRatio * 100).toFixed(1)}%
            </div>
          </div>
        </div>
      </div>

      {/* Single-Row Full-Width Site Alarm Status & Linked Work Orders */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2.5">
            <h3 className="text-sm font-semibold text-slate-900">本站告警状态</h3>
            <span className="text-xs text-slate-500 font-num">
              未恢复 {unrecoveredAlarms.length} 条 · 紧急 {urgentCount} · 重要 {importantCount}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onJumpToSiteAlarms(site.id)}
            className="text-xs font-medium text-teal-700 hover:underline whitespace-nowrap"
          >
            全部告警日志
          </button>
        </div>

        {siteAlarms.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-400">
            该站点当前运行平稳，无告警记录。
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-slate-500 font-medium">
                  <th className="py-2.5 px-4 whitespace-nowrap">级别</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">告警内容</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">告警设备</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">故障编码</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">发生时间</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">状态</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {siteAlarms.slice(0, 6).map((al) => (
                  <tr key={al.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <span
                        className={
                          al.level === '紧急'
                            ? 'text-red-700 font-semibold'
                            : al.level === '重要'
                            ? 'text-amber-700 font-semibold'
                            : al.level === '普通'
                            ? 'text-teal-700 font-medium'
                            : 'text-slate-500 font-medium'
                        }
                      >
                        {al.level}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 font-medium text-slate-900">
                      {al.title}
                    </td>
                    <td className="py-2.5 px-4 text-slate-700 whitespace-nowrap">
                      {al.deviceName}
                    </td>
                    <td className="py-2.5 px-4 font-num text-slate-500 whitespace-nowrap">
                      {al.faultCode}
                    </td>
                    <td className="py-2.5 px-4 font-num text-slate-500 whitespace-nowrap">
                      {al.occurredAt}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <span
                        className={
                          al.status === '未恢复'
                            ? 'text-red-700 font-medium'
                            : 'text-emerald-700 font-medium'
                        }
                      >
                        {al.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      {al.status === '未恢复' ? (
                        <button
                          type="button"
                          onClick={() => onRecoverAlarms([al.id])}
                          className="text-teal-700 hover:underline font-medium"
                        >
                          恢复
                        </button>
                      ) : (
                        <span className="text-slate-400">已处理</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {siteOrders.length > 0 && (
          <div className="px-5 py-3 border-t border-slate-200 bg-slate-50/50 flex flex-wrap items-center justify-between gap-3 text-xs">
            <span className="font-semibold text-slate-800 whitespace-nowrap">
              关联运维工单（{siteOrders.length}）
            </span>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-slate-600">
              {siteOrders.slice(0, 3).map((wo) => (
                <span key={wo.id} className="inline-flex items-center gap-2">
                  <span className="font-num text-slate-400">{wo.id}</span>
                  <span className="text-slate-800">{wo.title}</span>
                  <span className="font-medium text-teal-700">{wo.status}</span>
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
      </div>
    </div>
  );
};
