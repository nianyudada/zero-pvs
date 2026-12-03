import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BatteryCharging, Compass, RefreshCw, Sun, Zap } from 'lucide-react';
import { TENANTS } from '../data/demoData';
import { InverterUnit, PVStation, SiteStatus } from '../types';
import { AssetTreePanel } from './AssetTreePanel';

interface SiteTopologyProps {
  stations: PVStation[];
  selectedSiteId: string;
  onChangeSite: (siteId: string) => void;
  onInspectDevice?: (siteId: string, deviceKey: string) => void;
}

interface TopologyStringSpec {
  id: string;
  label: string;
  mpptChannel: string;
  roofZone: string;
  moduleSpec: string;
  moduleCount: number;
  installedKwp: number;
  tiltDeg: number;
  orientation: string;
  azimuthDeg: number;
  voltageV: number;
  currentA: number;
  powerKw: number;
  status: SiteStatus;
}

interface StorageClusterSpec {
  id: string;
  name: string;
  cellType: string;
  capacityKwh: number;
  socPct: number;
  sohPct: number;
  voltageV: number;
  currentA: number;
  tempC: number;
  status: '正常放电' | '均衡运行';
}

const STATUS_DOT: Record<SiteStatus, string> = {
  normal: 'bg-emerald-600',
  warning: 'bg-amber-600',
  fault: 'bg-red-600',
  offline: 'bg-slate-400',
};

const STATUS_HEX: Record<SiteStatus, string> = {
  normal: '#059669',
  warning: '#D97706',
  fault: '#DC2626',
  offline: '#94A3B8',
};

const STATUS_LABEL: Record<SiteStatus, { text: string; color: string }> = {
  normal: { text: '正常运行', color: 'text-emerald-700' },
  warning: { text: '预警降额', color: 'text-amber-700' },
  fault: { text: '故障停机', color: 'text-red-700' },
  offline: { text: '通信离线', color: 'text-slate-500' },
};

function formatSyncTimestamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

/** Deterministic micro-fluctuation in [-1, 1] for realistic live SCADA telemetry */
function waveJitter(seed: number, tick: number): number {
  return Math.sin(tick * 1.37 + seed * 2.13) * 0.65 + Math.cos(tick * 0.83 + seed * 1.41) * 0.35;
}

function buildInverterStrings(
  site: PVStation,
  inv: InverterUnit,
  invIndex: number,
  liveInvKw: number,
  tick: number
): TopologyStringSpec[] {
  const isCarport = site.name.includes('车棚');
  const isSouthChina = site.region.includes('华南');

  const moduleWatt =
    inv.ratedKw >= 150 ? 610 : inv.ratedKw >= 125 ? 580 : inv.ratedKw >= 110 ? 570 : 550;
  const targetKwpPerString = (inv.ratedKw * 1.15) / inv.stringCount;
  const baseModuleCount = Math.max(
    12,
    Math.round((targetKwpPerString * 1000) / moduleWatt)
  );

  const zonePresets = isCarport
    ? [
        { zone: '东区车棚南坡', tilt: 8, orientation: '正南', azimuth: 180 },
        { zone: '东区车棚北坡', tilt: 8, orientation: '南偏东', azimuth: 170 },
      ]
    : isSouthChina
    ? [
        { zone: '冲压车间南跨屋面', tilt: 12, orientation: '正南', azimuth: 180 },
        { zone: '冲压车间西翼屋面', tilt: 15, orientation: '南偏西', azimuth: 192 },
        { zone: '涂装辅房平顶支架', tilt: 18, orientation: '正南', azimuth: 180 },
      ]
    : [
        { zone: '主厂房南坡甲区', tilt: 12, orientation: '正南', azimuth: 180 },
        { zone: '主厂房南坡乙区', tilt: 15, orientation: '南偏东', azimuth: 168 },
        { zone: '办公楼平顶支架区', tilt: 22, orientation: '正南', azimuth: 180 },
        { zone: '仓储东翼彩钢瓦面', tilt: 10, orientation: '南偏西', azimuth: 194 },
      ];

  const activeAvgKw =
    inv.status === 'fault' || inv.status === 'offline'
      ? 0
      : liveInvKw / Math.max(1, inv.stringCount);

  return Array.from({ length: inv.stringCount }, (_, idx) => {
    const preset = zonePresets[(invIndex + Math.floor(idx / 4)) % zonePresets.length];
    const moduleCount = idx % 5 === 4 ? baseModuleCount - 1 : baseModuleCount;
    const installedKwp = Number(((moduleCount * moduleWatt) / 1000).toFixed(2));
    const mpptIndex = Math.floor(idx / 2) + 1;

    let status: SiteStatus = 'normal';
    let factor = 0.96 + ((idx * 7 + invIndex * 3) % 9) * 0.01;
    if (inv.status === 'fault') {
      status = 'fault';
      factor = 0;
    } else if (inv.status === 'offline') {
      status = 'offline';
      factor = 0;
    } else if (inv.status === 'warning' && (idx === 3 || idx === 11)) {
      status = 'warning';
      factor = 0.78;
    }

    const jitter = waveJitter(invIndex * 31 + idx + 1, tick);
    const powerKw =
      status === 'fault' || status === 'offline'
        ? 0
        : Number(Math.max(0, activeAvgKw * factor * (1 + jitter * 0.008)).toFixed(2));
    const voltageV =
      status === 'fault' || status === 'offline'
        ? 0
        : Number((moduleCount * 41.2 + ((idx * 5) % 9) - 4 + jitter * 1.4).toFixed(1));
    const currentA =
      voltageV > 0 ? Number(((powerKw * 1000) / voltageV).toFixed(2)) : 0;

    return {
      id: `${inv.id}-str-${idx + 1}`,
      label: `PV${String(idx + 1).padStart(2, '0')}`,
      mpptChannel: `MPPT-${mpptIndex}`,
      roofZone: preset.zone,
      moduleSpec: `${moduleWatt}Wp 单晶双玻`,
      moduleCount,
      installedKwp,
      tiltDeg: preset.tilt,
      orientation: preset.orientation,
      azimuthDeg: preset.azimuth,
      voltageV,
      currentA,
      powerKw,
      status,
    };
  });
}

