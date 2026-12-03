import React, { useMemo, useState } from 'react';
import { Plus, Search, Wrench } from 'lucide-react';
import { TENANTS } from '../data/demoData';
import { DeviceRecord, PVStation } from '../types';
import {
  AssetTreePanel,
  AssetTreeSelection,
  getSelectionLabel,
} from './AssetTreePanel';

interface DeviceLedgerProps {
  devices: DeviceRecord[];
  stations: PVStation[];
  onAddDevice: (device: DeviceRecord) => void;
  onQuickDispatch: (siteId: string, title: string) => void;
}

const CATEGORIES: Array<'全部' | DeviceRecord['category']> = [
  '全部',
  '逆变器',
  '并网柜',
  '升压变',
  '智能电表',
  '气象站',
  '储能变流器',
];

export const DeviceLedger: React.FC<DeviceLedgerProps> = ({
  devices,
  stations,
  onAddDevice,
  onQuickDispatch,
}) => {
  const [treeSelection, setTreeSelection] = useState<AssetTreeSelection>({
    type: 'all',
  });
  const [category, setCategory] = useState<'全部' | DeviceRecord['category']>('全部');
  const [statusFilter, setStatusFilter] = useState<'全部' | DeviceRecord['status']>('全部');
  const [query, setQuery] = useState('');
  const [showAdd, setShowAdd] = useState(false);

  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState<DeviceRecord['category']>('逆变器');
  const [newModel, setNewModel] = useState('XN-110K-G3');
  const [newSiteId, setNewSiteId] = useState(stations[0]?.id ?? 's-1');
  const [newSpec, setNewSpec] = useState('110 kW / 1100 V');

  const stationMap = useMemo(
    () => Object.fromEntries(stations.map((s) => [s.id, s])),
    [stations]
  );
  const tenantMap = useMemo(
    () => Object.fromEntries(TENANTS.map((t) => [t.id, t])),
    []
  );

  const scopedDevices = useMemo(() => {
    if (treeSelection.type === 'all') return devices;
    if (treeSelection.type === 'tenant') {
      return devices.filter((d) => d.tenantId === treeSelection.tenantId);
    }
    if (treeSelection.type === 'device' || treeSelection.type === 'inverter') {
      const site = stationMap[treeSelection.siteId];
      const devKind =
        treeSelection.type === 'inverter' ? 'inverter' : treeSelection.deviceKind;
      const devCode =
        treeSelection.type === 'inverter'
          ? treeSelection.inverterCode
          : treeSelection.deviceCode;
      const devId =
        treeSelection.type === 'inverter'
          ? treeSelection.inverterId
          : treeSelection.deviceId;
      const devName =
        treeSelection.type === 'inverter'
          ? treeSelection.inverterCode
          : treeSelection.deviceName;

      const shortCode = devCode.replace(/^INV-/i, '');
      const siteDevs = devices.filter((d) => d.siteId === treeSelection.siteId);
      const matched = siteDevs.filter((d) => {
        if (devKind === 'inverter') {
          return (
            d.name.includes(devCode) ||
            d.name.includes(shortCode) ||
            d.assetCode.includes(shortCode)
          );
        }
        if (devKind === 'storage') return d.category === '储能变流器';
        if (devKind === 'transformer') return d.category === '升压变';
        if (devKind === 'meter') return d.category === '智能电表';
        if (devKind === 'weather') return d.category === '气象站';
        if (devKind === 'load' || devKind === 'cabinet') return d.category === '并网柜';
        return d.name.includes(devCode) || d.assetCode.includes(devCode);
      });
      if (matched.length > 0) return matched;
      if (!site) return [];

      const regionCode = site.code.split('-')[1] ?? 'PV';
      if (devKind === 'inverter') {
        const inv = site.inverters.find((i) => i.id === devId);
        if (!inv) return [];
        const invStatus: DeviceRecord['status'] =
          inv.status === 'offline'
            ? '离线'
            : inv.status === 'fault' || inv.status === 'warning'
            ? '告警'
            : '运行中';
        return [
          {
            id: `inv-asset-${inv.id}`,
            assetCode: `EQ-${regionCode}-${shortCode}`,
            name: `组串式逆变器 ${shortCode}`,
            category: '逆变器',
            model: inv.model,
            siteId: site.id,
            tenantId: site.tenantId,
            ratedSpec: `${inv.ratedKw} kW / 1100 V (${inv.stringCount} 路组串)`,
            installDate: '2025-01-12',
            warrantyUntil: '2030-01-12',
            lastInspectDate: '2026-11-15',
            status: invStatus,
            totalYieldMwh: Number((inv.dailyKwh * 0.42).toFixed(1)),
          },
        ];
      }

      const fallbackMeta: Record<
        string,
        { category: DeviceRecord['category']; model: string; spec: string }
      > = {
        storage: {
          category: '储能变流器',
          model: 'ES-PCS-500K-LC',
          spec: site.storage
            ? `${site.storage.powerKw} kW / ${site.storage.capacityKwh} kWh`
            : '500 kW / 1000 kWh',
        },
        transformer: {
          category: '升压变',
          model: 'SCB14-1600/10',
          spec: '1600 kVA / 10 kV',
        },
        meter: {
          category: '智能电表',
          model: 'DTSD1352-G',
          spec: '0.2S 级 / 10 kV 双向计量',
        },
        load: {
          category: '并网柜',
          model: 'GC-630A-M',
          spec: '630 A / 0.4 kV 配电总表',
        },
        weather: {
          category: '气象站',
          model: 'MET-PV90',
          spec: '总辐照 / 组件背板温度 / 风速',
        },
      };
      const meta = fallbackMeta[devKind] ?? {
        category: '并网柜' as const,
        model: 'XN-STD',
        spec: '标准监测单元',
      };
      return [
        {
          id: `dev-asset-${site.id}-${devId}`,
          assetCode: `EQ-${regionCode}-${devCode}`,
          name: devName,
          category: meta.category,
          model: meta.model,
          siteId: site.id,
          tenantId: site.tenantId,
          ratedSpec: meta.spec,
          installDate: '2025-01-10',
          warrantyUntil: '2030-01-10',
          lastInspectDate: '2026-11-12',
          status: site.status === 'offline' ? '离线' : '运行中',
        },
      ];
    }
    return devices.filter((d) => d.siteId === treeSelection.siteId);
  }, [devices, treeSelection, stationMap]);

  const filtered = useMemo(() => {
    return scopedDevices.filter((d) => {
      if (category !== '全部' && d.category !== category) return false;
      if (statusFilter !== '全部' && d.status !== statusFilter) return false;
      if (query.trim()) {
        const q = query.trim().toLowerCase();
        return (
          d.name.toLowerCase().includes(q) ||
          d.assetCode.toLowerCase().includes(q) ||
          d.model.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [scopedDevices, category, statusFilter, query]);

  const counts = useMemo(() => {
    return {
      total: scopedDevices.length,
      running: scopedDevices.filter((d) => d.status === '运行中').length,
      alert: scopedDevices.filter((d) => d.status === '告警' || d.status === '离线').length,
      inverters: scopedDevices.filter((d) => d.category === '逆变器').length,
    };
  }, [scopedDevices]);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    const st = stationMap[newSiteId] ?? stations[0];
    onAddDevice({
      id: `d-${Date.now()}`,
      assetCode: `EQ-NEW-${String(devices.length + 10)}`,
      name: newName.trim(),
      category: newCategory,
      model: newModel.trim() || 'XN-STD',
      siteId: st.id,
      tenantId: st.tenantId,
      ratedSpec: newSpec.trim() || '-',
      installDate: '2026-11-29',
      warrantyUntil: '2031-11-29',
      lastInspectDate: '2026-11-29',
      status: '运行中',
    });
    setNewName('');
    setShowAdd(false);
  };

  const scopeLabel = getSelectionLabel(treeSelection, stations);

  const handleSelectTree = (next: AssetTreeSelection) => {
    setTreeSelection(next);
    if (next.type === 'inverter' || next.type === 'device') {
      setCategory('全部');
    }
  };

  return (
    <div className="flex flex-col lg:flex-row gap-5 items-start">
      <AssetTreePanel
        stations={stations}
        selection={treeSelection}
        onSelect={handleSelectTree}
        deviceMode="all"
      />

      <div className="flex-1 min-w-0 w-full space-y-5">
        {/* Compact Stats Row */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">纳管资产设备总数</div>
          <div className="font-num text-2xl font-semibold text-slate-900 mt-1.5">
            {counts.total}
            <span className="text-xs font-normal text-slate-500 ml-1">台套</span>
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">正常运行设备</div>
          <div className="font-num text-2xl font-semibold text-emerald-700 mt-1.5">
            {counts.running}
            <span className="text-xs font-normal text-slate-500 ml-1">台套</span>
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">告警与离线设备</div>
          <div className="font-num text-2xl font-semibold text-amber-700 mt-1.5">
            {counts.alert}
            <span className="text-xs font-normal text-slate-500 ml-1">台套</span>
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">逆变器核心资产</div>
          <div className="font-num text-2xl font-semibold text-slate-900 mt-1.5">
            {counts.inverters}
            <span className="text-xs font-normal text-slate-500 ml-1">台</span>
          </div>
        </div>
      </div>

      {/* Ledger Table */}
      <div className="bg-white border border-slate-200 rounded-lg">
        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1 p-0.5 bg-slate-100 rounded-md">
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  category === cat
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-xs text-slate-500 hidden sm:inline">
              {scopeLabel}
            </span>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
              className="h-8 text-xs bg-white border border-slate-200 rounded-md px-2.5 text-slate-700 focus:outline-none focus:border-teal-600"
            >
              <option value="全部">全部状态</option>
              <option value="运行中">运行中</option>
              <option value="告警">告警</option>
              <option value="检修中">检修中</option>
              <option value="离线">离线</option>
            </select>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索资产编码、名称、型号..."
                className="h-8 pl-8 pr-3 text-xs border border-slate-200 rounded-md w-48 focus:outline-none focus:border-teal-600"
              />
            </div>

            <button
              type="button"
              onClick={() => setShowAdd(true)}
              className="h-8 px-3.5 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-md inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              登记设备
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500 font-medium">
                <th className="py-2.5 px-4">资产编码 / 设备名称</th>
                <th className="py-2.5 px-4">类型 / 规格型号</th>
                <th className="py-2.5 px-4">所属电站 / 租户</th>
                <th className="py-2.5 px-4">运行状态</th>
                <th className="py-2.5 px-4">投运 / 质保到期</th>
                <th className="py-2.5 px-4">最近巡检</th>
                <th className="py-2.5 px-4 text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-500">
                    未查询到符合条件的设备资产记录。
                  </td>
                </tr>
              ) : (
                filtered.map((dev) => {
                  const st = stationMap[dev.siteId];
                  const tn = tenantMap[dev.tenantId];
                  return (
                    <tr key={dev.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{dev.name}</div>
                        <div className="font-num text-[11px] text-slate-400">
                          {dev.assetCode}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="text-slate-800">
                          {dev.category} · <span className="font-num">{dev.model}</span>
                        </div>
                        <div className="text-[11px] text-slate-400">{dev.ratedSpec}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="text-slate-800">{st?.name}</div>
                        <div className="text-[11px] text-slate-400">{tn?.name}</div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={
                            dev.status === '运行中'
                              ? 'text-emerald-700 font-medium'
                              : dev.status === '告警'
                              ? 'text-amber-700 font-medium'
                              : dev.status === '离线'
                              ? 'text-red-700 font-medium'
                              : 'text-slate-600 font-medium'
                          }
                        >
                          {dev.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-num text-slate-600 whitespace-nowrap">
                        <div>{dev.installDate}</div>
                        <div className="text-[11px] text-slate-400">
                          质保至 {dev.warrantyUntil}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-num text-slate-600 whitespace-nowrap">
                        {dev.lastInspectDate}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() =>
                            onQuickDispatch(
                              dev.siteId,
                              `设备台账巡检：${dev.name}（${dev.assetCode}）`
                            )
                          }
                          className="text-teal-700 hover:text-teal-800 font-medium inline-flex items-center gap-1"
                        >
                          <Wrench className="w-3.5 h-3.5" />
                          发起巡检
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Register Device Modal */}
      {showAdd && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <form
            onSubmit={handleAdd}
            className="bg-white border border-slate-200 rounded-lg w-full max-w-md p-5 space-y-4 text-xs"
          >
            <h3 className="text-base font-semibold text-slate-900">登记资产设备</h3>
            <div className="space-y-3">
              <div>
                <label className="block font-medium text-slate-700 mb-1">设备名称</label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="例如：组串式逆变器 A05"
                  className="w-full px-3 py-2 border border-slate-200 rounded-md focus:outline-none focus:border-teal-600"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">设备类别</label>
                  <select
                    value={newCategory}
                    onChange={(e) =>
                      setNewCategory(e.target.value as DeviceRecord['category'])
                    }
                    className="w-full px-3 py-2 border border-slate-200 rounded-md"
                  >
                    {CATEGORIES.filter((c) => c !== '全部').map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">设备型号</label>
                  <input
                    type="text"
                    value={newModel}
                    onChange={(e) => setNewModel(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-md font-num"
                  />
                </div>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">所属电站</label>
                <select
                  value={newSiteId}
                  onChange={(e) => setNewSiteId(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-md"
                >
                  {stations.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">额定规格参数</label>
                <input
                  type="text"
                  value={newSpec}
                  onChange={(e) => setNewSpec(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-md"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAdd(false)}
                className="px-4 py-2 font-medium text-slate-600 hover:text-slate-900"
              >
                取消
              </button>
              <button
                type="submit"
                className="px-4 py-2 font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-md"
              >
                确认入账
              </button>
            </div>
          </form>
        </div>
      )}
      </div>
    </div>
  );
};
