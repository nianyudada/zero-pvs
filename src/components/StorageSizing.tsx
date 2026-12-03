import React, { useMemo, useState } from 'react';
import { CheckCircle2, MapPin } from 'lucide-react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  QUARTER_HOUR_POWER_CURVE,
  QUARTER_HOUR_TICKS,
  TENANTS,
} from '../data/demoData';
import { PVStation, TariffContract, Tenant } from '../types';
import { ValueAddedBanner } from './ValueAddedBanner';
import { InteractiveLegend, useHiddenSeries } from './InteractiveLegend';

interface StorageSizingProps {
  stations: PVStation[];
  contracts: TariffContract[];
}

interface TenantStorageAdvice {
  tenant: Tenant;
  sites: PVStation[];
  totalPvKw: number;
  existingStorageKw: number;
  existingStorageKwh: number;
  avgSelfUsePct: number;
  dailyLoadKwh: number;
  dailySurplusKwh: number;
  peakValleySpread: number;
  recommendedPowerKw: number;
  recommendedCapKwh: number;
  projectedSelfUsePct: number;
  // Financial breakdown (万元)
  aggregatorCapexWan: number;
  annualGrossArbitrageWan: number;
  annualPvCaptureWan: number;
  annualOmCostWan: number;
  tenantAnnualSavingWan: number;
  aggregatorAnnualNetWan: number;
  paybackYears: number;
  irrPct: number;
  priority: '强烈推荐' | '建议配置' | '二期扩容';
  rationale: string;
}

