export type MenuKey =
  | 'multi-site'
  | 'single-site'
  | 'site-topology'
  | 'device-monitor'
  | 'efficiency'
  | 'string-inspection'
  | 'alarm-overview'
  | 'alarm-sites'
  | 'alarm-list'
  | 'work-orders'
  | 'devices'
  | 'revenue'
  | 'contracts'
  | 'report-consumption'
  | 'report-generation'
  | 'report-storage'
  | 'dispersion'
  | 'reports'
  | 'storage'
  | 'trading';

export type SiteStatus = 'normal' | 'warning' | 'fault' | 'offline';

export type ContractType = 'fixed' | 'tou';

export type CustomerSource = '自建电站' | '合作加盟' | '渠道聚合';

export interface Tenant {
  id: string;
  name: string;
  industry: string;
  contact: string;
  region: string;
  source: CustomerSource;
}

export interface TariffContract {
  id: string;
  code: string;
  name: string;
  tenantId: string;
  siteIds: string[];
  type: ContractType;
  fixedPrice?: number;
  gridFeedInPrice: number;
  baseUtilityPrice: number;
  peakPrice: number;
  flatPrice: number;
  valleyPrice: number;
  startDate: string;
  endDate: string;
  billingCycle: string;
  status: 'active' | 'expiring' | 'draft';
}

export interface InverterUnit {
  id: string;
  code: string;
  model: string;
  ratedKw: number;
  currentKw: number;
  efficiency: number;
  temperature: number;
  dailyKwh: number;
  status: SiteStatus;
  stringCount: number;
  dispersionRate: number;
}

export interface StorageTelemetry {
  powerKw: number;
  capacityKwh: number;
  socPct: number;
  mode: 'charging' | 'discharging' | 'standby';
  currentPowerKw: number;
  dailyChargeKwh: number;
  dailyDischargeKwh: number;
  monthlyChargeMwh: number;
  monthlyDischargeMwh: number;
  yearlyDischargeMwh: number;
  efficiencyPct: number;
  dailyRevenue: number;
  monthlyRevenue: number;
  yearlyRevenue: number;
  cyclesPerDay: number;
}

export interface PVStation {
  id: string;
  code: string;
  name: string;
  tenantId: string;
  contractId: string;
  region: string;
  address: string;
  lng: number;
  lat: number;
  capacityKw: number;
  currentPowerKw: number;
  dailyGenKwh: number;
  dailyLoadKwh: number;
  monthlyGenMwh: number;
  monthlyLoadMwh: number;
  yearlyGenMwh: number;
  prPercent: number;
  eqHoursToday: number;
  selfUseRatio: number;
  irradiance: number;
  ambientTemp: number;
  status: SiteStatus;
  commissionDate: string;
  storageReady: boolean;
  storage?: StorageTelemetry;
  tradableKw: number;
  inverters: InverterUnit[];
}

export interface DeviceRecord {
  id: string;
  assetCode: string;
  name: string;
  category: '逆变器' | '并网柜' | '升压变' | '智能电表' | '气象站' | '储能变流器';
  model: string;
  siteId: string;
  tenantId: string;
  ratedSpec: string;
  installDate: string;
  warrantyUntil: string;
  lastInspectDate: string;
  status: '运行中' | '告警' | '检修中' | '离线';
  totalYieldMwh?: number;
}

export type AlarmLevel = '紧急' | '重要' | '普通' | '提示';
export type AlarmStatus = '未恢复' | '已恢复';
export type AlarmDeviceCategory =
  | '光伏设备'
  | '储能设备'
  | '充电设备'
  | '配电设备'
  | '配套系统';
export type AlarmType = '故障告警' | '越限告警' | '通信告警';

export interface AlarmLog {
  id: string;
  faultCode: string;
  siteId: string;
  tenantId: string;
  customerSource: CustomerSource;
  deviceCode: string;
  deviceName: string;
  deviceType: string;
  deviceCategory: AlarmDeviceCategory;
  alarmType: AlarmType;
  level: AlarmLevel;
  title: string;
  description: string;
  suggestion: string;
  occurredAt: string;
  recoveredAt?: string;
  status: AlarmStatus;
  assignee?: string;
  workOrderId?: string;
}

export interface WorkOrder {
  id: string;
  title: string;
  siteId: string;
  assignee: string;
  priority: '高' | '中' | '低';
  status: '待接单' | '处理中' | '已完成';
  createdAt: string;
  sourceAlarmId?: string;
}

export interface StringBranch {
  branchId: string;
  currentA: number;
  voltageV: number;
  powerKw: number;
  deviationPct: number;
  diagnosis: '正常' | '轻度遮挡' | '组件热斑疑似' | '支路熔丝异常' | '积灰偏低';
}

export interface MarketBid {
  id: string;
  date: string;
  period: string;
  stationGroup: string;
  declaredMwh: number;
  clearedMwh: number;
  declaredPrice: number;
  clearingPrice: number;
  deviationPct: number;
  settlementYuan: number;
  status: '已出清' | '待出清' | '执行中';
}
