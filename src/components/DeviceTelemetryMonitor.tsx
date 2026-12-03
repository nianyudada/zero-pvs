import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  BarChart3,
  BatteryCharging,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Cpu,
  Gauge,
  History,
  Network,
  RefreshCw,
  Search,
  Sun,
  Table2,
  Thermometer,
  Zap,
} from 'lucide-react';
import {
  QUARTER_HOUR_POWER_CURVE,
  QUARTER_HOUR_TICKS,
  TENANTS,
  getStringBranchesForInverter,
} from '../data/demoData';
import { AlarmLog, InverterUnit, PVStation, SiteStatus } from '../types';
import { AssetTreePanel, AssetTreeSelection } from './AssetTreePanel';
import { InteractiveLegend, useHiddenSeries } from './InteractiveLegend';

export type TelemetryDeviceKind =
  | 'inverter'
  | 'storage'
  | 'transformer'
  | 'meter'
  | 'load'
  | 'weather';

export interface SiteTelemetryDevice {
  key: string;
  code: string;
  name: string;
  category: string;
  kind: TelemetryDeviceKind;
  model: string;
  ratedSpec: string;
  status: SiteStatus;
  inverter?: InverterUnit;
}

interface TelemetryPointDef {
  id: string;
  code: string;
  name: string;
  group: string;
  unit: string;
  value: number;
  decimals: number;
  color: string;
  yAxis: 'left' | 'right';
  curveType: 'pv' | 'load' | 'bess_p' | 'bess_soc' | 'voltage' | 'temp' | 'irradiance' | 'freq' | 'eff' | 'pf';
  minVal: number;
  maxVal: number;
  baseVal: number;
}

interface BinarySignalDef {
  code: string;
  name: string;
  stateText: string;
  normal: boolean;
}

interface DeviceTelemetryMonitorProps {
  stations: PVStation[];
  alarms: AlarmLog[];
  selectedSiteId: string;
  selectedDeviceKey: string;
  onChangeSite: (siteId: string) => void;
  onChangeDevice: (deviceKey: string) => void;
  onJumpToTopology: () => void;
  onJumpToSiteMonitor: () => void;
}

const STATUS_DOT: Record<SiteStatus, string> = {
  normal: 'bg-emerald-600',
  warning: 'bg-amber-500',
  fault: 'bg-red-600',
  offline: 'bg-slate-400',
};

const STATUS_TEXT: Record<SiteStatus, { label: string; color: string }> = {
  normal: { label: '运行正常', color: 'text-emerald-700' },
  warning: { label: '预警降额', color: 'text-amber-700' },
  fault: { label: '故障告警', color: 'text-red-700' },
  offline: { label: '通信离线', color: 'text-slate-500' },
};

const LATEST_DATE = '2026-12-02';
const MIN_DATE = '2026-01-01';

function formatSyncTimestamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function shiftDate(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, (d || 1) + deltaDays);
  const pad = (n: number) => String(n).padStart(2, '0');
  const next = `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
  if (next < MIN_DATE) return MIN_DATE;
  if (next > LATEST_DATE) return LATEST_DATE;
  return next;
}

function jitter(seed: number, tick: number): number {
  return Math.sin(tick * 1.31 + seed * 1.97) * 0.6 + Math.cos(tick * 0.77 + seed * 1.13) * 0.4;
}

export function buildSiteDevices(site: PVStation): SiteTelemetryDevice[] {
  const txKva = Math.ceil((Math.max(site.capacityKw, site.dailyLoadKwh / 15) * 1.25) / 500) * 500;
  const list: SiteTelemetryDevice[] = [
    ...site.inverters.map((inv) => ({
      key: inv.id,
      code: inv.code,
      name: `${inv.code} 逆变器`,
      category: '组串式逆变器',
      kind: 'inverter' as const,
      model: inv.model,
      ratedSpec: `${inv.ratedKw} kW · ${inv.stringCount} 路组串`,
      status: inv.status,
      inverter: inv,
    })),
  ];

  if (site.storage) {
    list.push({
      key: 'storage',
      code: 'PCS-01',
      name: '储能变流器 PCS-01',
      category: '储能变流与BMS',
      kind: 'storage',
      model: 'ES-PCS-500K-LC',
      ratedSpec: `${site.storage.powerKw} kW / ${site.storage.capacityKwh} kWh`,
      status: 'normal',
    });
  }

  list.push(
    {
      key: 'tx-t1',
      code: 'T1',
      name: '1# 站用变压器 T1',
      category: '干式/油浸变',
      kind: 'transformer',
      model: `SCB14-${txKva}/10`,
      ratedSpec: `${txKva} kVA · 10kV/0.4kV`,
      status: site.status === 'offline' ? 'offline' : 'normal',
    },
    {
      key: 'meter-m0',
      code: 'M0',
      name: '10kV 关口计量表 M0',
      category: '双向关口电表',
      kind: 'meter',
      model: 'DTSD1352-G',
      ratedSpec: '10kV · 0.2S 级双向计量',
      status: site.status === 'offline' ? 'offline' : 'normal',
    },
    {
      key: 'load-main',
      code: 'LOAD-01',
      name: '园区配电负荷总表',
      category: '配电监测单元',
      kind: 'load',
      model: 'ACR330ELH',
      ratedSpec: '0.4kV · 进线负荷监测',
      status: 'normal',
    },
    {
      key: 'wms-01',
      code: 'WMS-01',
      name: '环境监测气象站',
      category: '环境气象仪',
      kind: 'weather',
      model: 'PV-WMS-Pro',
      ratedSpec: '总辐射 / 背板温 / 风速',
      status: site.status === 'offline' ? 'offline' : 'normal',
    }
  );

  return list;
}

function buildDeviceTelemetry(
  site: PVStation,
  device: SiteTelemetryDevice,
  tick: number
): { points: TelemetryPointDef[]; signals: BinarySignalDef[] } {
  const seed = device.key.split('').reduce((a, c) => a + c.charCodeAt(0), 0);
  const j1 = jitter(seed + 1, tick);
  const j2 = jitter(seed + 7, tick);
  const j3 = jitter(seed + 13, tick);
  const energized = device.status !== 'fault' && device.status !== 'offline';

  if (device.kind === 'inverter' && device.inverter) {
    const inv = device.inverter;
    const pac = energized ? Number((inv.currentKw * (1 + j1 * 0.012)).toFixed(1)) : 0;
    const qac = energized ? Number((pac * 0.045 * (1 + j2 * 0.15)).toFixed(1)) : 0;
    const udc = energized ? Number((718.5 + j2 * 4.2).toFixed(1)) : 0;
    const idc = energized && udc > 0 ? Number(((pac * 1000) / (udc * (inv.efficiency / 100))).toFixed(1)) : 0;
    const pdc = Number(((udc * idc) / 1000).toFixed(1));
    const uab = energized ? Number((401.4 + j1 * 1.4).toFixed(1)) : 0;
    const ubc = energized ? Number((400.8 + j2 * 1.3).toFixed(1)) : 0;
    const uca = energized ? Number((401.9 + j3 * 1.2).toFixed(1)) : 0;
    const ia = energized ? Number(((pac * 1000) / (1.732 * 401 * 0.99)).toFixed(1)) : 0;
    const ib = energized ? Number((ia * (1 + j2 * 0.008)).toFixed(1)) : 0;
    const ic = energized ? Number((ia * (1 - j3 * 0.007)).toFixed(1)) : 0;
    const temp = Number((inv.temperature + j3 * 0.35).toFixed(1));
    const igbtTemp = Number((inv.temperature + 11.4 + j2 * 0.45).toFixed(1));
    const eff = energized ? Number((inv.efficiency + j1 * 0.08).toFixed(2)) : 0;
    const freq = energized ? Number((50.0 + j3 * 0.02).toFixed(2)) : 0;
    const pf = energized ? Number((0.99 + j2 * 0.005).toFixed(3)) : 0;
    const isoMohm = energized ? Number((8.6 + j1 * 0.4).toFixed(2)) : 0;

    return {
      points: [
        { id: 'pac', code: 'YC_PAC', name: '交流有功功率', group: '交流侧遥测', unit: 'kW', value: pac, decimals: 1, color: '#0f766e', yAxis: 'left', curveType: 'pv', minVal: 0, maxVal: inv.ratedKw, baseVal: inv.currentKw },
        { id: 'pdc', code: 'YC_PDC', name: '直流输入总功率', group: '直流侧遥测', unit: 'kW', value: pdc, decimals: 1, color: '#0284c7', yAxis: 'left', curveType: 'pv', minVal: 0, maxVal: inv.ratedKw * 1.05, baseVal: inv.currentKw * 1.02 },
        { id: 'udc', code: 'YC_UDC', name: '直流母线电压', group: '直流侧遥测', unit: 'V', value: udc, decimals: 1, color: '#d97706', yAxis: 'right', curveType: 'voltage', minVal: 580, maxVal: 820, baseVal: 720 },
        { id: 'idc', code: 'YC_IDC', name: '直流输入总电流', group: '直流侧遥测', unit: 'A', value: idc, decimals: 1, color: '#7c3aed', yAxis: 'right', curveType: 'pv', minVal: 0, maxVal: 200, baseVal: Math.max(10, idc) },
        { id: 'uab', code: 'YC_UAB', name: 'AB 线电压', group: '交流侧遥测', unit: 'V', value: uab, decimals: 1, color: '#0369a1', yAxis: 'right', curveType: 'voltage', minVal: 380, maxVal: 420, baseVal: 401 },
        { id: 'ubc', code: 'YC_UBC', name: 'BC 线电压', group: '交流侧遥测', unit: 'V', value: ubc, decimals: 1, color: '#0891b2', yAxis: 'right', curveType: 'voltage', minVal: 380, maxVal: 420, baseVal: 401 },
        { id: 'uca', code: 'YC_UCA', name: 'CA 线电压', group: '交流侧遥测', unit: 'V', value: uca, decimals: 1, color: '#0ea5e9', yAxis: 'right', curveType: 'voltage', minVal: 380, maxVal: 420, baseVal: 402 },
        { id: 'ia', code: 'YC_IA', name: 'A 相交流电流', group: '交流侧遥测', unit: 'A', value: ia, decimals: 1, color: '#10b981', yAxis: 'left', curveType: 'pv', minVal: 0, maxVal: 220, baseVal: Math.max(10, ia) },
        { id: 'ib', code: 'YC_IB', name: 'B 相交流电流', group: '交流侧遥测', unit: 'A', value: ib, decimals: 1, color: '#14b8a6', yAxis: 'left', curveType: 'pv', minVal: 0, maxVal: 220, baseVal: Math.max(10, ib) },
        { id: 'ic', code: 'YC_IC', name: 'C 相交流电流', group: '交流侧遥测', unit: 'A', value: ic, decimals: 1, color: '#059669', yAxis: 'left', curveType: 'pv', minVal: 0, maxVal: 220, baseVal: Math.max(10, ic) },
        { id: 'qac', code: 'YC_QAC', name: '交流无功功率', group: '交流侧遥测', unit: 'kVar', value: qac, decimals: 1, color: '#64748b', yAxis: 'left', curveType: 'pv', minVal: 0, maxVal: 20, baseVal: Math.max(1, qac) },
        { id: 'pf', code: 'YC_PF', name: '功率因数 cosφ', group: '交流侧遥测', unit: '', value: pf, decimals: 3, color: '#475569', yAxis: 'right', curveType: 'pf', minVal: 0.9, maxVal: 1.0, baseVal: 0.99 },
        { id: 'freq', code: 'YC_FREQ', name: '电网频率', group: '交流侧遥测', unit: 'Hz', value: freq, decimals: 2, color: '#334155', yAxis: 'right', curveType: 'freq', minVal: 49.8, maxVal: 50.2, baseVal: 50.0 },
        { id: 'eff', code: 'YC_EFF', name: '转换效率', group: '运行与温控', unit: '%', value: eff, decimals: 2, color: '#059669', yAxis: 'right', curveType: 'eff', minVal: 95, maxVal: 99.5, baseVal: inv.efficiency },
        { id: 'temp', code: 'YC_TBOX', name: '机箱内部温度', group: '运行与温控', unit: '℃', value: temp, decimals: 1, color: '#ea580c', yAxis: 'right', curveType: 'temp', minVal: 20, maxVal: 65, baseVal: inv.temperature },
        { id: 'igbt', code: 'YC_TIGBT', name: 'IGBT 模块温度', group: '运行与温控', unit: '℃', value: igbtTemp, decimals: 1, color: '#e11d48', yAxis: 'right', curveType: 'temp', minVal: 28, maxVal: 80, baseVal: inv.temperature + 11 },
        { id: 'iso', code: 'YC_ISO', name: '直流对地绝缘阻抗', group: '运行与温控', unit: 'MΩ', value: isoMohm, decimals: 2, color: '#4f46e5', yAxis: 'right', curveType: 'voltage', minVal: 2, maxVal: 15, baseVal: 8.6 },
        { id: 'daily', code: 'YM_DAY', name: '当日累计发电量', group: '运行与温控', unit: 'kWh', value: inv.dailyKwh, decimals: 0, color: '#0f766e', yAxis: 'left', curveType: 'pv', minVal: 0, maxVal: inv.dailyKwh * 1.2, baseVal: inv.dailyKwh },
      ],
      signals: [
        { code: 'YX_RUN', name: '并网运行状态', stateText: energized ? '并网发电' : '停机待命', normal: energized },
        { code: 'YX_QF', name: '交流断路器位置', stateText: energized ? '合闸' : '分闸', normal: energized },
        { code: 'YX_SPD', name: '交直流防雷器', stateText: '正常', normal: true },
        { code: 'YX_ISO', name: '绝缘监测状态', stateText: inv.status === 'fault' ? '告警动作' : '正常', normal: inv.status !== 'fault' },
        { code: 'YX_ISLAND', name: '防孤岛保护', stateText: '正常投入', normal: true },
        { code: 'YX_COMM', name: 'RS485/以太网通信', stateText: inv.status === 'offline' ? '中断' : '在线', normal: inv.status !== 'offline' },
      ],
    };
  }

  if (device.kind === 'storage' && site.storage) {
    const st = site.storage;
    const pac = Number((st.currentPowerKw * (1 + j1 * 0.01)).toFixed(1));
    const udc = Number((1327.8 + j2 * 1.9).toFixed(1));
    const idc = Number(((pac * 1000) / udc).toFixed(1));
    const maxCellV = Number((3.318 + j1 * 0.006).toFixed(3));
    const minCellV = Number((3.296 + j2 * 0.005).toFixed(3));
    const maxCellT = Number((26.8 + j3 * 0.3).toFixed(1));
    const minCellT = Number((24.1 + j2 * 0.25).toFixed(1));
    const coolantT = Number((22.4 + j1 * 0.2).toFixed(1));

    return {
      points: [
        { id: 'bess_p', code: 'YC_PCS_P', name: 'PCS 交流充放功率', group: '变流器遥测', unit: 'kW', value: pac, decimals: 1, color: '#7c3aed', yAxis: 'left', curveType: 'bess_p', minVal: -st.powerKw, maxVal: st.powerKw, baseVal: st.powerKw },
        { id: 'soc', code: 'YC_BMS_SOC', name: '堆荷电状态 SOC', group: '电池堆 BMS', unit: '%', value: st.socPct, decimals: 1, color: '#e11d48', yAxis: 'right', curveType: 'bess_soc', minVal: 0, maxVal: 100, baseVal: st.socPct },
        { id: 'udc', code: 'YC_DC_U', name: '直流母线电压', group: '变流器遥测', unit: 'V', value: udc, decimals: 1, color: '#d97706', yAxis: 'right', curveType: 'voltage', minVal: 1180, maxVal: 1450, baseVal: 1328 },
        { id: 'idc', code: 'YC_DC_I', name: '直流母线电流', group: '变流器遥测', unit: 'A', value: idc, decimals: 1, color: '#0284c7', yAxis: 'left', curveType: 'bess_p', minVal: -400, maxVal: 400, baseVal: 320 },
        { id: 'soh', code: 'YC_BMS_SOH', name: '健康度 SOH', group: '电池堆 BMS', unit: '%', value: 98.5, decimals: 1, color: '#059669', yAxis: 'right', curveType: 'eff', minVal: 95, maxVal: 100, baseVal: 98.5 },
        { id: 'maxv', code: 'YC_CELL_VMAX', name: '最高单体电芯电压', group: '电池堆 BMS', unit: 'V', value: maxCellV, decimals: 3, color: '#0f766e', yAxis: 'right', curveType: 'pf', minVal: 3.1, maxVal: 3.55, baseVal: 3.318 },
        { id: 'minv', code: 'YC_CELL_VMIN', name: '最低单体电芯电压', group: '电池堆 BMS', unit: 'V', value: minCellV, decimals: 3, color: '#14b8a6', yAxis: 'right', curveType: 'pf', minVal: 3.05, maxVal: 3.5, baseVal: 3.296 },
        { id: 'maxt', code: 'YC_CELL_TMAX', name: '最高电芯温度', group: '液冷与消防', unit: '℃', value: maxCellT, decimals: 1, color: '#ea580c', yAxis: 'right', curveType: 'temp', minVal: 18, maxVal: 38, baseVal: 26.8 },
        { id: 'mint', code: 'YC_CELL_TMIN', name: '最低电芯温度', group: '液冷与消防', unit: '℃', value: minCellT, decimals: 1, color: '#0284c7', yAxis: 'right', curveType: 'temp', minVal: 16, maxVal: 34, baseVal: 24.1 },
        { id: 'coolt', code: 'YC_COOL_T', name: '液冷供液温度', group: '液冷与消防', unit: '℃', value: coolantT, decimals: 1, color: '#06b6d4', yAxis: 'right', curveType: 'temp', minVal: 15, maxVal: 30, baseVal: 22.4 },
      ],
      signals: [
        { code: 'YX_PCS_MODE', name: '当前调度模式', stateText: '峰段放电', normal: true },
        { code: 'YX_QFS', name: '储能并网断路器', stateText: '合闸', normal: true },
        { code: 'YX_BMS_OK', name: 'BMS 簇间均衡', stateText: '正常投入', normal: true },
        { code: 'YX_CHILLER', name: '液冷温控机组', stateText: '制冷运行', normal: true },
        { code: 'YX_FIRE', name: 'PACK 级消防主机', stateText: '布防正常', normal: true },
        { code: 'YX_EMS', name: 'EMS 远方控制权限', stateText: '远方自动', normal: true },
      ],
    };
  }

  if (device.kind === 'transformer') {
    const baseLoad = Math.max(site.currentPowerKw * 0.4, 380);
    const txKva = Math.ceil((Math.max(site.capacityKw, site.dailyLoadKwh / 15) * 1.25) / 500) * 500;
    const pKw = Number((baseLoad * (1 + j1 * 0.015)).toFixed(1));
    const loadPct = Number(Math.min(95, (pKw / (txKva * 0.95)) * 100).toFixed(1));
    const tempA = Number((46.2 + j1 * 0.4).toFixed(1));
    const tempB = Number((47.5 + j2 * 0.4).toFixed(1));
    const tempC = Number((45.8 + j3 * 0.4).toFixed(1));
    const hvU = Number((10.22 + j2 * 0.04).toFixed(2));
    const lvU = Number((401.2 + j1 * 1.4).toFixed(1));

    return {
      points: [
        { id: 'tx_p', code: 'YC_TX_P', name: '变压器实时穿越功率', group: '负荷与电量', unit: 'kW', value: pKw, decimals: 1, color: '#0f766e', yAxis: 'left', curveType: 'load', minVal: 0, maxVal: txKva, baseVal: pKw },
        { id: 'tx_load', code: 'YC_TX_LOAD', name: '实时负载率', group: '负荷与电量', unit: '%', value: loadPct, decimals: 1, color: '#0284c7', yAxis: 'right', curveType: 'load', minVal: 0, maxVal: 100, baseVal: loadPct },
        { id: 'tx_ta', code: 'YC_TX_TA', name: 'A 相绕组温度', group: '温控监测', unit: '℃', value: tempA, decimals: 1, color: '#ea580c', yAxis: 'right', curveType: 'temp', minVal: 25, maxVal: 95, baseVal: 46.2 },
        { id: 'tx_tb', code: 'YC_TX_TB', name: 'B 相绕组温度', group: '温控监测', unit: '℃', value: tempB, decimals: 1, color: '#e11d48', yAxis: 'right', curveType: 'temp', minVal: 25, maxVal: 95, baseVal: 47.5 },
        { id: 'tx_tc', code: 'YC_TX_TC', name: 'C 相绕组温度', group: '温控监测', unit: '℃', value: tempC, decimals: 1, color: '#d97706', yAxis: 'right', curveType: 'temp', minVal: 25, maxVal: 95, baseVal: 45.8 },
        { id: 'hv_u', code: 'YC_HV_U', name: '高压侧线电压', group: '电压参数', unit: 'kV', value: hvU, decimals: 2, color: '#dc2626', yAxis: 'right', curveType: 'voltage', minVal: 9.8, maxVal: 10.6, baseVal: 10.22 },
        { id: 'lv_u', code: 'YC_LV_U', name: '低压侧母线电压', group: '电压参数', unit: 'V', value: lvU, decimals: 1, color: '#0f766e', yAxis: 'right', curveType: 'voltage', minVal: 380, maxVal: 420, baseVal: 401.2 },
      ],
      signals: [
        { code: 'YX_QF0', name: '高压侧断路器 QF0', stateText: '合闸', normal: true },
        { code: 'YX_QFM', name: '低压总进线 QFM', stateText: '合闸', normal: true },
        { code: 'YX_FAN', name: '强迫风冷风机', stateText: '自动待机', normal: true },
        { code: 'YX_OT', name: '超温跳闸保护', stateText: '正常未动作', normal: true },
      ],
    };
  }

  if (device.kind === 'weather') {
    const irr = Number(Math.max(0, site.irradiance * (1 + j1 * 0.015)).toFixed(0));
    const ghi = Number((irr * 0.91).toFixed(0));
    const ambT = Number((site.ambientTemp + j2 * 0.2).toFixed(1));
    const modT = Number((site.ambientTemp + 16.4 + j3 * 0.4).toFixed(1));
    const wind = Number((2.4 + Math.abs(j1) * 1.1).toFixed(1));
    return {
      points: [
        { id: 'poa', code: 'YC_POA', name: '倾斜面太阳辐照度', group: '气象遥测', unit: 'W/m²', value: irr, decimals: 0, color: '#d97706', yAxis: 'left', curveType: 'irradiance', minVal: 0, maxVal: 1100, baseVal: site.irradiance },
        { id: 'ghi', code: 'YC_GHI', name: '水平面总辐照度', group: '气象遥测', unit: 'W/m²', value: ghi, decimals: 0, color: '#eab308', yAxis: 'left', curveType: 'irradiance', minVal: 0, maxVal: 1000, baseVal: site.irradiance * 0.9 },
        { id: 'modt', code: 'YC_TMOD', name: '组件背板温度', group: '气象遥测', unit: '℃', value: modT, decimals: 1, color: '#ea580c', yAxis: 'right', curveType: 'temp', minVal: 10, maxVal: 68, baseVal: modT },
        { id: 'ambt', code: 'YC_TAMB', name: '环境温度', group: '气象遥测', unit: '℃', value: ambT, decimals: 1, color: '#0284c7', yAxis: 'right', curveType: 'temp', minVal: 5, maxVal: 45, baseVal: ambT },
        { id: 'wind', code: 'YC_WIND', name: '实时风速', group: '气象遥测', unit: 'm/s', value: wind, decimals: 1, color: '#0f766e', yAxis: 'right', curveType: 'pf', minVal: 0, maxVal: 12, baseVal: 2.6 },
      ],
      signals: [
        { code: 'YX_WMS', name: '气象采集终端', stateText: '在线正常', normal: true },
        { code: 'YX_PYR', name: '总辐射表校准状态', stateText: '有效期内', normal: true },
      ],
    };
  }

  // Meter M0 or Factory Load Main
  const isLoad = device.kind === 'load';
  const baseLoadKw = Math.max(site.currentPowerKw * 1.18, (site.dailyLoadKwh / 16.5) * 1.05);
  const netKw = isLoad
    ? Number((baseLoadKw * (1 + j1 * 0.014)).toFixed(1))
    : Number((baseLoadKw - site.currentPowerKw - (site.storage?.currentPowerKw ?? 0) + j1 * 12).toFixed(1));
  const voltage = isLoad ? Number((401.2 + j2 * 1.4).toFixed(1)) : Number((10.22 + j2 * 0.04).toFixed(2));
  const current = isLoad
    ? Number(((Math.abs(netKw) * 1000) / (1.732 * 401 * 0.95)).toFixed(1))
    : Number(((Math.abs(netKw) * 1000) / (1.732 * 10220 * 0.97)).toFixed(1));
  const pf = Number(((isLoad ? 0.95 : 0.97) + j3 * 0.008).toFixed(2));
  const freq = Number((50.0 + j1 * 0.02).toFixed(2));
  const thdu = Number((1.65 + Math.abs(j2) * 0.25).toFixed(2));

  return {
    points: [
      { id: 'p_net', code: 'YC_P_TOT', name: isLoad ? '园区实时总负荷' : '关口双向有功功率', group: '功率与需量', unit: 'kW', value: netKw, decimals: 1, color: isLoad ? '#f97316' : '#0f766e', yAxis: 'left', curveType: 'load', minVal: -site.capacityKw, maxVal: baseLoadKw * 1.3, baseVal: Math.max(80, Math.abs(netKw)) },
      { id: 'u_line', code: 'YC_U_LINE', name: isLoad ? '0.4kV 线电压' : '10kV 线电压', group: '电气参数', unit: isLoad ? 'V' : 'kV', value: voltage, decimals: isLoad ? 1 : 2, color: '#0284c7', yAxis: 'right', curveType: 'voltage', minVal: isLoad ? 380 : 9.8, maxVal: isLoad ? 420 : 10.6, baseVal: voltage },
      { id: 'i_avg', code: 'YC_I_AVG', name: '三相平均电流', group: '电气参数', unit: 'A', value: current, decimals: 1, color: '#7c3aed', yAxis: 'left', curveType: 'load', minVal: 0, maxVal: Math.max(100, current * 1.6), baseVal: Math.max(20, current) },
      { id: 'pf', code: 'YC_PF', name: '综合功率因数', group: '电能质量', unit: '', value: pf, decimals: 2, color: '#059669', yAxis: 'right', curveType: 'pf', minVal: 0.88, maxVal: 1.0, baseVal: pf },
      { id: 'freq', code: 'YC_FREQ', name: '系统频率', group: '电能质量', unit: 'Hz', value: freq, decimals: 2, color: '#334155', yAxis: 'right', curveType: 'freq', minVal: 49.8, maxVal: 50.2, baseVal: 50.0 },
      { id: 'thdu', code: 'YC_THDU', name: '电压总谐波畸变率', group: '电能质量', unit: '%', value: thdu, decimals: 2, color: '#d97706', yAxis: 'right', curveType: 'pf', minVal: 0.8, maxVal: 3.5, baseVal: 1.7 },
    ],
    signals: [
      { code: 'YX_BREAKER', name: isLoad ? '负荷进线开关 QFL' : '关口进线开关 QF0', stateText: '合闸', normal: true },
      { code: 'YX_METER', name: '计量表通信心跳', stateText: '在线正常', normal: true },
      { code: 'YX_DEMAND', name: '需量越限预警', stateText: '未越限', normal: true },
    ],
  };
}

export const DeviceTelemetryMonitor: React.FC<DeviceTelemetryMonitorProps> = ({
  stations,
  alarms,
  selectedSiteId,
  selectedDeviceKey,
  onChangeSite,
  onChangeDevice,
  onJumpToTopology,
  onJumpToSiteMonitor,
}) => {
  const site = useMemo(
    () => stations.find((s) => s.id === selectedSiteId) ?? stations[0],
    [stations, selectedSiteId]
  );

  const devices = useMemo(() => buildSiteDevices(site), [site]);

  const activeDevice = useMemo(
    () => devices.find((d) => d.key === selectedDeviceKey) ?? devices[0],
    [devices, selectedDeviceKey]
  );

  // Keep selectedDeviceKey valid when switching station
  useEffect(() => {
    if (devices.length > 0 && !devices.some((d) => d.key === selectedDeviceKey)) {
      onChangeDevice(devices[0].key);
    }
  }, [devices, selectedDeviceKey, onChangeDevice]);

  const [tick, setTick] = useState(0);
  const [syncTime, setSyncTime] = useState(() => formatSyncTimestamp(new Date()));
  const [activeTab, setActiveTab] = useState<'realtime' | 'history' | 'sub'>('realtime');
  const [pointSearch, setPointSearch] = useState('');
  const [historyDate, setHistoryDate] = useState<string>(LATEST_DATE);
  const [granularity, setGranularity] = useState<'5m' | '15m' | '1h'>('15m');
  const [historyView, setHistoryView] = useState<'chart' | 'table'>('chart');
  const [selectedPointIds, setSelectedPointIds] = useState<string[]>([]);
  const historyLegend = useHiddenSeries();

  useEffect(() => {
    const timer = window.setInterval(() => {
      setTick((t) => t + 1);
      setSyncTime(formatSyncTimestamp(new Date()));
    }, 3000);
    return () => window.clearInterval(timer);
  }, []);

  const handleManualSync = useCallback(() => {
    setTick((t) => t + 1);
    setSyncTime(formatSyncTimestamp(new Date()));
  }, []);

  const telemetry = useMemo(
    () => buildDeviceTelemetry(site, activeDevice, tick),
    [site, activeDevice, tick]
  );

  // Reset default selected history points when device changes
  useEffect(() => {
    const defaults = telemetry.points.slice(0, 3).map((p) => p.id);
    setSelectedPointIds(defaults);
    historyLegend.reset();
    if (activeTab === 'sub' && activeDevice.kind !== 'inverter' && activeDevice.kind !== 'storage') {
      setActiveTab('realtime');
    }
  }, [activeDevice.key]);

  const activeHistoryPoints = useMemo(() => {
    const picked = telemetry.points.filter((p) => selectedPointIds.includes(p.id));
    return picked.length > 0 ? picked : telemetry.points.slice(0, 2);
  }, [telemetry.points, selectedPointIds]);

  const toggleHistoryPoint = (id: string) => {
    setSelectedPointIds((prev) => {
      if (prev.includes(id)) {
        if (prev.length <= 1) return prev; // Keep at least 1 point selected
        return prev.filter((k) => k !== id);
      }
      if (prev.length >= 4) {
        return [...prev.slice(1), id];
      }
      return [...prev, id];
    });
  };

  // Build historical time-series replay data (microgrid style)
  const historyData = useMemo(() => {
    const dateSeed = historyDate.split('-').reduce((a, x) => a + Number(x), 0);
    const weatherFactor = 0.82 + ((dateSeed * 17) % 28) * 0.01;
    const basePoints = QUARTER_HOUR_POWER_CURVE;

    const expanded =
      granularity === '1h'
        ? basePoints.filter((_, idx) => idx % 4 === 0)
        : granularity === '15m'
        ? basePoints
        : basePoints.flatMap((pt, idx) => {
            const next = basePoints[Math.min(basePoints.length - 1, idx + 1)];
            const [hh, mm] = pt.time.split(':').map(Number);
            return [0, 5, 10].map((offsetMin, subIdx) => {
              const frac = subIdx / 3;
              const totMin = hh * 60 + mm + offsetMin;
              const hStr = String(Math.floor(totMin / 60) % 24).padStart(2, '0');
              const mStr = String(totMin % 60).padStart(2, '0');
              return {
                time: `${hStr}:${mStr}`,
                powerKw: pt.powerKw + (next.powerKw - pt.powerKw) * frac,
                loadFactor: pt.loadFactor + (next.loadFactor - pt.loadFactor) * frac,
                bessFactor: pt.bessFactor + (next.bessFactor - pt.bessFactor) * frac,
                irradiance: pt.irradiance + (next.irradiance - pt.irradiance) * frac,
              };
            });
          });

    let runningSoc = 18 + (dateSeed % 8);
    const stepHours = granularity === '5m' ? 1 / 12 : granularity === '15m' ? 0.25 : 1;

    return expanded.map((slot, idx) => {
      const row: Record<string, number | string> = { time: slot.time };
      const pvNorm = (slot.powerKw / 11800) * weatherFactor;
      const noise = Math.sin(idx * 0.7 + dateSeed) * 0.015;

      if (site.storage) {
        const effF = slot.bessFactor < 0 ? 0.95 : 1 / 0.95;
        runningSoc = Math.min(95, Math.max(10, runningSoc - slot.bessFactor * stepHours * 20 * effF));
      }

      activeHistoryPoints.forEach((pt, pIdx) => {
        let val = pt.baseVal;
        const pNoise = Math.sin(idx * 0.9 + dateSeed + pIdx * 2.1);
        switch (pt.curveType) {
          case 'pv':
            val = Math.max(0, pt.maxVal * pvNorm * (0.94 + noise + pNoise * 0.02));
            break;
          case 'load':
            val = Math.max(pt.minVal, pt.baseVal * (0.65 + slot.loadFactor * 0.55) * (1 + pNoise * 0.025));
            break;
          case 'bess_p':
            val = pt.baseVal * slot.bessFactor * (1 + pNoise * 0.02);
            break;
          case 'bess_soc':
            val = runningSoc;
            break;
          case 'voltage':
            val = pt.baseVal + pNoise * (pt.maxVal - pt.minVal) * 0.08 + pvNorm * (pt.maxVal - pt.minVal) * 0.05;
            break;
          case 'temp':
            val = pt.minVal + (pt.baseVal - pt.minVal) * (0.55 + pvNorm * 0.65) + pNoise * 0.8;
            break;
          case 'irradiance':
            val = Math.max(0, slot.irradiance * weatherFactor * (pt.baseVal / 820) * (1 + pNoise * 0.02));
            break;
          case 'freq':
            val = 50.0 + pNoise * 0.03;
            break;
          case 'eff':
            val = pvNorm > 0.05 ? Math.min(99.3, pt.baseVal - (1 - pvNorm) * 0.9 + pNoise * 0.1) : 0;
            break;
          case 'pf':
            val = Math.min(pt.maxVal, Math.max(pt.minVal, pt.baseVal + pNoise * 0.015));
            break;
        }
        row[pt.id] = Number(val.toFixed(pt.decimals));
      });
      return row;
    });
  }, [historyDate, granularity, activeHistoryPoints, site.storage]);

  // Statistical summary (Max / Min / Avg / Latest) per selected history point
  const pointStats = useMemo(() => {
    return activeHistoryPoints.map((pt) => {
      let max = -Infinity;
      let min = Infinity;
      let maxTime = '-';
      let minTime = '-';
      let sum = 0;
      historyData.forEach((row) => {
        const v = Number(row[pt.id] ?? 0);
        sum += v;
        if (v > max) {
          max = v;
          maxTime = String(row.time);
        }
        if (v < min) {
          min = v;
          minTime = String(row.time);
        }
      });
      const avg = historyData.length > 0 ? sum / historyData.length : 0;
      return {
        pt,
        max: Number.isFinite(max) ? max : 0,
        min: Number.isFinite(min) ? min : 0,
        avg,
        maxTime,
        minTime,
      };
    });
  }, [activeHistoryPoints, historyData]);

  const groupedPoints = useMemo(() => {
    const q = pointSearch.trim().toLowerCase();
    const filtered = telemetry.points.filter(
      (p) =>
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.code.toLowerCase().includes(q) ||
        p.group.toLowerCase().includes(q)
    );
    const map = new Map<string, TelemetryPointDef[]>();
    filtered.forEach((p) => {
      const list = map.get(p.group) ?? [];
      list.push(p);
      map.set(p.group, list);
    });
    return Array.from(map.entries());
  }, [telemetry.points, pointSearch]);

  const stringBranches = useMemo(() => {
    if (activeDevice.kind !== 'inverter' || !activeDevice.inverter) return [];
    return getStringBranchesForInverter(activeDevice.inverter.code);
  }, [activeDevice]);

  const hasRightAxis = activeHistoryPoints.some((p) => p.yAxis === 'right');
  const hasLeftAxis = activeHistoryPoints.some((p) => p.yAxis === 'left');
  const tenant = TENANTS.find((t) => t.id === site.tenantId);
  const devStatus = STATUS_TEXT[activeDevice.status];

  const getDeviceIcon = (kind: TelemetryDeviceKind) => {
    if (kind === 'inverter') return Cpu;
    if (kind === 'storage') return BatteryCharging;
    if (kind === 'transformer') return Zap;
    if (kind === 'weather') return Sun;
    return Gauge;
  };

  const ActiveDevIcon = getDeviceIcon(activeDevice.kind);
  const treeSelection: AssetTreeSelection = {
    type: 'device',
    deviceId: activeDevice.key,
    deviceCode: activeDevice.code,
    deviceName: activeDevice.name,
    deviceKind: activeDevice.kind,
    siteId: site.id,
    tenantId: site.tenantId,
  };

  return (
    <div className="flex flex-col lg:flex-row gap-5 items-start">
      {/* Left Asset Tree */}
      <AssetTreePanel
        stations={stations}
        selection={treeSelection}
        onSelect={(next) => {
          if (next.type === 'site') {
            onChangeSite(next.siteId);
          } else if (next.type === 'device') {
            if (next.siteId !== site.id) {
              onChangeSite(next.siteId);
            }
            onChangeDevice(next.deviceId);
          } else if (next.type === 'inverter') {
            if (next.siteId !== site.id) {
              onChangeSite(next.siteId);
            }
            onChangeDevice(next.inverterId);
          }
        }}
        allowAll={false}
        allowTenantSelect={false}
        deviceMode="all"
        defaultExpandSelectedSite
        alarms={alarms}
      />

      {/* Right Workspace */}
      <div className="flex-1 min-w-0 w-full space-y-5">
        {/* Top Site Context Header */}
        <div className="bg-white border border-slate-200 rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-sm font-semibold text-slate-900">{site.name}</span>
            <span className="text-slate-300" aria-hidden="true">/</span>
            <span className="inline-flex items-center gap-1.5 font-medium text-teal-800">
              <span className={`w-1.5 h-1.5 rounded-full ${STATUS_DOT[activeDevice.status]}`} />
              <ActiveDevIcon className="w-3.5 h-3.5 text-teal-700" />
              <span>{activeDevice.name}</span>
            </span>
            <span className="text-slate-300" aria-hidden="true">·</span>
            <span className="text-slate-500">{tenant?.name}</span>
            <span className="text-slate-300" aria-hidden="true">|</span>
            <button
              type="button"
              onClick={onJumpToTopology}
              className="inline-flex items-center gap-1 font-medium text-teal-700 hover:underline cursor-pointer"
            >
              <Network className="w-3.5 h-3.5" />
              返回站点拓扑
            </button>
            <span className="text-slate-300" aria-hidden="true">·</span>
            <button
              type="button"
              onClick={onJumpToSiteMonitor}
              className="font-medium text-slate-600 hover:text-teal-700 hover:underline cursor-pointer"
            >
              站点监控
            </button>
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-600">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 shrink-0" />
            <span className="text-slate-500">同步时间：</span>
            <span className="font-num font-medium text-slate-900">{syncTime}</span>
            <button
              type="button"
              onClick={handleManualSync}
              title="立即刷新测点"
              className="h-6 w-6 inline-flex items-center justify-center rounded border border-slate-200 bg-white text-slate-500 hover:text-teal-700 hover:border-teal-300 transition-colors cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
            </button>
          </div>
        </div>

        {/* Active Device Identity & Mode Tabs */}
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <span className="text-sm font-semibold text-slate-900">
                {activeDevice.name}
              </span>
              <span className="font-num text-slate-500">{activeDevice.model}</span>
              <span className="text-slate-300" aria-hidden="true">·</span>
              <span className="text-slate-500">{activeDevice.ratedSpec}</span>
              <span className="text-slate-300" aria-hidden="true">·</span>
              <span className={`font-medium ${devStatus.color}`}>{devStatus.label}</span>
            </div>

            <div className="inline-flex items-center gap-0.5 bg-slate-100 p-0.5 rounded-md text-xs">
              <button
                type="button"
                onClick={() => setActiveTab('realtime')}
                className={`px-3 py-1 font-medium rounded inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  activeTab === 'realtime'
                    ? 'bg-white text-teal-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Activity className="w-3.5 h-3.5" />
                实时测点 ({telemetry.points.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('history')}
                className={`px-3 py-1 font-medium rounded inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  activeTab === 'history'
                    ? 'bg-white text-teal-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <History className="w-3.5 h-3.5" />
                测点历史回看
              </button>
              {(activeDevice.kind === 'inverter' || activeDevice.kind === 'storage') && (
                <button
                  type="button"
                  onClick={() => setActiveTab('sub')}
                  className={`px-3 py-1 font-medium rounded inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                    activeTab === 'sub'
                      ? 'bg-white text-teal-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {activeDevice.kind === 'inverter' ? (
                    <>
                      <Sun className="w-3.5 h-3.5" />
                      支路组串 ({stringBranches.length})
                    </>
                  ) : (
                    <>
                      <Thermometer className="w-3.5 h-3.5" />
                      电池簇监控
                    </>
                  )}
                </button>
              )}
            </div>
          </div>

          {/* TAB 1: REAL-TIME TELEMETRY POINTS (遥测 + 遥信) */}
          {activeTab === 'realtime' && (
            <div className="p-5 space-y-5">
              {/* Binary Signals Strip (遥信状态) */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-800">
                    遥信状态（保护与开关位）
                  </span>
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={pointSearch}
                      onChange={(e) => setPointSearch(e.target.value)}
                      placeholder="检索测点名称或编码..."
                      className="h-7 pl-8 pr-2.5 text-xs bg-white border border-slate-200 rounded-md w-52 focus:outline-none focus:border-teal-600"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-2.5">
                  {telemetry.signals.map((sig) => (
                    <div
                      key={sig.code}
                      className="border border-slate-200 rounded-md px-3 py-2 bg-slate-50/50 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="text-slate-600 truncate">{sig.name}</div>
                        <div className="font-num text-[10px] text-slate-400">{sig.code}</div>
                      </div>
                      <span
                        className={`inline-flex items-center gap-1 font-medium shrink-0 ${
                          sig.normal ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            sig.normal ? 'bg-emerald-600' : 'bg-red-600'
                          }`}
                        />
                        {sig.stateText}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Grouped Analog Telemetry Cards (遥测点位) */}
              {groupedPoints.map(([groupName, items]) => (
                <div key={groupName} className="space-y-2.5">
                  <div className="text-xs font-semibold text-slate-800">{groupName}</div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
                    {items.map((pt) => (
                      <button
                        key={pt.id}
                        type="button"
                        onClick={() => {
                          setSelectedPointIds((prev) =>
                            prev.includes(pt.id) ? prev : [pt.id, ...prev.slice(0, 2)]
                          );
                          setActiveTab('history');
                        }}
                        title="点击进入该测点历史曲线回看"
                        className="text-left border border-slate-200 hover:border-teal-600/60 hover:bg-teal-50/25 rounded-md p-3 transition-colors cursor-pointer group"
                      >
                        <div className="flex items-center justify-between gap-1 text-[11px] text-slate-500">
                          <span className="truncate">{pt.name}</span>
                          <History className="w-3 h-3 text-slate-300 group-hover:text-teal-700 shrink-0" />
                        </div>
                        <div className="mt-1.5 flex items-baseline gap-1">
                          <span className="font-num text-lg font-semibold text-slate-900">
                            {pt.value.toFixed(pt.decimals)}
                          </span>
                          {pt.unit && (
                            <span className="text-[11px] text-slate-500">{pt.unit}</span>
                          )}
                        </div>
                        <div className="mt-1 flex items-center justify-between text-[10px] text-slate-400 font-num">
                          <span>{pt.code}</span>
                          <span className="text-teal-700 opacity-0 group-hover:opacity-100 transition-opacity">
                            历史回看
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* TAB 2: HISTORICAL TELEMETRY POINT REPLAY (微网测点回看) */}
          {activeTab === 'history' && (
            <div className="p-5 space-y-4">
              {/* Date, Granularity & View Controls */}
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex items-center h-8 border border-slate-200 rounded-md bg-white px-1">
                    <button
                      type="button"
                      onClick={() => setHistoryDate((d) => shiftDate(d, -1))}
                      disabled={historyDate <= MIN_DATE}
                      className="p-1 text-slate-500 hover:text-slate-900 disabled:opacity-30 cursor-pointer"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <div className="inline-flex items-center gap-1.5 px-1.5">
                      <Calendar className="w-3.5 h-3.5 text-slate-400" />
                      <input
                        type="date"
                        value={historyDate}
                        min={MIN_DATE}
                        max={LATEST_DATE}
                        onChange={(e) => {
                          if (e.target.value) setHistoryDate(e.target.value);
                        }}
                        className="font-num text-xs text-slate-800 bg-transparent focus:outline-none cursor-pointer"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => setHistoryDate((d) => shiftDate(d, 1))}
                      disabled={historyDate >= LATEST_DATE}
                      className="p-1 text-slate-500 hover:text-slate-900 disabled:opacity-30 cursor-pointer"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {historyDate !== LATEST_DATE && (
                    <button
                      type="button"
                      onClick={() => setHistoryDate(LATEST_DATE)}
                      className="h-8 px-2.5 text-xs font-medium text-teal-700 bg-teal-50 hover:bg-teal-100 rounded-md cursor-pointer"
                    >
                      今日
                    </button>
                  )}

                  <div className="inline-flex items-center gap-0.5 bg-slate-100 p-0.5 rounded-md">
                    {(
                      [
                        { id: '5m', label: '5分钟' },
                        { id: '15m', label: '15分钟' },
                        { id: '1h', label: '1小时' },
                      ] as const
                    ).map((g) => (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => setGranularity(g.id)}
                        className={`px-2.5 py-1 rounded font-medium transition-colors cursor-pointer ${
                          granularity === g.id
                            ? 'bg-white text-teal-700 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {g.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="inline-flex items-center gap-0.5 bg-slate-100 p-0.5 rounded-md">
                  <button
                    type="button"
                    onClick={() => setHistoryView('chart')}
                    className={`px-2.5 py-1 rounded font-medium inline-flex items-center gap-1 cursor-pointer ${
                      historyView === 'chart'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <BarChart3 className="w-3.5 h-3.5" />
                    曲线
                  </button>
                  <button
                    type="button"
                    onClick={() => setHistoryView('table')}
                    className={`px-2.5 py-1 rounded font-medium inline-flex items-center gap-1 cursor-pointer ${
                      historyView === 'table'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Table2 className="w-3.5 h-3.5" />
                    数据表
                  </button>
                </div>
              </div>

              {/* Multi-Point Selector Bar (Up to 4 points overlaid) */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-700">
                    回看测点选择（已选 {activeHistoryPoints.length}/4 项）
                  </span>
                  <span className="font-num text-slate-400">
                    共 {historyData.length} 个采样点
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {telemetry.points.map((pt) => {
                    const checked = activeHistoryPoints.some((p) => p.id === pt.id);
                    return (
                      <button
                        key={pt.id}
                        type="button"
                        onClick={() => toggleHistoryPoint(pt.id)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs transition-colors cursor-pointer ${
                          checked
                            ? 'bg-teal-50/80 border-teal-700 text-slate-900 font-medium'
                            : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300'
                        }`}
                      >
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: checked ? pt.color : '#cbd5e1' }}
                        />
                        <span>{pt.name}</span>
                        {pt.unit && (
                          <span className="text-[10px] text-slate-400">({pt.unit})</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Selected Points Statistical Strip (Max / Min / Avg) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
                {pointStats.map(({ pt, max, min, avg, maxTime, minTime }) => (
                  <div
                    key={pt.id}
                    className="border border-slate-200 rounded-md p-3 bg-slate-50/40 text-xs space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800 truncate">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: pt.color }}
                        />
                        {pt.name}
                      </span>
                      <span className="font-num text-[11px] text-slate-400 shrink-0">
                        {pt.unit || '-'}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 pt-1 text-[11px]">
                      <div>
                        <div className="text-slate-400">最大值</div>
                        <div className="font-num font-semibold text-slate-900">
                          {max.toFixed(pt.decimals)}
                        </div>
                        <div className="font-num text-[10px] text-slate-400">{maxTime}</div>
                      </div>
                      <div>
                        <div className="text-slate-400">最小值</div>
                        <div className="font-num font-semibold text-slate-900">
                          {min.toFixed(pt.decimals)}
                        </div>
                        <div className="font-num text-[10px] text-slate-400">{minTime}</div>
                      </div>
                      <div>
                        <div className="text-slate-400">日均值</div>
                        <div className="font-num font-semibold text-teal-700">
                          {avg.toFixed(pt.decimals)}
                        </div>
                        <div className="font-num text-[10px] text-slate-400">{historyDate.slice(5)}</div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Multi-Axis Replay Curve or Tabular Data */}
              {historyView === 'chart' ? (
                <div>
                  <InteractiveLegend
                    items={activeHistoryPoints.map((pt) => ({
                      key: pt.id,
                      label: `${pt.name}${pt.unit ? ` (${pt.unit})` : ''}`,
                      color: pt.color,
                      marker: 'line',
                    }))}
                    hiddenKeys={historyLegend.hiddenKeys}
                    onToggle={historyLegend.toggle}
                    onReset={historyLegend.reset}
                    showHint
                    className="mb-3"
                  />
                  <div className="h-[320px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart
                        data={historyData}
                        margin={{ top: 8, right: 12, left: -8, bottom: 0 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                        <XAxis
                          dataKey="time"
                          ticks={granularity === '1h' ? undefined : QUARTER_HOUR_TICKS}
                          tick={{ fontSize: 11, fill: '#64748b' }}
                          tickLine={false}
                        />
                        {hasLeftAxis && (
                          <YAxis
                            yAxisId="left"
                            tick={{ fontSize: 11, fill: '#64748b' }}
                            axisLine={false}
                            tickLine={false}
                          />
                        )}
                        {hasRightAxis && (
                          <YAxis
                            yAxisId="right"
                            orientation={hasLeftAxis ? 'right' : 'left'}
                            tick={{ fontSize: 11, fill: '#64748b' }}
                            axisLine={false}
                            tickLine={false}
                          />
                        )}
                        <Tooltip
                          contentStyle={{
                            backgroundColor: '#ffffff',
                            borderColor: '#cbd5e1',
                            borderRadius: '6px',
                            fontSize: '12px',
                          }}
                        />
                        {activeHistoryPoints.map((pt) => (
                          <Line
                            key={pt.id}
                            yAxisId={pt.yAxis}
                            type="monotone"
                            dataKey={pt.id}
                            name={`${pt.name}${pt.unit ? ` (${pt.unit})` : ''}`}
                            stroke={pt.color}
                            strokeWidth={2}
                            dot={false}
                            hide={historyLegend.isHidden(pt.id)}
                          />
                        ))}
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              ) : (
                <div className="max-h-[340px] overflow-auto border border-slate-200 rounded-md">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
                      <tr>
                        <th className="py-2.5 px-4 whitespace-nowrap">采样时间</th>
                        {activeHistoryPoints.map((pt) => (
                          <th key={pt.id} className="py-2.5 px-4 text-right whitespace-nowrap">
                            {pt.name} {pt.unit ? `(${pt.unit})` : ''}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {historyData.map((row) => (
                        <tr key={String(row.time)} className="hover:bg-slate-50/70">
                          <td className="py-2 px-4 font-num text-slate-700 whitespace-nowrap">
                            {historyDate} {String(row.time)}
                          </td>
                          {activeHistoryPoints.map((pt) => (
                            <td
                              key={pt.id}
                              className="py-2 px-4 text-right font-num text-slate-900 whitespace-nowrap"
                            >
                              {Number(row[pt.id] ?? 0).toFixed(pt.decimals)}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: SUB-EQUIPMENT TELEMETRY (INVERTER STRINGS OR STORAGE CLUSTERS) */}
          {activeTab === 'sub' && activeDevice.kind === 'inverter' && (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500 font-medium">
                    <th className="py-2.5 px-4 whitespace-nowrap">组串编号</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">直流电压 (V)</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">直流电流 (A)</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">支路功率 (kW)</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">偏离均值 (%)</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">支路诊断状态</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {stringBranches.map((br) => {
                    const isNormal = br.diagnosis === '正常';
                    const isFault = br.diagnosis === '支路熔丝异常' || br.diagnosis === '组件热斑疑似';
                    return (
                      <tr key={br.branchId} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-4 font-num font-semibold text-slate-900">
                          {br.branchId}
                        </td>
                        <td className="py-2.5 px-4 text-right font-num text-slate-700">
                          {br.voltageV.toFixed(1)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-num font-medium text-slate-900">
                          {br.currentA.toFixed(2)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-num text-teal-700 font-medium">
                          {br.powerKw.toFixed(2)}
                        </td>
                        <td
                          className={`py-2.5 px-4 text-right font-num font-medium ${
                            Math.abs(br.deviationPct) >= 12
                              ? 'text-red-700'
                              : Math.abs(br.deviationPct) >= 6
                              ? 'text-amber-700'
                              : 'text-slate-600'
                          }`}
                        >
                          {br.deviationPct > 0 ? `+${br.deviationPct.toFixed(1)}%` : `${br.deviationPct.toFixed(1)}%`}
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <span
                            className={`font-medium ${
                              isNormal
                                ? 'text-emerald-700'
                                : isFault
                                ? 'text-red-700'
                                : 'text-amber-700'
                            }`}
                          >
                            {br.diagnosis}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {activeTab === 'sub' && activeDevice.kind === 'storage' && site.storage && (
            <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-4">
              {[
                { name: '1# 电池簇 BCU-01', soc: Math.min(100, site.storage.socPct + 1), soh: 98.6, v: 1328.4, temp: 26.2 },
                { name: '2# 电池簇 BCU-02', soc: Math.max(0, site.storage.socPct - 1), soh: 98.4, v: 1326.8, temp: 26.8 },
              ].map((c) => (
                <div key={c.name} className="border border-slate-200 rounded-lg p-4 text-xs space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-900">{c.name}</span>
                    <span className="text-emerald-700 font-medium">正常放电</span>
                  </div>
                  <div className="grid grid-cols-4 gap-2 pt-2 border-t border-slate-100">
                    <div>
                      <div className="text-slate-400">SOC</div>
                      <div className="font-num font-semibold text-teal-700 mt-0.5">{c.soc}%</div>
                    </div>
                    <div>
                      <div className="text-slate-400">SOH</div>
                      <div className="font-num font-semibold text-slate-900 mt-0.5">{c.soh}%</div>
                    </div>
                    <div>
                      <div className="text-slate-400">簇电压</div>
                      <div className="font-num font-medium text-slate-800 mt-0.5">{c.v} V</div>
                    </div>
                    <div>
                      <div className="text-slate-400">最高温</div>
                      <div className="font-num font-medium text-slate-800 mt-0.5">{c.temp} ℃</div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
