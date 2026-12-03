import React, { useMemo, useState } from 'react';
import { ArrowRight, CheckCircle2, Download } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  QUARTER_HOUR_POWER_CURVE,
  TENANTS,
  computeStationRevenue,
} from '../data/demoData';
import { AlarmLog, PVStation, TariffContract } from '../types';
import { ValueAddedBanner } from './ValueAddedBanner';
import { InteractiveLegend, LegendItemConfig, useHiddenSeries } from './InteractiveLegend';

interface CustomReportsProps {
  stations: PVStation[];
  contracts: TariffContract[];
  alarms: AlarmLog[];
  onJumpToReportCenter: () => void;
}

type SampleId =
  | 'investor-audit'
  | 'tenant-reconcile'
  | 'pv-storage-summary'
  | 'om-loss'
  | 'power-balance-daily';

interface SampleReportDef {
  id: SampleId;
  code: string;
  title: string;
  audience: string;
  cycle: string;
  configNote: string;
  description: string;
}

const SAMPLE_REPORTS: SampleReportDef[] = [
  {
    id: 'pv-storage-summary',
    code: '01',
    title: '光储联合收益汇总表',
    audience: '经营管理层',
    cycle: '按月 / 按年下发',
    configNote: '运营端配置光储协同核算逻辑，自动区分光伏电费与储能套利收益',
    description: '将光伏自发自用电费、余电上网电费与储能峰谷套利收益统一归集，清晰呈现各资产包综合营收结构。',
  },
  {
    id: 'investor-audit',
    code: '02',
    title: '资方季度资产收益审计表',
    audience: '资产持有方 / 金融机构',
    cycle: '每季末自动下发',
    configNote: '由平台运营按项目公司口径配置公式并锁定审计字段',
    description: '按项目资产包汇总季度发电达成率、光储综合收益与测算年化回报率，满足投后审计与资金对账。',
  },
  {
    id: 'tenant-reconcile',
    code: '03',
    title: '月度电费结算对账凭证',
    audience: '财务结算部',
    cycle: '每月 2 日自动下发',
    configNote: '由运营管理端绑定各站点电费协议条款并自动适配站点结构树',
    description: '逐站列示自消纳电量、余电上网电量、协议结算单价与本期结算总额，直接作为月度开票与核对依据。',
  },
  {
    id: 'om-loss',
    code: '04',
    title: '跨区域运维效能与告警统计表',
    audience: '区域运维调度中心',
    cycle: '每周一 08:00 下发',
    configNote: '由运营端配置区域组织树及告警统计口径后下发至对应运维大区',
    description: '按电站与区域对比综合效率 PR、未恢复告警数量及站内设备健康度，辅助周例会排障调度。',
  },
  {
    id: 'power-balance-daily',
    code: '05',
    title: '发用电平衡分时日报',
    audience: '能源调度 / 运营复盘',
    cycle: '每日 / 多级表头',
    configNote: '支持配置多级分组表头、多站点横向并列对比与按时间区间纵向展开',
    description: '采用「所选对象 → 一级分组（发电/用电/消纳核算）→ 二级指标」复合表头结构，按时间段作为数据行并置顶合计行。',
  },
];

