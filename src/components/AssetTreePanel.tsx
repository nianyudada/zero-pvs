import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BatteryCharging,
  Building2,
  ChevronDown,
  ChevronRight,
  Cpu,
  Gauge,
  Layers,
  PanelLeftClose,
  PanelLeftOpen,
  Plug,
  Radio,
  Search,
  Server,
  Sun,
  X,
  Zap,
} from 'lucide-react';
import { TENANTS } from '../data/demoData';
import { AlarmLog, PVStation, SiteStatus } from '../types';

export type TreeDeviceKind =
  | 'inverter'
  | 'storage'
  | 'transformer'
  | 'meter'
  | 'load'
  | 'weather'
  | 'charger'
  | 'cabinet'
  | 'gateway';

export interface AssetTreeDeviceNode {
  deviceId: string;
  deviceCode: string;
  deviceName: string;
  deviceKind: TreeDeviceKind;
  model?: string;
  status: SiteStatus;
}

export type AssetTreeSelection =
  | { type: 'all' }
  | { type: 'tenant'; tenantId: string }
  | { type: 'site'; siteId: string; tenantId: string }
  | {
      type: 'inverter';
      inverterId: string;
      inverterCode: string;
      siteId: string;
      tenantId: string;
    }
  | {
      type: 'device';
      deviceId: string;
      deviceCode: string;
      deviceName: string;
      deviceKind: TreeDeviceKind;
      siteId: string;
      tenantId: string;
    };

interface AssetTreePanelProps {
  stations: PVStation[];
  selection: AssetTreeSelection;
  onSelect: (next: AssetTreeSelection) => void;
  allowAll?: boolean;
  allowTenantSelect?: boolean;
  showInverters?: boolean;
  deviceMode?: 'none' | 'inverters' | 'all';
  defaultExpandSelectedSite?: boolean;
  includeExtraAlarmDevices?: boolean;
  alarms?: AlarmLog[];
  title?: string;
}

const STATUS_DOT: Record<SiteStatus, string> = {
  normal: 'bg-emerald-600',
  warning: 'bg-amber-600',
  fault: 'bg-red-600',
  offline: 'bg-slate-400',
};

let persistedTreeCollapsed = false;

export function doesAlarmMatchTreeDevice(
  alarm: AlarmLog,
  target: {
    siteId: string;
    deviceCode: string;
    deviceKind: TreeDeviceKind;
  }
): boolean {
  if (alarm.siteId !== target.siteId) return false;
  if (alarm.deviceCode === target.deviceCode) return true;
  if (target.deviceKind === 'inverter') {
    const shortCode = target.deviceCode.replace(/^INV-/i, '');
    return (
      alarm.deviceType === '逆变器' &&
      (alarm.deviceCode === target.deviceCode || alarm.deviceName.includes(shortCode))
    );
  }
  if (target.deviceKind === 'storage') {
    return alarm.deviceType === '储能变流器';
  }
  if (target.deviceKind === 'transformer') {
    return alarm.deviceType === '变压器';
  }
  if (target.deviceKind === 'meter') {
    return alarm.deviceType === '智能电表';
  }
  if (target.deviceKind === 'weather') {
    return alarm.deviceType === '辐照仪' || alarm.deviceName.includes('气象站');
  }
  if (target.deviceKind === 'cabinet') {
    return alarm.deviceType === '并网柜' && alarm.deviceCode === target.deviceCode;
  }
  if (target.deviceKind === 'charger') {
    return alarm.deviceType === '充电桩' && alarm.deviceCode === target.deviceCode;
  }
  if (target.deviceKind === 'gateway') {
    return alarm.deviceType === '数采网关' && alarm.deviceCode === target.deviceCode;
  }
  return false;
}

function mapAlarmDeviceTypeToKind(deviceType: string): TreeDeviceKind {
  if (deviceType === '逆变器') return 'inverter';
  if (deviceType === '储能变流器' || deviceType === '储能空调') return 'storage';
  if (deviceType === '变压器') return 'transformer';
  if (deviceType === '智能电表') return 'meter';
  if (deviceType === '辐照仪') return 'weather';
  if (deviceType === '充电桩') return 'charger';
  if (deviceType === '并网柜') return 'cabinet';
  return 'gateway';
}

