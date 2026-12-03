import React, { useMemo, useState } from 'react';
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
import { TENANTS } from '../data/demoData';
import {
  AlarmDeviceCategory,
  AlarmLevel,
  AlarmLog,
  DeviceRecord,
  PVStation,
} from '../types';
import {
  AssetTreePanel,
  AssetTreeSelection,
  getSelectionLabel,
} from './AssetTreePanel';
import { InteractiveLegend, useHiddenSeries } from './InteractiveLegend';

interface AlarmOverviewProps {
  stations: PVStation[];
  devices: DeviceRecord[];
  alarms: AlarmLog[];
  onJumpToSiteAlarms: (siteId: string) => void;
}

type RangeKey = 'today' | '7d' | '30d' | 'custom';

const LEVEL_COLORS: Record<AlarmLevel, string> = {
  紧急: '#DC2626',
  重要: '#D97706',
  普通: '#0F766E',
  提示: '#94A3B8',
};

const CATEGORY_COLORS: Record<AlarmDeviceCategory, string> = {
  光伏设备: '#0F766E',
  储能设备: '#0284C7',
  充电设备: '#D97706',
  配电设备: '#475569',
  配套系统: '#94A3B8',
};

const CATEGORIES: AlarmDeviceCategory[] = [
  '光伏设备',
  '储能设备',
  '充电设备',
  '配电设备',
  '配套系统',
];

