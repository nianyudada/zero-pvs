import React, { useMemo, useState } from 'react';
import { RotateCcw, Search } from 'lucide-react';
import { TENANTS } from '../data/demoData';
import {
  AlarmDeviceCategory,
  AlarmLevel,
  AlarmLog,
  PVStation,
} from '../types';
import {
  AssetTreePanel,
  AssetTreeSelection,
  doesAlarmMatchTreeDevice,
  getSelectionLabel,
} from './AssetTreePanel';

interface AlarmSiteMonitorProps {
  stations: PVStation[];
  alarms: AlarmLog[];
  onSelectSiteAlarms: (siteId: string) => void;
}

const LEVELS: AlarmLevel[] = ['紧急', '重要', '普通', '提示'];
const SHORT_CATEGORIES: Array<{ full: AlarmDeviceCategory; short: string }> = [
  { full: '光伏设备', short: '光伏' },
  { full: '储能设备', short: '储能' },
  { full: '充电设备', short: '充电' },
  { full: '配电设备', short: '配电' },
  { full: '配套系统', short: '配套' },
];

const LEVEL_NUM_COLOR: Record<AlarmLevel, string> = {
  紧急: 'text-red-700 font-semibold',
  重要: 'text-amber-700 font-semibold',
  普通: 'text-teal-700 font-semibold',
  提示: 'text-slate-600 font-medium',
};