export function buildTreeDevicesForSite(
  site: PVStation,
  mode: 'none' | 'inverters' | 'all',
  alarms?: AlarmLog[],
  includeExtraAlarmDevices = false
): AssetTreeDeviceNode[] {
  if (mode === 'none') return [];

  const inverterNodes: AssetTreeDeviceNode[] = site.inverters.map((inv) => ({
    deviceId: inv.id,
    deviceCode: inv.code,
    deviceName: inv.code,
    deviceKind: 'inverter',
    model: inv.model,
    status: inv.status,
  }));

  if (mode === 'inverters') return inverterNodes;

  const siteUnrecovered = (alarms ?? []).filter(
    (a) => a.siteId === site.id && a.status === '未恢复'
  );
  const statusFromAlarms = (
    predicate: (a: AlarmLog) => boolean,
    fallback: SiteStatus
  ): SiteStatus => {
    const matched = siteUnrecovered.filter(predicate);
    if (matched.some((a) => a.level === '紧急')) return 'fault';
    if (matched.length > 0) return 'warning';
    return fallback;
  };

  const baseStatus: SiteStatus = site.status === 'offline' ? 'offline' : 'normal';
  const nodes: AssetTreeDeviceNode[] = [...inverterNodes];

  if (site.storage) {
    nodes.push({
      deviceId: 'storage',
      deviceCode: 'PCS-01',
      deviceName: '储能 PCS-01',
      deviceKind: 'storage',
      model: 'ES-PCS-500K-LC',
      status: statusFromAlarms((a) => a.deviceType === '储能变流器', 'normal'),
    });
  }

  nodes.push(
    {
      deviceId: 'tx-t1',
      deviceCode: 'T1',
      deviceName: '1# 变压器 T1',
      deviceKind: 'transformer',
      model: 'SCB14-10kV',
      status: statusFromAlarms((a) => a.deviceType === '变压器', baseStatus),
    },
    {
      deviceId: 'meter-m0',
      deviceCode: 'M0',
      deviceName: '关口计量表 M0',
      deviceKind: 'meter',
      model: 'DTSD1352-G',
      status: statusFromAlarms((a) => a.deviceType === '智能电表', baseStatus),
    },
    {
      deviceId: 'load-main',
      deviceCode: 'LOAD-01',
      deviceName: '配电负荷总表',
      deviceKind: 'load',
      model: 'PM8200',
      status: baseStatus,
    },
    {
      deviceId: 'weather-01',
      deviceCode: 'WTH-01',
      deviceName: '环境气象站',
      deviceKind: 'weather',
      model: 'MET-PV90',
      status: statusFromAlarms(
        (a) => a.deviceType === '辐照仪' || a.deviceName.includes('气象站'),
        baseStatus
      ),
    }
  );

  if (includeExtraAlarmDevices && alarms) {
    const siteAlarms = alarms.filter((a) => a.siteId === site.id);
    const seenExtraCodes = new Set<string>();
    for (const al of siteAlarms) {
      const alreadyCovered = nodes.some((n) =>
        doesAlarmMatchTreeDevice(al, {
          siteId: site.id,
          deviceCode: n.deviceCode,
          deviceKind: n.deviceKind,
        })
      );
      if (alreadyCovered || seenExtraCodes.has(al.deviceCode)) continue;
      seenExtraCodes.add(al.deviceCode);
      const devAlarms = siteUnrecovered.filter((a) => a.deviceCode === al.deviceCode);
      const extraStatus: SiteStatus = devAlarms.some((a) => a.level === '紧急')
        ? 'fault'
        : devAlarms.length > 0
        ? 'warning'
        : 'normal';
      nodes.push({
        deviceId: `extra-${al.deviceCode}`,
        deviceCode: al.deviceCode,
        deviceName: al.deviceName,
        deviceKind: mapAlarmDeviceTypeToKind(al.deviceType),
        status: extraStatus,
      });
    }
  }

  return nodes;
}

function getDeviceIcon(kind: TreeDeviceKind) {
  switch (kind) {
    case 'inverter':
      return Cpu;
    case 'storage':
      return BatteryCharging;
    case 'transformer':
      return Zap;
    case 'meter':
      return Gauge;
    case 'load':
      return Activity;
    case 'weather':
      return Sun;
    case 'charger':
      return Plug;
    case 'cabinet':
      return Server;
    default:
      return Radio;
  }
}

