import React, { useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { PVStation, WorkOrder } from '../types';
import {
  AssetTreePanel,
  AssetTreeSelection,
  getSelectionLabel,
} from './AssetTreePanel';

interface WorkOrderBoardProps {
  workOrders: WorkOrder[];
  stations: PVStation[];
  onAdvanceWorkOrder: (woId: string) => void;
  onQuickDispatch: (siteId: string, title: string) => void;
}

export const WorkOrderBoard: React.FC<WorkOrderBoardProps> = ({
  workOrders,
  stations,
  onAdvanceWorkOrder,
  onQuickDispatch,
}) => {
  const [treeSelection, setTreeSelection] = useState<AssetTreeSelection>({
    type: 'all',
  });
  const [statusFilter, setStatusFilter] = useState<'全部' | WorkOrder['status']>('全部');
  const [showCreate, setShowCreate] = useState(false);
  const [siteId, setSiteId] = useState(stations[0]?.id ?? 's-1');
  const [title, setTitle] = useState('');

  const stationMap = useMemo(
    () => Object.fromEntries(stations.map((s) => [s.id, s])),
    [stations]
  );

  const scopedOrders = useMemo(() => {
    return workOrders.filter((w) => {
      if (treeSelection.type === 'tenant') {
        const st = stationMap[w.siteId];
        return st ? st.tenantId === treeSelection.tenantId : false;
      }
      if (treeSelection.type === 'site') {
        return w.siteId === treeSelection.siteId;
      }
      return true;
    });
  }, [workOrders, stationMap, treeSelection]);

  const visibleOrders = useMemo(() => {
    return scopedOrders.filter((w) => {
      if (statusFilter !== '全部' && w.status !== statusFilter) return false;
      return true;
    });
  }, [scopedOrders, statusFilter]);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    onQuickDispatch(siteId, title.trim());
    setTitle('');
    setShowCreate(false);
  };

  const scopeLabel = getSelectionLabel(treeSelection, stations);

  return (
    <div className="flex flex-col lg:flex-row gap-5 items-start">
      <AssetTreePanel
        stations={stations}
        selection={treeSelection}
        onSelect={setTreeSelection}
      />

      <div className="flex-1 min-w-0 w-full space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <div className="text-xs text-slate-500">待接单工单</div>
            <div className="font-num text-2xl font-semibold text-amber-700 mt-1.5">
              {scopedOrders.filter((w) => w.status === '待接单').length}
              <span className="text-xs font-normal text-slate-500 ml-1">项</span>
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <div className="text-xs text-slate-500">现场处理中</div>
            <div className="font-num text-2xl font-semibold text-teal-700 mt-1.5">
              {scopedOrders.filter((w) => w.status === '处理中').length}
              <span className="text-xs font-normal text-slate-500 ml-1">项</span>
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <div className="text-xs text-slate-500">已完工归档</div>
            <div className="font-num text-2xl font-semibold text-emerald-700 mt-1.5">
              {scopedOrders.filter((w) => w.status === '已完成').length}
              <span className="text-xs font-normal text-slate-500 ml-1">项</span>
            </div>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg">
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-xs font-semibold text-slate-900">{scopeLabel}</span>
              <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-md text-xs">
              {(['全部', '待接单', '处理中', '已完成'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-3 py-1 font-medium rounded transition-colors whitespace-nowrap ${
                    statusFilter === st
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="h-8 px-3.5 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-md inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            新建运维工单
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-500 font-medium">
                <th className="py-2.5 px-4">工单编号</th>
                <th className="py-2.5 px-4">工单任务内容</th>
                <th className="py-2.5 px-4">所属电站</th>
                <th className="py-2.5 px-4">优先级</th>
                <th className="py-2.5 px-4">负责人</th>
                <th className="py-2.5 px-4">创建时间</th>
                <th className="py-2.5 px-4">当前状态</th>
                <th className="py-2.5 px-4 text-right">流转操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleOrders.map((wo) => (
                <tr key={wo.id} className="hover:bg-slate-50/70">
                  <td className="py-3 px-4 font-num text-slate-600">{wo.id}</td>
                  <td className="py-3 px-4 font-medium text-slate-900">{wo.title}</td>
                  <td className="py-3 px-4 text-slate-700">
                    {stationMap[wo.siteId]?.name ?? '-'}
                  </td>
                  <td className="py-3 px-4">
                    <span
                      className={
                        wo.priority === '高'
                          ? 'text-red-700 font-medium'
                          : wo.priority === '中'
                          ? 'text-amber-700 font-medium'
                          : 'text-slate-600'
                      }
                    >
                      {wo.priority}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-slate-700">{wo.assignee}</td>
                  <td className="py-3 px-4 font-num text-slate-500">{wo.createdAt}</td>
                  <td className="py-3 px-4 font-medium text-slate-800">{wo.status}</td>
                  <td className="py-3 px-4 text-right whitespace-nowrap">
                    {wo.status !== '已完成' ? (
                      <button
                        type="button"
                        onClick={() => onAdvanceWorkOrder(wo.id)}
                        className="text-teal-700 hover:text-teal-800 hover:underline font-medium"
                      >
                        {wo.status === '待接单' ? '确认接单' : '确认完工'}
                      </button>
                    ) : (
                      <span className="text-slate-400">已归档</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <form
            onSubmit={handleCreate}
            className="bg-white border border-slate-200 rounded-lg w-full max-w-md p-5 space-y-4 text-xs"
          >
            <h3 className="text-sm font-semibold text-slate-900">新建运维调度工单</h3>
            <div>
              <label className="block font-medium text-slate-700 mb-1">所属电站</label>
              <select
                value={siteId}
                onChange={(e) => setSiteId(e.target.value)}
                className="h-8 w-full px-2.5 border border-slate-200 rounded-md focus:outline-none focus:border-teal-600"
              >
                {stations.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">任务说明</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="例如：逆变器风扇清理及例行红外巡检"
                className="h-8 w-full px-2.5 border border-slate-200 rounded-md focus:outline-none focus:border-teal-600"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="h-8 px-3.5 text-slate-600 hover:text-slate-900"
              >
                取消
              </button>
              <button
                type="submit"
                className="h-8 px-4 bg-teal-700 hover:bg-teal-800 text-white font-medium rounded-md"
              >
                提交派单
              </button>
            </div>
          </form>
        </div>
      )}
      </div>
    </div>
  );
};