export const AlarmOverview: React.FC<AlarmOverviewProps> = ({
  stations,
  devices,
  alarms,
  onJumpToSiteAlarms,
}) => {
  const [treeSelection, setTreeSelection] = useState<AssetTreeSelection>({
    type: 'all',
  });
  const [range, setRange] = useState<RangeKey>('7d');
  const [customStart, setCustomStart] = useState('2026-11-23');
  const [customEnd, setCustomEnd] = useState('2026-11-29');
  const [topFilter, setTopFilter] = useState<'all' | 'offline' | 'fault'>('all');
  const levelPieLegend = useHiddenSeries();
  const categoryBarLegend = useHiddenSeries();
  const trendBarLegend = useHiddenSeries();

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

  const scopedDevices = useMemo(() => {
    if (treeSelection.type === 'all') return devices;
    if (treeSelection.type === 'tenant') {
      return devices.filter((d) => d.tenantId === treeSelection.tenantId);
    }
    return devices.filter((d) => d.siteId === treeSelection.siteId);
  }, [devices, treeSelection]);

  const scopedAlarms = useMemo(() => {
    if (treeSelection.type === 'all') return alarms;
    if (treeSelection.type === 'tenant') {
      return alarms.filter((a) => a.tenantId === treeSelection.tenantId);
    }
    return alarms.filter((a) => a.siteId === treeSelection.siteId);
  }, [alarms, treeSelection]);

  const rangeAlarms = useMemo(() => {
    return scopedAlarms.filter((a) => {
      const dateStr = a.occurredAt.slice(0, 10);
      if (range === 'today') return dateStr === '2026-11-29';
      if (range === '7d') return dateStr >= '2026-11-23' && dateStr <= '2026-11-29';
      if (range === '30d') return dateStr >= '2026-11-01' && dateStr <= '2026-11-29';
      return dateStr >= customStart && dateStr <= customEnd;
    });
  }, [scopedAlarms, range, customStart, customEnd]);

  const overviewStats = useMemo(() => {
    const faultStations = scopedStations.filter(
      (s) => s.status === 'fault' || s.status === 'warning'
    ).length;
    const offlineStations = scopedStations.filter((s) => s.status === 'offline').length;
    const faultDevices = scopedDevices.filter((d) => d.status === '告警').length;
    const offlineDevices = scopedDevices.filter((d) => d.status === '离线').length;
    const todayAdded = scopedAlarms.filter((a) =>
      a.occurredAt.startsWith('2026-11-29')
    ).length;
    const unrecovered = scopedAlarms.filter((a) => a.status === '未恢复').length;
    return {
      faultStations,
      offlineStations,
      faultDevices,
      offlineDevices,
      todayAdded,
      unrecovered,
    };
  }, [scopedStations, scopedDevices, scopedAlarms]);

  const levelData = useMemo(() => {
    const order: AlarmLevel[] = ['紧急', '重要', '普通', '提示'];
    return order.map((lv) => ({
      name: lv,
      value: rangeAlarms.filter((a) => a.level === lv).length,
      color: LEVEL_COLORS[lv],
    }));
  }, [rangeAlarms]);

  const totalRangeAlarms = rangeAlarms.length;

  const categoryData = useMemo(() => {
    return CATEGORIES.map((cat) => ({
      name: cat,
      count: rangeAlarms.filter((a) => a.deviceCategory === cat).length,
      color: CATEGORY_COLORS[cat],
    }));
  }, [rangeAlarms]);

  const trendData = useMemo(() => {
    const dates = [
      '2026-11-23',
      '2026-11-24',
      '2026-11-25',
      '2026-11-26',
      '2026-11-27',
      '2026-11-28',
      '2026-11-29',
    ];
    return dates.map((d) => {
      const dayAlarms = scopedAlarms.filter((a) => a.occurredAt.startsWith(d));
      const recovered = dayAlarms.filter((a) => a.status === '已恢复').length;
      const unrecovered = dayAlarms.filter((a) => a.status === '未恢复').length;
      return {
        date: d.slice(5),
        recovered,
        unrecovered,
        total: recovered + unrecovered,
      };
    });
  }, [scopedAlarms]);

  const topStations = useMemo(() => {
    return scopedStations
      .filter((s) => {
        if (topFilter === 'offline') return s.status === 'offline';
        if (topFilter === 'fault') return s.status === 'fault' || s.status === 'warning';
        return true;
      })
      .map((s) => {
        const sAlarms = rangeAlarms.filter((a) => a.siteId === s.id);
        const unrec = sAlarms.filter((a) => a.status === '未恢复').length;
        return {
          station: s,
          tenantName: tenantMap[s.tenantId]?.name ?? '-',
          statusText:
            s.status === 'offline' ? '离线' : s.status === 'normal' ? '正常' : '故障',
          totalCount: sAlarms.length,
          unrecoveredCount: unrec,
        };
      })
      .sort((a, b) => b.totalCount - a.totalCount || b.unrecoveredCount - a.unrecoveredCount)
      .slice(0, 10);
  }, [scopedStations, topFilter, rangeAlarms, tenantMap]);

  const scopeLabel = getSelectionLabel(treeSelection, stations);

  return (
    <div className="flex flex-col lg:flex-row gap-5 items-start">
      <AssetTreePanel
        stations={stations}
        selection={treeSelection}
        onSelect={setTreeSelection}
        alarms={alarms}
      />

      <div className="flex-1 min-w-0 w-full space-y-5">
        {/* Flat Single-Level KPI Summary (Zero Nested Cards, Zero Icon Boxes) */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <div className="text-xs font-medium text-slate-500">站点概览</div>
            <div className="mt-3 grid grid-cols-2 divide-x divide-slate-100">
              <div className="pr-4">
                <div className="font-num text-2xl font-semibold text-amber-700">
                  {overviewStats.faultStations}
                </div>
                <div className="text-xs text-slate-500 mt-1">故障站点</div>
              </div>
              <div className="pl-4">
                <div className="font-num text-2xl font-semibold text-red-700">
                  {overviewStats.offlineStations}
                </div>
                <div className="text-xs text-slate-500 mt-1">离线站点</div>
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <div className="text-xs font-medium text-slate-500">设备概览</div>
            <div className="mt-3 grid grid-cols-2 divide-x divide-slate-100">
              <div className="pr-4">
                <div className="font-num text-2xl font-semibold text-amber-700">
                  {overviewStats.faultDevices}
                </div>
                <div className="text-xs text-slate-500 mt-1">故障设备</div>
              </div>
              <div className="pl-4">
                <div className="font-num text-2xl font-semibold text-red-700">
                  {overviewStats.offlineDevices}
                </div>
                <div className="text-xs text-slate-500 mt-1">离线设备</div>
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <div className="text-xs font-medium text-slate-500">告警概览</div>
            <div className="mt-3 grid grid-cols-2 divide-x divide-slate-100">
              <div className="pr-4">
                <div className="font-num text-2xl font-semibold text-teal-700">
                  {overviewStats.todayAdded}
                </div>
                <div className="text-xs text-slate-500 mt-1">今日新增告警</div>
              </div>
              <div className="pl-4">
                <div className="font-num text-2xl font-semibold text-red-700">
                  {overviewStats.unrecovered}
                </div>
                <div className="text-xs text-slate-500 mt-1">未恢复总数</div>
              </div>
            </div>
          </div>
        </div>

        {/* Time & Scope Filter Bar */}
        <div className="bg-white border border-slate-200 rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs font-semibold text-slate-900">{scopeLabel}</span>
            <span className="text-slate-300 text-xs" aria-hidden="true">|</span>
            <span className="text-xs font-medium text-slate-500">统计周期</span>
          <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-md">
            {(
              [
                { id: 'today', label: '今日' },
                { id: '7d', label: '近7日' },
                { id: '30d', label: '近30日' },
                { id: 'custom', label: '自定义' },
              ] as const
            ).map((btn) => (
              <button
                key={btn.id}
                type="button"
                onClick={() => setRange(btn.id)}
                className={`px-3 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  range === btn.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {btn.label}
              </button>
            ))}
          </div>

          {range === 'custom' && (
            <div className="flex items-center gap-2 text-xs">
              <input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="h-8 px-2.5 border border-slate-200 rounded-md font-num text-slate-700 focus:outline-none focus:border-teal-600"
              />
              <span className="text-slate-400">至</span>
              <input
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="h-8 px-2.5 border border-slate-200 rounded-md font-num text-slate-700 focus:outline-none focus:border-teal-600"
              />
            </div>
          )}
        </div>

        <span className="text-xs text-slate-500">
          统计范围告警共计 <span className="font-num font-semibold text-slate-900">{totalRangeAlarms}</span> 条
        </span>
      </div>

      {/* 2x2 Analytics Grid (Single-Elevation Cards) */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        {/* 1. 告警等级分布 */}
        {(() => {
          const visibleLevels = levelData.filter(
            (item) => !levelPieLegend.isHidden(item.name)
          );
          const visibleLevelTotal = visibleLevels.reduce((acc, item) => acc + item.value, 0);
          return (
            <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-sm font-semibold text-slate-900">告警等级分布</h3>
                <div className="flex items-center gap-3 text-xs text-slate-400">
                  {levelPieLegend.hiddenCount > 0 && (
                    <button
                      type="button"
                      onClick={levelPieLegend.reset}
                      className="text-teal-700 hover:underline cursor-pointer"
                    >
                      恢复全部
                    </button>
                  )}
                  <span>单位：个</span>
                </div>
              </div>
              <div className="h-[240px] flex items-center justify-between gap-4">
                <div className="flex-1 h-full relative">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={visibleLevels}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={56}
                        outerRadius={84}
                        paddingAngle={2}
                        label={({ value }) => (value > 0 ? `${value}` : '')}
                      >
                        {visibleLevels.map((entry) => (
                          <Cell key={entry.name} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip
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
                    <span className="font-num text-xl font-semibold text-slate-900">
                      {visibleLevelTotal}
                    </span>
                    <span className="text-[11px] text-slate-400">总数</span>
                  </div>
                </div>

                <div className="w-32 shrink-0 space-y-1.5 text-xs">
                  {levelData.map((item) => {
                    const hidden = levelPieLegend.isHidden(item.name);
                    return (
                      <button
                        key={item.name}
                        type="button"
                        onClick={() => levelPieLegend.toggle(item.name)}
                        aria-pressed={!hidden}
                        title={hidden ? `点击显示「${item.name}」` : `点击隐藏「${item.name}」`}
                        className={`w-full flex items-center justify-between gap-2 px-2 py-1 rounded transition-colors cursor-pointer ${
                          hidden
                            ? 'opacity-45 hover:opacity-75 hover:bg-slate-50'
                            : 'hover:bg-slate-50'
                        }`}
                      >
                        <span
                          className={`flex items-center gap-2 ${
                            hidden ? 'text-slate-400 line-through' : 'text-slate-600'
                          }`}
                        >
                          <span
                            className="w-2.5 h-2.5 rounded-xs shrink-0"
                            style={{ backgroundColor: hidden ? '#cbd5e1' : item.color }}
                          />
                          {item.name}
                        </span>
                        <span className="font-num font-medium text-slate-900">
                          {item.value}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          );
        })()}

        {/* 2. 告警设备分布 */}
        <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col">
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-sm font-semibold text-slate-900">告警设备分布</h3>
            <span className="text-xs text-slate-400">单位：个</span>
          </div>
          <InteractiveLegend
            items={categoryData.map((c) => ({
              key: c.name,
              label: c.name,
              color: c.color,
              marker: 'bar',
            }))}
            hiddenKeys={categoryBarLegend.hiddenKeys}
            onToggle={categoryBarLegend.toggle}
            onReset={categoryBarLegend.reset}
            className="mb-2"
          />
          <div className="h-[220px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={categoryData.filter((c) => !categoryBarLegend.isHidden(c.name))}
                margin={{ top: 18, right: 12, left: -16, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="name"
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
                  contentStyle={{
                    backgroundColor: '#ffffff',
                    borderColor: '#cbd5e1',
                    borderRadius: '6px',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="count" name="告警数量" radius={[3, 3, 0, 0]} barSize={38}>
                  {categoryData
                    .filter((c) => !categoryBarLegend.isHidden(c.name))
                    .map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  <LabelList
                    dataKey="count"
                    position="top"
                    style={{ fontSize: '11px', fill: '#475569' }}
                  />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* 3. 告警趋势 */}
        <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h3 className="text-sm font-semibold text-slate-900">告警趋势</h3>
            <InteractiveLegend
              items={[
                { key: 'recovered', label: '已恢复', color: '#0F766E', marker: 'bar' },
                { key: 'unrecovered', label: '未恢复', color: '#DC2626', marker: 'bar' },
              ]}
              hiddenKeys={trendBarLegend.hiddenKeys}
              onToggle={trendBarLegend.toggle}
              onReset={trendBarLegend.reset}
            />
          </div>
          <div className="h-[240px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={trendData}
                margin={{ top: 18, right: 12, left: -16, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="date"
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
                  contentStyle={{
                    backgroundColor: '#ffffff',
                    borderColor: '#cbd5e1',
                    borderRadius: '6px',
                    fontSize: '12px',
                  }}
                />
                <Bar
                  dataKey="recovered"
                  name="已恢复"
                  stackId="a"
                  fill="#0F766E"
                  radius={trendBarLegend.isHidden('unrecovered') ? [3, 3, 0, 0] : [0, 0, 0, 0]}
                  barSize={28}
                  hide={trendBarLegend.isHidden('recovered')}
                >
                  {trendBarLegend.isHidden('unrecovered') && (
                    <LabelList
                      dataKey="recovered"
                      position="top"
                      style={{ fontSize: '11px', fill: '#64748b' }}
                    />
                  )}
                </Bar>
                <Bar
                  dataKey="unrecovered"
                  name="未恢复"
                  stackId="a"
                  fill="#DC2626"
                  radius={[3, 3, 0, 0]}
                  barSize={28}
                  hide={trendBarLegend.isHidden('unrecovered')}
                >
                  <LabelList
                    dataKey={trendBarLegend.isHidden('recovered') ? 'unrecovered' : 'total'}
                    position="top"
                    style={{ fontSize: '11px', fill: '#64748b' }}
                  />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* 4. 告警站点 TOP10 */}
        <div className="bg-white border border-slate-200 rounded-lg flex flex-col">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900">告警站点 TOP10</h3>
            <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-md text-xs">
              {(
                [
                  { id: 'all', label: '全部' },
                  { id: 'offline', label: '离线' },
                  { id: 'fault', label: '故障' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTopFilter(t.id)}
                  className={`px-2.5 py-1 font-medium rounded transition-colors whitespace-nowrap ${
                    topFilter === t.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto flex-1">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50/80 text-slate-500 font-medium border-b border-slate-200">
                  <th className="py-2.5 px-4 w-12 text-center">排行</th>
                  <th className="py-2.5 px-4">站点名称</th>
                  <th className="py-2.5 px-4">所属企业</th>
                  <th className="py-2.5 px-4">状态</th>
                  <th className="py-2.5 px-4 text-right">告警数</th>
                  <th className="py-2.5 px-4 text-right">未恢复</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {topStations.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-400">
                      当前筛选下暂无告警站点记录
                    </td>
                  </tr>
                ) : (
                  topStations.map((row, idx) => (
                    <tr key={row.station.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4 text-center font-num text-slate-500">
                        {idx + 1}
                      </td>
                      <td className="py-2.5 px-4">
                        <button
                          type="button"
                          onClick={() => onJumpToSiteAlarms(row.station.id)}
                          className="text-teal-700 hover:text-teal-800 hover:underline font-medium text-left"
                        >
                          {row.station.name}
                        </button>
                      </td>
                      <td className="py-2.5 px-4 text-slate-600">{row.tenantName}</td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <span
                          className={
                            row.statusText === '故障'
                              ? 'text-red-700 font-medium'
                              : row.statusText === '离线'
                              ? 'text-slate-500 font-medium'
                              : 'text-emerald-700 font-medium'
                          }
                        >
                          {row.statusText}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right font-num text-slate-700">
                        {row.totalCount}
                      </td>
                      <td className="py-2.5 px-4 text-right font-num font-semibold text-slate-900">
                        {row.unrecoveredCount}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
      </div>
    </div>
  );
};
