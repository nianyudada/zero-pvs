import React, { useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { TENANTS, computeContractUnitPrice } from '../data/demoData';
import { ContractType, PVStation, TariffContract } from '../types';
import {
  AssetTreePanel,
  AssetTreeSelection,
  getSelectionLabel,
} from './AssetTreePanel';

interface ContractManagementProps {
  contracts: TariffContract[];
  stations: PVStation[];
  onAddContract: (contract: TariffContract) => void;
}

const TYPE_LABELS: Record<ContractType, string> = {
  fixed: '固定电价协议',
  tou: '分时电价协议',
};

export const ContractManagement: React.FC<ContractManagementProps> = ({
  contracts,
  stations,
  onAddContract,
}) => {
  const [treeSelection, setTreeSelection] = useState<AssetTreeSelection>({
    type: 'all',
  });
  const [showCreate, setShowCreate] = useState(false);

  // Form states for new contract
  const [newName, setNewName] = useState('');
  const [newTenantId, setNewTenantId] = useState(TENANTS[0].id);
  const [newType, setNewType] = useState<ContractType>('tou');
  const [newFixedPrice, setNewFixedPrice] = useState(0.71);
  const [newPeakPrice, setNewPeakPrice] = useState(1.15);
  const [newFlatPrice, setNewFlatPrice] = useState(0.74);
  const [newValleyPrice, setNewValleyPrice] = useState(0.36);
  const [newGridPrice, setNewGridPrice] = useState(0.391);

  const tenantMap = useMemo(
    () => Object.fromEntries(TENANTS.map((t) => [t.id, t])),
    []
  );

  const visibleContracts = useMemo(() => {
    if (treeSelection.type === 'all') return contracts;
    if (treeSelection.type === 'tenant') {
      return contracts.filter((c) => c.tenantId === treeSelection.tenantId);
    }
    const targetSite = stations.find((s) => s.id === treeSelection.siteId);
    return contracts.filter(
      (c) =>
        c.siteIds.includes(treeSelection.siteId) ||
        (targetSite && c.id === targetSite.contractId)
    );
  }, [contracts, stations, treeSelection]);

  const contractStats = useMemo(() => {
    const activeCount = visibleContracts.filter((c) => c.status === 'active').length;
    const expiringCount = visibleContracts.filter((c) => c.status !== 'active').length;
    const avgUnit =
      visibleContracts.length > 0
        ? visibleContracts.reduce((a, c) => a + computeContractUnitPrice(c), 0) /
          visibleContracts.length
        : 0;
    const avgGridPrice =
      visibleContracts.length > 0
        ? visibleContracts.reduce((a, c) => a + c.gridFeedInPrice, 0) /
          visibleContracts.length
        : 0;
    return { activeCount, expiringCount, avgUnit, avgGridPrice };
  }, [visibleContracts]);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    const created: TariffContract = {
      id: `c-${Date.now()}`,
      code: `HT-2026-${String(contracts.length + 101)}`,
      name: newName.trim(),
      tenantId: newTenantId,
      siteIds: stations.filter((s) => s.tenantId === newTenantId).map((s) => s.id),
      type: newType,
      fixedPrice: newType === 'fixed' ? newFixedPrice : undefined,
      gridFeedInPrice: newGridPrice,
      baseUtilityPrice: 0.88,
      peakPrice: newPeakPrice,
      flatPrice: newFlatPrice,
      valleyPrice: newValleyPrice,
      startDate: '2026-12-01',
      endDate: '2046-11-30',
      billingCycle: '按月抄表结算',
      status: 'active',
    };
    onAddContract(created);
    setShowCreate(false);
    setNewName('');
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
        {/* Compact Contract KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <div className="text-xs text-slate-500">签约电费合同总数</div>
            <div className="font-num text-2xl font-semibold text-slate-900 mt-1.5">
              {visibleContracts.length}
              <span className="text-xs font-normal text-slate-500 ml-1">份</span>
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <div className="text-xs text-slate-500">执行中 / 即将到期</div>
            <div className="font-num text-2xl font-semibold text-emerald-700 mt-1.5">
              {contractStats.activeCount}
              <span className="text-base font-normal text-slate-400">
                {' '}
                / {contractStats.expiringCount}
              </span>
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <div className="text-xs text-slate-500">协议平均自用单价</div>
            <div className="font-num text-2xl font-semibold text-slate-900 mt-1.5">
              ¥{contractStats.avgUnit.toFixed(3)}
              <span className="text-xs font-normal text-slate-500 ml-1">/kWh</span>
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <div className="text-xs text-slate-500">平均余电上网单价</div>
            <div className="font-num text-2xl font-semibold text-teal-700 mt-1.5">
              ¥{contractStats.avgGridPrice.toFixed(3)}
              <span className="text-xs font-normal text-slate-500 ml-1">/kWh</span>
            </div>
          </div>
        </div>

        {/* Full-Width Contracts Table */}
        <div className="bg-white border border-slate-200 rounded-lg">
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                电费合同台账 · <span className="font-normal text-slate-500">{scopeLabel}</span>
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setShowCreate(true)}
              className="h-8 px-3.5 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-md inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              新建电费合同
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500 font-medium">
                  <th className="py-2.5 px-4 whitespace-nowrap">合同名称 / 编号</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">签约企业 / 覆盖电站</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">计费模式与电价条款</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">自用核算单价</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">余电上网单价</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">结算周期</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">状态 / 有效期</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleContracts.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-slate-500">
                      当前范围内暂无电费合同记录。
                    </td>
                  </tr>
                ) : (
                  visibleContracts.map((c) => {
                    const unitPrice = computeContractUnitPrice(c);
                    const linkedStations = stations.filter(
                      (s) => s.contractId === c.id || c.siteIds.includes(s.id)
                    );
                    return (
                      <tr key={c.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900">{c.name}</div>
                          <div className="font-num text-[11px] text-slate-400">
                            {c.code}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="text-slate-800">{tenantMap[c.tenantId]?.name}</div>
                          <div className="text-[11px] text-slate-400 max-w-[220px] truncate">
                            {linkedStations.length > 0
                              ? linkedStations.map((s) => s.name).join('、')
                              : '暂无关联电站'}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="text-slate-800 font-medium">
                            {TYPE_LABELS[c.type]}
                          </div>
                          <div className="text-[11px] text-slate-500 font-num">
                            {c.type === 'fixed'
                              ? `固定自用电价 ¥${(c.fixedPrice ?? 0.72).toFixed(2)}/kWh`
                              : `峰 ¥${(c.peakPrice ?? 1.15).toFixed(2)} / 平 ¥${(c.flatPrice ?? 0.74).toFixed(2)} / 谷 ¥${(c.valleyPrice ?? 0.36).toFixed(2)}`}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right font-num font-medium text-slate-900 whitespace-nowrap">
                          ¥{unitPrice.toFixed(3)}/kWh
                        </td>
                        <td className="py-3 px-4 text-right font-num text-slate-700 whitespace-nowrap">
                          ¥{c.gridFeedInPrice.toFixed(3)}/kWh
                        </td>
                        <td className="py-3 px-4 text-slate-600 whitespace-nowrap">
                          {c.billingCycle}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div
                            className={
                              c.status === 'active'
                                ? 'text-emerald-700 font-medium'
                                : 'text-amber-700 font-medium'
                            }
                          >
                            {c.status === 'active' ? '执行中' : '即将到期'}
                          </div>
                          <div className="font-num text-[11px] text-slate-400">
                            {c.startDate} 至 {c.endDate}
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

        {/* Create Contract Modal */}
        {showCreate && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
            <form
              onSubmit={handleCreate}
              className="bg-white border border-slate-200 rounded-lg w-full max-w-lg p-5 space-y-4"
            >
              <h3 className="text-base font-semibold text-slate-900">新建电费协议</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
                <div className="sm:col-span-2">
                  <label className="block font-medium text-slate-700 mb-1">合同名称</label>
                  <input
                    type="text"
                    required
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="例如：青松三期分布式光伏分时电价协议"
                    className="w-full px-3 py-2 border border-slate-200 rounded-md focus:outline-none focus:border-teal-600"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">签约企业</label>
                  <select
                    value={newTenantId}
                    onChange={(e) => setNewTenantId(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-md focus:outline-none focus:border-teal-600"
                  >
                    {TENANTS.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">协议类型</label>
                  <select
                    value={newType}
                    onChange={(e) => setNewType(e.target.value as ContractType)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-md focus:outline-none focus:border-teal-600"
                  >
                    <option value="fixed">固定电价协议</option>
                    <option value="tou">分时电价协议</option>
                  </select>
                </div>

                {newType === 'fixed' ? (
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">
                      固定电价 (元/kWh)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.2"
                      max="2"
                      value={newFixedPrice}
                      onChange={(e) => setNewFixedPrice(Number(e.target.value))}
                      className="w-full px-3 py-2 border border-slate-200 rounded-md font-num"
                    />
                  </div>
                ) : (
                  <>
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">
                        峰段电价 (元/kWh)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0.3"
                        max="2.5"
                        value={newPeakPrice}
                        onChange={(e) => setNewPeakPrice(Number(e.target.value))}
                        className="w-full px-3 py-2 border border-slate-200 rounded-md font-num"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">
                        平段电价 (元/kWh)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0.2"
                        max="2"
                        value={newFlatPrice}
                        onChange={(e) => setNewFlatPrice(Number(e.target.value))}
                        className="w-full px-3 py-2 border border-slate-200 rounded-md font-num"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">
                        谷段电价 (元/kWh)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0.1"
                        max="1.5"
                        value={newValleyPrice}
                        onChange={(e) => setNewValleyPrice(Number(e.target.value))}
                        className="w-full px-3 py-2 border border-slate-200 rounded-md font-num"
                      />
                    </div>
                  </>
                )}

                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    余电上网电价 (元/kWh)
                  </label>
                  <input
                    type="number"
                    step="0.001"
                    value={newGridPrice}
                    onChange={(e) => setNewGridPrice(Number(e.target.value))}
                    className="w-full px-3 py-2 border border-slate-200 rounded-md font-num"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-md cursor-pointer"
                >
                  保存合同
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
};
