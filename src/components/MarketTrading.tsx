import React, { useMemo } from 'react';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  QUARTER_HOUR_TICKS,
  SPOT_PRICE_CURVE,
  TENANTS,
} from '../data/demoData';
import { PVStation, TariffContract } from '../types';
import { ValueAddedBanner } from './ValueAddedBanner';
import { InteractiveLegend, useHiddenSeries } from './InteractiveLegend';

interface MarketTradingProps {
  stations: PVStation[];
  contracts: TariffContract[];
}

export const MarketTrading: React.FC<MarketTradingProps> = ({
  stations,
  contracts,
}) => {
  const priceLegend = useHiddenSeries();
  const tenantMap = useMemo(
    () => Object.fromEntries(TENANTS.map((t) => [t.id, t])),
    []
  );
  const contractMap = useMemo(
    () => Object.fromEntries(contracts.map((c) => [c.id, c])),
    [contracts]
  );

  // Compute projected market trading revenue per station (no bid entry — pure revenue potential view)
  const stationProjections = useMemo(() => {
    return stations.map((site) => {
      const contract = contractMap[site.contractId] ?? contracts[0];
      const surplusMwh = Number((site.yearlyGenMwh * (1 - site.selfUseRatio)).toFixed(1));
      const baselineFeedInRev = surplusMwh * 1000 * contract.gridFeedInPrice;

      // Regional spot clearing weighted price (元/kWh)
      const isSouth = site.region.includes('华南');
      const spotUnitPrice = isSouth ? 0.518 : 0.462;
      const greenPremiumPerKwh = 0.036; // 绿电环境价值溢价

      const spotUpliftRev = Math.max(
        0,
        surplusMwh * 1000 * (spotUnitPrice - contract.gridFeedInPrice)
      );
      const greenPremiumRev = surplusMwh * 1000 * greenPremiumPerKwh;
      // If station has storage, spot market peak-valley arbitrage yields extra ~22% over static TOU
      const storageSpotUplift = site.storage
        ? Math.round(site.storage.yearlyRevenue * 0.22)
        : 0;
      // Auxiliary peak-shaving subsidy for controllable capacity
      const auxServiceRev = Math.round(site.tradableKw * (site.storage ? 28 : 11));

      const annualUplift =
        spotUpliftRev + greenPremiumRev + storageSpotUplift + auxServiceRev;
      const projectedMarketRev = baselineFeedInRev + annualUplift;
      const upliftPct =
        baselineFeedInRev > 0 ? (annualUplift / baselineFeedInRev) * 100 : 0;

      const strategy = site.storage
        ? '光储联合日前现货套利 + 顶峰辅助服务'
        : site.selfUseRatio < 0.78
        ? '高余电聚合日前现货 + 绿电溢价交易'
        : '分布式余电打包聚合 + 绿证联动';

      return {
        site,
        tenantName: tenantMap[site.tenantId]?.name ?? '-',
        surplusMwh,
        gridFeedInPrice: contract.gridFeedInPrice,
        spotUnitPrice,
        baselineFeedInRev,
        spotUpliftRev,
        greenPremiumRev,
        storageSpotUplift,
        auxServiceRev,
        annualUplift,
        projectedMarketRev,
        upliftPct,
        strategy,
      };
    });
  }, [stations, contractMap, contracts, tenantMap]);

  const summary = useMemo(() => {
    const totalTradableKw = stations.reduce((a, s) => a + s.tradableKw, 0);
    const totalStorageKw = stations.reduce(
      (a, s) => a + (s.storage?.powerKw ?? 0),
      0
    );
    const totalSurplusMwh = stationProjections.reduce((a, r) => a + r.surplusMwh, 0);
    const totalBaseline = stationProjections.reduce(
      (a, r) => a + r.baselineFeedInRev,
      0
    );
    const totalSpotUplift = stationProjections.reduce(
      (a, r) => a + r.spotUpliftRev,
      0
    );
    const totalGreenUplift = stationProjections.reduce(
      (a, r) => a + r.greenPremiumRev,
      0
    );
    const totalStorageAndAux = stationProjections.reduce(
      (a, r) => a + r.storageSpotUplift + r.auxServiceRev,
      0
    );
    const totalAnnualUplift =
      totalSpotUplift + totalGreenUplift + totalStorageAndAux;
    const totalProjectedRev = totalBaseline + totalAnnualUplift;
    const avgExtraPerKwh =
      totalSurplusMwh > 0 ? totalAnnualUplift / (totalSurplusMwh * 1000) : 0;
    const upliftPct =
      totalBaseline > 0 ? (totalAnnualUplift / totalBaseline) * 100 : 0;

    return {
      totalTradableKw,
      totalStorageKw,
      totalSurplusMwh,
      totalBaseline,
      totalSpotUplift,
      totalGreenUplift,
      totalStorageAndAux,
      totalAnnualUplift,
      totalProjectedRev,
      avgExtraPerKwh,
      upliftPct,
    };
  }, [stations, stationProjections]);

  const revenueStreams = [
    {
      label: '日前现货价差套利增益',
      desc: '余电上网由标杆电价切换为分时节点现货出清价',
      amount: summary.totalSpotUplift,
      color: 'bg-teal-700',
    },
    {
      label: '绿电交易环境价值溢价',
      desc: '聚合分布式绿电直供高载能/外向型用能企业',
      amount: summary.totalGreenUplift,
      color: 'bg-emerald-600',
    },
    {
      label: '光储协同与辅助服务收益',
      desc: '储能参与晚峰现货放电叠加虚拟电厂调峰补偿',
      amount: summary.totalStorageAndAux,
      color: 'bg-amber-600',
    },
  ];

  return (
    <div className="space-y-5">
      <ValueAddedBanner
        serviceName="聚合交易"
        pricingHint="按年度交易代理服务费开通"
        description=""
      />

      {/* Projected Market Trading Revenue KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="text-xs text-slate-500">可聚合入市资源容量</div>
          <div className="font-num text-2xl font-semibold text-slate-900 mt-2">
            {(summary.totalTradableKw / 1000).toFixed(2)}
            <span className="text-xs font-normal text-slate-500 ml-1">MW</span>
          </div>
          <div className="text-xs text-slate-500 mt-2">
            含可控储能 <span className="font-num text-teal-700 font-medium">{summary.totalStorageKw} kW</span> · 覆盖 {stations.length} 座电站
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="text-xs text-slate-500">入市后预计年度总收益</div>
          <div className="font-num text-2xl font-semibold text-slate-900 mt-2">
            ¥{(summary.totalProjectedRev / 10000).toFixed(2)}
            <span className="text-xs font-normal text-slate-500 ml-1">万元/年</span>
          </div>
          <div className="text-xs text-slate-500 mt-2">
            现行标杆上网基准 <span className="font-num text-slate-700">¥{(summary.totalBaseline / 10000).toFixed(2)} 万</span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="text-xs text-slate-500">参与交易预计年增量收益</div>
          <div className="font-num text-2xl font-semibold text-teal-700 mt-2">
            +¥{(summary.totalAnnualUplift / 10000).toFixed(2)}
            <span className="text-xs font-normal text-slate-500 ml-1">万元/年</span>
          </div>
          <div className="text-xs text-slate-500 mt-2">
            较传统上网增收{' '}
            <span className="font-num font-semibold text-emerald-700">
              +{summary.upliftPct.toFixed(1)}%
            </span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="text-xs text-slate-500">余电综合度电收益提升</div>
          <div className="font-num text-2xl font-semibold text-emerald-700 mt-2">
            +¥{summary.avgExtraPerKwh.toFixed(3)}
            <span className="text-xs font-normal text-slate-500 ml-1">/kWh</span>
          </div>
          <div className="text-xs text-slate-500 mt-2">
            年可交易余电约 <span className="font-num text-slate-700">{summary.totalSurplusMwh.toFixed(0)}</span> MWh
          </div>
        </div>
      </div>

      {/* Price Spread Chart + Incremental Revenue Breakdown */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        <div className="xl:col-span-8 bg-white border border-slate-200 rounded-lg p-5">
          <div className="mb-3">
            <h3 className="text-sm font-semibold text-slate-900">
              典型日现货电价与标杆上网价差套利窗口
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              15分钟（96点）出清粒度 · 左轴：市场出清电价（元/MWh） · 右轴：聚合可交易出力（MW）
            </p>
          </div>
          <InteractiveLegend
            items={[
              { key: 'dayAheadPrice', label: '日前出清价', color: '#0f766e', marker: 'line' },
              { key: 'realTimePrice', label: '实时节点价', color: '#d97706', marker: 'dashed' },
              { key: 'bidMw', label: '聚合可交易出力', color: '#cbd5e1', marker: 'bar' },
              { key: 'benchmark', label: '标杆上网 391', color: '#94a3b8', marker: 'dashed' },
            ]}
            hiddenKeys={priceLegend.hiddenKeys}
            onToggle={priceLegend.toggle}
            onReset={priceLegend.reset}
            showHint
            className="mb-3"
          />

          <div className="h-[260px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={SPOT_PRICE_CURVE}
                margin={{ top: 8, right: 8, left: -10, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="hour"
                  ticks={QUARTER_HOUR_TICKS}
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  tickLine={false}
                />
                <YAxis
                  yAxisId="left"
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  axisLine={false}
                  tickLine={false}
                  domain={[180, 580]}
                />
                <YAxis
                  yAxisId="right"
                  orientation="right"
                  tick={{ fontSize: 11, fill: '#94a3b8' }}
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
                {!priceLegend.isHidden('benchmark') && (
                  <ReferenceLine
                    yAxisId="left"
                    y={391}
                    stroke="#94a3b8"
                    strokeDasharray="4 4"
                    label={{
                      value: '标杆上网 391',
                      position: 'insideTopRight',
                      fill: '#64748b',
                      fontSize: 11,
                    }}
                  />
                )}
                <Bar
                  yAxisId="right"
                  dataKey="bidMw"
                  name="可交易出力 (MW)"
                  fill="#cbd5e1"
                  radius={[2, 2, 0, 0]}
                  maxBarSize={5}
                  hide={priceLegend.isHidden('bidMw')}
                />
                <Line
                  yAxisId="left"
                  type="monotone"
                  dataKey="dayAheadPrice"
                  name="日前出清价 (元/MWh)"
                  stroke="#0f766e"
                  strokeWidth={2}
                  dot={false}
                  hide={priceLegend.isHidden('dayAheadPrice')}
                />
                <Line
                  yAxisId="left"
                  type="monotone"
                  dataKey="realTimePrice"
                  name="实时节点价 (元/MWh)"
                  stroke="#d97706"
                  strokeWidth={1.8}
                  strokeDasharray="4 3"
                  dot={false}
                  hide={priceLegend.isHidden('realTimePrice')}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Incremental Revenue Composition Card */}
        <div className="xl:col-span-4 bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              预期年增量收益来源拆解
            </h3>

            <div className="mt-5 space-y-4">
              {revenueStreams.map((item) => {
                const share =
                  summary.totalAnnualUplift > 0
                    ? (item.amount / summary.totalAnnualUplift) * 100
                    : 0;
                return (
                  <div key={item.label} className="space-y-1.5">
                    <div className="flex items-baseline justify-between gap-2 text-xs">
                      <span className="font-medium text-slate-800">{item.label}</span>
                      <span className="font-num font-semibold text-slate-900 shrink-0">
                        +¥{(item.amount / 10000).toFixed(2)} 万
                      </span>
                    </div>
                    <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${item.color}`}
                        style={{ width: `${Math.max(4, share)}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-slate-500 gap-2">
                      <span className="truncate">{item.desc}</span>
                      <span className="font-num shrink-0">{share.toFixed(1)}%</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="pt-4 mt-4 border-t border-slate-100 flex items-center justify-between text-xs">
            <span className="text-slate-600 font-medium">预计年增量合计</span>
            <span className="font-num text-base font-semibold text-teal-700">
              +¥{Math.round(summary.totalAnnualUplift).toLocaleString()} 元/年
            </span>
          </div>
        </div>
      </div>

      {/* Station-Level Market Trading Potential Table */}
      <div className="bg-white border border-slate-200 rounded-lg">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              各聚合电站参与聚合交易预期收益测算
            </h3>
          </div>
          <span className="text-xs text-slate-500 font-num">
            评估电站 {stationProjections.length} 座
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500 font-medium">
                <th className="py-2.5 px-4 whitespace-nowrap">电站名称 / 租户</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">可交易容量 (kW)</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">年余电上网 (MWh)</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">现行上网收益 (元)</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">入市预期收益 (元)</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">预计年增量 (元)</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">增收幅度</th>
                <th className="py-2.5 px-4 whitespace-nowrap">建议交易路径</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {stationProjections.map((row) => (
                <tr key={row.site.id} className="hover:bg-slate-50/70">
                  <td className="py-3 px-4">
                    <div className="font-medium text-slate-900 flex items-center gap-1.5">
                      <span>{row.site.name}</span>
                      {row.site.storage && (
                        <span className="text-[11px] font-medium text-teal-700">[光储]</span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {row.tenantName} · {row.site.region}
                    </div>
                  </td>
                  <td className="py-3 px-4 text-right font-num text-slate-700">
                    {row.site.tradableKw.toLocaleString()}
                  </td>
                  <td className="py-3 px-4 text-right font-num text-slate-700">
                    {row.surplusMwh.toFixed(1)}
                  </td>
                  <td className="py-3 px-4 text-right font-num text-slate-600">
                    {Math.round(row.baselineFeedInRev).toLocaleString()}
                  </td>
                  <td className="py-3 px-4 text-right font-num font-medium text-slate-900">
                    {Math.round(row.projectedMarketRev).toLocaleString()}
                  </td>
                  <td className="py-3 px-4 text-right font-num font-semibold text-teal-700">
                    +{Math.round(row.annualUplift).toLocaleString()}
                  </td>
                  <td className="py-3 px-4 text-right font-num font-medium text-emerald-700">
                    +{row.upliftPct.toFixed(1)}%
                  </td>
                  <td className="py-3 px-4 text-slate-600 whitespace-nowrap">
                    {row.strategy}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-slate-200 bg-slate-50/80 font-semibold text-slate-900">
                <td className="py-3 px-4">聚合资源池合计</td>
                <td className="py-3 px-4 text-right font-num">
                  {summary.totalTradableKw.toLocaleString()}
                </td>
                <td className="py-3 px-4 text-right font-num">
                  {summary.totalSurplusMwh.toFixed(1)}
                </td>
                <td className="py-3 px-4 text-right font-num">
                  {Math.round(summary.totalBaseline).toLocaleString()}
                </td>
                <td className="py-3 px-4 text-right font-num">
                  {Math.round(summary.totalProjectedRev).toLocaleString()}
                </td>
                <td className="py-3 px-4 text-right font-num text-teal-700">
                  +{Math.round(summary.totalAnnualUplift).toLocaleString()}
                </td>
                <td className="py-3 px-4 text-right font-num text-emerald-700">
                  +{summary.upliftPct.toFixed(1)}%
                </td>
                <td className="py-3 px-4 text-slate-500 font-normal">
                  开通后由交易托管引擎自动执行
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </div>
  );
};