export const AlarmSiteMonitor: React.FC<AlarmSiteMonitorProps> = ({
  stations,
  alarms,
  onSelectSiteAlarms,
}) => {
  const [treeSelection, setTreeSelection] = useState<AssetTreeSelection>({
    type: 'all',
  });
  const [levelFilter, setLevelFilter] = useState<'all' | AlarmLevel>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | AlarmDeviceCategory>('all');

  const [applied, setApplied] = useState({
    level: 'all' as 'all' | AlarmLevel,
    category: 'all' as 'all' | AlarmDeviceCategory,
  });

  const [statusTab, setStatusTab] = useState<'all' | 'normal' | 'offline' | 'fault'>('all');
  const [viewMode, setViewMode] = useState<'card' | 'list'>('card');

  const tenantMap = useMemo(
    () => Object.fromEntries(TENANTS.map((t) => [t.id, t])),
    []
  );

  const handleQuery = () => {
    setApplied({
      level: levelFilter,
      category: categoryFilter,
    });
  };

  const handleReset = () => {
    setLevelFilter('all');
    setCategoryFilter('all');
    setApplied({
      level: 'all',
      category: 'all',
    });
  };

  const siteCards = useMemo(() => {
    return stations
      .filter((s) => {
        if (treeSelection.type === 'tenant' && s.tenantId !== treeSelection.tenantId) {
          return false;
        }
        if (
          (treeSelection.type === 'site' ||
            treeSelection.type === 'inverter' ||
            treeSelection.type === 'device') &&
          s.id !== treeSelection.siteId
        ) {
          return false;
        }

        if (statusTab === 'normal' && s.status !== 'normal') return false;
        if (statusTab === 'offline' && s.status !== 'offline') return false;
        if (
          statusTab === 'fault' &&
          s.status !== 'fault' &&
          s.status !== 'warning'
        ) {
          return false;
        }
        return true;
      })
      .map((s) => {
        const unrecovered = alarms.filter((a) => {
          if (a.siteId !== s.id || a.status !== '未恢复') return false;
          if (
            treeSelection.type === 'device' &&
            !doesAlarmMatchTreeDevice(a, {
              siteId: treeSelection.siteId,
              deviceCode: treeSelection.deviceCode,
              deviceKind: treeSelection.deviceKind,
            })
          ) {
            return false;
          }
          if (
            treeSelection.type === 'inverter' &&
            !doesAlarmMatchTreeDevice(a, {
              siteId: treeSelection.siteId,
              deviceCode: treeSelection.inverterCode,
              deviceKind: 'inverter',
            })
          ) {
            return false;
          }
          if (applied.level !== 'all' && a.level !== applied.level) return false;
          if (applied.category !== 'all' && a.deviceCategory !== applied.category) {
            return false;
          }
          return true;
        });

        const matrix = SHORT_CATEGORIES.map((cat) => {
          const catAlarms = unrecovered.filter((a) => a.deviceCategory === cat.full);
          const counts: Record<AlarmLevel, number> = {
            紧急: catAlarms.filter((a) => a.level === '紧急').length,
            重要: catAlarms.filter((a) => a.level === '重要').length,
            普通: catAlarms.filter((a) => a.level === '普通').length,
            提示: catAlarms.filter((a) => a.level === '提示').length,
          };
          const rowSum = counts.紧急 + counts.重要 + counts.普通 + counts.提示;
          return { ...cat, counts, rowSum };
        }).filter((row) => row.rowSum > 0);

        const levelTotals: Record<AlarmLevel, number> = {
          紧急: unrecovered.filter((a) => a.level === '紧急').length,
          重要: unrecovered.filter((a) => a.level === '重要').length,
          普通: unrecovered.filter((a) => a.level === '普通').length,
          提示: unrecovered.filter((a) => a.level === '提示').length,
        };

        return {
          station: s,
          tenant: tenantMap[s.tenantId],
          statusText:
            s.status === 'offline' ? '离线' : s.status === 'normal' ? '正常' : '故障',
          unrecoveredCount: unrecovered.length,
          matrix,
          levelTotals,
        };
      });
  }, [stations, alarms, applied, treeSelection, statusTab, tenantMap]);

  const scopeLabel = getSelectionLabel(treeSelection, stations);

  return (
    <div className="flex flex-col lg:flex-row gap-5 items-start">
      <AssetTreePanel
        stations={stations}
        selection={treeSelection}
        onSelect={setTreeSelection}
        deviceMode="all"
        includeExtraAlarmDevices
        alarms={alarms}
      />

      <div className="flex-1 min-w-0 w-full space-y-5">
        {/* Query Filter Bar (Single-Level Surface) */}
        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5 text-xs">
            <div className="flex items-center gap-2">
              <span className="text-slate-500 whitespace-nowrap">告警级别</span>
            <select
              value={levelFilter}
              onChange={(e) => setLevelFilter(e.target.value as 'all' | AlarmLevel)}
              className="h-8 border border-slate-200 rounded-md px-2.5 bg-white text-slate-800 min-w-[92px] focus:outline-none focus:border-teal-600"
            >
              <option value="all">全部</option>
              {LEVELS.map((lv) => (
                <option key={lv} value={lv}>
                  {lv}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-slate-500 whitespace-nowrap">告警设备</span>
            <select
              value={categoryFilter}
              onChange={(e) =>
                setCategoryFilter(e.target.value as 'all' | AlarmDeviceCategory)
              }
              className="h-8 border border-slate-200 rounded-md px-2.5 bg-white text-slate-800 min-w-[104px] focus:outline-none focus:border-teal-600"
            >
              <option value="all">全部</option>
              {SHORT_CATEGORIES.map((c) => (
                <option key={c.full} value={c.full}>
                  {c.full}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={handleQuery}
              className="h-8 px-3.5 bg-teal-700 hover:bg-teal-800 text-white font-medium rounded-md inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Search className="w-3.5 h-3.5" />
              查询
            </button>
            <button
              type="button"
              onClick={handleReset}
              className="h-8 px-3.5 bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 font-medium rounded-md inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              重置
            </button>
          </div>
        </div>

        {/* Status Segmented Tabs + View Mode Switch */}
        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-md text-xs">
            {(
              [
                { id: 'all', label: '全部状态' },
                { id: 'normal', label: '正常' },
                { id: 'offline', label: '离线' },
                { id: 'fault', label: '故障' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusTab(tab.id)}
                className={`px-3 py-1 font-medium rounded transition-colors whitespace-nowrap ${
                  statusTab === tab.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-3">
            <span className="text-xs text-slate-500 font-num">
              {scopeLabel} · 共 {siteCards.length} 座站点
            </span>
            <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-md text-xs">
              <button
                type="button"
                onClick={() => setViewMode('card')}
                className={`px-3 py-1 font-medium rounded transition-colors whitespace-nowrap ${
                  viewMode === 'card'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                卡片
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={`px-3 py-1 font-medium rounded transition-colors whitespace-nowrap ${
                  viewMode === 'list'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                列表
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Card Grid Directly on Canvas (Single-Elevation, Zero Card Nesting) */}
      {viewMode === 'card' ? (
        siteCards.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-lg py-12 text-center text-xs text-slate-500">
            当前筛选条件下未找到匹配电站。
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
            {siteCards.map((item) => (
              <button
                key={item.station.id}
                type="button"
                onClick={() => onSelectSiteAlarms(item.station.id)}
                className="text-left bg-white border border-slate-200 hover:border-teal-600/60 rounded-lg p-5 transition-colors flex flex-col justify-between min-h-[224px]"
              >
                <div>
                  <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-100">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 truncate">
                        {item.station.name}
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5 truncate">
                        {item.tenant?.name}
                      </div>
                    </div>
                    <span
                      className={`text-xs font-medium shrink-0 ${
                        item.statusText === '故障'
                          ? 'text-red-700'
                          : item.statusText === '离线'
                          ? 'text-slate-500'
                          : 'text-emerald-700'
                      }`}
                    >
                      {item.statusText}
                    </span>
                  </div>

                  <div className="mt-3">
                    {item.matrix.length === 0 ? (
                      <div className="py-7 text-center text-xs text-slate-400">
                        当前无未恢复告警
                      </div>
                    ) : (
                      <table className="w-full text-xs border-collapse">
                        <thead>
                          <tr className="text-slate-400">
                            <th className="py-1 text-left font-normal w-10" />
                            {LEVELS.map((lv) => (
                              <th key={lv} className="py-1 text-center font-normal">
                                {lv}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {item.matrix.map((row) => (
                            <tr key={row.full}>
                              <td className="py-1 text-slate-500">{row.short}</td>
                              {LEVELS.map((lv) => {
                                const val = row.counts[lv];
                                return (
                                  <td key={lv} className="py-1 text-center font-num">
                                    {val > 0 ? (
                                      <span className={LEVEL_NUM_COLOR[lv]}>{val}</span>
                                    ) : (
                                      <span className="text-slate-300">-</span>
                                    )}
                                  </td>
                                );
                              })}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                </div>

                <div className="pt-3 mt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                  <span>
                    未恢复{' '}
                    <span className="font-num font-semibold text-slate-900">
                      {item.unrecoveredCount}
                    </span>{' '}
                    条
                  </span>
                  <span className="text-teal-700 font-medium">查看明细</span>
                </div>
              </button>
            ))}
          </div>
        )
      ) : (
        /* List Table View */
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-500 font-medium">
                  <th className="py-2.5 px-4">站点名称</th>
                  <th className="py-2.5 px-4">所属企业</th>
                  <th className="py-2.5 px-4">客户来源</th>
                  <th className="py-2.5 px-4">站点状态</th>
                  <th className="py-2.5 px-4 text-right">紧急</th>
                  <th className="py-2.5 px-4 text-right">重要</th>
                  <th className="py-2.5 px-4 text-right">普通</th>
                  <th className="py-2.5 px-4 text-right">提示</th>
                  <th className="py-2.5 px-4 text-right">未恢复合计</th>
                  <th className="py-2.5 px-4 text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {siteCards.map((item) => (
                  <tr key={item.station.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-medium text-slate-900">
                      {item.station.name}
                    </td>
                    <td className="py-3 px-4 text-slate-700">{item.tenant?.name}</td>
                    <td className="py-3 px-4 text-slate-600">{item.tenant?.source}</td>
                    <td className="py-3 px-4">
                      <span
                        className={
                          item.statusText === '故障'
                            ? 'text-red-700 font-medium'
                            : item.statusText === '离线'
                            ? 'text-slate-500 font-medium'
                            : 'text-emerald-700 font-medium'
                        }
                      >
                        {item.statusText}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right font-num text-red-700 font-medium">
                      {item.levelTotals.紧急}
                    </td>
                    <td className="py-3 px-4 text-right font-num text-amber-700 font-medium">
                      {item.levelTotals.重要}
                    </td>
                    <td className="py-3 px-4 text-right font-num text-teal-700 font-medium">
                      {item.levelTotals.普通}
                    </td>
                    <td className="py-3 px-4 text-right font-num text-slate-600">
                      {item.levelTotals.提示}
                    </td>
                    <td className="py-3 px-4 text-right font-num font-semibold text-slate-900">
                      {item.unrecoveredCount}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => onSelectSiteAlarms(item.station.id)}
                        className="text-teal-700 hover:text-teal-800 hover:underline font-medium"
                      >
                        告警详情
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      </div>
    </div>
  );
};
