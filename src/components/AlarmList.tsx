import React, { useEffect, useMemo, useState } from 'react';
import { Download, RotateCcw, Search, Send, X } from 'lucide-react';
import { TENANTS } from '../data/demoData';
import {
  AlarmLevel,
  AlarmLog,
  AlarmStatus,
  AlarmType,
  PVStation,
} from '../types';
import {
  AssetTreePanel,
  AssetTreeSelection,
  doesAlarmMatchTreeDevice,
  getSelectionLabel,
} from './AssetTreePanel';

interface AlarmListProps {
  alarms: AlarmLog[];
  stations: PVStation[];
  initialSiteFilter: string;
  onRecoverAlarms: (ids: string[]) => void;
  onDispatchAlarm: (alarmId: string, assignee: string) => void;
}

const LEVELS: AlarmLevel[] = ['紧急', '重要', '普通', '提示'];
const ALARM_TYPES: AlarmType[] = ['故障告警', '越限告警', '通信告警'];
const DEVICE_TYPES = [
  '逆变器',
  '变压器',
  '智能电表',
  '储能变流器',
  '充电桩',
  '辐照仪',
  '储能空调',
  '并网柜',
  '数采网关',
];
const ENGINEERS = ['王志强', '李明轩', '张伟明', '刘嘉豪'];

const LEVEL_TEXT_STYLE: Record<AlarmLevel, string> = {
  紧急: 'text-red-700 font-semibold',
  重要: 'text-amber-700 font-semibold',
  普通: 'text-teal-700 font-medium',
  提示: 'text-slate-500 font-medium',
};