export const StorageSizing: React.FC<StorageSizingProps> = ({
  stations,
  contracts,
}) => {
  const [selectedTenantId, setSelectedTenantId] = useState<string>(TENANTS[0].id);
  const [selectedSiteScope, setSelectedSiteScope] = useState<string>('all');
  const dispatchLegend = useHiddenSeries();

  const contractMap = useMemo(
    () => Object.fromEntries(contracts.map((c) => [c.id, c])),
    [contracts]
  );

  // Automatically generate tenant-by-tenant sizing & financial advice from existing operational consumption data
  const adviceList: TenantStorageAdvice[] = useMemo(() => {
    return TENANTS.map((tenant) => {
      const sites = stations.filter((s) => s.tenantId === tenant.id);
      const totalPvKw = sites.reduce((acc, s) => acc + s.capacityKw, 0);
      const existingStorageKw = sites.reduce(
        (acc, s) => acc + (s.storage?.powerKw ?? 0),
        0
      );
      const existingStorageKwh = sites.reduce(
        (acc, s) => acc + (s.storage?.capacityKwh ?? 0),
        0
      );
      const dailyGenKwh = sites.reduce((acc, s) => acc + s.dailyGenKwh, 0);
      const dailyLoadKwh = sites.reduce((acc, s) => acc + s.dailyLoadKwh, 0);
      const weightedSelfKwh = sites.reduce(
        (acc, s) => acc + s.dailyGenKwh * s.selfUseRatio,
        0
      );
      const avgSelfUsePct = dailyGenKwh > 0 ? (weightedSelfKwh / dailyGenKwh) * 100 : 85;
      const dailySurplusKwh = Math.max(0, dailyGenKwh - weightedSelfKwh);
      const yearlyGenMwh = sites.reduce((acc, s) => acc + s.yearlyGenMwh, 0);

      const primaryContract =
        (sites[0] ? contractMap[sites[0].contractId] : undefined) ?? contracts[0];
      const peakValleySpread = Number(
        Math.max(0.65, primaryContract.peakPrice - primaryContract.valleyPrice).toFixed(2)
      );

      // Unallocated PV capacity eligible for new/expansion storage
      const unequippedPvKw = sites
        .filter((s) => !s.storage)
        .reduce((acc, s) => acc + s.capacityKw, 0);

      // Sizing factor based on consumption profile: lower self-use + high daytime load -> higher storage ratio
      const ratioFactor =
        avgSelfUsePct < 84 ? 0.22 : avgSelfUsePct < 90 ? 0.18 : 0.15;
      const rawPowerKw = Math.max(300, Math.round((unequippedPvKw * ratioFactor) / 50) * 50);
      const recommendedPowerKw = rawPowerKw;
      const recommendedCapKwh = Math.round((recommendedPowerKw * 2.15) / 5) * 5; // standard 2.15h LFP liquid-cooled cabinet ratio

      // Economics: EPC 1.05 元/Wh, 1.85 cycles/day, 330 operating days, 88% RTE, 90% DOD
      const unitEpc = 1.05;
      const aggregatorCapexYuan = recommendedCapKwh * 1000 * unitEpc;
      const usablePerCycleKwh = recommendedCapKwh * 0.9 * 0.88;
      const annualGrossArbitrageYuan =
        usablePerCycleKwh * 1.85 * 330 * peakValleySpread;

      // Capture surplus PV that otherwise feeds into grid at low price
      const selfUseLiftPct = Math.min(98 - avgSelfUsePct, avgSelfUsePct < 85 ? 11.5 : 6.2);
      const pvSpread = Math.max(0.32, primaryContract.peakPrice - primaryContract.gridFeedInPrice);
      const annualPvCaptureYuan =
        yearlyGenMwh * 1000 * (selfUseLiftPct / 100) * pvSpread * 0.55;

      // Demand charge reduction + tenant arbitrage share (20% of arbitrage + demand savings)
      const annualDemandSavingYuan = recommendedPowerKw * 38 * 12 * 0.45;
      const tenantAnnualSavingYuan =
        annualGrossArbitrageYuan * 0.2 + annualDemandSavingYuan;

      // Aggregator keeps 80% of arbitrage + PV self-use capture uplift, minus 1.6% annual O&M
      const annualOmCostYuan = aggregatorCapexYuan * 0.016;
      const aggregatorAnnualNetYuan =
        annualGrossArbitrageYuan * 0.8 + annualPvCaptureYuan - annualOmCostYuan;

      const paybackYears =
        aggregatorAnnualNetYuan > 0 ? aggregatorCapexYuan / aggregatorAnnualNetYuan : 8;
      const irrPct = Math.max(
        6.5,
        Math.min(26.0, ((aggregatorAnnualNetYuan / aggregatorCapexYuan) * 0.84 - 0.025) * 100)
      );

      let priority: TenantStorageAdvice['priority'] = '建议配置';
      let rationale = '';
      if (existingStorageKw > 0) {
        priority = '二期扩容';
        rationale = `该租户「锦程冲压光储一体站」已投运 ${existingStorageKw} kW / ${existingStorageKwh} kWh 储能且套利表现良好，建议针对未配储的「锦程物流屋顶示范站」实施二期配储扩容。`;
      } else if (avgSelfUsePct < 85 || peakValleySpread >= 0.82) {
        priority = '强烈推荐';
        rationale = `当前光伏自消纳率 ${avgSelfUsePct.toFixed(1)}%，午间日均余电上网约 ${Math.round(dailySurplusKwh).toLocaleString()} kWh，叠加当地 ¥${peakValleySpread.toFixed(2)}/kWh 高峰谷价差，配储后消纳提升与套利回报极佳。`;
      } else {
        priority = '建议配置';
        rationale = `园区用电负荷基数大（日均 ${Math.round(dailyLoadKwh).toLocaleString()} kWh），光伏自消纳率已达 ${avgSelfUsePct.toFixed(1)}%，配储以两充两放峰谷价差套利与变压器需量管理为主，现金流稳健。`;
      }

      return {
        tenant,
        sites,
        totalPvKw,
        existingStorageKw,
        existingStorageKwh,
        avgSelfUsePct,
        dailyLoadKwh,
        dailySurplusKwh,
        peakValleySpread,
        recommendedPowerKw,
        recommendedCapKwh,
        projectedSelfUsePct: Math.min(98.5, avgSelfUsePct + selfUseLiftPct),
        aggregatorCapexWan: aggregatorCapexYuan / 10000,
        annualGrossArbitrageWan: annualGrossArbitrageYuan / 10000,
        annualPvCaptureWan: annualPvCaptureYuan / 10000,
        annualOmCostWan: annualOmCostYuan / 10000,
        tenantAnnualSavingWan: tenantAnnualSavingYuan / 10000,
        aggregatorAnnualNetWan: aggregatorAnnualNetYuan / 10000,
        paybackYears,
        irrPct,
        priority,
        rationale,
      };
    });
  }, [stations, contractMap, contracts]);

  const portfolioTotals = useMemo(() => {
    const totalRecPowerKw = adviceList.reduce((a, x) => a + x.recommendedPowerKw, 0);
    const totalRecCapKwh = adviceList.reduce((a, x) => a + x.recommendedCapKwh, 0);
    const totalCapexWan = adviceList.reduce((a, x) => a + x.aggregatorCapexWan, 0);
    const totalAggNetWan = adviceList.reduce((a, x) => a + x.aggregatorAnnualNetWan, 0);
    const totalTenantSavingWan = adviceList.reduce((a, x) => a + x.tenantAnnualSavingWan, 0);
    const avgPayback = totalAggNetWan > 0 ? totalCapexWan / totalAggNetWan : 0;
    return {
      totalRecPowerKw,
      totalRecCapKwh,
      totalCapexWan,
      totalAggNetWan,
      totalTenantSavingWan,
      avgPayback,
    };
  }, [adviceList]);

  const activeAdvice =
    adviceList.find((x) => x.tenant.id === selectedTenantId) ?? adviceList[0];

  const handleSelectTenant = (tenantId: string) => {
    setSelectedTenantId(tenantId);
    setSelectedSiteScope('all');
  };

  const activeScopedSite =
    selectedSiteScope === 'all'
      ? null
      : activeAdvice.sites.find((s) => s.id === selectedSiteScope) ?? null;

  const dispatchProfile = useMemo(() => {
    const pvScale = activeScopedSite ? activeScopedSite.capacityKw : activeAdvice.totalPvKw;
    const shareRatio =
      activeScopedSite && activeAdvice.totalPvKw > 0
        ? activeScopedSite.capacityKw / activeAdvice.totalPvKw
        : 1;
    const pMax = activeScopedSite?.storage
      ? activeScopedSite.storage.powerKw
      : Math.max(100, Math.round(activeAdvice.recommendedPowerKw * shareRatio));

    return QUARTER_HOUR_POWER_CURVE.map((pt) => ({
      hour: pt.time,
      pvKw: Math.round((pt.powerKw / 12260) * 0.85 * pvScale),
      loadKw: Math.round(pt.loadFactor * 0.72 * pvScale),
      bessKw: Math.round(pt.bessFactor * pMax),
    }));
  }, [activeAdvice, activeScopedSite]);

  return (
    <div className="space-y-5">
      <ValueAddedBanner
        serviceName="配储测容"
        pricingHint="按聚合商账户年度订阅开通"
        description=""
      />

      {/* Portfolio-Level Aggregator Opportunity KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="text-xs text-slate-500">名下租户建议新增配储总规模</div>
          <div className="font-num text-2xl font-semibold text-slate-900 mt-2">
            {(portfolioTotals.totalRecPowerKw / 1000).toFixed(2)}
            <span className="text-xs font-normal text-slate-500 ml-1">
              MW / {(portfolioTotals.totalRecCapKwh / 1000).toFixed(2)} MWh
            </span>
          </div>
          <div className="text-xs text-slate-500 mt-2">
            覆盖 {adviceList.length} 家租户 · 已配储 1 座（500 kW）
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="text-xs text-slate-500">聚合商预计投资总成本</div>
          <div className="font-num text-2xl font-semibold text-slate-900 mt-2">
            ¥{portfolioTotals.totalCapexWan.toFixed(1)}
            <span className="text-xs font-normal text-slate-500 ml-1">万元</span>
          </div>
          <div className="text-xs text-slate-500 mt-2">
            按 1.05 元/Wh 液冷储能 EPC 综合造价测算
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="text-xs text-slate-500">聚合商预计年净收益合计</div>
          <div className="font-num text-2xl font-semibold text-teal-700 mt-2">
            ¥{portfolioTotals.totalAggNetWan.toFixed(1)}
            <span className="text-xs font-normal text-slate-500 ml-1">万元/年</span>
          </div>
          <div className="text-xs text-slate-500 mt-2">
            组合静态回收期约{' '}
            <span className="font-num font-medium text-slate-800">
              {portfolioTotals.avgPayback.toFixed(1)} 年
            </span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="text-xs text-slate-500">租户侧预计年节省电费合计</div>
          <div className="font-num text-2xl font-semibold text-emerald-700 mt-2">
            ¥{portfolioTotals.totalTenantSavingWan.toFixed(1)}
            <span className="text-xs font-normal text-slate-500 ml-1">万元/年</span>
          </div>
          <div className="text-xs text-slate-500 mt-2">
            含峰谷套利分成节费及变压器需量电费优化
          </div>
        </div>
      </div>

      {/* Top Interactive Region / Tenant Selector Cards (Stacked Above Detail & Chart) */}
      <div className="bg-white border border-slate-200 rounded-lg p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              区域与租户配储测算方案
            </h2>
          </div>
          <span className="text-xs text-slate-500">
            当前选中：
            <span className="font-semibold text-teal-700">
              {activeAdvice.tenant.region} · {activeAdvice.tenant.name}
            </span>
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
          {adviceList.map((item) => {
            const isSelected = item.tenant.id === activeAdvice.tenant.id;
            return (
              <button
                key={item.tenant.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => handleSelectTenant(item.tenant.id)}
                className={`relative overflow-hidden text-left rounded-lg p-4 transition-all cursor-pointer flex flex-col justify-between ${
                  isSelected
                    ? 'bg-teal-50/75 border-2 border-teal-700 shadow-sm ring-2 ring-teal-700/15'
                    : 'bg-white border border-slate-200 hover:border-teal-300 hover:bg-slate-50/70'
                }`}
              >
                {/* Top Active Accent Bar */}
                <span
                  className={`absolute top-0 left-0 right-0 h-1 transition-colors ${
                    isSelected ? 'bg-teal-700' : 'bg-transparent'
                  }`}
                  aria-hidden="true"
                />

                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center gap-1 text-[11px] font-semibold px-1.5 py-0.5 rounded ${
                        isSelected
                          ? 'bg-teal-700 text-white'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      <MapPin className="w-3 h-3" />
                      {item.tenant.region}
                    </span>

                    {isSelected ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        当前测算
                      </span>
                    ) : (
                      <span
                        className={`text-[11px] font-semibold ${
                          item.priority === '强烈推荐'
                            ? 'text-teal-700'
                            : item.priority === '二期扩容'
                            ? 'text-amber-700'
                            : 'text-slate-600'
                        }`}
                      >
                        {item.priority}
                      </span>
                    )}
                  </div>

                  <div
                    className={`text-sm font-semibold mt-2.5 leading-snug ${
                      isSelected ? 'text-teal-950' : 'text-slate-900'
                    }`}
                  >
                    {item.tenant.name}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1 font-num">
                    光伏 {item.totalPvKw.toLocaleString()} kW · 自消纳 {item.avgSelfUsePct.toFixed(1)}%
                    {item.existingStorageKw > 0 ? ` · 已配 ${item.existingStorageKw} kW` : ' · 未配储'}
                  </div>
                </div>

                <div className="mt-3 pt-2.5 border-t border-slate-200/80 grid grid-cols-2 gap-2 text-[11px]">
                  <div>
                    <div className="text-slate-400">建议新增配储</div>
                    <div className="font-num font-semibold text-slate-900 mt-0.5">
                      {item.recommendedPowerKw} kW / {item.recommendedCapKwh} kWh
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-slate-400">聚合商年净收益</div>
                    <div className="font-num font-semibold text-teal-700 mt-0.5">
                      ¥{item.aggregatorAnnualNetWan.toFixed(1)} 万 · {item.paybackYears.toFixed(1)}年
                    </div>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Selected Region Detailed Ledger + Site Scope Switcher + 15-Min Dispatch Simulation */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {/* Selected Region Banner Header & Intra-Region Site Switcher */}
        <div className="px-5 py-4 border-b border-slate-200 bg-slate-50/60 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded bg-teal-700 text-white">
              <MapPin className="w-3 h-3" />
              {activeAdvice.tenant.region}
            </span>
            <h3 className="text-sm font-semibold text-slate-900">
              {activeAdvice.tenant.name} · 配储测算账本与调度仿真
            </h3>
            <span
              className={`text-xs font-semibold ${
                activeAdvice.priority === '强烈推荐'
                  ? 'text-teal-700'
                  : activeAdvice.priority === '二期扩容'
                  ? 'text-amber-700'
                  : 'text-slate-600'
              }`}
            >
              [{activeAdvice.priority}]
            </span>
          </div>

          {/* Interactive Station Scope Switcher inside the selected region */}
          <div className="inline-flex flex-wrap items-center gap-1 bg-white border border-slate-200 p-0.5 rounded-md text-xs">
            <button
              type="button"
              onClick={() => setSelectedSiteScope('all')}
              className={`px-2.5 py-1 rounded font-medium transition-colors whitespace-nowrap ${
                selectedSiteScope === 'all'
                  ? 'bg-teal-700 text-white'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              区域全部站点（{activeAdvice.sites.length}座）
            </button>
            {activeAdvice.sites.map((site) => {
              const siteSelected = selectedSiteScope === site.id;
              return (
                <button
                  key={site.id}
                  type="button"
                  onClick={() => setSelectedSiteScope(site.id)}
                  className={`px-2.5 py-1 rounded font-medium transition-colors whitespace-nowrap ${
                    siteSelected
                      ? 'bg-teal-700 text-white'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                  }`}
                >
                  {site.name.replace(/屋顶光伏|分布式光伏|光储电站|光伏电站/g, '')}
                  {site.storage ? ' (已配储)' : ''}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-12 divide-y xl:divide-y-0 xl:divide-x divide-slate-200">
          {/* Left 5 cols: Dual-Side Financial Ledger */}
          <div className="xl:col-span-5 p-5 flex flex-col justify-between space-y-4">
            <div className="space-y-4">
              <p className="text-xs text-slate-600 leading-relaxed pb-3 border-b border-slate-100">
                {activeAdvice.rationale}
              </p>

              <div className="space-y-2 text-xs">
                <div className="text-xs font-semibold text-slate-800">
                  一、租户侧预期收益（年省电费）
                </div>
                <div className="flex items-center justify-between py-1 border-b border-slate-100">
                  <span className="text-slate-600">预计自消纳率提升</span>
                  <span className="font-num font-medium text-slate-900">
                    {activeAdvice.avgSelfUsePct.toFixed(1)}% →{' '}
                    <span className="text-teal-700 font-semibold">
                      {activeAdvice.projectedSelfUsePct.toFixed(1)}%
                    </span>
                  </span>
                </div>
                <div className="flex items-center justify-between py-1 border-b border-slate-100">
                  <span className="text-slate-600">租户预计年节省电费（峰谷分成+需量优化）</span>
                  <span className="font-num font-semibold text-emerald-700">
                    ¥{activeAdvice.tenantAnnualSavingWan.toFixed(2)} 万元/年
                  </span>
                </div>
              </div>

              <div className="space-y-2 text-xs">
                <div className="text-xs font-semibold text-slate-800">
                  二、聚合商侧投资成本与年收益测算
                </div>
                <div className="flex items-center justify-between py-1 border-b border-slate-100">
                  <span className="text-slate-600">建议配储规模（2.15h 液冷储能柜）</span>
                  <span className="font-num font-medium text-slate-900">
                    {activeAdvice.recommendedPowerKw} kW / {activeAdvice.recommendedCapKwh} kWh
                  </span>
                </div>
                <div className="flex items-center justify-between py-1 border-b border-slate-100">
                  <span className="text-slate-600">聚合商初始投资成本（含 EPC）</span>
                  <span className="font-num font-medium text-slate-900">
                    ¥{activeAdvice.aggregatorCapexWan.toFixed(2)} 万元
                  </span>
                </div>
                <div className="flex items-center justify-between py-1 border-b border-slate-100">
                  <span className="text-slate-600">峰谷套利毛收入 + 余电消纳增值</span>
                  <span className="font-num text-slate-700">
                    ¥{(activeAdvice.annualGrossArbitrageWan + activeAdvice.annualPvCaptureWan).toFixed(2)} 万元/年
                  </span>
                </div>
                <div className="flex items-center justify-between py-1 border-b border-slate-100">
                  <span className="text-slate-600">扣除租户分成及年运维成本</span>
                  <span className="font-num text-slate-500">
                    -¥{(activeAdvice.annualGrossArbitrageWan * 0.2 + activeAdvice.annualOmCostWan).toFixed(2)} 万元/年
                  </span>
                </div>
                <div className="flex items-center justify-between py-1">
                  <span className="text-slate-800 font-medium">聚合商预计年净收益</span>
                  <span className="font-num font-semibold text-teal-700">
                    ¥{activeAdvice.aggregatorAnnualNetWan.toFixed(2)} 万元/年
                  </span>
                </div>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
              <span>
                静态回收期 <strong className="font-num text-slate-900">{activeAdvice.paybackYears.toFixed(1)} 年</strong>
              </span>
              <span>
                当地峰谷价差 <strong className="font-num text-slate-900">¥{activeAdvice.peakValleySpread.toFixed(2)}/kWh</strong>
              </span>
              <span>
                项目 IRR <strong className="font-num text-teal-700">{activeAdvice.irrPct.toFixed(1)}%</strong>
              </span>
            </div>
          </div>

          {/* Right 7 cols: 15-Min Dispatch Simulation Chart */}
          <div className="xl:col-span-7 p-5 flex flex-col justify-between">
            <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
              <div>
                <h4 className="text-sm font-semibold text-slate-900">
                  {activeScopedSite ? activeScopedSite.name : activeAdvice.tenant.name} · 典型日「光伏 + 负荷 + 储能」调度仿真（kW）
                </h4>
                <p className="text-xs text-slate-500 mt-0.5">
                  15分钟粒度（96点） · 谷段与午间余电自动充电，早晚高峰放电顶峰（正值放电、负值充电）
                </p>
              </div>
              {activeScopedSite && (
                <span className="text-[11px] font-num text-slate-500">
                  装机 {activeScopedSite.capacityKw} kW · 自消纳 {Math.round(activeScopedSite.selfUseRatio * 100)}%
                </span>
              )}
            </div>

            <InteractiveLegend
              items={[
                { key: 'pvKw', label: '光伏出力 (kW)', color: '#0f766e', marker: 'area' },
                { key: 'loadKw', label: '园区用电负荷 (kW)', color: '#f97316', marker: 'line' },
                {
                  key: 'bessKw',
                  label: activeScopedSite?.storage
                    ? '已配储能充放功率 (kW)'
                    : '建议储能充放功率 (kW)',
                  color: '#d97706',
                  marker: 'line',
                },
              ]}
              hiddenKeys={dispatchLegend.hiddenKeys}
              onToggle={dispatchLegend.toggle}
              onReset={dispatchLegend.reset}
              showHint
              className="mb-3"
            />

            <div className="h-[296px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={dispatchProfile}
                  margin={{ top: 8, right: 12, left: -12, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis
                    dataKey="hour"
                    ticks={QUARTER_HOUR_TICKS}
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    tickLine={false}
                  />
                  <YAxis tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#ffffff',
                      borderColor: '#cbd5e1',
                      borderRadius: '6px',
                      fontSize: '12px',
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="pvKw"
                    name="光伏出力 (kW)"
                    stroke="#0f766e"
                    fill="#0f766e"
                    fillOpacity={0.14}
                    strokeWidth={2}
                    hide={dispatchLegend.isHidden('pvKw')}
                  />
                  <Line
                    type="monotone"
                    dataKey="loadKw"
                    name="园区用电负荷 (kW)"
                    stroke="#f97316"
                    strokeWidth={1.9}
                    dot={false}
                    hide={dispatchLegend.isHidden('loadKw')}
                  />
                  <Line
                    type="stepAfter"
                    dataKey="bessKw"
                    name={activeScopedSite?.storage ? '已配储能充放功率 (kW)' : '建议储能充放功率 (kW)'}
                    stroke="#d97706"
                    strokeWidth={2}
                    dot={false}
                    hide={dispatchLegend.isHidden('bessKw')}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      </div>

      {/* Full Tenant-Level Comparative Sizing Advice Table (Bidirectionally Synced) */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              全部区域租户配储经济性对比清单
            </h2>
          </div>
          <span className="text-xs text-slate-500 font-num">
            共评估 {adviceList.length} 家租户
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500 font-medium">
                <th className="py-2.5 px-4 whitespace-nowrap">租户名称 / 区域</th>
                <th className="py-2.5 px-4 whitespace-nowrap">当前消纳现状</th>
                <th className="py-2.5 px-4 whitespace-nowrap">配储现状</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">建议新增配储</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">租户年节省 (万元)</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">聚合商成本 (万元)</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">聚合商年净收益 (万元)</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">回收期 / IRR</th>
                <th className="py-2.5 px-4 whitespace-nowrap">推荐结论</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {adviceList.map((item) => {
                const isSelected = item.tenant.id === activeAdvice.tenant.id;
                return (
                  <tr
                    key={item.tenant.id}
                    onClick={() => handleSelectTenant(item.tenant.id)}
                    className={`cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-teal-50/80 border-l-4 border-l-teal-700'
                        : 'border-l-4 border-l-transparent hover:bg-slate-50/70'
                    }`}
                  >
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-1.5">
                        {isSelected && <CheckCircle2 className="w-3.5 h-3.5 text-teal-700 shrink-0" />}
                        <span className={`font-semibold ${isSelected ? 'text-teal-950' : 'text-slate-900'}`}>
                          {item.tenant.name}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {item.tenant.region} · 光伏 {item.totalPvKw.toLocaleString()} kW
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-num text-slate-800">
                        自消纳 {item.avgSelfUsePct.toFixed(1)}%
                      </div>
                      <div className="text-[11px] text-slate-400 font-num">
                        日余电 {Math.round(item.dailySurplusKwh).toLocaleString()} kWh · 价差 ¥{item.peakValleySpread.toFixed(2)}
                      </div>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {item.existingStorageKw > 0 ? (
                        <span className="text-teal-700 font-medium font-num">
                          已配 {item.existingStorageKw} kW
                        </span>
                      ) : (
                        <span className="text-slate-400">未配储</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-num font-medium text-slate-900 whitespace-nowrap">
                      {item.recommendedPowerKw} kW / {item.recommendedCapKwh} kWh
                    </td>
                    <td className="py-3 px-4 text-right font-num font-semibold text-emerald-700">
                      ¥{item.tenantAnnualSavingWan.toFixed(1)}
                    </td>
                    <td className="py-3 px-4 text-right font-num text-slate-800">
                      ¥{item.aggregatorCapexWan.toFixed(1)}
                    </td>
                    <td className="py-3 px-4 text-right font-num font-semibold text-teal-700">
                      ¥{item.aggregatorAnnualNetWan.toFixed(1)}
                    </td>
                    <td className="py-3 px-4 text-right font-num text-slate-700 whitespace-nowrap">
                      {item.paybackYears.toFixed(1)}年 · {item.irrPct.toFixed(1)}%
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span
                        className={
                          item.priority === '强烈推荐'
                            ? 'text-teal-700 font-semibold'
                            : item.priority === '二期扩容'
                            ? 'text-amber-700 font-medium'
                            : 'text-slate-700 font-medium'
                        }
                      >
                        {item.priority}
                      </span>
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
