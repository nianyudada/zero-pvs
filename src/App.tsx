import React, { useMemo, useState } from 'react';
import { Menu } from 'lucide-react';
import {
  INITIAL_ALARMS,
  INITIAL_CONTRACTS,
  INITIAL_DEVICES,
  INITIAL_WORK_ORDERS,
  PV_STATIONS,
} from './data/demoData';
import {
  AlarmLog,
  DeviceRecord,
  MenuKey,
  TariffContract,
  WorkOrder,
} from './types';
import { Sidebar } from './components/Sidebar';
import { MultiSiteMonitor } from './components/MultiSiteMonitor';
import { SingleSiteMonitor } from './components/SingleSiteMonitor';
import { AlarmOverview } from './components/AlarmOverview';
import { AlarmSiteMonitor } from './components/AlarmSiteMonitor';
import { AlarmList } from './components/AlarmList';
import { WorkOrderBoard } from './components/WorkOrderBoard';
import { RevenueAnalysis } from './components/RevenueAnalysis';
import { ContractManagement } from './components/ContractManagement';
import { ReportCenter } from './components/ReportCenter';
import { DeviceLedger } from './components/DeviceLedger';
import { SiteTopology } from './components/SiteTopology';
import { DeviceTelemetryMonitor } from './components/DeviceTelemetryMonitor';
import { EnergyEfficiencyAnalysis } from './components/EnergyEfficiencyAnalysis';
import { StringSmartInspection } from './components/StringSmartInspection';
import { StringDispersion } from './components/StringDispersion';
import { CustomReports } from './components/CustomReports';
import { StorageSizing } from './components/StorageSizing';
import { MarketTrading } from './components/MarketTrading';
import { ConsultModal } from './components/ConsultModal';
import { ServiceIntroModal } from './components/ServiceIntroModal';