export const AlarmList: React.FC<AlarmListProps> = ({
  alarms,
  stations,
  initialSiteFilter,
  onRecoverAlarms,
  onDispatchAlarm,
}) => {
  const [treeSelection, setTreeSelection] = useState<AssetTreeSelection>(() => {
    if (initialSiteFilter && initialSiteFilter !== 'all') {
      const target = stations.find((s) => s.id === initialSiteFilter);
      if (target) {
        return { type: 'site', siteId: target.id, tenantId: target.tenantId };
      }
    }
    return { type: 'all' };
  });

  const [deviceType, setDeviceType] = useState<string>('all');
  const [deviceName, setDeviceName] = useState<string>('');
  const [alarmType, setAlarmType] = useState<'all' | AlarmType>('all');
  const [contentQuery, setContentQuery] = useState<string>('');
  const [faultCodeQuery, setFaultCodeQuery] = useState<string>('');
  const [level, setLevel] = useState<'all' | AlarmLevel>('all');
  const [startDate, setStartDate] = useState<string>('2026-11-01');
  const [endDate, setEndDate] = useState<string>('2026-11-30');

  const [applied, setApplied] = useState({
    deviceType: 'all',
    deviceName: '',
    alarmType: 'all' as 'all' | AlarmType,
    contentQuery: '',
    faultCodeQuery: '',
    level: 'all' as 'all' | AlarmLevel,
    startDate: '2026-11-01',
    endDate: '2026-11-30',
  });

  useEffect(() => {
    if (initialSiteFilter && initialSiteFilter !== 'all') {
      const target = stations.find((s) => s.id === initialSiteFilter);
      if (target) {
        setTreeSelection({ type: 'site', siteId: target.id, tenantId: target.tenantId });
        return;
      }
    }
    setTreeSelection({ type: 'all' });
  }, [initialSiteFilter, stations]);

  const [statusTab, setStatusTab] = useState<'all' | AlarmStatus>('未恢复');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [detailAlarmId, setDetailAlarmId] = useState<string | null>(null);
  const [assignee, setAssignee] = useState<string>(ENGINEERS[0]);

  const stationMap = useMemo(
    () => Object.fromEntries(stations.map((s) => [s.id, s])),
    [stations]
  );
  const tenantMap = useMemo(
    () => Object.fromEntries(TENANTS.map((t) => [t.id, t])),
    []
  );

  const handleQuery = () => {
    setApplied({
      deviceType,
      deviceName,
      alarmType,
      contentQuery,
      faultCodeQuery,
      level,
      startDate,
      endDate,
    });
    setSelectedIds([]);
  };

  const handleReset = () => {
    setDeviceType('all');
    setDeviceName('');
    setAlarmType('all');
    setContentQuery('');
    setFaultCodeQuery('');
    setLevel('all');
    setStartDate('2026-11-01');
    setEndDate('2026-11-30');
    setApplied({
      deviceType: 'all',
      deviceName: '',
      alarmType: 'all',
      contentQuery: '',
      faultCodeQuery: '',
      level: 'all',
      startDate: '2026-11-01',
      endDate: '2026-11-30',
    });
    setSelectedIds([]);
  };

  const filteredAlarms = useMemo(() => {
    return alarms.filter((a) => {
      if (treeSelection.type === 'tenant' && a.tenantId !== treeSelection.tenantId) {
        return false;
      }
      if (treeSelection.type === 'site' && a.siteId !== treeSelection.siteId) {
        return false;
      }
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
      if (applied.deviceType !== 'all' && a.deviceType !== applied.deviceType) return false;
      if (
        applied.deviceName.trim() &&
        !a.deviceName.toLowerCase().includes(applied.deviceName.trim().toLowerCase())
      ) {
        return false;
      }
      if (applied.alarmType !== 'all' && a.alarmType !== applied.alarmType) return false;
      if (
        applied.contentQuery.trim() &&
        !a.title.toLowerCase().includes(applied.contentQuery.trim().toLowerCase())
      ) {
        return false;
      }
      if (
        applied.faultCodeQuery.trim() &&
        !a.faultCode.toLowerCase().includes(applied.faultCodeQuery.trim().toLowerCase())
      ) {
        return false;
      }
      if (applied.level !== 'all' && a.level !== applied.level) return false;
      const dateStr = a.occurredAt.slice(0, 10);
      if (applied.startDate && dateStr < applied.startDate) return false;
      if (applied.endDate && dateStr > applied.endDate) return false;
      if (statusTab !== 'all' && a.status !== statusTab) return false;
      return true;
    });
  }, [alarms, applied, treeSelection, statusTab]);

  const recoverableSelectedIds = useMemo(
    () =>
      selectedIds.filter((id) => {
        const found = filteredAlarms.find((a) => a.id === id);
        return found && found.status === '未恢复';
      }),
    [selectedIds, filteredAlarms]
  );

  const allChecked =
    filteredAlarms.length > 0 &&
    filteredAlarms.every((a) => selectedIds.includes(a.id));

  const toggleAll = () => {
    if (allChecked) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filteredAlarms.map((a) => a.id));
    }
  };

  const toggleRow = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleBatchRecover = () => {
    if (recoverableSelectedIds.length === 0) return;
    onRecoverAlarms(recoverableSelectedIds);
    setSelectedIds([]);
  };

  const handleExportCsv = () => {
    const headers = [
      '站点名称',
      '所属企业',
      '设备名称',
      '设备类型',
      '告警内容',
      '故障编码',
      '告警类型',
      '告警级别',
      '发生时间',
      '告警状态',
      '恢复时间',
    ];
    const lines = [
      headers.join(','),
      ...filteredAlarms.map((a) =>
        [
          `"${stationMap[a.siteId]?.name ?? ''}"`,
          `"${tenantMap[a.tenantId]?.name ?? ''}"`,
          `"${a.deviceName}"`,
          `"${a.deviceType}"`,
          `"${a.title}"`,
          `"${a.faultCode}"`,
          `"${a.alarmType}"`,
          `"${a.level}"`,
          `"${a.occurredAt}"`,
          `"${a.status}"`,
          `"${a.recoveredAt ?? '-'}"`,
        ].join(',')
      ),
    ];
    const blob = new Blob(['\uFEFF' + lines.join('\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = '告警列表明细.csv';
    link.click();
    URL.revokeObjectURL(url);
  };

  const detailAlarm = useMemo(
    () => alarms.find((a) => a.id === detailAlarmId) ?? null,
    [alarms, detailAlarmId]
  );

  const scopeLabel = getSelectionLabel(treeSelection, stations);

  return (
    <div className="flex flex-col lg:flex-row gap-5 items-start">
      <AssetTreePanel
        stations={stations}
        selection={treeSelection}
        onSelect={(next) => {
          setTreeSelection(next);
          setSelectedIds([]);
        }}
        deviceMode="all"
        includeExtraAlarmDevices
        alarms={alarms}
      />

      <div className="flex-1 min-w-0 w-full space-y-5">
        {/* Multi-Criteria Query Form */}
        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3 text-xs">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
          <div className="flex items-center gap-2">
            <span className="text-slate-500 whitespace-nowrap">设备类型</span>
            <select
              value={deviceType}
              onChange={(e) => setDeviceType(e.target.value)}
              className="h-8 border border-slate-200 rounded-md px-2.5 bg-white text-slate-800 w-28 focus:outline-none focus:border-teal-600"
            >
              <option value="all">全部</option>
              {DEVICE_TYPES.map((dt) => (
                <option key={dt} value={dt}>
                  {dt}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-slate-500 whitespace-nowrap">设备名称</span>
            <input
              type="text"
              value={deviceName}
              onChange={(e) => setDeviceName(e.target.value)}
              placeholder="请输入设备名称"
              className="h-8 border border-slate-200 rounded-md px-2.5 w-36 focus:outline-none focus:border-teal-600"
            />
          </div>

          <div className="flex items-center gap-2">
            <span className="text-slate-500 whitespace-nowrap">告警类型</span>
            <select
              value={alarmType}
              onChange={(e) => setAlarmType(e.target.value as 'all' | AlarmType)}
              className="h-8 border border-slate-200 rounded-md px-2.5 bg-white text-slate-800 w-28 focus:outline-none focus:border-teal-600"
            >
              <option value="all">全部</option>
              {ALARM_TYPES.map((at) => (
                <option key={at} value={at}>
                  {at}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
          <div className="flex items-center gap-2">
            <span className="text-slate-500 whitespace-nowrap">告警内容</span>
            <input
              type="text"
              value={contentQuery}
              onChange={(e) => setContentQuery(e.target.value)}
              placeholder="请输入告警内容"
              className="h-8 border border-slate-200 rounded-md px-2.5 w-36 focus:outline-none focus:border-teal-600"
            />
          </div>

          <div className="flex items-center gap-2">
            <span className="text-slate-500 whitespace-nowrap">故障编码</span>
            <input
              type="text"
              value={faultCodeQuery}
              onChange={(e) => setFaultCodeQuery(e.target.value)}
              placeholder="请输入故障编码"
              className="h-8 border border-slate-200 rounded-md px-2.5 w-36 font-num focus:outline-none focus:border-teal-600"
            />
          </div>

          <div className="flex items-center gap-2">
            <span className="text-slate-500 whitespace-nowrap">告警级别</span>
            <select
              value={level}
              onChange={(e) => setLevel(e.target.value as 'all' | AlarmLevel)}
              className="h-8 border border-slate-200 rounded-md px-2.5 bg-white text-slate-800 w-28 focus:outline-none focus:border-teal-600"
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
            <span className="text-slate-500 whitespace-nowrap">告警时间</span>
            <div className="flex items-center gap-1.5">
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="h-8 border border-slate-200 rounded-md px-2 font-num text-slate-700 focus:outline-none focus:border-teal-600"
              />
              <span className="text-slate-400">至</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="h-8 border border-slate-200 rounded-md px-2 font-num text-slate-700 focus:outline-none focus:border-teal-600"
              />
            </div>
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
      </div>

      {/* Table Container */}
      <div className="bg-white border border-slate-200 rounded-lg">
        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-md text-xs">
              {(
                [
                  { id: 'all', label: '全部' },
                  { id: '未恢复', label: '未恢复' },
                  { id: '已恢复', label: '已恢复' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setStatusTab(tab.id);
                    setSelectedIds([]);
                  }}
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
            <span className="text-xs text-slate-500 font-num">
              {scopeLabel} · 共 {filteredAlarms.length} 条记录
            </span>
          </div>

          <div className="flex items-center gap-2.5 text-xs">
            <button
              type="button"
              disabled={recoverableSelectedIds.length === 0}
              onClick={handleBatchRecover}
              className={`h-8 px-3.5 rounded-md font-medium border whitespace-nowrap transition-colors ${
                recoverableSelectedIds.length > 0
                  ? 'bg-white border-teal-700 text-teal-700 hover:bg-teal-50'
                  : 'bg-slate-50 border-slate-200 text-slate-400 cursor-not-allowed'
              }`}
            >
              批量恢复
              {recoverableSelectedIds.length > 0
                ? ` (${recoverableSelectedIds.length})`
                : ''}
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="h-8 px-3.5 bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 rounded-md font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              导出
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-500 font-medium">
                <th className="py-2.5 px-3 w-10 text-center">
                  <input
                    type="checkbox"
                    checked={allChecked}
                    onChange={toggleAll}
                    aria-label="全选"
                    className="accent-teal-700"
                  />
                </th>
                <th className="py-2.5 px-3 whitespace-nowrap">站点名称</th>
                <th className="py-2.5 px-3 whitespace-nowrap">所属企业</th>
                <th className="py-2.5 px-3 whitespace-nowrap">设备名称</th>
                <th className="py-2.5 px-3 whitespace-nowrap">设备类型</th>
                <th className="py-2.5 px-3 whitespace-nowrap">告警内容</th>
                <th className="py-2.5 px-3 whitespace-nowrap">故障编码</th>
                <th className="py-2.5 px-3 whitespace-nowrap">告警类型</th>
                <th className="py-2.5 px-3 whitespace-nowrap">告警级别</th>
                <th className="py-2.5 px-3 whitespace-nowrap">发生时间</th>
                <th className="py-2.5 px-3 whitespace-nowrap">告警状态</th>
                <th className="py-2.5 px-3 whitespace-nowrap">恢复时间</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredAlarms.length === 0 ? (
                <tr>
                  <td colSpan={13} className="py-12 text-center text-slate-500">
                    当前查询条件下暂无告警日志数据。
                  </td>
                </tr>
              ) : (
                filteredAlarms.map((al) => {
                  const checked = selectedIds.includes(al.id);
                  return (
                    <tr
                      key={al.id}
                      className={`hover:bg-slate-50/80 transition-colors ${
                        checked ? 'bg-teal-50/40' : ''
                      }`}
                    >
                      <td className="py-3 px-3 text-center">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleRow(al.id)}
                          aria-label={`选择 ${al.faultCode}`}
                          className="accent-teal-700"
                        />
                      </td>
                      <td className="py-3 px-3 font-medium text-slate-900 whitespace-nowrap">
                        {stationMap[al.siteId]?.name ?? '-'}
                      </td>
                      <td className="py-3 px-3 text-slate-600 whitespace-nowrap">
                        {tenantMap[al.tenantId]?.name ?? '-'}
                      </td>
                      <td className="py-3 px-3 text-slate-800 whitespace-nowrap">
                        {al.deviceName}
                      </td>
                      <td className="py-3 px-3 text-slate-600 whitespace-nowrap">
                        {al.deviceType}
                      </td>
                      <td className="py-3 px-3 text-slate-800 max-w-[200px] truncate">
                        {al.title}
                      </td>
                      <td className="py-3 px-3 font-num text-slate-600 whitespace-nowrap">
                        {al.faultCode}
                      </td>
                      <td className="py-3 px-3 text-slate-600 whitespace-nowrap">
                        {al.alarmType}
                      </td>
                      <td className={`py-3 px-3 whitespace-nowrap ${LEVEL_TEXT_STYLE[al.level]}`}>
                        {al.level}
                      </td>
                      <td className="py-3 px-3 font-num text-slate-600 whitespace-nowrap">
                        {al.occurredAt}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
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
                      <td className="py-3 px-3 font-num text-slate-500 whitespace-nowrap">
                        {al.recoveredAt ?? '-'}
                      </td>
                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-3">
                          {al.status === '未恢复' && (
                            <button
                              type="button"
                              onClick={() => onRecoverAlarms([al.id])}
                              className="text-teal-700 hover:text-teal-800 hover:underline font-medium"
                            >
                              恢复
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setDetailAlarmId(al.id)}
                            className="text-slate-600 hover:text-slate-900 hover:underline font-medium"
                          >
                            详情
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

      {/* Alarm Detail & Dispatch Modal */}
      {detailAlarm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="bg-white border border-slate-200 rounded-lg w-full max-w-lg p-5 space-y-4 text-xs">
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100">
              <div>
                <div className="flex items-center gap-2 text-xs">
                  <span className={LEVEL_TEXT_STYLE[detailAlarm.level]}>
                    {detailAlarm.level}级告警
                  </span>
                  <span className="text-slate-300" aria-hidden="true">·</span>
                  <span className="font-num text-slate-500">{detailAlarm.faultCode}</span>
                </div>
                <h3 className="text-sm font-semibold text-slate-900 mt-1.5">
                  {detailAlarm.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setDetailAlarmId(null)}
                aria-label="关闭详情"
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-y-2.5 gap-x-4 text-xs">
              <div>
                <span className="text-slate-400">站点名称：</span>
                <span className="text-slate-800 font-medium">
                  {stationMap[detailAlarm.siteId]?.name}
                </span>
              </div>
              <div>
                <span className="text-slate-400">所属企业：</span>
                <span className="text-slate-800">
                  {tenantMap[detailAlarm.tenantId]?.name}
                </span>
              </div>
              <div>
                <span className="text-slate-400">告警设备：</span>
                <span className="text-slate-800">
                  {detailAlarm.deviceName}（{detailAlarm.deviceType}）
                </span>
              </div>
              <div>
                <span className="text-slate-400">发生时间：</span>
                <span className="font-num text-slate-800">{detailAlarm.occurredAt}</span>
              </div>
            </div>

            <div className="space-y-1.5 pt-2 border-t border-slate-100">
              <div className="text-slate-500 font-medium">故障现象描述</div>
              <p className="text-slate-700 leading-relaxed">{detailAlarm.description}</p>
            </div>

            <div className="space-y-1.5">
              <div className="text-slate-500 font-medium">排查处理建议</div>
              <p className="text-slate-700 leading-relaxed">{detailAlarm.suggestion}</p>
            </div>

            {detailAlarm.status === '未恢复' && (
              <div className="pt-3 border-t border-slate-100 space-y-3">
                <div className="flex items-center gap-2">
                  <span className="text-slate-600 whitespace-nowrap">派单指派：</span>
                  <select
                    value={assignee}
                    onChange={(e) => setAssignee(e.target.value)}
                    className="h-8 flex-1 border border-slate-200 rounded-md px-2.5 focus:outline-none focus:border-teal-600"
                  >
                    {ENGINEERS.map((eng) => (
                      <option key={eng} value={eng}>
                        {eng}（运维巡检组）
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onDispatchAlarm(detailAlarm.id, assignee);
                      setDetailAlarmId(null);
                    }}
                    className="h-8 px-3.5 bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 font-medium rounded-md inline-flex items-center gap-1.5"
                  >
                    <Send className="w-3.5 h-3.5" />
                    派发运维工单
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onRecoverAlarms([detailAlarm.id]);
                      setDetailAlarmId(null);
                    }}
                    className="h-8 px-3.5 bg-teal-700 hover:bg-teal-800 text-white font-medium rounded-md"
                  >
                    标记为已恢复
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
      </div>
    </div>
  );
};