export function getSelectionLabel(
  selection: AssetTreeSelection,
  stations: PVStation[]
): string {
  if (selection.type === 'all') return '全部企业';
  if (selection.type === 'tenant') {
    return TENANTS.find((t) => t.id === selection.tenantId)?.name ?? '全部企业';
  }
  const site = stations.find((s) => s.id === selection.siteId);
  if (selection.type === 'inverter') {
    return site ? `${site.name} / ${selection.inverterCode}` : selection.inverterCode;
  }
  if (selection.type === 'device') {
    return site ? `${site.name} / ${selection.deviceName}` : selection.deviceName;
  }
  return site ? site.name : '全部企业';
}

export const AssetTreePanel: React.FC<AssetTreePanelProps> = ({
  stations,
  selection,
  onSelect,
  allowAll = true,
  allowTenantSelect = true,
  showInverters = false,
  deviceMode,
  defaultExpandSelectedSite = false,
  includeExtraAlarmDevices = false,
  alarms,
  title,
}) => {
  const effectiveDeviceMode: 'none' | 'inverters' | 'all' =
    deviceMode ?? (showInverters ? 'inverters' : 'none');
  const hasDevices = effectiveDeviceMode !== 'none';
  const resolvedTitle = title ?? (hasDevices ? '资产结构树' : '企业与站点目录');

  const [isCollapsed, setIsCollapsed] = useState<boolean>(persistedTreeCollapsed);
  const [keyword, setKeyword] = useState('');
  const [expandedTenants, setExpandedTenants] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(TENANTS.map((t) => [t.id, true]))
  );
  const [expandedSites, setExpandedSites] = useState<Record<string, boolean>>(() => {
    if (
      defaultExpandSelectedSite &&
      hasDevices &&
      (selection.type === 'inverter' || selection.type === 'device')
    ) {
      return { [selection.siteId]: true };
    }
    return {};
  });

  // Auto-expand ancestor tenant (and site when defaultExpandSelectedSite is active on a device/inverter)
  useEffect(() => {
    if (
      selection.type === 'tenant' ||
      selection.type === 'site' ||
      selection.type === 'inverter' ||
      selection.type === 'device'
    ) {
      setExpandedTenants((prev) =>
        prev[selection.tenantId] ? prev : { ...prev, [selection.tenantId]: true }
      );
    }
    if (
      defaultExpandSelectedSite &&
      hasDevices &&
      (selection.type === 'inverter' || selection.type === 'device')
    ) {
      setExpandedSites((prev) =>
        prev[selection.siteId] ? prev : { ...prev, [selection.siteId]: true }
      );
    }
  }, [selection, defaultExpandSelectedSite, hasDevices]);

  const toggleCollapsed = (next: boolean) => {
    persistedTreeCollapsed = next;
    setIsCollapsed(next);
  };

  const siteDevicesMap = useMemo(() => {
    const map: Record<string, AssetTreeDeviceNode[]> = {};
    stations.forEach((s) => {
      map[s.id] = buildTreeDevicesForSite(
        s,
        effectiveDeviceMode,
        alarms,
        includeExtraAlarmDevices
      );
    });
    return map;
  }, [stations, effectiveDeviceMode, alarms, includeExtraAlarmDevices]);

  const totalDeviceCount = useMemo(
    () =>
      Object.values(siteDevicesMap).reduce((sum, list) => sum + list.length, 0),
    [siteDevicesMap]
  );

  const alarmCounts = useMemo(() => {
    if (!alarms) return null;
    const bySite: Record<string, number> = {};
    const byTenant: Record<string, number> = {};
    let total = 0;
    for (const al of alarms) {
      if (al.status !== '未恢复') continue;
      total += 1;
      bySite[al.siteId] = (bySite[al.siteId] ?? 0) + 1;
      byTenant[al.tenantId] = (byTenant[al.tenantId] ?? 0) + 1;
    }
    return { total, bySite, byTenant };
  }, [alarms]);

  const deviceAlarmCounts = useMemo(() => {
    if (!alarms || !hasDevices) return null;
    const map: Record<string, number> = {};
    const unrecovered = alarms.filter((a) => a.status === '未恢复');
    stations.forEach((site) => {
      const devs = siteDevicesMap[site.id] ?? [];
      devs.forEach((dev) => {
        const count = unrecovered.filter((a) =>
          doesAlarmMatchTreeDevice(a, {
            siteId: site.id,
            deviceCode: dev.deviceCode,
            deviceKind: dev.deviceKind,
          })
        ).length;
        if (count > 0) {
          map[`${site.id}:${dev.deviceId}`] = count;
        }
      });
    });
    return map;
  }, [alarms, hasDevices, stations, siteDevicesMap]);

  const groupedTree = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return TENANTS.map((tenant) => {
      const tenantStations = stations.filter((s) => s.tenantId === tenant.id);
      if (!q) {
        return {
          tenant,
          stationEntries: tenantStations.map((site) => ({
            site,
            devices: siteDevicesMap[site.id] ?? [],
            matchedByDevice: false,
          })),
          matchedByTenant: false,
        };
      }
      const tenantMatch =
        tenant.name.toLowerCase().includes(q) ||
        tenant.region.toLowerCase().includes(q);

      const stationEntries: Array<{
        site: PVStation;
        devices: AssetTreeDeviceNode[];
        matchedByDevice: boolean;
      }> = [];

      tenantStations.forEach((site) => {
        const siteDevices = siteDevicesMap[site.id] ?? [];
        const siteMatch =
          tenantMatch ||
          site.name.toLowerCase().includes(q) ||
          site.code.toLowerCase().includes(q);

        if (siteMatch) {
          stationEntries.push({
            site,
            devices: siteDevices,
            matchedByDevice: false,
          });
        } else if (hasDevices) {
          const matchedDevs = siteDevices.filter(
            (dev) =>
              dev.deviceCode.toLowerCase().includes(q) ||
              dev.deviceName.toLowerCase().includes(q) ||
              (dev.model?.toLowerCase().includes(q) ?? false)
          );
          if (matchedDevs.length > 0) {
            stationEntries.push({
              site,
              devices: matchedDevs,
              matchedByDevice: true,
            });
          }
        }
      });

      return {
        tenant,
        stationEntries,
        matchedByTenant: tenantMatch,
      };
    }).filter((g) => g.stationEntries.length > 0 || g.matchedByTenant);
  }, [stations, keyword, hasDevices, siteDevicesMap]);

  const toggleExpandTenant = (tenantId: string) => {
    setExpandedTenants((prev) => ({ ...prev, [tenantId]: !prev[tenantId] }));
  };

  const toggleExpandSite = (siteId: string) => {
    setExpandedSites((prev) => ({ ...prev, [siteId]: !prev[siteId] }));
  };

  const handleTenantClick = (tenantId: string, tenantStations: PVStation[]) => {
    setExpandedTenants((prev) => ({ ...prev, [tenantId]: true }));
    if (allowTenantSelect) {
      onSelect({ type: 'tenant', tenantId });
    } else if (tenantStations[0]) {
      onSelect({ type: 'site', siteId: tenantStations[0].id, tenantId });
    }
  };

  const handleDeviceClick = (site: PVStation, dev: AssetTreeDeviceNode) => {
    if (effectiveDeviceMode === 'inverters') {
      onSelect({
        type: 'inverter',
        inverterId: dev.deviceId,
        inverterCode: dev.deviceCode,
        siteId: site.id,
        tenantId: site.tenantId,
      });
    } else {
      onSelect({
        type: 'device',
        deviceId: dev.deviceId,
        deviceCode: dev.deviceCode,
        deviceName: dev.deviceName,
        deviceKind: dev.deviceKind,
        siteId: site.id,
        tenantId: site.tenantId,
      });
    }
  };

  const activeLabel = getSelectionLabel(selection, stations);

  if (isCollapsed) {
    return (
      <aside
        aria-label="已收起的资产结构树"
        className="w-full lg:w-10 shrink-0 bg-white border border-slate-200 rounded-lg lg:sticky lg:top-0 overflow-hidden"
      >
        {/* Mobile / Tablet Compact Collapsed Bar */}
        <button
          type="button"
          onClick={() => toggleCollapsed(false)}
          title="展开结构树"
          className="w-full flex lg:hidden items-center justify-between gap-2 px-3.5 py-2.5 text-xs text-slate-700 hover:bg-slate-50 transition-colors"
        >
          <span className="flex items-center gap-2 min-w-0">
            <PanelLeftOpen className="w-4 h-4 text-teal-700 shrink-0" />
            <span className="font-semibold text-slate-900 shrink-0">{resolvedTitle}</span>
            <span className="text-slate-300" aria-hidden="true">·</span>
            <span className="text-slate-500 truncate">{activeLabel}</span>
          </span>
          <span className="text-teal-700 font-medium shrink-0">展开目录</span>
        </button>

        {/* Desktop Slim Expand Rail */}
        <button
          type="button"
          onClick={() => toggleCollapsed(false)}
          title={`展开${resolvedTitle}（当前：${activeLabel}）`}
          aria-label={`展开${resolvedTitle}`}
          className="hidden lg:flex w-10 flex-col items-center py-3 gap-3 text-slate-500 hover:text-teal-700 hover:bg-teal-50/50 transition-colors cursor-pointer"
        >
          <PanelLeftOpen className="w-4 h-4 shrink-0" />
          <span className="w-4 h-px bg-slate-200" aria-hidden="true" />
          <span className="text-[11px] font-medium tracking-widest select-none [writing-mode:vertical-rl]">
            {resolvedTitle}
          </span>
          {alarmCounts && alarmCounts.total > 0 && (
            <span className="font-num text-[10px] font-semibold text-red-600 mt-0.5">
              {alarmCounts.total}
            </span>
          )}
        </button>
      </aside>
    );
  }

  return (
    <aside
      aria-label="资产结构树"
      className={`w-full ${
        hasDevices ? 'lg:w-[252px]' : 'lg:w-[236px]'
      } shrink-0 bg-white border border-slate-200 rounded-lg lg:sticky lg:top-0 flex flex-col`}
    >
      <div className="px-3.5 py-2.5 border-b border-slate-200 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-xs font-semibold text-slate-900 truncate">
            {resolvedTitle}
          </span>
          <span className="text-[11px] font-num text-slate-400 shrink-0">
            {effectiveDeviceMode === 'all'
              ? `${stations.length}站/${totalDeviceCount}台`
              : effectiveDeviceMode === 'inverters'
              ? `${stations.length}站/${totalDeviceCount}机`
              : `${TENANTS.length}企/${stations.length}站`}
          </span>
        </div>
        <button
          type="button"
          onClick={() => toggleCollapsed(true)}
          title="收起结构树"
          aria-label="收起结构树"
          className="p-1 text-slate-400 hover:text-teal-700 hover:bg-slate-100 rounded transition-colors shrink-0 cursor-pointer"
        >
          <PanelLeftClose className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="p-2.5 border-b border-slate-100">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder={
              effectiveDeviceMode === 'all'
                ? '搜索企业、电站或设备...'
                : effectiveDeviceMode === 'inverters'
                ? '搜索企业、电站或逆变器...'
                : '搜索企业或电站...'
            }
            className="w-full h-8 pl-8 pr-7 text-xs bg-slate-50/70 border border-slate-200 rounded-md text-slate-800 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-teal-600"
          />
          {keyword && (
            <button
              type="button"
              onClick={() => setKeyword('')}
              aria-label="清空搜索"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      <div className="p-2 space-y-1 max-h-[300px] lg:max-h-[calc(100vh-13rem)] overflow-y-auto text-xs">
        {allowAll && (
          <button
            type="button"
            onClick={() => onSelect({ type: 'all' })}
            className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-md transition-colors text-left cursor-pointer ${
              selection.type === 'all'
                ? 'bg-teal-50 text-teal-800 font-semibold'
                : 'text-slate-700 hover:bg-slate-50'
            }`}
          >
            <span className="flex items-center gap-2 min-w-0">
              <Layers
                className={`w-3.5 h-3.5 shrink-0 ${
                  selection.type === 'all' ? 'text-teal-700' : 'text-slate-400'
                }`}
              />
              <span className="truncate">全部企业</span>
            </span>
            {alarmCounts ? (
              alarmCounts.total > 0 ? (
                <span className="font-num text-[11px] font-semibold text-red-600 shrink-0">
                  {alarmCounts.total}
                </span>
              ) : (
                <span className="font-num text-[11px] text-slate-400 shrink-0">0</span>
              )
            ) : (
              <span className="font-num text-[11px] text-slate-400 shrink-0">
                {stations.length}
              </span>
            )}
          </button>
        )}

        {groupedTree.length === 0 ? (
          <div className="py-6 text-center text-[11px] text-slate-400">
            {effectiveDeviceMode === 'all'
              ? '未找到匹配的企业、电站或设备'
              : effectiveDeviceMode === 'inverters'
              ? '未找到匹配的企业、电站或逆变器'
              : '未找到匹配的企业或电站'}
          </div>
        ) : (
          groupedTree.map(({ tenant, stationEntries }) => {
            const isExpanded = keyword.trim() ? true : !!expandedTenants[tenant.id];
            const isTenantActive =
              selection.type === 'tenant' && selection.tenantId === tenant.id;
            const hasActiveChild =
              (selection.type === 'site' ||
                selection.type === 'inverter' ||
                selection.type === 'device') &&
              selection.tenantId === tenant.id;
            const tenantUnrecovered = alarmCounts?.byTenant[tenant.id] ?? 0;

            return (
              <div key={tenant.id} className="space-y-0.5">
                <div
                  className={`flex items-center rounded-md transition-colors ${
                    isTenantActive
                      ? 'bg-teal-50 text-teal-800 font-semibold'
                      : hasActiveChild
                      ? 'text-slate-900 font-medium hover:bg-slate-50'
                      : 'text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => toggleExpandTenant(tenant.id)}
                    aria-label={isExpanded ? `收起${tenant.name}` : `展开${tenant.name}`}
                    className="p-1.5 text-slate-400 hover:text-slate-700 shrink-0 cursor-pointer"
                  >
                    {isExpanded ? (
                      <ChevronDown className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleTenantClick(
                        tenant.id,
                        stationEntries.map((e) => e.site)
                      )
                    }
                    className="flex-1 flex items-center justify-between gap-1.5 py-1.5 pr-2 text-left min-w-0 cursor-pointer"
                  >
                    <span className="flex items-center gap-1.5 min-w-0">
                      <Building2
                        className={`w-3.5 h-3.5 shrink-0 ${
                          isTenantActive ? 'text-teal-700' : 'text-slate-400'
                        }`}
                      />
                      <span className="truncate">{tenant.name}</span>
                    </span>
                    {alarmCounts ? (
                      tenantUnrecovered > 0 ? (
                        <span className="font-num text-[11px] font-semibold text-red-600 shrink-0">
                          {tenantUnrecovered}
                        </span>
                      ) : (
                        <span className="font-num text-[11px] text-slate-400 shrink-0">
                          {stationEntries.length}
                        </span>
                      )
                    ) : (
                      <span className="font-num text-[11px] text-slate-400 shrink-0">
                        {stationEntries.length}
                      </span>
                    )}
                  </button>
                </div>

                {isExpanded && (
                  <div className="ml-3.5 pl-2 border-l border-slate-200/80 space-y-0.5 py-0.5">
                    {stationEntries.map(({ site, devices, matchedByDevice }) => {
                      const isSiteActive =
                        selection.type === 'site' && selection.siteId === site.id;
                      const hasActiveDevice =
                        (selection.type === 'inverter' ||
                          selection.type === 'device') &&
                        selection.siteId === site.id;
                      const siteUnrecovered = alarmCounts?.bySite[site.id] ?? 0;
                      const canExpandSite = hasDevices && devices.length > 0;
                      const isSiteExpanded =
                        canExpandSite &&
                        (keyword.trim()
                          ? matchedByDevice || !!expandedSites[site.id]
                          : !!expandedSites[site.id]);

                      return (
                        <div key={site.id} className="space-y-0.5">
                          <div
                            className={`flex items-center rounded-md transition-colors ${
                              isSiteActive
                                ? 'bg-teal-50 text-teal-800 font-semibold'
                                : hasActiveDevice
                                ? 'text-slate-900 font-medium hover:bg-slate-50'
                                : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                            }`}
                          >
                            {canExpandSite && (
                              <button
                                type="button"
                                onClick={() => toggleExpandSite(site.id)}
                                aria-label={
                                  isSiteExpanded
                                    ? `收起${site.name}设备`
                                    : `展开${site.name}设备`
                                }
                                className="p-1 pl-1.5 text-slate-400 hover:text-slate-700 shrink-0 cursor-pointer"
                              >
                                {isSiteExpanded ? (
                                  <ChevronDown className="w-3 h-3" />
                                ) : (
                                  <ChevronRight className="w-3 h-3" />
                                )}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                onSelect({
                                  type: 'site',
                                  siteId: site.id,
                                  tenantId: site.tenantId,
                                })
                              }
                              className={`flex-1 flex items-center justify-between gap-1.5 py-1.5 pr-2 text-left min-w-0 cursor-pointer ${
                                canExpandSite ? 'pl-0.5' : 'pl-2'
                              }`}
                            >
                              <span className="flex items-center gap-1.5 min-w-0">
                                <span
                                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${STATUS_DOT[site.status]}`}
                                />
                                <span className="truncate">{site.name}</span>
                                {site.storage && (
                                  <span className="text-[10px] font-medium text-teal-700 shrink-0">
                                    [光储]
                                  </span>
                                )}
                              </span>
                              {alarmCounts && siteUnrecovered > 0 ? (
                                <span className="font-num text-[11px] font-semibold text-red-600 shrink-0">
                                  {siteUnrecovered}
                                </span>
                              ) : canExpandSite ? (
                                <span className="font-num text-[10px] text-slate-400 shrink-0">
                                  {devices.length}
                                </span>
                              ) : null}
                            </button>
                          </div>

                          {isSiteExpanded && (
                            <div className="ml-3 pl-2 border-l border-slate-200/70 space-y-0.5 py-0.5">
                              {devices.map((dev) => {
                                const isDevActive =
                                  (selection.type === 'inverter' &&
                                    selection.siteId === site.id &&
                                    selection.inverterId === dev.deviceId) ||
                                  (selection.type === 'device' &&
                                    selection.siteId === site.id &&
                                    selection.deviceId === dev.deviceId);
                                const DevIcon = getDeviceIcon(dev.deviceKind);
                                const devAlarmCount =
                                  deviceAlarmCounts?.[`${site.id}:${dev.deviceId}`] ?? 0;

                                return (
                                  <button
                                    key={dev.deviceId}
                                    type="button"
                                    onClick={() => handleDeviceClick(site, dev)}
                                    className={`w-full flex items-center justify-between gap-1.5 px-2 py-1 rounded-md text-left transition-colors cursor-pointer ${
                                      isDevActive
                                        ? 'bg-teal-50 text-teal-800 font-semibold'
                                        : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                                    }`}
                                  >
                                    <span className="flex items-center gap-1.5 min-w-0">
                                      <DevIcon
                                        className={`w-3 h-3 shrink-0 ${
                                          isDevActive ? 'text-teal-700' : 'text-slate-400'
                                        }`}
                                      />
                                      <span
                                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${STATUS_DOT[dev.status]}`}
                                      />
                                      <span
                                        className={`truncate text-[11px] ${
                                          dev.deviceKind === 'inverter' ? 'font-num' : ''
                                        }`}
                                      >
                                        {dev.deviceName}
                                      </span>
                                    </span>
                                    {devAlarmCount > 0 ? (
                                      <span className="font-num text-[10px] font-semibold text-red-600 shrink-0">
                                        {devAlarmCount}
                                      </span>
                                    ) : dev.status === 'fault' ? (
                                      <span className="text-[10px] font-medium text-red-600 shrink-0">
                                        故障
                                      </span>
                                    ) : dev.status === 'warning' ? (
                                      <span className="text-[10px] font-medium text-amber-600 shrink-0">
                                        预警
                                      </span>
                                    ) : dev.status === 'offline' ? (
                                      <span className="text-[10px] font-medium text-slate-400 shrink-0">
                                        离线
                                      </span>
                                    ) : null}
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
};