export const SiteTopology: React.FC<SiteTopologyProps> = ({
  stations,
  selectedSiteId,
  onChangeSite,
  onInspectDevice,
}) => {
  const site = useMemo(
    () => stations.find((s) => s.id === selectedSiteId) ?? stations[0],
    [stations, selectedSiteId]
  );

  // Active branch node: either an inverter ID or 'storage'
  const [selectedNodeId, setSelectedNodeId] = useState<string>(
    site.inverters[0]?.id ?? ''
  );
  const [selectedStringId, setSelectedStringId] = useState<string | null>(null);
  const [tick, setTick] = useState<number>(0);
  const [syncTime, setSyncTime] = useState<string>(() => formatSyncTimestamp(new Date()));

  useEffect(() => {
    setSelectedNodeId(site.inverters[0]?.id ?? '');
    setSelectedStringId(null);
  }, [site.id, site.inverters]);

  // Dynamic SCADA telemetry sync every 3 seconds
  useEffect(() => {
    const timer = window.setInterval(() => {
      setTick((prev) => prev + 1);
      setSyncTime(formatSyncTimestamp(new Date()));
    }, 3000);
    return () => window.clearInterval(timer);
  }, []);

  const handleManualSync = useCallback(() => {
    setTick((prev) => prev + 1);
    setSyncTime(formatSyncTimestamp(new Date()));
  }, []);

  const tenant = TENANTS.find((t) => t.id === site.tenantId);

  // Compute live fluctuating telemetry points across the entire electrical schematic
  const liveTelemetry = useMemo(() => {
    const siteSeed = site.id.split('').reduce((a, ch) => a + ch.charCodeAt(0), 0);

    // 1. Live inverter telemetry
    const inverters = site.inverters.map((inv, idx) => {
      const isEnergized = inv.status !== 'fault' && inv.status !== 'offline';
      const j = waveJitter(siteSeed + idx * 17, tick);
      const pacKw = isEnergized
        ? Number(Math.max(0, inv.currentKw * (1 + j * 0.012)).toFixed(1))
        : 0;
      const udcV = isEnergized ? Number((712 + idx * 4.5 + j * 3.2).toFixed(1)) : 0;
      const idcA =
        isEnergized && udcV > 0
          ? Number(((pacKw * 1000) / (udcV * (inv.efficiency / 100))).toFixed(1))
          : 0;
      const iacA = isEnergized
        ? Number(((pacKw * 1000) / (1.732 * 400 * 0.99)).toFixed(1))
        : 0;
      const tempC = Number((inv.temperature + j * 0.3).toFixed(1));
      return {
        inv,
        isEnergized,
        pacKw,
        udcV,
        idcA,
        iacA,
        tempC,
      };
    });

    // Scale station PV output slightly to align with station-level metering
    const invSumKw = inverters.reduce((a, x) => a + x.pacKw, 0);
    const pvTotalKw =
      site.status === 'offline'
        ? 0
        : Number(
            Math.max(
              invSumKw,
              site.currentPowerKw * (1 + waveJitter(siteSeed + 3, tick) * 0.008)
            ).toFixed(1)
          );

    // 2. Storage PCS telemetry
    const storageJitter = waveJitter(siteSeed + 41, tick);
    const storageKw = site.storage
      ? Number((site.storage.currentPowerKw * (1 + storageJitter * 0.01)).toFixed(1))
      : 0;
    const storageUdcV = site.storage
      ? Number((1327.6 + storageJitter * 1.8).toFixed(1))
      : 0;
    const storageIdcA =
      site.storage && storageUdcV > 0
        ? Number(((storageKw * 1000) / storageUdcV).toFixed(1))
        : 0;

    // 3. Factory load telemetry (derived realistically from dailyLoadKwh)
    const baseLoadKw = Math.max(
      site.currentPowerKw * 1.18,
      (site.dailyLoadKwh / 16.5) * 1.05
    );
    const loadKw = Number(
      (baseLoadKw * (1 + waveJitter(siteSeed + 73, tick) * 0.014)).toFixed(1)
    );
    const loadCosPhi = Number((0.95 + waveJitter(siteSeed + 79, tick) * 0.008).toFixed(2));
    const loadIacA = Number(((loadKw * 1000) / (1.732 * 400 * loadCosPhi)).toFixed(1));

    // 4. Kirchhoff busbar balance -> Grid tie point (positive = buying from grid, negative = feeding to grid)
    const gridNetKw = Number((loadKw - pvTotalKw - storageKw).toFixed(1));
    const busVoltageV = Number((401.2 + waveJitter(siteSeed + 5, tick) * 1.6).toFixed(1));
    const busFreqHz = Number((50.0 + waveJitter(siteSeed + 11, tick) * 0.02).toFixed(2));
    const hvVoltageKv = Number((10.22 + waveJitter(siteSeed + 13, tick) * 0.05).toFixed(2));
    const gridCosPhi = Number((0.97 + waveJitter(siteSeed + 19, tick) * 0.01).toFixed(2));

    // 5. Transformer sizing & telemetry
    const txRatedKva = Math.ceil((Math.max(site.capacityKw, loadKw) * 1.25) / 500) * 500;
    const txThroughputKw = Math.abs(gridNetKw);
    const txLoadPct = Number(
      Math.min(98, (txThroughputKw / Math.max(1, txRatedKva * 0.95)) * 100).toFixed(1)
    );
    const txOilTempC = Number(
      (41.5 + txLoadPct * 0.24 + waveJitter(siteSeed + 29, tick) * 0.4).toFixed(1)
    );
    const hvCurrentA = Number(
      ((txThroughputKw * 1000) / (1.732 * hvVoltageKv * 1000 * gridCosPhi)).toFixed(1)
    );

    return {
      inverters,
      pvTotalKw,
      storageKw,
      storageUdcV,
      storageIdcA,
      loadKw,
      loadCosPhi,
      loadIacA,
      gridNetKw,
      busVoltageV,
      busFreqHz,
      hvVoltageKv,
      hvCurrentA,
      gridCosPhi,
      txRatedKva,
      txLoadPct,
      txOilTempC,
    };
  }, [site, tick]);

  // Precompute live strings for all inverters of the current station
  const inverterStringsMap = useMemo(() => {
    const map: Record<string, TopologyStringSpec[]> = {};
    liveTelemetry.inverters.forEach((item, idx) => {
      map[item.inv.id] = buildInverterStrings(site, item.inv, idx, item.pacKw, tick);
    });
    return map;
  }, [site, liveTelemetry.inverters, tick]);

  const totalStringCount = useMemo(
    () => site.inverters.reduce((acc, inv) => acc + inv.stringCount, 0),
    [site]
  );

  const totalDcInstalledKwp = useMemo(() => {
    return Object.values(inverterStringsMap)
      .flat()
      .reduce((acc, str) => acc + str.installedKwp, 0);
  }, [inverterStringsMap]);

  const activeInverter =
    selectedNodeId === 'storage'
      ? null
      : site.inverters.find((inv) => inv.id === selectedNodeId) ??
        site.inverters[0] ??
        null;

  const activeStrings = activeInverter
    ? inverterStringsMap[activeInverter.id] ?? []
    : [];

  const activeStringDetail =
    activeStrings.find((s) => s.id === selectedStringId) ?? activeStrings[0] ?? null;

  const activeInverterDcKwp = useMemo(
    () => activeStrings.reduce((acc, s) => acc + s.installedKwp, 0),
    [activeStrings]
  );

  const storageClusters = useMemo<StorageClusterSpec[]>(() => {
    if (!site.storage) return [];
    const halfCap = Number((site.storage.capacityKwh / 2).toFixed(1));
    const halfKw = liveTelemetry.storageKw / 2;
    const j1 = waveJitter(101, tick);
    const j2 = waveJitter(202, tick);
    const v1 = Number((1328.4 + j1 * 1.4).toFixed(1));
    const v2 = Number((1326.8 + j2 * 1.4).toFixed(1));
    return [
      {
        id: 'bcu-1',
        name: '1# 磷酸铁锂电池簇（BCU-01）',
        cellType: 'LFP 280Ah · 1P416S 液冷',
        capacityKwh: halfCap,
        socPct: Math.min(100, site.storage.socPct + 1),
        sohPct: 98.6,
        voltageV: v1,
        currentA: Number(((halfKw * 1000) / v1).toFixed(1)),
        tempC: Number((26.2 + j1 * 0.2).toFixed(1)),
        status: '正常放电',
      },
      {
        id: 'bcu-2',
        name: '2# 磷酸铁锂电池簇（BCU-02）',
        cellType: 'LFP 280Ah · 1P416S 液冷',
        capacityKwh: halfCap,
        socPct: Math.max(0, site.storage.socPct - 1),
        sohPct: 98.4,
        voltageV: v2,
        currentA: Number(((halfKw * 1000) / v2).toFixed(1)),
        tempC: Number((26.8 + j2 * 0.2).toFixed(1)),
        status: '正常放电',
      },
    ];
  }, [site.storage, liveTelemetry.storageKw, tick]);

  // Compute single-line diagram horizontal layout coordinates
  const schematicBranches = useMemo(() => {
    type BranchItem =
      | { kind: 'inverter'; key: string; idx: number; data: (typeof liveTelemetry.inverters)[number] }
      | { kind: 'storage'; key: string }
      | { kind: 'load'; key: string };

    const items: BranchItem[] = liveTelemetry.inverters.map((item, idx) => ({
      kind: 'inverter',
      key: item.inv.id,
      idx,
      data: item,
    }));
    if (site.storage) {
      items.push({ kind: 'storage', key: 'storage' });
    }
    items.push({ kind: 'load', key: 'load' });

    const leftPad = 118;
    const rightPad = 962;
    const count = items.length;
    const step = count > 1 ? (rightPad - leftPad) / (count - 1) : 0;

    return items.map((item, i) => ({
      ...item,
      x: count === 1 ? 540 : leftPad + i * step,
    }));
  }, [liveTelemetry.inverters, site.storage]);

  const busLeftX = schematicBranches.length > 0 ? schematicBranches[0].x - 42 : 100;
  const busRightX =
    schematicBranches.length > 0
      ? schematicBranches[schematicBranches.length - 1].x + 42
      : 980;

  const statusMeta = STATUS_LABEL[site.status];

  return (
    <div className="flex flex-col lg:flex-row gap-5 items-start">
      {/* Left Tenant-Station Asset Structure Tree */}
      <AssetTreePanel
        stations={stations}
        selection={{ type: 'site', siteId: site.id, tenantId: site.tenantId }}
        onSelect={(next) => {
          if (next.type === 'site') {
            onChangeSite(next.siteId);
          }
        }}
        allowAll={false}
        allowTenantSelect={false}
      />

      {/* Right Topology Workspace */}
      <div className="flex-1 min-w-0 w-full space-y-5">
        {/* Station Summary Header */}
        <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2.5 text-xs">
              <h2 className="text-sm font-semibold text-slate-900">{site.name}</h2>
              <span className="font-num text-slate-400">({site.code})</span>
              <span className={`font-medium ${statusMeta.color}`}>{statusMeta.text}</span>
              {site.storage ? (
                <span className="text-teal-700 font-medium">
                  光储并网 · 含 {site.storage.powerKw} kW / {site.storage.capacityKwh} kWh 储能
                </span>
              ) : (
                <span className="text-slate-500">纯光伏并网</span>
              )}
            </div>
            <div className="text-xs text-slate-500 flex flex-wrap items-center gap-2">
              <span>所属企业：{tenant?.name}</span>
              <span aria-hidden="true">·</span>
              <span>逆变器 {site.inverters.length} 台</span>
              <span aria-hidden="true">·</span>
              <span>组串合计 {totalStringCount} 路</span>
              <span aria-hidden="true">·</span>
              <span>
                直流装机{' '}
                <span className="font-num font-medium text-slate-800">
                  {totalDcInstalledKwp.toFixed(1)} kWp
                </span>
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-red-600 inline-block" />
              断路器合闸
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs border border-emerald-600 bg-white inline-block" />
              断路器分闸
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3.5 h-0.5 bg-red-600 inline-block" />
              10kV 母线
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3.5 h-0.5 bg-teal-700 inline-block" />
              0.4kV 交流母线
            </span>
          </div>
        </div>

        {/* Standard Electrical Primary Single-Line Topology Diagram (一次电气主接线图) */}
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <h3 className="text-sm font-semibold text-slate-900">
                一次电气主接线拓扑图
              </h3>
              <span className="text-xs text-slate-500 font-num">
                10kV / 0.4kV · 装机 {site.capacityKw.toLocaleString()} kW
                {site.storage ? ` + 储能 ${site.storage.powerKw} kW` : ''}
              </span>
            </div>

            {/* Top-Right Live Sync Timestamp */}
            <div className="flex items-center gap-2 text-xs text-slate-600">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shrink-0" />
              <span className="text-slate-500">同步时间：</span>
              <span className="font-num font-medium text-slate-900">{syncTime}</span>
              <button
                type="button"
                onClick={handleManualSync}
                title="立即同步测点数据"
                className="ml-1 h-6 w-6 inline-flex items-center justify-center rounded border border-slate-200 bg-white text-slate-500 hover:text-teal-700 hover:border-teal-300 transition-colors cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
              </button>
            </div>
          </div>

          {/* Engineering Drafting Viewport */}
          <div className="relative bg-slate-50/45 overflow-x-auto">
            <div className="min-w-[900px] px-4 py-4">
              <svg
                viewBox="0 0 1080 518"
                className="w-full h-auto block select-none"
                role="img"
                aria-label={`${site.name}一次电气主接线拓扑图`}
              >
                <defs>
                  {/* Subtle engineering grid background */}
                  <pattern id="scadaGrid" width="24" height="24" patternUnits="userSpaceOnUse">
                    <path
                      d="M 24 0 L 0 0 0 24"
                      fill="none"
                      stroke="#E2E8F0"
                      strokeWidth="0.6"
                      opacity="0.7"
                    />
                  </pattern>

                  {/* Animated power flow stroke */}
                  <style>{`
                    @keyframes scadaFlowDown {
                      from { stroke-dashoffset: 24; }
                      to { stroke-dashoffset: 0; }
                    }
                    @keyframes scadaFlowUp {
                      from { stroke-dashoffset: 0; }
                      to { stroke-dashoffset: 24; }
                    }
                    .flow-down {
                      stroke-dasharray: 5 7;
                      animation: scadaFlowDown 1.15s linear infinite;
                    }
                    .flow-up {
                      stroke-dasharray: 5 7;
                      animation: scadaFlowUp 1.15s linear infinite;
                    }
                  `}</style>
                </defs>

                {/* Grid Canvas */}
                <rect x="0" y="0" width="1080" height="518" fill="url(#scadaGrid)" rx="6" />

                {/* ======================================================
                    LEVEL 0: 10kV UTILITY GRID BUSBAR (TOP)
                ====================================================== */}
                <line
                  x1="310"
                  y1="32"
                  x2="770"
                  y2="32"
                  stroke="#DC2626"
                  strokeWidth="4"
                  strokeLinecap="round"
                />
                {/* Utility Grid Incoming Symbol */}
                <text
                  x="310"
                  y="21"
                  fontSize="11.5"
                  fontWeight="600"
                  fill="#991B1B"
                >
                  10kV 公共电网进线母线
                </text>
                <text
                  x="770"
                  y="21"
                  textAnchor="end"
                  fontSize="11"
                  fontWeight="600"
                  fill="#475569"
                  className="font-num"
                >
                  Uab {liveTelemetry.hvVoltageKv.toFixed(2)} kV · f {liveTelemetry.busFreqHz.toFixed(2)} Hz
                </text>

                {/* Main Vertical HV Trunk from 10kV Bus to Transformer */}
                <line x1="540" y1="32" x2="540" y2="112" stroke="#DC2626" strokeWidth="2.2" />
                <line
                  x1="540"
                  y1="36"
                  x2="540"
                  y2="110"
                  stroke="#FCA5A5"
                  strokeWidth="2.2"
                  className={liveTelemetry.gridNetKw >= 0 ? 'flow-down' : 'flow-up'}
                />

                {/* 10kV Disconnector + Breaker QF0 */}
                <rect
                  x="533"
                  y="54"
                  width="14"
                  height="18"
                  fill="#DC2626"
                  stroke="#991B1B"
                  strokeWidth="1.5"
                  rx="1"
                />
                <text x="525" y="67" textAnchor="end" fontSize="10.5" fontWeight="600" fill="#334155" className="font-num">
                  QF0 (合)
                </text>

                {/* Metering CT Circle M0 on HV Trunk */}
                <circle cx="540" cy="90" r="8" fill="#FFFFFF" stroke="#0F766E" strokeWidth="1.5" />
                <text x="540" y="93.5" textAnchor="middle" fontSize="8.5" fontWeight="700" fill="#0F766E">
                  M0
                </text>

                {/* Dynamic Telemetry Box: Grid Tie / Gateway Meter (Right of HV Trunk) */}
                <g
                  transform="translate(566, 46)"
                  onClick={() => onInspectDevice?.(site.id, 'meter-m0')}
                  className="cursor-pointer"
                >
                  <title>点击进入 10kV 关口计量表 M0 测点监控</title>
                  <line x1="-26" y1="44" x2="0" y2="44" stroke="#94A3B8" strokeWidth="1" strokeDasharray="3 2" />
                  <rect
                    x="0"
                    y="0"
                    width="224"
                    height="62"
                    rx="5"
                    fill="#FFFFFF"
                    stroke="#CBD5E1"
                    strokeWidth="1"
                  />
                  <rect x="0" y="0" width="4" height="62" rx="2" fill="#DC2626" />
                  <text x="12" y="16" fontSize="10.5" fontWeight="600" fill="#0F172A">
                    10kV 关口计量表 M0
                  </text>
                  <text
                    x="214"
                    y="16"
                    textAnchor="end"
                    fontSize="10"
                    fontWeight="600"
                    fill={liveTelemetry.gridNetKw >= 0 ? '#B45309' : '#059669'}
                  >
                    {liveTelemetry.gridNetKw >= 0 ? '市电下网' : '余电上网'}
                  </text>
                  <text x="12" y="34" fontSize="11" fill="#475569" className="font-num">
                    P:{' '}
                    <tspan fontWeight="700" fill="#0F172A">
                      {liveTelemetry.gridNetKw >= 0 ? '+' : ''}
                      {liveTelemetry.gridNetKw.toFixed(1)} kW
                    </tspan>
                  </text>
                  <text x="124" y="34" fontSize="11" fill="#475569" className="font-num">
                    I:{' '}
                    <tspan fontWeight="600" fill="#0F172A">
                      {liveTelemetry.hvCurrentA.toFixed(1)} A
                    </tspan>
                  </text>
                  <text x="12" y="51" fontSize="10.5" fill="#64748B" className="font-num">
                    U: {liveTelemetry.hvVoltageKv.toFixed(2)} kV
                  </text>
                  <text x="124" y="51" fontSize="10.5" fill="#64748B" className="font-num">
                    cosφ: {liveTelemetry.gridCosPhi.toFixed(2)}
                  </text>
                </g>

                {/* ======================================================
                    LEVEL 1: 10kV / 0.4kV TRANSFORMER (STANDARD IEC SYMBOL)
                ====================================================== */}
                <g transform="translate(540, 112)">
                  {/* Upper HV winding circle */}
                  <circle cx="0" cy="14" r="14" fill="#FFFFFF" stroke="#DC2626" strokeWidth="2" />
                  {/* Lower LV winding circle */}
                  <circle cx="0" cy="34" r="14" fill="none" stroke="#0F766E" strokeWidth="2" />
                  {/* Winding Delta / Star mini marks */}
                  <text x="0" y="16" textAnchor="middle" fontSize="9" fontWeight="700" fill="#DC2626">
                    Δ
                  </text>
                  <text x="0" y="39" textAnchor="middle" fontSize="9" fontWeight="700" fill="#0F766E">
                    Y
                  </text>
                </g>

                {/* Transformer Telemetry Box (Left of Transformer) */}
                <g
                  transform="translate(302, 108)"
                  onClick={() => onInspectDevice?.(site.id, 'tx-t1')}
                  className="cursor-pointer"
                >
                  <title>点击进入 1# 站用变压器 T1 测点监控</title>
                  <line x1="214" y1="28" x2="224" y2="28" stroke="#94A3B8" strokeWidth="1" strokeDasharray="3 2" />
                  <rect
                    x="0"
                    y="0"
                    width="214"
                    height="56"
                    rx="5"
                    fill="#FFFFFF"
                    stroke="#CBD5E1"
                    strokeWidth="1"
                  />
                  <rect x="0" y="0" width="4" height="56" rx="2" fill="#0F766E" />
                  <text x="12" y="16" fontSize="10.5" fontWeight="600" fill="#0F172A">
                    1# 站用变压器 T1
                  </text>
                  <text x="204" y="16" textAnchor="end" fontSize="10" fill="#64748B" className="font-num">
                    {liveTelemetry.txRatedKva} kVA
                  </text>
                  <text x="12" y="34" fontSize="10.5" fill="#475569" className="font-num">
                    负载率:{' '}
                    <tspan fontWeight="700" fill="#0F766E">
                      {liveTelemetry.txLoadPct.toFixed(1)}%
                    </tspan>
                  </text>
                  <text x="116" y="34" fontSize="10.5" fill="#475569" className="font-num">
                    绕温:{' '}
                    <tspan fontWeight="600" fill="#0F172A">
                      {liveTelemetry.txOilTempC.toFixed(1)}℃
                    </tspan>
                  </text>
                  <text x="12" y="49" fontSize="10" fill="#64748B" className="font-num">
                    变比: 10kV / 0.4kV · Dyn11
                  </text>
                </g>

                {/* LV Trunk from Transformer to 0.4kV Busbar */}
                <line x1="540" y1="160" x2="540" y2="212" stroke="#0F766E" strokeWidth="2.4" />
                <line
                  x1="540"
                  y1="162"
                  x2="540"
                  y2="210"
                  stroke="#5EEAD4"
                  strokeWidth="2.4"
                  className={liveTelemetry.gridNetKw >= 0 ? 'flow-down' : 'flow-up'}
                />
                {/* LV Main Breaker QF-M */}
                <rect
                  x="533"
                  y="177"
                  width="14"
                  height="16"
                  fill="#DC2626"
                  stroke="#991B1B"
                  strokeWidth="1.4"
                  rx="1"
                />
                <text x="556" y="189" fontSize="10.5" fontWeight="600" fill="#334155" className="font-num">
                  QFM (总进线合)
                </text>

                {/* ======================================================
                    LEVEL 2: 0.4kV AC MAIN BUSBAR
                ====================================================== */}
                <line
                  x1={busLeftX}
                  y1="212"
                  x2={busRightX}
                  y2="212"
                  stroke="#0F766E"
                  strokeWidth="4.5"
                  strokeLinecap="round"
                />
                <text
                  x={busLeftX}
                  y="201"
                  fontSize="11.5"
                  fontWeight="700"
                  fill="#0F766E"
                >
                  0.4kV 低压交流汇流母线
                </text>
                <text
                  x={busRightX}
                  y="201"
                  textAnchor="end"
                  fontSize="11"
                  fontWeight="600"
                  fill="#334155"
                  className="font-num"
                >
                  Uab {liveTelemetry.busVoltageV.toFixed(1)} V · 光伏总出力 {liveTelemetry.pvTotalKw.toFixed(1)} kW
                  {site.storage ? ` · 储能 +${liveTelemetry.storageKw.toFixed(1)} kW` : ''}
                </text>

                {/* ======================================================
                    LEVEL 3: VERTICAL FEEDER BRANCHES (INVERTERS + PCS + LOAD)
                ====================================================== */}
                {schematicBranches.map((branch, branchIdx) => {
                  const bx = branch.x;

                  if (branch.kind === 'inverter') {
                    const { inv, isEnergized, pacKw, udcV, idcA, iacA, tempC } = branch.data;
                    const isSelected = activeInverter?.id === inv.id;
                    const strokeColor = isEnergized ? '#0F766E' : '#94A3B8';
                    const invDcKwp = (inverterStringsMap[inv.id] ?? []).reduce(
                      (a, s) => a + s.installedKwp,
                      0
                    );

                    return (
                      <g
                        key={branch.key}
                        onClick={() => {
                          setSelectedNodeId(inv.id);
                          setSelectedStringId(null);
                          onInspectDevice?.(site.id, inv.id);
                        }}
                        className="cursor-pointer"
                      >
                        <title>点击进入 {inv.code} 测点级监控与历史回看</title>
                        {/* Busbar Tap Dot */}
                        <circle cx={bx} cy="212" r="4" fill="#0F766E" />

                        {/* Vertical AC Feeder Line */}
                        <line
                          x1={bx}
                          y1="212"
                          x2={bx}
                          y2="292"
                          stroke={strokeColor}
                          strokeWidth="2.2"
                        />
                        {isEnergized && (
                          <line
                            x1={bx}
                            y1="216"
                            x2={bx}
                            y2="290"
                            stroke="#5EEAD4"
                            strokeWidth="2.2"
                            className="flow-up"
                          />
                        )}

                        {/* Circuit Breaker QF */}
                        {isEnergized ? (
                          <rect
                            x={bx - 6.5}
                            y="238"
                            width="13"
                            height="16"
                            fill="#DC2626"
                            stroke="#991B1B"
                            strokeWidth="1.4"
                            rx="1"
                          />
                        ) : (
                          <g>
                            <rect
                              x={bx - 6.5}
                              y="238"
                              width="13"
                              height="16"
                              fill="#FFFFFF"
                              stroke="#059669"
                              strokeWidth="1.5"
                              rx="1"
                            />
                            <line
                              x1={bx - 4}
                              y1="251"
                              x2={bx + 4}
                              y2="241"
                              stroke="#059669"
                              strokeWidth="1.4"
                            />
                          </g>
                        )}
                        <text
                          x={bx + 12}
                          y="250"
                          fontSize="10"
                          fontWeight="600"
                          fill="#475569"
                          className="font-num"
                        >
                          QF{branch.idx + 1}
                        </text>

                        {/* Selection Focus Halo */}
                        {isSelected && (
                          <rect
                            x={bx - 78}
                            y="284"
                            width="156"
                            height="214"
                            rx="8"
                            fill="#F0FDFA"
                            fillOpacity="0.65"
                            stroke="#0F766E"
                            strokeWidth="1.6"
                            strokeDasharray="4 2"
                          />
                        )}

                        {/* Standard IEC Inverter Symbol (DC/AC Square with diagonal) */}
                        <g transform={`translate(${bx - 22}, 292)`}>
                          <rect
                            x="0"
                            y="0"
                            width="44"
                            height="38"
                            rx="3"
                            fill="#FFFFFF"
                            stroke={isSelected ? '#0F766E' : strokeColor}
                            strokeWidth={isSelected ? '2.4' : '1.8'}
                          />
                          <line
                            x1="3"
                            y1="35"
                            x2="41"
                            y2="3"
                            stroke={strokeColor}
                            strokeWidth="1.3"
                          />
                          {/* AC wave top-left */}
                          <text x="11" y="16" textAnchor="middle" fontSize="13" fontWeight="700" fill={strokeColor}>
                            ~
                          </text>
                          {/* DC lines bottom-right */}
                          <text x="32" y="32" textAnchor="middle" fontSize="12" fontWeight="700" fill="#D97706">
                            =
                          </text>
                          {/* Status LED dot */}
                          <circle
                            cx="38"
                            cy="6"
                            r="3.2"
                            fill={STATUS_HEX[inv.status]}
                          />
                        </g>

                        {/* Inverter Code Label */}
                        <text
                          x={bx}
                          y="344"
                          textAnchor="middle"
                          fontSize="11.5"
                          fontWeight="700"
                          fill="#0F172A"
                          className="font-num"
                        >
                          {inv.code}
                        </text>

                        {/* Dynamic Telemetry Box for Inverter */}
                        <g transform={`translate(${bx - 70}, 351)`}>
                          <rect
                            x="0"
                            y="0"
                            width="140"
                            height="64"
                            rx="4"
                            fill="#FFFFFF"
                            stroke={isSelected ? '#0F766E' : '#CBD5E1'}
                            strokeWidth="1"
                          />
                          <text x="8" y="15" fontSize="10" fill="#64748B" className="font-num">
                            Pac:
                          </text>
                          <text
                            x="132"
                            y="15"
                            textAnchor="end"
                            fontSize="10.5"
                            fontWeight="700"
                            fill={isEnergized ? '#0F766E' : '#94A3B8'}
                            className="font-num"
                          >
                            {pacKw.toFixed(1)} kW
                          </text>

                          <text x="8" y="30" fontSize="10" fill="#64748B" className="font-num">
                            Iac:
                          </text>
                          <text
                            x="132"
                            y="30"
                            textAnchor="end"
                            fontSize="10"
                            fontWeight="600"
                            fill="#334155"
                            className="font-num"
                          >
                            {iacA.toFixed(1)} A
                          </text>

                          <text x="8" y="45" fontSize="10" fill="#64748B" className="font-num">
                            Udc / Idc:
                          </text>
                          <text
                            x="132"
                            y="45"
                            textAnchor="end"
                            fontSize="10"
                            fontWeight="600"
                            fill="#334155"
                            className="font-num"
                          >
                            {udcV.toFixed(0)}V / {idcA.toFixed(1)}A
                          </text>

                          <text x="8" y="59" fontSize="9.5" fill="#94A3B8" className="font-num">
                            η {inv.efficiency.toFixed(1)}%
                          </text>
                          <text
                            x="132"
                            y="59"
                            textAnchor="end"
                            fontSize="9.5"
                            fill="#94A3B8"
                            className="font-num"
                          >
                            机温 {tempC.toFixed(1)}℃
                          </text>
                        </g>

                        {/* DC Line Down to PV Array Symbol */}
                        <line
                          x1={bx}
                          y1="415"
                          x2={bx}
                          y2="444"
                          stroke={isEnergized ? '#D97706' : '#CBD5E1'}
                          strokeWidth="1.8"
                          strokeDasharray="4 2"
                        />

                        {/* PV Array / String Symbol */}
                        <g transform={`translate(${bx - 24}, 444)`}>
                          <rect
                            x="0"
                            y="0"
                            width="48"
                            height="26"
                            rx="2"
                            fill="#ECFDF5"
                            stroke="#0F766E"
                            strokeWidth="1.4"
                          />
                          <line x1="16" y1="0" x2="16" y2="26" stroke="#0F766E" strokeWidth="0.9" />
                          <line x1="32" y1="0" x2="32" y2="26" stroke="#0F766E" strokeWidth="0.9" />
                          <line x1="0" y1="13" x2="48" y2="13" stroke="#0F766E" strokeWidth="0.9" />
                        </g>
                        <text
                          x={bx}
                          y="486"
                          textAnchor="middle"
                          fontSize="10"
                          fontWeight="600"
                          fill="#475569"
                          className="font-num"
                        >
                          {inv.stringCount}路组串 · {invDcKwp.toFixed(0)}kWp
                        </text>
                      </g>
                    );
                  }

                  if (branch.kind === 'storage' && site.storage) {
                    const isSelected = selectedNodeId === 'storage';
                    return (
                      <g
                        key={branch.key}
                        onClick={() => {
                          setSelectedNodeId('storage');
                          setSelectedStringId(null);
                          onInspectDevice?.(site.id, 'storage');
                        }}
                        className="cursor-pointer"
                      >
                        <title>点击进入储能 PCS-01 测点级监控与历史回看</title>
                        <circle cx={bx} cy="212" r="4" fill="#D97706" />
                        <line x1={bx} y1="212" x2={bx} y2="292" stroke="#D97706" strokeWidth="2.2" />
                        <line
                          x1={bx}
                          y1="216"
                          x2={bx}
                          y2="290"
                          stroke="#FDE68A"
                          strokeWidth="2.2"
                          className="flow-up"
                        />

                        {/* Storage Breaker QFS */}
                        <rect
                          x={bx - 6.5}
                          y="238"
                          width="13"
                          height="16"
                          fill="#DC2626"
                          stroke="#991B1B"
                          strokeWidth="1.4"
                          rx="1"
                        />
                        <text
                          x={bx + 12}
                          y="250"
                          fontSize="10"
                          fontWeight="600"
                          fill="#475569"
                          className="font-num"
                        >
                          QFS
                        </text>

                        {isSelected && (
                          <rect
                            x={bx - 78}
                            y="284"
                            width="156"
                            height="214"
                            rx="8"
                            fill="#FFFBEB"
                            fillOpacity="0.8"
                            stroke="#D97706"
                            strokeWidth="1.6"
                            strokeDasharray="4 2"
                          />
                        )}

                        {/* Bidirectional PCS Symbol */}
                        <g transform={`translate(${bx - 22}, 292)`}>
                          <rect
                            x="0"
                            y="0"
                            width="44"
                            height="38"
                            rx="3"
                            fill="#FFFFFF"
                            stroke="#D97706"
                            strokeWidth={isSelected ? '2.4' : '1.8'}
                          />
                          <line x1="3" y1="35" x2="41" y2="3" stroke="#D97706" strokeWidth="1.3" />
                          <text x="11" y="16" textAnchor="middle" fontSize="13" fontWeight="700" fill="#0F766E">
                            ~
                          </text>
                          <text x="32" y="32" textAnchor="middle" fontSize="12" fontWeight="700" fill="#D97706">
                            =
                          </text>
                          <circle cx="38" cy="6" r="3.2" fill="#059669" />
                        </g>

                        <text
                          x={bx}
                          y="344"
                          textAnchor="middle"
                          fontSize="11.5"
                          fontWeight="700"
                          fill="#92400E"
                          className="font-num"
                        >
                          储能 PCS-01
                        </text>

                        {/* Dynamic Telemetry Box for PCS */}
                        <g transform={`translate(${bx - 70}, 351)`}>
                          <rect
                            x="0"
                            y="0"
                            width="140"
                            height="64"
                            rx="4"
                            fill="#FFFFFF"
                            stroke={isSelected ? '#D97706' : '#FCD34D'}
                            strokeWidth="1"
                          />
                          <text x="8" y="15" fontSize="10" fill="#64748B" className="font-num">
                            P (放电):
                          </text>
                          <text
                            x="132"
                            y="15"
                            textAnchor="end"
                            fontSize="10.5"
                            fontWeight="700"
                            fill="#B45309"
                            className="font-num"
                          >
                            +{liveTelemetry.storageKw.toFixed(1)} kW
                          </text>

                          <text x="8" y="30" fontSize="10" fill="#64748B" className="font-num">
                            SOC:
                          </text>
                          <text
                            x="132"
                            y="30"
                            textAnchor="end"
                            fontSize="10.5"
                            fontWeight="700"
                            fill="#0F766E"
                            className="font-num"
                          >
                            {site.storage.socPct}%
                          </text>

                          <text x="8" y="45" fontSize="10" fill="#64748B" className="font-num">
                            Udc / Idc:
                          </text>
                          <text
                            x="132"
                            y="45"
                            textAnchor="end"
                            fontSize="10"
                            fontWeight="600"
                            fill="#334155"
                            className="font-num"
                          >
                            {liveTelemetry.storageUdcV.toFixed(0)}V / {liveTelemetry.storageIdcA.toFixed(0)}A
                          </text>

                          <text x="8" y="59" fontSize="9.5" fill="#94A3B8" className="font-num">
                            η {site.storage.efficiencyPct.toFixed(1)}%
                          </text>
                          <text
                            x="132"
                            y="59"
                            textAnchor="end"
                            fontSize="9.5"
                            fill="#94A3B8"
                            className="font-num"
                          >
                            {site.storage.powerKw}kW/{site.storage.capacityKwh}kWh
                          </text>
                        </g>

                        {/* DC Line Down to Battery Bank Symbol */}
                        <line
                          x1={bx}
                          y1="415"
                          x2={bx}
                          y2="444"
                          stroke="#D97706"
                          strokeWidth="1.8"
                          strokeDasharray="4 2"
                        />

                        {/* IEC Battery Stack Symbol */}
                        <g transform={`translate(${bx}, 444)`}>
                          <line x1="-18" y1="6" x2="18" y2="6" stroke="#B45309" strokeWidth="2.4" />
                          <line x1="-10" y1="13" x2="10" y2="13" stroke="#B45309" strokeWidth="3.6" />
                          <line x1="-18" y1="20" x2="18" y2="20" stroke="#B45309" strokeWidth="2.4" />
                          <line x1="-10" y1="27" x2="10" y2="27" stroke="#B45309" strokeWidth="3.6" />
                          <text x="24" y="10" fontSize="10" fontWeight="700" fill="#B45309">
                            +
                          </text>
                          <text x="24" y="28" fontSize="11" fontWeight="700" fill="#64748B">
                            -
                          </text>
                        </g>
                        <text
                          x={bx}
                          y="486"
                          textAnchor="middle"
                          fontSize="10"
                          fontWeight="600"
                          fill="#92400E"
                          className="font-num"
                        >
                          LFP 电池簇 × 2 簇
                        </text>
                      </g>
                    );
                  }

                  // Rightmost Branch: Factory Load Feeder
                  return (
                    <g
                      key={`${branch.key}-${branchIdx}`}
                      onClick={() => onInspectDevice?.(site.id, 'load-main')}
                      className="cursor-pointer"
                    >
                      <title>点击进入园区配电负荷总表测点监控</title>
                      <circle cx={bx} cy="212" r="4" fill="#0284C7" />
                      <line x1={bx} y1="212" x2={bx} y2="306" stroke="#0284C7" strokeWidth="2.2" />
                      <line
                        x1={bx}
                        y1="216"
                        x2={bx}
                        y2="300"
                        stroke="#7DD3FC"
                        strokeWidth="2.2"
                        className="flow-down"
                      />

                      {/* Load Feeder Breaker QFL */}
                      <rect
                        x={bx - 6.5}
                        y="238"
                        width="13"
                        height="16"
                        fill="#DC2626"
                        stroke="#991B1B"
                        strokeWidth="1.4"
                        rx="1"
                      />
                      <text
                        x={bx + 12}
                        y="250"
                        fontSize="10"
                        fontWeight="600"
                        fill="#475569"
                        className="font-num"
                      >
                        QFL
                      </text>

                      {/* Standard Downward Arrow Load Feeder Symbol */}
                      <polygon
                        points={`${bx},326 ${bx - 13},304 ${bx + 13},304`}
                        fill="#0284C7"
                      />

                      <text
                        x={bx}
                        y="344"
                        textAnchor="middle"
                        fontSize="11.5"
                        fontWeight="700"
                        fill="#0369A1"
                      >
                        园区配电负荷
                      </text>

                      {/* Dynamic Telemetry Box for Load */}
                      <g transform={`translate(${bx - 70}, 351)`}>
                        <rect
                          x="0"
                          y="0"
                          width="140"
                          height="64"
                          rx="4"
                          fill="#FFFFFF"
                          stroke="#BAE6FD"
                          strokeWidth="1"
                        />
                        <text x="8" y="15" fontSize="10" fill="#64748B" className="font-num">
                          负荷 P:
                        </text>
                        <text
                          x="132"
                          y="15"
                          textAnchor="end"
                          fontSize="10.5"
                          fontWeight="700"
                          fill="#0369A1"
                          className="font-num"
                        >
                          {liveTelemetry.loadKw.toFixed(1)} kW
                        </text>

                        <text x="8" y="30" fontSize="10" fill="#64748B" className="font-num">
                          三相电流:
                        </text>
                        <text
                          x="132"
                          y="30"
                          textAnchor="end"
                          fontSize="10"
                          fontWeight="600"
                          fill="#334155"
                          className="font-num"
                        >
                          {liveTelemetry.loadIacA.toFixed(1)} A
                        </text>

                        <text x="8" y="45" fontSize="10" fill="#64748B" className="font-num">
                          功率因数:
                        </text>
                        <text
                          x="132"
                          y="45"
                          textAnchor="end"
                          fontSize="10"
                          fontWeight="600"
                          fill="#334155"
                          className="font-num"
                        >
                          {liveTelemetry.loadCosPhi.toFixed(2)}
                        </text>

                        <text x="8" y="59" fontSize="9.5" fill="#94A3B8" className="font-num">
                          自消纳率
                        </text>
                        <text
                          x="132"
                          y="59"
                          textAnchor="end"
                          fontSize="9.5"
                          fontWeight="600"
                          fill="#0F766E"
                          className="font-num"
                        >
                          {(site.selfUseRatio * 100).toFixed(1)}%
                        </text>
                      </g>
                    </g>
                  );
                })}
              </svg>
            </div>
          </div>

          {/* Selected Branch Sub-Equipment Panel (PV Strings or Storage Clusters) */}
          <div className="p-5 border-t border-slate-200 bg-white space-y-4">
            {/* Branch Selector Strip + Direct Device Telemetry Jump */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 text-xs">
              <div className="flex flex-wrap items-center gap-1.5">
                {site.inverters.map((inv) => {
                  const active = activeInverter?.id === inv.id;
                  return (
                    <button
                      key={inv.id}
                      type="button"
                      onClick={() => {
                        setSelectedNodeId(inv.id);
                        setSelectedStringId(null);
                      }}
                      className={`px-2.5 py-1 rounded-md border font-num transition-colors cursor-pointer ${
                        active
                          ? 'bg-teal-50 border-teal-700 text-teal-800 font-semibold'
                          : 'bg-white border-slate-200 text-slate-600 hover:border-teal-400'
                      }`}
                    >
                      {inv.code}
                    </button>
                  );
                })}
                {site.storage && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedNodeId('storage');
                      setSelectedStringId(null);
                    }}
                    className={`px-2.5 py-1 rounded-md border transition-colors cursor-pointer ${
                      selectedNodeId === 'storage'
                        ? 'bg-amber-50 border-amber-600 text-amber-800 font-semibold'
                        : 'bg-white border-slate-200 text-slate-600 hover:border-amber-400'
                    }`}
                  >
                    储能 PCS-01
                  </button>
                )}
              </div>

              {onInspectDevice && (
                <button
                  type="button"
                  onClick={() =>
                    onInspectDevice(
                      site.id,
                      selectedNodeId === 'storage'
                        ? 'storage'
                        : activeInverter?.id ?? 'meter-m0'
                    )
                  }
                  className="text-xs font-medium text-teal-700 hover:text-teal-800 hover:underline cursor-pointer"
                >
                  进入当前设备测点监控 →
                </button>
              )}
            </div>

            {selectedNodeId === 'storage' && site.storage ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 font-semibold text-slate-900">
                    <BatteryCharging className="w-4 h-4 text-amber-600" />
                    <span>
                      储能变流器 PCS-01 下挂电池簇（共 {storageClusters.length} 簇 · 总容量{' '}
                      {site.storage.capacityKwh} kWh）
                    </span>
                  </div>
                  <span className="font-num text-slate-500">
                    日充电 {site.storage.dailyChargeKwh} kWh / 日放电{' '}
                    {site.storage.dailyDischargeKwh} kWh
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {storageClusters.map((cluster) => (
                    <div
                      key={cluster.id}
                      className="bg-slate-50/50 border border-slate-200 rounded-lg p-4 text-xs space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900">{cluster.name}</span>
                        <span className="text-emerald-700 font-medium">{cluster.status}</span>
                      </div>
                      <div className="text-[11px] text-slate-500">{cluster.cellType}</div>
                      <div className="grid grid-cols-4 gap-2 pt-2 border-t border-slate-200/70 text-[11px]">
                        <div>
                          <span className="text-slate-400">额定容量</span>
                          <div className="font-num font-semibold text-slate-900 mt-0.5">
                            {cluster.capacityKwh} kWh
                          </div>
                        </div>
                        <div>
                          <span className="text-slate-400">SOC / SOH</span>
                          <div className="font-num font-semibold text-teal-700 mt-0.5">
                            {cluster.socPct}% / {cluster.sohPct}%
                          </div>
                        </div>
                        <div>
                          <span className="text-slate-400">实时簇压 / 电流</span>
                          <div className="font-num font-medium text-slate-800 mt-0.5">
                            {cluster.voltageV}V / {cluster.currentA}A
                          </div>
                        </div>
                        <div>
                          <span className="text-slate-400">最高电芯温度</span>
                          <div className="font-num font-medium text-slate-800 mt-0.5">
                            {cluster.tempC}℃
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : activeInverter ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2 font-semibold text-slate-900">
                    <Sun className="w-4 h-4 text-teal-700" />
                    <span>
                      逆变器 <span className="font-num">{activeInverter.code}</span> 下挂光伏组串（共{' '}
                      {activeStrings.length} 路）
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-slate-500">
                    <span>
                      直流装机{' '}
                      <span className="font-num font-semibold text-slate-900">
                        {activeInverterDcKwp.toFixed(2)} kWp
                      </span>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      容配比{' '}
                      <span className="font-num font-medium text-teal-700">
                        {(activeInverterDcKwp / activeInverter.ratedKw).toFixed(2)}
                      </span>
                    </span>
                  </div>
                </div>

                {/* Compact String Node Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-8 gap-2.5">
                  {activeStrings.map((str) => {
                    const isStrSelected = activeStringDetail?.id === str.id;
                    return (
                      <button
                        key={str.id}
                        type="button"
                        onClick={() => setSelectedStringId(str.id)}
                        className={`text-left rounded-md border p-2.5 transition-colors text-[11px] cursor-pointer ${
                          isStrSelected
                            ? 'border-teal-700 bg-teal-50/70'
                            : 'border-slate-200 bg-white hover:border-teal-600/50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-num font-semibold text-slate-900">
                            {str.label}
                          </span>
                          <span className={`w-1.5 h-1.5 rounded-full ${STATUS_DOT[str.status]}`} />
                        </div>
                        <div className="font-num font-semibold text-teal-700 mt-1">
                          {str.powerKw.toFixed(2)} kW
                        </div>
                        <div className="font-num text-[10px] text-slate-500 mt-0.5 truncate">
                          {str.voltageV.toFixed(0)}V · {str.currentA.toFixed(1)}A
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Selected String Spec Strip */}
                {activeStringDetail && (
                  <div className="bg-slate-50/70 border border-slate-200 rounded-md px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="font-semibold text-slate-900 font-num">
                        {activeInverter.code} / {activeStringDetail.label}
                      </span>
                      <span className="text-slate-300" aria-hidden="true">|</span>
                      <span className="inline-flex items-center gap-1 text-slate-600">
                        <Compass className="w-3.5 h-3.5 text-teal-700" />
                        倾角{' '}
                        <span className="font-num font-semibold text-slate-900">
                          {activeStringDetail.tiltDeg}°
                        </span>{' '}
                        · 朝向{' '}
                        <span className="font-semibold text-slate-900">
                          {activeStringDetail.orientation}（{activeStringDetail.azimuthDeg}°）
                        </span>
                      </span>
                      <span className="text-slate-300" aria-hidden="true">|</span>
                      <span className="inline-flex items-center gap-1 text-slate-600">
                        <Zap className="w-3.5 h-3.5 text-amber-600" />
                        装机功率{' '}
                        <span className="font-num font-semibold text-teal-700">
                          {activeStringDetail.installedKwp.toFixed(2)} kWp
                        </span>
                        （{activeStringDetail.moduleSpec} × {activeStringDetail.moduleCount} 块）
                      </span>
                    </div>
                    <span className="text-slate-500">
                      安装区域：{activeStringDetail.roofZone}
                    </span>
                  </div>
                )}
              </div>
            ) : null}
          </div>
        </div>

        {/* Detailed PV String Parameter Table for Active Inverter */}
        {activeInverter && (
          <div className="bg-white border border-slate-200 rounded-lg">
            <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">
                {activeInverter.code} 组串物理与电气参数明细
              </h3>
              <span className="text-xs text-slate-500 font-num">
                共 {activeStrings.length} 路组串
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500 font-medium">
                    <th className="py-2.5 px-4 whitespace-nowrap">组串 / MPPT</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">屋面方阵区域</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">组件配置</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">装机功率 (kWp)</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">安装倾角</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">组件朝向（方位角）</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">实时功率 (kW)</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">直流电压 / 电流</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">运行状态</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {activeStrings.map((str) => {
                    const isSelected = activeStringDetail?.id === str.id;
                    const stMeta = STATUS_LABEL[str.status];
                    return (
                      <tr
                        key={str.id}
                        onClick={() => setSelectedStringId(str.id)}
                        className={`cursor-pointer transition-colors ${
                          isSelected ? 'bg-teal-50/50' : 'hover:bg-slate-50/70'
                        }`}
                      >
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <span className="font-num font-semibold text-slate-900">
                            {str.label}
                          </span>
                          <span className="font-num text-[11px] text-slate-400 ml-2">
                            {str.mpptChannel}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 text-slate-700 whitespace-nowrap">
                          {str.roofZone}
                        </td>
                        <td className="py-2.5 px-4 text-slate-600 whitespace-nowrap">
                          {str.moduleSpec} ×{' '}
                          <span className="font-num">{str.moduleCount}</span> 块
                        </td>
                        <td className="py-2.5 px-4 text-right font-num font-semibold text-slate-900">
                          {str.installedKwp.toFixed(2)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-num font-medium text-slate-800">
                          {str.tiltDeg}°
                        </td>
                        <td className="py-2.5 px-4 text-slate-700 whitespace-nowrap">
                          {str.orientation}{' '}
                          <span className="font-num text-slate-400">
                            ({str.azimuthDeg}°)
                          </span>
                        </td>
                        <td className="py-2.5 px-4 text-right font-num font-medium text-teal-700">
                          {str.powerKw.toFixed(2)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-num text-slate-600 whitespace-nowrap">
                          {str.voltageV.toFixed(1)} V / {str.currentA.toFixed(2)} A
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <span className={`font-medium ${stMeta.color}`}>
                            {stMeta.text}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