export const CustomReports: React.FC<CustomReportsProps> = ({
  stations,
  contracts,
  alarms,
  onJumpToReportCenter,
}) => {
  const [selectedSampleId, setSelectedSampleId] = useState<SampleId>('pv-storage-summary');
  const [balancePeriod, setBalancePeriod] = useState<'day' | 'month'>('day');
  const [balanceInterval, setBalanceInterval] = useState<'1h' | '2h'>('1h');
  const chartLegend = useHiddenSeries();

  const contractMap = useMemo(
    () => Object.fromEntries(contracts.map((c) => [c.id, c])),
    [contracts]
  );
  const tenantMap = useMemo(
    () => Object.fromEntries(TENANTS.map((t) => [t.id, t])),
    []
  );

  const activeSample =
    SAMPLE_REPORTS.find((s) => s.id === selectedSampleId) ?? SAMPLE_REPORTS[0];

  const tenantRows = useMemo(() => {
    return TENANTS.map((t, idx) => {
      const tSites = stations.filter((s) => s.tenantId === t.id);
      const capKw = tSites.reduce((a, s) => a + s.capacityKw, 0);
      const monthlyGenMwh = tSites.reduce((a, s) => a + s.monthlyGenMwh, 0);
      let pvGross = 0;
      let pvSelfRev = 0;
      let pvGridRev = 0;
      let storageDischarge = 0;
      let storageRev = 0;

      tSites.forEach((s) => {
        const c = contractMap[s.contractId] ?? contracts[0];
        const r = computeStationRevenue(s.monthlyGenMwh * 1000, s.selfUseRatio, c);
        pvGross += r.grossRevenue;
        pvSelfRev += r.selfRevenue;
        pvGridRev += r.gridRevenue;
        if (s.storage) {
          storageDischarge += s.storage.monthlyDischargeMwh;
          storageRev += s.storage.monthlyRevenue;
        }
      });

      const unrecovered = alarms.filter(
        (a) => a.tenantId === t.id && a.status === '未恢复'
      ).length;

      const quarterlyGenMwh = monthlyGenMwh * 2.92;
      const quarterlyPvGross = pvGross * 2.92;
      const quarterlyGross = (pvGross + storageRev) * 2.92;
      const targetReachPct = [103.4, 98.6, 101.8, 94.2][idx % 4];
      const annualizedIrrPct = [11.8, 10.6, 12.4, 9.7][idx % 4];

      return {
        tenant: t,
        shortName: t.name.slice(0, 4),
        siteCount: tSites.length,
        capKw,
        monthlyGenMwh,
        quarterlyGenMwh,
        pvGross,
        pvSelfRev,
        pvGridRev,
        storageDischarge,
        storageRev,
        totalGross: pvGross + storageRev,
        quarterlyPvGross,
        quarterlyGross,
        targetReachPct,
        annualizedIrrPct,
        unrecovered,
      };
    });
  }, [stations, contractMap, contracts, alarms]);

  const siteRows = useMemo(() => {
    return stations.map((s) => {
      const c = contractMap[s.contractId] ?? contracts[0];
      const r = computeStationRevenue(s.monthlyGenMwh * 1000, s.selfUseRatio, c);
      const storageRev = s.storage?.monthlyRevenue ?? 0;
      const unrecovered = alarms.filter(
        (a) => a.siteId === s.id && a.status === '未恢复'
      ).length;
      return {
        site: s,
        shortName: s.name.replace(/屋顶光伏|分布式光伏|光储电站|光伏电站/g, '').slice(0, 6),
        tenantName: tenantMap[s.tenantId]?.name ?? '-',
        contractCode: c.code,
        unitPrice: r.unitSelfPrice,
        selfMwh: s.monthlyGenMwh * s.selfUseRatio,
        feedInMwh: s.monthlyGenMwh * (1 - s.selfUseRatio),
        selfRev: r.selfRevenue,
        gridRev: r.gridRevenue,
        pvGross: r.grossRevenue,
        storageRev,
        totalGross: r.grossRevenue + storageRev,
        unrecovered,
      };
    });
  }, [stations, contractMap, contracts, alarms, tenantMap]);

  const chartSets = useMemo(() => {
    const pvStorage = tenantRows.map((r) => ({
      name: r.shortName,
      fullName: r.tenant.name,
      自发自用电费: Number((r.pvSelfRev / 10000).toFixed(2)),
      余电上网电费: Number((r.pvGridRev / 10000).toFixed(2)),
      储能收益: Number((r.storageRev / 10000).toFixed(2)),
    }));
    const investorAudit = tenantRows.map((r) => ({
      name: r.shortName,
      fullName: r.tenant.name,
      季度光伏收益: Number((r.quarterlyPvGross / 10000).toFixed(2)),
      季度综合收益: Number((r.quarterlyGross / 10000).toFixed(2)),
    }));
    const reconcile = siteRows.map((r) => ({
      name: r.shortName,
      fullName: r.site.name,
      自消纳电量: Number(r.selfMwh.toFixed(1)),
      余电上网电量: Number(r.feedInMwh.toFixed(1)),
    }));
    const om = siteRows.map((r) => ({
      name: r.shortName,
      fullName: r.site.name,
      综合效率PR: Number(r.site.prPercent.toFixed(1)),
      status: r.site.status,
    }));
    return { pvStorage, investorAudit, reconcile, om };
  }, [tenantRows, siteRows]);

  // Multi-level grouped header time-series report data (Case 05: 发用电平衡分时日报)
  const balanceSites = useMemo(() => {
    const primary = stations[0];
    const secondary = stations.find((s) => s.id === 's-1') ?? stations[1] ?? stations[0];
    return [primary, secondary].filter(Boolean);
  }, [stations]);

  const balanceReport = useMemo(() => {
    const loadIntegral =
      QUARTER_HOUR_POWER_CURVE.reduce((acc, pt) => acc + pt.loadFactor * 0.25, 0) || 17;

    interface SiteSlotMetrics {
      pvGenKwh: number;
      feedInKwh: number;
      totalLoadKwh: number;
      gridImportKwh: number;
      selfUseKwh: number;
      selfUseRatePct: number | null;
    }

    interface TimeBalanceRow {
      timeLabel: string;
      shortLabel: string;
      sites: SiteSlotMetrics[];
    }

    const rows: TimeBalanceRow[] = [];

    if (balancePeriod === 'day') {
      const stepHours = balanceInterval === '1h' ? 1 : 2;
      const stepPoints = stepHours * 4;
      for (let startIdx = 0; startIdx < 96; startIdx += stepPoints) {
        const startHour = Math.floor((startIdx * 15) / 60);
        const endHour = startHour + stepHours;
        const hhStart = String(startHour).padStart(2, '0');
        const hhEnd = String(endHour).padStart(2, '0');
        const slice = QUARTER_HOUR_POWER_CURVE.slice(startIdx, startIdx + stepPoints);

        const siteMetrics = balanceSites.map((s, sIdx) => {
          const ratio = s.capacityKw / 16000;
          const loadBase = s.dailyLoadKwh / loadIntegral;
          const rawPvKwh = slice.reduce((acc, pt) => acc + pt.powerKw * ratio * 0.25, 0);
          const rawLoadKwh = slice.reduce((acc, pt) => acc + loadBase * pt.loadFactor * 0.25, 0);

          const pvGenKwh = Number(rawPvKwh.toFixed(2));
          const slotSelfFactor = Math.min(
            0.96,
            Math.max(0.68, s.selfUseRatio + Math.sin((startHour + sIdx * 2) * 0.45) * 0.05)
          );
          const selfUseKwh = Number(Math.min(pvGenKwh * slotSelfFactor, rawLoadKwh).toFixed(2));
          const feedInKwh = Number(Math.max(0, pvGenKwh - selfUseKwh).toFixed(2));
          const totalLoadKwh = Number(Math.max(rawLoadKwh, selfUseKwh + 8).toFixed(2));
          const gridImportKwh = Number(Math.max(0, totalLoadKwh - selfUseKwh).toFixed(2));
          const selfUseRatePct =
            pvGenKwh > 0 ? Number(((selfUseKwh / pvGenKwh) * 100).toFixed(2)) : null;

          return {
            pvGenKwh,
            feedInKwh,
            totalLoadKwh,
            gridImportKwh,
            selfUseKwh,
            selfUseRatePct,
          };
        });

        rows.push({
          timeLabel: `2026-11-30 ${hhStart}:00~${hhEnd}:00`,
          shortLabel: `${hhStart}:00`,
          sites: siteMetrics,
        });
      }
    } else {
      for (let day = 1; day <= 30; day++) {
        const dd = String(day).padStart(2, '0');
        const weatherFactor = 0.84 + Math.sin(day * 0.65) * 0.14 + Math.cos(day * 0.31) * 0.08;
        const loadVar = 0.94 + Math.cos(day * 0.5) * 0.08;

        const siteMetrics = balanceSites.map((s, sIdx) => {
          const pvGenKwh = Number((s.dailyGenKwh * weatherFactor * (1 + sIdx * 0.02)).toFixed(2));
          const totalLoadKwh = Number((s.dailyLoadKwh * loadVar).toFixed(2));
          const dayRatio = Math.min(
            0.96,
            Math.max(0.7, s.selfUseRatio + Math.sin(day * 0.4 + sIdx) * 0.04)
          );
          const selfUseKwh = Number(Math.min(pvGenKwh * dayRatio, totalLoadKwh).toFixed(2));
          const feedInKwh = Number(Math.max(0, pvGenKwh - selfUseKwh).toFixed(2));
          const gridImportKwh = Number(Math.max(0, totalLoadKwh - selfUseKwh).toFixed(2));
          const selfUseRatePct =
            pvGenKwh > 0 ? Number(((selfUseKwh / pvGenKwh) * 100).toFixed(2)) : null;

          return {
            pvGenKwh,
            feedInKwh,
            totalLoadKwh,
            gridImportKwh,
            selfUseKwh,
            selfUseRatePct,
          };
        });

        rows.push({
          timeLabel: `2026-11-${dd}`,
          shortLabel: `11-${dd}`,
          sites: siteMetrics,
        });
      }
    }

    const totals: SiteSlotMetrics[] = balanceSites.map((_, sIdx) => {
      const pvGenKwh = Number(
        rows.reduce((acc, r) => acc + r.sites[sIdx].pvGenKwh, 0).toFixed(2)
      );
      const feedInKwh = Number(
        rows.reduce((acc, r) => acc + r.sites[sIdx].feedInKwh, 0).toFixed(2)
      );
      const totalLoadKwh = Number(
        rows.reduce((acc, r) => acc + r.sites[sIdx].totalLoadKwh, 0).toFixed(2)
      );
      const gridImportKwh = Number(
        rows.reduce((acc, r) => acc + r.sites[sIdx].gridImportKwh, 0).toFixed(2)
      );
      const selfUseKwh = Number(
        rows.reduce((acc, r) => acc + r.sites[sIdx].selfUseKwh, 0).toFixed(2)
      );
      const selfUseRatePct =
        pvGenKwh > 0 ? Number(((selfUseKwh / pvGenKwh) * 100).toFixed(2)) : 0;
      return {
        pvGenKwh,
        feedInKwh,
        totalLoadKwh,
        gridImportKwh,
        selfUseKwh,
        selfUseRatePct,
      };
    });

    const chartData = rows.map((r) => ({
      name: r.shortLabel,
      fullName: r.timeLabel,
      光伏自用电量: r.sites[0]?.selfUseKwh ?? 0,
      余电上网电量: r.sites[0]?.feedInKwh ?? 0,
      市电下网电量: r.sites[0]?.gridImportKwh ?? 0,
    }));

    return { rows, totals, chartData };
  }, [balanceSites, balancePeriod, balanceInterval]);

  const handleExportBalanceCsv = () => {
    const row1 = ['所选对象'];
    const row2 = ['时间/统计值'];
    const row3 = [''];
    balanceSites.forEach((s) => {
      row1.push(s.name, '', '', '', '', '');
      row2.push('发电', '', '用电', '', '消纳核算', '');
      row3.push(
        '光伏发电量(kWh)',
        '余电上网电量(kWh)',
        '总用电量(kWh)',
        '市电下网电量(kWh)',
        '光伏自用电量(kWh)',
        '自消纳率(%)'
      );
    });
    const sumLine = [
      '合计',
      ...balanceReport.totals.flatMap((m) => [
        m.pvGenKwh.toFixed(2),
        m.feedInKwh.toFixed(2),
        m.totalLoadKwh.toFixed(2),
        m.gridImportKwh.toFixed(2),
        m.selfUseKwh.toFixed(2),
        m.selfUseRatePct !== null ? m.selfUseRatePct.toFixed(2) : '-',
      ]),
    ];
    const dataLines = balanceReport.rows.map((r) => [
      `"${r.timeLabel}"`,
      ...r.sites.flatMap((m) => [
        m.pvGenKwh.toFixed(2),
        m.feedInKwh.toFixed(2),
        m.totalLoadKwh.toFixed(2),
        m.gridImportKwh.toFixed(2),
        m.selfUseKwh.toFixed(2),
        m.selfUseRatePct !== null ? m.selfUseRatePct.toFixed(2) : '-',
      ]),
    ]);
    const csv = [row1, row2, row3, sumLine, ...dataLines].map((r) => r.join(',')).join('\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `发用电平衡${balancePeriod === 'day' ? '日报' : '月报'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <ValueAddedBanner
        serviceName="定制报表"
        pricingHint="按报表模板与下发频率定制"
        description=""
        actionLabel="申请定制"
      />

      {/* Top-to-Bottom Stacked Layout: Sample Cases (Top) -> Chart & Table Preview (Bottom) */}
      <div className="space-y-5">
        {/* Top: Sample Report Case Cards */}
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div className="flex items-center gap-3">
              <h3 className="text-sm font-semibold text-slate-900">
                定制报表模板
              </h3>
              <span className="text-xs text-slate-500">
                当前：<span className="font-semibold text-teal-700">{activeSample.title}</span>
              </span>
            </div>
            <button
              type="button"
              onClick={onJumpToReportCenter}
              className="text-xs font-medium text-teal-700 hover:underline inline-flex items-center gap-1 whitespace-nowrap"
            >
              标准系统报表
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3.5">
            {SAMPLE_REPORTS.map((item) => {
              const active = item.id === selectedSampleId;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSelectedSampleId(item.id)}
                  className={`relative overflow-hidden text-left rounded-lg p-4 transition-all cursor-pointer flex flex-col justify-between min-h-[132px] ${
                    active
                      ? 'bg-teal-50/75 border-2 border-teal-700 shadow-sm ring-2 ring-teal-700/15'
                      : 'bg-white border border-slate-200 hover:border-teal-300 hover:bg-slate-50/70'
                  }`}
                >
                  {/* Top Active Accent Bar */}
                  <span
                    className={`absolute top-0 left-0 right-0 h-1 transition-colors ${
                      active ? 'bg-teal-700' : 'bg-transparent'
                    }`}
                    aria-hidden="true"
                  />

                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`font-num text-[11px] font-semibold px-1.5 py-0.5 rounded ${
                          active
                            ? 'bg-teal-700 text-white'
                            : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        案例 {item.code}
                      </span>
                      {active ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          当前预览
                        </span>
                      ) : (
                        <span className="text-[11px] text-slate-400">{item.cycle}</span>
                      )}
                    </div>

                    <div
                      className={`text-sm font-semibold mt-2.5 leading-snug ${
                        active ? 'text-teal-950' : 'text-slate-900'
                      }`}
                    >
                      {item.title}
                    </div>
                  </div>

                  <div className="mt-3 pt-2.5 border-t border-slate-200/70 flex items-center justify-between gap-2 text-[11px]">
                    <span className={active ? 'text-teal-800 font-medium' : 'text-slate-500'}>
                      面向：{item.audience}
                    </span>
                    {active && (
                      <span className="text-teal-700 font-medium shrink-0">{item.cycle}</span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Bottom: Full-Width Chart + Read-Only Report Table Preview */}
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="font-num text-[11px] font-semibold px-1.5 py-0.5 rounded bg-teal-700 text-white">
                  模板 {activeSample.code}
                </span>
                <h3 className="text-sm font-semibold text-slate-900">
                  {activeSample.title}
                </h3>
              </div>
              <span className="text-xs text-slate-500">
                下发周期：{activeSample.cycle}
              </span>
            </div>
          </div>

          {/* Time-Series Period Controls (Only for Case 05: 发用电平衡分时日报) */}
          {selectedSampleId === 'power-balance-daily' && (
            <div className="px-5 py-3 bg-slate-50/70 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-2">
                  <span className="text-slate-500">统计周期</span>
                  <div className="inline-flex items-center gap-0.5 bg-white border border-slate-200 p-0.5 rounded-md">
                    {(
                      [
                        { id: 'day', label: '日' },
                        { id: 'month', label: '月' },
                      ] as const
                    ).map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setBalancePeriod(p.id)}
                        className={`px-2.5 py-1 font-medium rounded transition-colors ${
                          balancePeriod === p.id
                            ? 'bg-teal-700 text-white'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="h-8 px-3 bg-white border border-slate-200 rounded-md inline-flex items-center font-num text-slate-700">
                  {balancePeriod === 'day'
                    ? '2026-11-30 00:00 — 2026-11-30 24:00'
                    : '2026-11-01 — 2026-11-30'}
                </div>

                {balancePeriod === 'day' && (
                  <div className="flex items-center gap-2">
                    <span className="text-slate-500">数据间隔</span>
                    <select
                      value={balanceInterval}
                      onChange={(e) => setBalanceInterval(e.target.value as '1h' | '2h')}
                      className="h-8 border border-slate-200 rounded-md px-2.5 bg-white text-slate-800 focus:outline-none focus:border-teal-600"
                    >
                      <option value="1h">1小时</option>
                      <option value="2h">2小时</option>
                    </select>
                  </div>
                )}

                <span className="text-slate-400 font-num">
                  数据周期：{balancePeriod === 'day' ? '日报' : '月报'} · 数据粒度：
                  {balancePeriod === 'day' ? (balanceInterval === '1h' ? '1小时' : '2小时') : '1日'} · 共{' '}
                  {balanceReport.rows.length} 行数据
                </span>
              </div>

              <button
                type="button"
                onClick={handleExportBalanceCsv}
                className="h-8 px-3.5 bg-teal-700 hover:bg-teal-800 text-white font-medium rounded-md inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                导出报表
              </button>
            </div>
          )}

          {/* Case-Specific Summary Chart */}
          <div className="p-5 border-b border-slate-200">
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-semibold text-slate-800">
                {selectedSampleId === 'pv-storage-summary' && '各企业资产包光储收益构成对比'}
                {selectedSampleId === 'investor-audit' && '各项目资产包季度光伏与光储综合收益对比'}
                {selectedSampleId === 'tenant-reconcile' && '各电站月度自消纳电量与余电上网结构'}
                {selectedSampleId === 'om-loss' && '各电站综合效率 PR 对比分析'}
                {selectedSampleId === 'power-balance-daily' &&
                  `${balanceSites[0]?.name ?? ''} 分时发用电平衡结构（${balancePeriod === 'day' ? '日报' : '月报'}）`}
              </span>
              <span className="text-[11px] text-slate-400">
                {selectedSampleId === 'pv-storage-summary' || selectedSampleId === 'investor-audit'
                  ? '单位：万元'
                  : selectedSampleId === 'tenant-reconcile'
                  ? '单位：MWh'
                  : selectedSampleId === 'power-balance-daily'
                  ? '单位：kWh'
                  : '单位：%'}
              </span>
            </div>

            {(() => {
              const legendItems: LegendItemConfig[] =
                selectedSampleId === 'pv-storage-summary'
                  ? [
                      { key: '自发自用电费', label: '自发自用电费', color: '#0F766E', marker: 'bar' },
                      { key: '余电上网电费', label: '余电上网电费', color: '#94A3B8', marker: 'bar' },
                      { key: '储能收益', label: '储能收益', color: '#D97706', marker: 'bar' },
                    ]
                  : selectedSampleId === 'investor-audit'
                  ? [
                      { key: '季度光伏收益', label: '季度光伏收益', color: '#0284C7', marker: 'bar' },
                      { key: '季度综合收益', label: '季度综合收益', color: '#0F766E', marker: 'bar' },
                    ]
                  : selectedSampleId === 'tenant-reconcile'
                  ? [
                      { key: '自消纳电量', label: '自消纳电量', color: '#10B981', marker: 'bar' },
                      { key: '余电上网电量', label: '余电上网电量', color: '#94A3B8', marker: 'bar' },
                    ]
                  : selectedSampleId === 'om-loss'
                  ? [
                      { key: 'om:normal', label: '正常运行', color: '#0F766E', marker: 'bar' },
                      { key: 'om:warning', label: '预警降额', color: '#D97706', marker: 'bar' },
                      { key: 'om:fault', label: '故障告警', color: '#DC2626', marker: 'bar' },
                      { key: 'om:offline', label: '通信离线', color: '#94A3B8', marker: 'bar' },
                    ]
                  : [
                      { key: '光伏自用电量', label: '光伏自用电量', color: '#10B981', marker: 'bar' },
                      { key: '余电上网电量', label: '余电上网电量', color: '#0284C7', marker: 'bar' },
                      { key: '市电下网电量', label: '市电下网电量', color: '#F97316', marker: 'bar' },
                    ];

              return (
                <InteractiveLegend
                  items={legendItems}
                  hiddenKeys={chartLegend.hiddenKeys}
                  onToggle={chartLegend.toggle}
                  onReset={chartLegend.reset}
                  showHint
                  className="mb-3"
                />
              );
            })()}

            <div className="h-[240px]">
              <ResponsiveContainer width="100%" height="100%">
                {selectedSampleId === 'pv-storage-summary' ? (
                  <BarChart data={chartSets.pvStorage} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={{ stroke: '#e2e8f0' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={false} />
                    <Tooltip
                      labelFormatter={(_, payload) => payload?.[0]?.payload?.fullName ?? ''}
                      formatter={(val, name) => [`¥${Number(val ?? 0).toFixed(2)} 万元`, String(name)]}
                      contentStyle={{ backgroundColor: '#ffffff', borderColor: '#cbd5e1', borderRadius: '6px', fontSize: '12px' }}
                    />
                    <Bar dataKey="自发自用电费" stackId="gross" fill="#0F766E" barSize={32} radius={[0, 0, 0, 0]} hide={chartLegend.isHidden('自发自用电费')} />
                    <Bar dataKey="余电上网电费" stackId="gross" fill="#94A3B8" barSize={32} radius={[0, 0, 0, 0]} hide={chartLegend.isHidden('余电上网电费')} />
                    <Bar dataKey="储能收益" stackId="gross" fill="#D97706" barSize={32} radius={[3, 3, 0, 0]} hide={chartLegend.isHidden('储能收益')} />
                  </BarChart>
                ) : selectedSampleId === 'investor-audit' ? (
                  <BarChart data={chartSets.investorAudit} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={{ stroke: '#e2e8f0' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={false} />
                    <Tooltip
                      labelFormatter={(_, payload) => payload?.[0]?.payload?.fullName ?? ''}
                      formatter={(val, name) => [`¥${Number(val ?? 0).toFixed(2)} 万元`, String(name)]}
                      contentStyle={{ backgroundColor: '#ffffff', borderColor: '#cbd5e1', borderRadius: '6px', fontSize: '12px' }}
                    />
                    <Bar dataKey="季度光伏收益" fill="#0284C7" barSize={34} radius={[3, 3, 0, 0]} hide={chartLegend.isHidden('季度光伏收益')} />
                    <Bar dataKey="季度综合收益" fill="#0F766E" barSize={34} radius={[3, 3, 0, 0]} hide={chartLegend.isHidden('季度综合收益')} />
                  </BarChart>
                ) : selectedSampleId === 'tenant-reconcile' ? (
                  <BarChart data={chartSets.reconcile} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={{ stroke: '#e2e8f0' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={false} />
                    <Tooltip
                      labelFormatter={(_, payload) => payload?.[0]?.payload?.fullName ?? ''}
                      formatter={(val, name) => [`${Number(val ?? 0).toFixed(1)} MWh`, String(name)]}
                      contentStyle={{ backgroundColor: '#ffffff', borderColor: '#cbd5e1', borderRadius: '6px', fontSize: '12px' }}
                    />
                    <Bar dataKey="自消纳电量" stackId="energy" fill="#10B981" barSize={28} hide={chartLegend.isHidden('自消纳电量')} />
                    <Bar dataKey="余电上网电量" stackId="energy" fill="#94A3B8" barSize={28} radius={[3, 3, 0, 0]} hide={chartLegend.isHidden('余电上网电量')} />
                  </BarChart>
                ) : selectedSampleId === 'om-loss' ? (
                  <BarChart
                    data={chartSets.om.filter((entry) => !chartLegend.isHidden(`om:${entry.status}`))}
                    margin={{ top: 8, right: 16, left: 0, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={{ stroke: '#e2e8f0' }} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={false} />
                    <Tooltip
                      labelFormatter={(_, payload) => payload?.[0]?.payload?.fullName ?? ''}
                      formatter={(val) => [`${Number(val ?? 0).toFixed(1)}%`, '综合效率 PR']}
                      contentStyle={{ backgroundColor: '#ffffff', borderColor: '#cbd5e1', borderRadius: '6px', fontSize: '12px' }}
                    />
                    <Bar dataKey="综合效率PR" name="综合效率 PR" barSize={28} radius={[3, 3, 0, 0]}>
                      {chartSets.om
                        .filter((entry) => !chartLegend.isHidden(`om:${entry.status}`))
                        .map((entry, idx) => {
                          const fill =
                            entry.status === 'fault'
                              ? '#DC2626'
                              : entry.status === 'warning'
                              ? '#D97706'
                              : entry.status === 'offline'
                              ? '#94A3B8'
                              : '#0F766E';
                          return <Cell key={idx} fill={fill} />;
                        })}
                    </Bar>
                  </BarChart>
                ) : (
                  <BarChart data={balanceReport.chartData} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={{ stroke: '#e2e8f0' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={false} />
                    <Tooltip
                      labelFormatter={(_, payload) => payload?.[0]?.payload?.fullName ?? ''}
                      formatter={(val, name) => [`${Number(val ?? 0).toFixed(2)} kWh`, String(name)]}
                      contentStyle={{ backgroundColor: '#ffffff', borderColor: '#cbd5e1', borderRadius: '6px', fontSize: '12px' }}
                    />
                    <Bar dataKey="光伏自用电量" stackId="gen" fill="#10B981" maxBarSize={18} hide={chartLegend.isHidden('光伏自用电量')} />
                    <Bar dataKey="余电上网电量" stackId="gen" fill="#0284C7" maxBarSize={18} radius={[2, 2, 0, 0]} hide={chartLegend.isHidden('余电上网电量')} />
                    <Bar dataKey="市电下网电量" fill="#F97316" maxBarSize={14} radius={[2, 2, 0, 0]} hide={chartLegend.isHidden('市电下网电量')} />
                  </BarChart>
                )}
              </ResponsiveContainer>
            </div>
          </div>

          {/* Full-Width Report Table */}
          <div className="overflow-x-auto">
            {selectedSampleId === 'pv-storage-summary' && (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500 font-medium">
                    <th className="py-2.5 px-4">企业资产包</th>
                    <th className="py-2.5 px-4 text-right">装机 (kW)</th>
                    <th className="py-2.5 px-4 text-right">月发电 (MWh)</th>
                    <th className="py-2.5 px-4 text-right">储能放电 (MWh)</th>
                    <th className="py-2.5 px-4 text-right">自发自用电费 (元)</th>
                    <th className="py-2.5 px-4 text-right">余电上网电费 (元)</th>
                    <th className="py-2.5 px-4 text-right">储能收益 (元)</th>
                    <th className="py-2.5 px-4 text-right">综合总收益 (元)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {tenantRows.map((row) => (
                    <tr key={row.tenant.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{row.tenant.name}</div>
                        <div className="text-[11px] text-slate-400">
                          {row.tenant.region} · {row.siteCount} 座电站
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right font-num text-slate-700">
                        {row.capKw.toLocaleString()}
                      </td>
                      <td className="py-3 px-4 text-right font-num text-slate-800">
                        {row.monthlyGenMwh.toFixed(1)}
                      </td>
                      <td className="py-3 px-4 text-right font-num text-teal-700">
                        {row.storageDischarge > 0 ? row.storageDischarge.toFixed(1) : '-'}
                      </td>
                      <td className="py-3 px-4 text-right font-num text-slate-700">
                        {Math.round(row.pvSelfRev).toLocaleString()}
                      </td>
                      <td className="py-3 px-4 text-right font-num text-slate-600">
                        {Math.round(row.pvGridRev).toLocaleString()}
                      </td>
                      <td className="py-3 px-4 text-right font-num text-amber-700">
                        {row.storageRev > 0 ? Math.round(row.storageRev).toLocaleString() : '-'}
                      </td>
                      <td className="py-3 px-4 text-right font-num font-semibold text-slate-900">
                        {Math.round(row.totalGross).toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {selectedSampleId === 'investor-audit' && (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500 font-medium">
                    <th className="py-2.5 px-4">项目公司 / 资产包</th>
                    <th className="py-2.5 px-4 text-right">装机规模 (kW)</th>
                    <th className="py-2.5 px-4 text-right">季度发电量 (MWh)</th>
                    <th className="py-2.5 px-4 text-right">计划达成率</th>
                    <th className="py-2.5 px-4 text-right">季度光伏收益 (万元)</th>
                    <th className="py-2.5 px-4 text-right">季度综合收益 (万元)</th>
                    <th className="py-2.5 px-4 text-right">测算年化回报率</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {tenantRows.map((row) => (
                    <tr key={row.tenant.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{row.tenant.name}</div>
                        <div className="text-[11px] text-slate-400">
                          {row.tenant.region} · {row.siteCount} 座电站
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right font-num text-slate-700">
                        {row.capKw.toLocaleString()}
                      </td>
                      <td className="py-3 px-4 text-right font-num text-slate-800">
                        {row.quarterlyGenMwh.toFixed(1)}
                      </td>
                      <td
                        className={`py-3 px-4 text-right font-num font-medium ${
                          row.targetReachPct >= 100 ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {row.targetReachPct.toFixed(1)}%
                      </td>
                      <td className="py-3 px-4 text-right font-num text-slate-700">
                        {(row.quarterlyPvGross / 10000).toFixed(2)}
                      </td>
                      <td className="py-3 px-4 text-right font-num font-semibold text-teal-700">
                        {(row.quarterlyGross / 10000).toFixed(2)}
                      </td>
                      <td className="py-3 px-4 text-right font-num text-slate-700">
                        {row.annualizedIrrPct.toFixed(1)}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {selectedSampleId === 'tenant-reconcile' && (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500 font-medium">
                    <th className="py-2.5 px-4">电站 / 合同编号</th>
                    <th className="py-2.5 px-4 text-right">自消纳 (MWh)</th>
                    <th className="py-2.5 px-4 text-right">余电上网 (MWh)</th>
                    <th className="py-2.5 px-4 text-right">协议自用单价</th>
                    <th className="py-2.5 px-4 text-right">光伏电费 (元)</th>
                    <th className="py-2.5 px-4 text-right">本期结算总额 (元)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {siteRows.map((row) => (
                    <tr key={row.site.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-slate-900">{row.site.name}</div>
                        <div className="text-[11px] text-slate-400">
                          {row.tenantName} · {row.contractCode}
                        </div>
                      </td>
                      <td className="py-2.5 px-4 text-right font-num text-slate-800">
                        {row.selfMwh.toFixed(1)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-num text-slate-600">
                        {row.feedInMwh.toFixed(1)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-num text-slate-700">
                        ¥{row.unitPrice.toFixed(3)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-num text-slate-800">
                        {Math.round(row.pvGross).toLocaleString()}
                      </td>
                      <td className="py-2.5 px-4 text-right font-num font-semibold text-teal-700">
                        {Math.round(row.totalGross).toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {selectedSampleId === 'om-loss' && (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500 font-medium">
                    <th className="py-2.5 px-4">电站名称 / 区域</th>
                    <th className="py-2.5 px-4 text-right">装机 (kW)</th>
                    <th className="py-2.5 px-4 text-right">综合效率 PR</th>
                    <th className="py-2.5 px-4 text-right">未恢复告警 (条)</th>
                    <th className="py-2.5 px-4">运行评级</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {siteRows.map((row) => (
                    <tr key={row.site.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-slate-900">{row.site.name}</div>
                        <div className="text-[11px] text-slate-400">{row.site.region}</div>
                      </td>
                      <td className="py-2.5 px-4 text-right font-num text-slate-700">
                        {row.site.capacityKw.toLocaleString()}
                      </td>
                      <td className="py-2.5 px-4 text-right font-num font-medium text-slate-900">
                        {row.site.prPercent.toFixed(1)}%
                      </td>
                      <td
                        className={`py-2.5 px-4 text-right font-num font-semibold ${
                          row.unrecovered > 0 ? 'text-red-700' : 'text-emerald-700'
                        }`}
                      >
                        {row.unrecovered}
                      </td>
                      <td className="py-2.5 px-4">
                        <span
                          className={
                            row.site.status === 'normal'
                              ? 'text-emerald-700 font-medium'
                              : row.site.status === 'offline'
                              ? 'text-slate-500 font-medium'
                              : 'text-red-700 font-medium'
                          }
                        >
                          {row.site.status === 'normal'
                            ? '运行优良'
                            : row.site.status === 'offline'
                            ? '待恢复通信'
                            : '重点消缺'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {selectedSampleId === 'power-balance-daily' && (
              <div className="max-h-[440px] overflow-auto">
                <table className="w-full min-w-[1120px] border-collapse text-xs">
                  <thead className="sticky top-0 z-20 bg-slate-50">
                    {/* Banner Header Row */}
                    <tr className="border-b border-slate-200 bg-slate-50/95">
                      <th
                        colSpan={1 + balanceSites.length * 6}
                        className="py-2.5 px-4 text-center text-xs font-semibold text-slate-800"
                      >
                        多站点发用电平衡{balancePeriod === 'day' ? '日报' : '月报'} ·{' '}
                        {balanceSites.map((s) => s.name).join(' / ')}
                      </th>
                    </tr>

                    {/* Object Selection Row (所选对象) */}
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <th className="sticky left-0 z-30 bg-slate-50 py-2 px-3.5 text-left font-medium border-r border-slate-200 w-[168px]">
                        所选对象
                      </th>
                      {balanceSites.map((s, idx) => (
                        <th
                          key={s.id}
                          colSpan={6}
                          className={`py-2 px-3 text-center font-semibold text-slate-900 ${
                            idx < balanceSites.length - 1 ? 'border-r border-slate-200' : ''
                          }`}
                        >
                          {s.name}
                        </th>
                      ))}
                    </tr>

                    {/* Level 1 Group Header (一级分组表头) */}
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-700">
                      <th
                        rowSpan={2}
                        className="sticky left-0 z-30 bg-slate-50 py-2.5 px-3.5 text-left font-medium text-slate-600 border-r border-slate-200 align-middle"
                      >
                        时间/统计值
                      </th>
                      {balanceSites.map((s, idx) => (
                        <React.Fragment key={s.id}>
                          <th
                            colSpan={2}
                            className="py-2 px-2 text-center font-semibold border-r border-slate-200"
                          >
                            发电
                          </th>
                          <th
                            colSpan={2}
                            className="py-2 px-2 text-center font-semibold border-r border-slate-200"
                          >
                            用电
                          </th>
                          <th
                            colSpan={2}
                            className={`py-2 px-2 text-center font-semibold ${
                              idx < balanceSites.length - 1 ? 'border-r border-slate-200' : ''
                            }`}
                          >
                            消纳核算
                          </th>
                        </React.Fragment>
                      ))}
                    </tr>

                    {/* Level 2 Leaf Metric Header (二级指标表头) */}
                    <tr className="border-b border-slate-200 bg-slate-50/90 text-slate-500">
                      {balanceSites.map((s, idx) => (
                        <React.Fragment key={s.id}>
                          <th className="py-2 px-2.5 text-center font-medium border-r border-slate-100 whitespace-nowrap">
                            <div>光伏发电量</div>
                            <div className="text-[10px] font-normal text-slate-400">(kWh)</div>
                          </th>
                          <th className="py-2 px-2.5 text-center font-medium border-r border-slate-200 whitespace-nowrap">
                            <div>余电上网电量</div>
                            <div className="text-[10px] font-normal text-slate-400">(kWh)</div>
                          </th>
                          <th className="py-2 px-2.5 text-center font-medium border-r border-slate-100 whitespace-nowrap">
                            <div>总用电量</div>
                            <div className="text-[10px] font-normal text-slate-400">(kWh)</div>
                          </th>
                          <th className="py-2 px-2.5 text-center font-medium border-r border-slate-200 whitespace-nowrap">
                            <div>市电下网电量</div>
                            <div className="text-[10px] font-normal text-slate-400">(kWh)</div>
                          </th>
                          <th className="py-2 px-2.5 text-center font-medium border-r border-slate-100 whitespace-nowrap">
                            <div>光伏自用电量</div>
                            <div className="text-[10px] font-normal text-slate-400">(kWh)</div>
                          </th>
                          <th
                            className={`py-2 px-2.5 text-center font-medium whitespace-nowrap ${
                              idx < balanceSites.length - 1 ? 'border-r border-slate-200' : ''
                            }`}
                          >
                            <div>自消纳率</div>
                            <div className="text-[10px] font-normal text-slate-400">(%)</div>
                          </th>
                        </React.Fragment>
                      ))}
                    </tr>
                  </thead>

                  <tbody className="divide-y divide-slate-100">
                    {/* Pinned Summary Row (合计) */}
                    <tr className="bg-teal-50/70 text-teal-800 font-semibold border-b border-teal-200/70">
                      <td className="sticky left-0 z-10 bg-teal-50 py-2.5 px-3.5 text-left border-r border-teal-200/70">
                        合计
                      </td>
                      {balanceReport.totals.map((m, idx) => (
                        <React.Fragment key={idx}>
                          <td className="py-2.5 px-2.5 text-center font-num border-r border-teal-100">
                            {m.pvGenKwh.toFixed(2)}
                          </td>
                          <td className="py-2.5 px-2.5 text-center font-num border-r border-teal-200/70">
                            {m.feedInKwh.toFixed(2)}
                          </td>
                          <td className="py-2.5 px-2.5 text-center font-num border-r border-teal-100">
                            {m.totalLoadKwh.toFixed(2)}
                          </td>
                          <td className="py-2.5 px-2.5 text-center font-num border-r border-teal-200/70">
                            {m.gridImportKwh.toFixed(2)}
                          </td>
                          <td className="py-2.5 px-2.5 text-center font-num border-r border-teal-100">
                            {m.selfUseKwh.toFixed(2)}
                          </td>
                          <td
                            className={`py-2.5 px-2.5 text-center font-num ${
                              idx < balanceReport.totals.length - 1
                                ? 'border-r border-teal-200/70'
                                : ''
                            }`}
                          >
                            {m.selfUseRatePct !== null ? m.selfUseRatePct.toFixed(2) : '-'}
                          </td>
                        </React.Fragment>
                      ))}
                    </tr>

                    {/* Time-as-Rows Body (按时间作为行) */}
                    {balanceReport.rows.map((row) => (
                      <tr key={row.timeLabel} className="hover:bg-slate-50/80 transition-colors">
                        <td className="sticky left-0 z-10 bg-white py-2.5 px-3.5 text-left font-num text-slate-700 border-r border-slate-200 whitespace-nowrap">
                          {row.timeLabel}
                        </td>
                        {row.sites.map((m, idx) => (
                          <React.Fragment key={idx}>
                            <td className="py-2.5 px-2.5 text-center font-num text-slate-800 border-r border-slate-100">
                              {m.pvGenKwh.toFixed(2)}
                            </td>
                            <td className="py-2.5 px-2.5 text-center font-num text-slate-600 border-r border-slate-200">
                              {m.feedInKwh.toFixed(2)}
                            </td>
                            <td className="py-2.5 px-2.5 text-center font-num text-slate-800 border-r border-slate-100">
                              {m.totalLoadKwh.toFixed(2)}
                            </td>
                            <td className="py-2.5 px-2.5 text-center font-num text-slate-600 border-r border-slate-200">
                              {m.gridImportKwh.toFixed(2)}
                            </td>
                            <td className="py-2.5 px-2.5 text-center font-num text-slate-800 border-r border-slate-100">
                              {m.selfUseKwh.toFixed(2)}
                            </td>
                            <td
                              className={`py-2.5 px-2.5 text-center font-num text-slate-700 ${
                                idx < row.sites.length - 1 ? 'border-r border-slate-200' : ''
                              }`}
                            >
                              {m.selfUseRatePct !== null ? m.selfUseRatePct.toFixed(2) : '-'}
                            </td>
                          </React.Fragment>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
