import React, { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BookOpen,
  ChevronDown,
  ChevronRight,
  Cpu,
  FileSpreadsheet,
  Layers,
  LayoutGrid,
  MessageSquare,
  Wallet,
} from 'lucide-react';
import { MenuKey } from '../types';

interface SidebarProps {
  activeMenu: MenuKey;
  onSelectMenu: (key: MenuKey) => void;
  unhandledAlarmCount: number;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onOpenConsult: () => void;
  onOpenServiceIntro: () => void;
}

interface SubMenuItem {
  key: MenuKey;
  label: string;
  badge?: number;
}

interface MenuGroup {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  children: SubMenuItem[];
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeMenu,
  onSelectMenu,
  unhandledAlarmCount,
  mobileOpen,
  onCloseMobile,
  onOpenConsult,
  onOpenServiceIntro,
}) => {
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({
    monitor: true,
    analysis: true,
    alarm: true,
    device: true,
    asset: true,
    report: true,
    value: true,
  });

  const groups: MenuGroup[] = [
    {
      id: 'monitor',
      label: '监控中心',
      icon: LayoutGrid,
      children: [
        { key: 'multi-site', label: '资产总览' },
        { key: 'single-site', label: '站点监控' },
        { key: 'site-topology', label: '站点拓扑' },
        { key: 'device-monitor', label: '设备监控' },
      ],
    },
    {
      id: 'analysis',
      label: '智能分析',
      icon: Activity,
      children: [
        { key: 'efficiency', label: '能效分析' },
        { key: 'string-inspection', label: '组串检测' },
        { key: 'dispersion', label: '离散分析' },
      ],
    },
    {
      id: 'alarm',
      label: '告警管理',
      icon: AlertTriangle,
      children: [
        { key: 'alarm-overview', label: '告警概览' },
        { key: 'alarm-sites', label: '站点告警' },
        {
          key: 'alarm-list',
          label: '告警列表',
          badge: unhandledAlarmCount > 0 ? unhandledAlarmCount : undefined,
        },
        { key: 'work-orders', label: '运维工单' },
      ],
    },
    {
      id: 'device',
      label: '设备管理',
      icon: Cpu,
      children: [{ key: 'devices', label: '设备台账' }],
    },
    {
      id: 'asset',
      label: '收益资产',
      icon: Wallet,
      children: [
        { key: 'revenue', label: '收益分析' },
        { key: 'contracts', label: '电费合同' },
      ],
    },
    {
      id: 'report',
      label: '报表中心',
      icon: FileSpreadsheet,
      children: [
        { key: 'report-consumption', label: '消纳报表' },
        { key: 'report-generation', label: '发电报表' },
        { key: 'report-storage', label: '储能报表' },
      ],
    },
    {
      id: 'value',
      label: '增值服务',
      icon: Layers,
      children: [
        { key: 'reports', label: '定制报表' },
        { key: 'storage', label: '配储测容' },
        { key: 'trading', label: '聚合交易' },
      ],
    },
  ];

  const toggleGroup = (id: string) => {
    setExpandedGroups((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const sidebarContent = (
    <aside className="w-[228px] shrink-0 h-full bg-white border-r border-slate-200 flex flex-col justify-between select-none">
      <div className="flex flex-col min-h-0 flex-1">
        {/* 2-Level Collapsible Navigation */}
        <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-1">
          {groups.map((group) => {
            const Icon = group.icon;
            const isOpen = !!expandedGroups[group.id];
            const hasActiveChild = group.children.some((c) => c.key === activeMenu);
            const isValueGroup = group.id === 'value';

            return (
              <div key={group.id}>
                <button
                  type="button"
                  onClick={() => toggleGroup(group.id)}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-md text-xs transition-colors whitespace-nowrap ${
                    hasActiveChild
                      ? 'text-slate-900 font-semibold'
                      : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900 font-medium'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        hasActiveChild ? 'text-teal-700' : 'text-slate-400'
                      }`}
                    />
                    <span className="text-[13px]">{group.label}</span>
                  </span>
                  {isOpen ? (
                    <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  )}
                </button>

                {isOpen && (
                  <div className="mt-0.5 space-y-0.5 pb-1.5">
                    {group.children.map((item) => {
                      const active = activeMenu === item.key;
                      return (
                        <button
                          key={item.key}
                          type="button"
                          onClick={() => {
                            onSelectMenu(item.key);
                            onCloseMobile();
                          }}
                          className={`w-full flex items-center justify-between pl-9 pr-3 py-2 rounded-md text-[13px] transition-colors whitespace-nowrap ${
                            active
                              ? 'bg-teal-50 text-teal-800 font-semibold'
                              : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 font-normal'
                          }`}
                        >
                          <span>{item.label}</span>
                          {item.badge !== undefined ? (
                            <span className="font-num text-xs font-semibold text-red-700">
                              {item.badge}
                            </span>
                          ) : isValueGroup ? (
                            <span className="text-[10px] text-amber-700/80 font-normal">
                              未开通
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
        </nav>
      </div>

      {/* Explicit Bottom-Left Demo System Notice */}
      <div className="px-4 py-3.5 border-t border-slate-200 bg-slate-50/80 shrink-0">
        <div className="text-xs font-semibold text-slate-800">
          当前系统为演示系统
        </div>
        <p className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">
          所有站点监测、告警与交易数据均为演示模拟数据
        </p>
        <div className="mt-2.5 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              onOpenServiceIntro();
              onCloseMobile();
            }}
            className="h-8 px-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-md inline-flex items-center justify-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
          >
            <BookOpen className="w-3.5 h-3.5 text-teal-700 shrink-0" />
            服务介绍
          </button>
          <button
            type="button"
            onClick={() => {
              onOpenConsult();
              onCloseMobile();
            }}
            className="h-8 px-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-md inline-flex items-center justify-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
          >
            <MessageSquare className="w-3.5 h-3.5 shrink-0" />
            咨询开通
          </button>
        </div>
      </div>
    </aside>
  );

  return (
    <>
      <div className="hidden lg:block h-full shrink-0">{sidebarContent}</div>
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/30"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-50 h-full">{sidebarContent}</div>
        </div>
      )}
    </>
  );
};