export default function App() {
  const [activeMenu, setActiveMenu] = useState<MenuKey>('multi-site');
  const [selectedSiteId, setSelectedSiteId] = useState<string>(PV_STATIONS[0].id);
  const [selectedDeviceKey, setSelectedDeviceKey] = useState<string>(
    PV_STATIONS[0].inverters[0]?.id ?? 'meter-m0'
  );
  const [alarmListSiteFilter, setAlarmListSiteFilter] = useState<string>('all');
  const [stringInspectSiteId, setStringInspectSiteId] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [consultModalOpen, setConsultModalOpen] = useState(false);
  const [serviceIntroOpen, setServiceIntroOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string>('');

  const [contracts, setContracts] = useState<TariffContract[]>(INITIAL_CONTRACTS);
  const [devices, setDevices] = useState<DeviceRecord[]>(INITIAL_DEVICES);
  const [alarms, setAlarms] = useState<AlarmLog[]>(INITIAL_ALARMS);
  const [workOrders, setWorkOrders] = useState<WorkOrder[]>(INITIAL_WORK_ORDERS);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => {
      setToastMessage((curr) => (curr === msg ? '' : curr));
    }, 2800);
  };

  const unhandledAlarmCount = useMemo(
    () => alarms.filter((a) => a.status === '未恢复').length,
    [alarms]
  );

  const handleInspectSite = (siteId: string) => {
    setSelectedSiteId(siteId);
    setActiveMenu('single-site');
  };

  const handleInspectDevice = (siteId: string, deviceKey: string) => {
    setSelectedSiteId(siteId);
    setSelectedDeviceKey(deviceKey);
    setActiveMenu('device-monitor');
  };

  const handleJumpToSiteAlarms = (siteId: string) => {
    setAlarmListSiteFilter(siteId);
    setActiveMenu('alarm-list');
  };

  const handleJumpToStringInspection = (siteId: string) => {
    setStringInspectSiteId(siteId);
    setActiveMenu('string-inspection');
  };

  const handleQuickDispatch = (siteId: string, title: string) => {
    const wo: WorkOrder = {
      id: `WO-2026-${409 + workOrders.length}`,
      title,
      siteId,
      assignee: '李明轩',
      priority: '中',
      status: '待接单',
      createdAt: '2026-11-29 19:30',
    };
    setWorkOrders((prev) => [wo, ...prev]);
    showToast(`已派发运维工单 ${wo.id}`);
  };

  const handleRecoverAlarms = (ids: string[]) => {
    const idSet = new Set(ids);
    const nowStr = '2026-11-29 19:35:00';
    setAlarms((prev) =>
      prev.map((a) =>
        idSet.has(a.id)
          ? { ...a, status: '已恢复', recoveredAt: nowStr }
          : a
      )
    );
    showToast(`已恢复 ${ids.length} 条告警记录`);
  };

  const handleDispatchAlarm = (alarmId: string, assignee: string) => {
    const target = alarms.find((a) => a.id === alarmId);
    if (!target) return;
    const woId = `WO-2026-${409 + workOrders.length}`;
    const newOrder: WorkOrder = {
      id: woId,
      title: `告警消缺：${target.title}（${target.deviceCode}）`,
      siteId: target.siteId,
      assignee,
      priority: target.level === '紧急' ? '高' : '中',
      status: '处理中',
      createdAt: '2026-11-29 19:32',
      sourceAlarmId: target.id,
    };
    setWorkOrders((prev) => [newOrder, ...prev]);
    setAlarms((prev) =>
      prev.map((a) =>
        a.id === alarmId ? { ...a, assignee, workOrderId: woId } : a
      )
    );
    showToast(`告警已派单至 ${assignee}（${woId}）`);
  };

  const handleAdvanceWorkOrder = (woId: string) => {
    setWorkOrders((prev) =>
      prev.map((w) => {
        if (w.id !== woId) return w;
        const nextStatus = w.status === '待接单' ? '处理中' : '已完成';
        return { ...w, status: nextStatus };
      })
    );
    showToast(`工单 ${woId} 状态已更新`);
  };

  const handleAddContract = (contract: TariffContract) => {
    setContracts((prev) => [contract, ...prev]);
    showToast(`已新增电费合同 ${contract.code}`);
  };

  const handleAddDevice = (device: DeviceRecord) => {
    setDevices((prev) => [device, ...prev]);
    showToast(`设备 ${device.name} 已登记入账`);
  };

  return (
    <div className="h-screen w-full overflow-hidden bg-[#F6F8FA] flex text-slate-900">
      {/* Left 2-Level 4-Character Navigation Sidebar */}
      <Sidebar
        activeMenu={activeMenu}
        onSelectMenu={(key) => {
          if (key === 'alarm-list') {
            setAlarmListSiteFilter('all');
          }
          if (key === 'string-inspection') {
            setStringInspectSiteId(null);
          }
          setActiveMenu(key);
        }}
        unhandledAlarmCount={unhandledAlarmCount}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        onOpenConsult={() => setConsultModalOpen(true)}
        onOpenServiceIntro={() => setServiceIntroOpen(true)}
      />

      {/* Right Workspace Column (Header Removed) */}
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden relative">
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          aria-label="打开导航菜单"
          className="lg:hidden fixed bottom-4 left-4 z-30 p-2.5 bg-white border border-slate-200 text-slate-700 hover:text-slate-900 rounded-full shadow-md"
        >
          <Menu className="w-5 h-5" />
        </button>

        {/* Main Scrollable Content Viewport */}
        <main className="flex-1 overflow-y-auto p-4 lg:p-6">
          <div className="max-w-[1440px] mx-auto pb-8">
            {activeMenu === 'multi-site' && (
              <MultiSiteMonitor
                stations={PV_STATIONS}
                contracts={contracts}
                alarms={alarms}
                onInspectSite={handleInspectSite}
                onJumpToSiteAlarms={handleJumpToSiteAlarms}
                onJumpToAlarms={() => setActiveMenu('alarm-overview')}
                onQuickDispatch={handleQuickDispatch}
              />
            )}

            {activeMenu === 'single-site' && (
              <SingleSiteMonitor
                stations={PV_STATIONS}
                contracts={contracts}
                alarms={alarms}
                workOrders={workOrders}
                selectedSiteId={selectedSiteId}
                onChangeSite={setSelectedSiteId}
                onBackOverview={() => setActiveMenu('multi-site')}
                onJumpToTopology={() => setActiveMenu('site-topology')}
                onInspectDevice={handleInspectDevice}
                onJumpToSiteAlarms={handleJumpToSiteAlarms}
                onRecoverAlarms={handleRecoverAlarms}
                onQuickDispatch={handleQuickDispatch}
              />
            )}

            {activeMenu === 'site-topology' && (
              <SiteTopology
                stations={PV_STATIONS}
                selectedSiteId={selectedSiteId}
                onChangeSite={setSelectedSiteId}
                onInspectDevice={handleInspectDevice}
              />
            )}

            {activeMenu === 'device-monitor' && (
              <DeviceTelemetryMonitor
                stations={PV_STATIONS}
                alarms={alarms}
                selectedSiteId={selectedSiteId}
                selectedDeviceKey={selectedDeviceKey}
                onChangeSite={setSelectedSiteId}
                onChangeDevice={setSelectedDeviceKey}
                onJumpToTopology={() => setActiveMenu('site-topology')}
                onJumpToSiteMonitor={() => setActiveMenu('single-site')}
              />
            )}

            {activeMenu === 'efficiency' && (
              <EnergyEfficiencyAnalysis
                stations={PV_STATIONS}
                contracts={contracts}
                alarms={alarms}
                onInspectSite={handleInspectSite}
                onJumpToStringInspection={handleJumpToStringInspection}
                onQuickDispatch={handleQuickDispatch}
                onExportClick={(label) =>
                  showToast(`演示系统暂不提供「${label}」实际文件导出`)
                }
              />
            )}

            {activeMenu === 'string-inspection' && (
              <StringSmartInspection
                stations={PV_STATIONS}
                initialSiteId={stringInspectSiteId}
                onInspectDevice={handleInspectDevice}
                onQuickDispatch={handleQuickDispatch}
              />
            )}

            {activeMenu === 'alarm-overview' && (
              <AlarmOverview
                stations={PV_STATIONS}
                devices={devices}
                alarms={alarms}
                onJumpToSiteAlarms={handleJumpToSiteAlarms}
              />
            )}

            {activeMenu === 'alarm-sites' && (
              <AlarmSiteMonitor
                stations={PV_STATIONS}
                alarms={alarms}
                onSelectSiteAlarms={handleJumpToSiteAlarms}
              />
            )}

            {activeMenu === 'alarm-list' && (
              <AlarmList
                alarms={alarms}
                stations={PV_STATIONS}
                initialSiteFilter={alarmListSiteFilter}
                onRecoverAlarms={handleRecoverAlarms}
                onDispatchAlarm={handleDispatchAlarm}
              />
            )}

            {activeMenu === 'work-orders' && (
              <WorkOrderBoard
                workOrders={workOrders}
                stations={PV_STATIONS}
                onAdvanceWorkOrder={handleAdvanceWorkOrder}
                onQuickDispatch={handleQuickDispatch}
              />
            )}

            {activeMenu === 'revenue' && (
              <RevenueAnalysis
                stations={PV_STATIONS}
                contracts={contracts}
                onInspectSite={handleInspectSite}
                onExportClick={(label) =>
                  showToast(`演示系统暂不提供「${label}」实际文件导出`)
                }
              />
            )}

            {activeMenu === 'contracts' && (
              <ContractManagement
                contracts={contracts}
                stations={PV_STATIONS}
                onAddContract={handleAddContract}
              />
            )}

            {(activeMenu === 'report-consumption' ||
              activeMenu === 'report-generation' ||
              activeMenu === 'report-storage') && (
              <ReportCenter
                reportType={
                  activeMenu === 'report-consumption'
                    ? 'consumption'
                    : activeMenu === 'report-generation'
                    ? 'generation'
                    : 'storage'
                }
                stations={PV_STATIONS}
                contracts={contracts}
                onExportClick={(reportTitle) =>
                  showToast(`演示系统暂不提供「${reportTitle}」实际文件导出`)
                }
              />
            )}

            {activeMenu === 'devices' && (
              <DeviceLedger
                devices={devices}
                stations={PV_STATIONS}
                onAddDevice={handleAddDevice}
                onQuickDispatch={handleQuickDispatch}
              />
            )}

            {activeMenu === 'dispersion' && (
              <StringDispersion
                stations={PV_STATIONS}
                onExportClick={(label) =>
                  showToast(`演示系统暂不提供「${label}」实际文件导出`)
                }
              />
            )}

            {activeMenu === 'reports' && (
              <CustomReports
                stations={PV_STATIONS}
                contracts={contracts}
                alarms={alarms}
                onJumpToReportCenter={() => setActiveMenu('report-consumption')}
              />
            )}

            {activeMenu === 'storage' && (
              <StorageSizing stations={PV_STATIONS} contracts={contracts} />
            )}

            {activeMenu === 'trading' && (
              <MarketTrading stations={PV_STATIONS} contracts={contracts} />
            )}
          </div>
        </main>
      </div>

      {/* Service Introduction Carousel Modal */}
      <ServiceIntroModal
        open={serviceIntroOpen}
        onClose={() => setServiceIntroOpen(false)}
        onOpenConsult={() => setConsultModalOpen(true)}
      />

      {/* Consultation QR Modal */}
      <ConsultModal
        open={consultModalOpen}
        onClose={() => setConsultModalOpen(false)}
      />

      {/* Subtle Bottom-Right Toast Notification */}
      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 bg-slate-900 text-white text-xs font-medium px-4 py-2.5 rounded-md shadow-md"
        >
          {toastMessage}
        </div>
      )}
    </div>
  );
}
