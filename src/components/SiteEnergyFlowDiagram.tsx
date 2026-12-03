import React, { useId, useMemo } from 'react';
import { PVStation } from '../types';

interface SiteEnergyFlowDiagramProps {
  site: PVStation;
}

interface FlowTrackProps {
  path: string;
  motionPath: string;
  active: boolean;
  dashed?: boolean;
  color: string;
  durationSec?: number;
  tailLength?: number;
  arrowPoints: string;
}

/**
 * Renders a single silky-smooth continuous gradient beam gliding along any straight
 * or curved SVG path (zero banding/segments). Uses a userSpaceOnUse <mask> with an
 * elongated linearGradient moving via <animateMotion> over the clipped track path.
 */
const AnimatedFlowTrack: React.FC<FlowTrackProps> = ({
  path,
  motionPath,
  active,
  dashed = false,
  color,
  durationSec = 3.0,
  tailLength = 128,
  arrowPoints,
}) => {
  const uid = useId().replace(/:/g, '');
  const gradId = `beam-grad-${uid}`;
  const maskId = `beam-mask-${uid}`;

  const trackStroke = dashed ? '#E2E8F0' : active ? '#E7F2EC' : '#EDF1F5';
  const arrowFill = dashed ? '#CBD5E1' : active ? color : '#CBD5E1';

  return (
    <g>
      {active && !dashed && (
        <defs>
          {/* True continuous alpha-ramped gradient: 0% tail -> 100% luminous head -> soft tip */}
          <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0" />
            <stop offset="35%" stopColor="#FFFFFF" stopOpacity="0.18" />
            <stop offset="70%" stopColor="#FFFFFF" stopOpacity="0.62" />
            <stop offset="93%" stopColor="#FFFFFF" stopOpacity="1" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
          </linearGradient>

          <mask
            id={maskId}
            maskUnits="userSpaceOnUse"
            maskContentUnits="userSpaceOnUse"
            x="0"
            y="0"
            width="920"
            height="490"
          >
            <rect x="0" y="0" width="920" height="490" fill="#000000" />
            <rect
              x={-tailLength + 8}
              y="-20"
              width={tailLength}
              height="40"
              fill={`url(#${gradId})`}
            >
              <animateMotion
                dur={`${durationSec}s`}
                repeatCount="indefinite"
                rotate="auto"
                calcMode="linear"
                path={motionPath}
              />
            </rect>
          </mask>
        </defs>
      )}

      {/* Base track channel */}
      <path
        d={path}
        fill="none"
        stroke={trackStroke}
        strokeWidth={dashed ? 4 : 6.5}
        strokeDasharray={dashed ? '6 6' : undefined}
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Single continuous-gradient luminous pulse clipped cleanly to the exact curve */}
      {active && !dashed && (
        <path
          d={path}
          fill="none"
          stroke={color}
          strokeWidth="6.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          mask={`url(#${maskId})`}
        />
      )}

      {/* Subtle directional arrowhead matching electrical topology */}
      <polygon points={arrowPoints} fill={arrowFill} opacity={active ? 0.9 : 0.65} />
    </g>
  );
};

export const SiteEnergyFlowDiagram: React.FC<SiteEnergyFlowDiagramProps> = ({
  site,
}) => {
  const hasStorage = Boolean(site.storage);

  // Exact real-time power balance matching the 4-node + central hub topology
  const flow = useMemo(() => {
    const pvKw = site.status === 'offline' ? 0 : Number(site.currentPowerKw.toFixed(2));
    const selfConsumeKw =
      pvKw > 0 ? Number((pvKw * site.selfUseRatio).toFixed(2)) : 0;
    const feedInKw = Number(Math.max(0, pvKw - selfConsumeKw).toFixed(2));

    const storagePowerKw = site.storage
      ? Number(site.storage.currentPowerKw.toFixed(2))
      : 0;
    const storageDischargeKw = Math.max(0, storagePowerKw);
    const storageChargeKw = Math.max(0, -storagePowerKw);

    const estLoadKw = Number((site.dailyLoadKwh / 16.2).toFixed(2));
    const loadKw =
      site.status === 'offline'
        ? estLoadKw
        : Number(
            Math.max(estLoadKw, selfConsumeKw + storageDischargeKw + 42.5).toFixed(2)
          );

    const hubToLoadKw = Number(Math.max(0, loadKw - storageDischargeKw).toFixed(2));
    const gridImportKw = Number(
      Math.max(0, hubToLoadKw + storageChargeKw - selfConsumeKw).toFixed(2)
    );

    return {
      pvKw,
      selfConsumeKw,
      feedInKw,
      storagePowerKw,
      storageDischargeKw,
      storageChargeKw,
      hubToLoadKw,
      loadKw,
      gridImportKw,
    };
  }, [site]);

  // Six directed paths + extended motion paths so each pulse enters & exits seamlessly
  const pathPvToHub = 'M 460 112 L 460 202';
  const motionPvToHub = 'M 460 100 L 460 305';

  const pathPvToGrid = 'M 522 68 L 772 68 Q 802 68 802 98 L 802 162';
  const motionPvToGrid = 'M 510 68 L 772 68 Q 802 68 802 98 L 802 308';

  const pathGridToHub = 'M 738 224 L 482 224';
  const motionGridToHub = 'M 750 224 L 336 224';

  const pathHubToLoad = 'M 438 224 L 184 224';
  const motionHubToLoad = 'M 450 224 L 38 224';

  const pathHubToBess = 'M 460 246 L 460 328';
  const motionHubToBess = 'M 460 234 L 460 432';

  const pathBessToLoad = 'M 396 382 L 148 382 Q 118 382 118 352 L 118 282';
  const motionBessToLoad = 'M 408 382 L 148 382 Q 118 382 118 352 L 118 136';

  const fmtPower = (v: number) =>
    v === 0
      ? '0'
      : v.toLocaleString('zh-CN', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        });

  const storageSoc = site.storage?.socPct ?? 0;

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">站点实时运行状态图</h3>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-5 h-1.5 rounded-full bg-gradient-to-r from-emerald-100 via-emerald-400 to-emerald-600 inline-block" />
            光伏 / 母线能量流
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-5 h-1.5 rounded-full bg-gradient-to-r from-amber-100 via-amber-400 to-amber-600 inline-block" />
            储能放电功率流
          </span>
          <span className="text-slate-300" aria-hidden="true">|</span>
          <span className="font-medium text-slate-700">
            储能配置：
            {hasStorage ? (
              <span className="text-teal-700 font-num">
                已配储（{site.storage?.powerKw} kW / {site.storage?.capacityKwh} kWh）
              </span>
            ) : (
              <span className="text-slate-400">未配储</span>
            )}
          </span>
        </div>
      </div>

      <div className="w-full overflow-x-auto pt-2">
        <div className="min-w-[680px] max-w-[960px] mx-auto">
          <svg
            viewBox="0 0 920 486"
            className="w-full h-auto block select-none"
            role="img"
            aria-label={`${site.name} 实时运行状态能量流图`}
          >
            {/* ==================== 1. SIX DIRECTED FLOW TRACKS ==================== */}
            {/* 1. 光伏系统 -> 汇流点 */}
            <AnimatedFlowTrack
              path={pathPvToHub}
              motionPath={motionPvToHub}
              active={flow.selfConsumeKw > 0}
              color="#10B981"
              durationSec={2.4}
              tailLength={90}
              arrowPoints="460,208 455.5,199.5 464.5,199.5"
            />

            {/* 2. 光伏系统 -> 公共电网 */}
            <AnimatedFlowTrack
              path={pathPvToGrid}
              motionPath={motionPvToGrid}
              active={flow.feedInKw > 0}
              color="#0EA5E9"
              durationSec={3.4}
              tailLength={140}
              arrowPoints="802,169 797.5,160.5 806.5,160.5"
            />

            {/* 3. 公共电网 -> 汇流点 */}
            <AnimatedFlowTrack
              path={pathGridToHub}
              motionPath={motionGridToHub}
              active={flow.gridImportKw > 0}
              color="#10B981"
              durationSec={3.0}
              tailLength={135}
              arrowPoints="476,224 484.5,219.5 484.5,228.5"
            />

            {/* 4. 汇流点 -> 工厂负荷 */}
            <AnimatedFlowTrack
              path={pathHubToLoad}
              motionPath={motionHubToLoad}
              active={flow.hubToLoadKw > 0}
              color="#10B981"
              durationSec={3.0}
              tailLength={135}
              arrowPoints="178,224 186.5,219.5 186.5,228.5"
            />

            {/* 5. 汇流点 -> 储能系统 (充电路径) */}
            <AnimatedFlowTrack
              path={pathHubToBess}
              motionPath={motionHubToBess}
              active={hasStorage && flow.storageChargeKw > 0}
              dashed={!hasStorage}
              color="#0284C7"
              durationSec={2.4}
              tailLength={88}
              arrowPoints="460,335 455.5,326.5 464.5,326.5"
            />

            {/* 6. 储能系统 -> 工厂负荷 (放电路径) */}
            <AnimatedFlowTrack
              path={pathBessToLoad}
              motionPath={motionBessToLoad}
              active={hasStorage && flow.storageDischargeKw > 0}
              dashed={!hasStorage}
              color="#D97706"
              durationSec={3.4}
              tailLength={140}
              arrowPoints="118,275 113.5,283.5 122.5,283.5"
            />

            {/* ==================== 2. CENTRAL BUS HUB NODE (○) ==================== */}
            <g transform="translate(460, 224)">
              <circle
                r="13"
                fill="#FFFFFF"
                stroke={site.status === 'offline' ? '#CBD5E1' : '#10B981'}
                strokeWidth="2.6"
              />
              <circle
                r="4.5"
                fill={site.status === 'offline' ? '#94A3B8' : '#10B981'}
              />
            </g>

            {/* ==================== 3. COMPACT FLOW METRIC LABELS ==================== */}
            {/* Path 1: 自消纳功率 */}
            <g transform="translate(444, 148)" textAnchor="end">
              <text y="0" fill="#64748B" fontSize="10.5" fontWeight="500">
                自消纳功率
              </text>
              <text y="18" fill="#0F172A" fontSize="14" fontWeight="600" className="font-num">
                {fmtPower(flow.selfConsumeKw)}
                <tspan fill="#64748B" fontSize="10" fontWeight="400" dx="3">
                  kW
                </tspan>
              </text>
            </g>

            {/* Path 2: 上网功率 */}
            <g transform="translate(662, 34)" textAnchor="middle">
              <text y="0" fill="#64748B" fontSize="10.5" fontWeight="500">
                上网功率
              </text>
              <text y="18" fill="#0F172A" fontSize="14" fontWeight="600" className="font-num">
                {fmtPower(flow.feedInKw)}
                <tspan fill="#64748B" fontSize="10" fontWeight="400" dx="3">
                  kW
                </tspan>
              </text>
            </g>

            {/* Path 3: 下网功率 */}
            <g transform="translate(612, 190)" textAnchor="middle">
              <text y="0" fill="#64748B" fontSize="10.5" fontWeight="500">
                下网功率
              </text>
              <text y="18" fill="#0F172A" fontSize="14" fontWeight="600" className="font-num">
                {fmtPower(flow.gridImportKw)}
                <tspan fill="#64748B" fontSize="10" fontWeight="400" dx="3">
                  kW
                </tspan>
              </text>
            </g>

            {/* Path 4: 供电功率 */}
            <g transform="translate(304, 190)" textAnchor="middle">
              <text y="0" fill="#64748B" fontSize="10.5" fontWeight="500">
                供电功率
              </text>
              <text y="18" fill="#0F172A" fontSize="14" fontWeight="600" className="font-num">
                {fmtPower(flow.hubToLoadKw)}
                <tspan fill="#64748B" fontSize="10" fontWeight="400" dx="3">
                  kW
                </tspan>
              </text>
            </g>

            {/* Path 5: 储能充电 */}
            <g transform="translate(476, 282)" textAnchor="start">
              <text y="0" fill="#64748B" fontSize="10.5" fontWeight="500">
                储能充电
              </text>
              {hasStorage ? (
                <text y="18" fill="#0F172A" fontSize="14" fontWeight="600" className="font-num">
                  {fmtPower(flow.storageChargeKw)}
                  <tspan fill="#64748B" fontSize="10" fontWeight="400" dx="3">
                    kW
                  </tspan>
                </text>
              ) : (
                <text y="17" fill="#94A3B8" fontSize="11.5" fontWeight="500">
                  未配储
                </text>
              )}
            </g>

            {/* Path 6: 储能放电 */}
            <g transform="translate(262, 348)" textAnchor="middle">
              <text y="0" fill="#64748B" fontSize="10.5" fontWeight="500">
                储能放电
              </text>
              {hasStorage ? (
                <text y="18" fill="#B45309" fontSize="14" fontWeight="600" className="font-num">
                  {fmtPower(flow.storageDischargeKw)}
                  <tspan fill="#64748B" fontSize="10" fontWeight="400" dx="3">
                    kW
                  </tspan>
                </text>
              ) : (
                <text y="17" fill="#94A3B8" fontSize="11.5" fontWeight="500">
                  未配储
                </text>
              )}
            </g>

            {/* ==================== 4. NODE: 光伏系统 (TOP CENTER) ==================== */}
            <g transform="translate(460, 68)">
              {/* Clear Node Name + Compact Metric to the Left of PV */}
              <g transform="translate(-70, -14)" textAnchor="end">
                <text y="0" fill="#0F172A" fontSize="12.5" fontWeight="600">
                  光伏系统
                </text>
                <text y="18" fill="#64748B" fontSize="10.5" fontWeight="500">
                  发电功率
                </text>
                <text y="36" fill="#0F172A" fontSize="14.5" fontWeight="600" className="font-num">
                  {fmtPower(flow.pvKw)}
                  <tspan fill="#64748B" fontSize="10" fontWeight="400" dx="3">
                    kW
                  </tspan>
                </text>
              </g>

              {/* Isometric mint pad */}
              <polygon points="0,-24 54,6 0,36 -54,6" fill="#E8FAF0" />
              <polygon points="0,36 54,6 54,11 0,41" fill="#BCECD0" />
              <polygon points="0,36 -54,6 -54,11 0,41" fill="#D2F4E0" />

              {/* Support stands */}
              <line x1="-18" y1="6" x2="-18" y2="16" stroke="#059669" strokeWidth="2" />
              <line x1="2" y1="-4" x2="2" y2="6" stroke="#059669" strokeWidth="2" />
              <line x1="6" y1="18" x2="6" y2="28" stroke="#059669" strokeWidth="2" />
              <line x1="26" y1="8" x2="26" y2="18" stroke="#059669" strokeWidth="2" />

              {/* Left Solar Panel */}
              <polygon
                points="-34,-6 -4,-22 14,-11 -16,5"
                fill="#10B981"
                stroke="#FFFFFF"
                strokeWidth="1.2"
              />
              <line x1="-24" y1="-11" x2="-6" y2="0" stroke="#A7F3D0" strokeWidth="0.9" />
              <line x1="-14" y1="-17" x2="4" y2="-6" stroke="#A7F3D0" strokeWidth="0.9" />
              <line x1="-25" y1="0" x2="5" y2="-16" stroke="#A7F3D0" strokeWidth="0.9" />

              {/* Right Solar Panel */}
              <polygon
                points="-10,7 20,-9 38,2 8,18"
                fill="#059669"
                stroke="#FFFFFF"
                strokeWidth="1.2"
              />
              <line x1="0" y1="2" x2="18" y2="13" stroke="#A7F3D0" strokeWidth="0.9" />
              <line x1="10" y1="-4" x2="28" y2="7" stroke="#A7F3D0" strokeWidth="0.9" />
              <line x1="-1" y1="13" x2="29" y2="-3" stroke="#A7F3D0" strokeWidth="0.9" />
            </g>

            {/* ==================== 5. NODE: 工厂负荷 (LEFT) ==================== */}
            <g transform="translate(118, 224)">
              {/* Clear Node Name + Compact Metric Above Factory */}
              <g transform="translate(0, -96)" textAnchor="middle">
                <text y="0" fill="#0F172A" fontSize="12.5" fontWeight="600">
                  工厂负荷
                </text>
                <text y="18" fill="#64748B" fontSize="10.5" fontWeight="500">
                  总用电功率
                </text>
                <text y="36" fill="#0F172A" fontSize="14.5" fontWeight="600" className="font-num">
                  {fmtPower(flow.loadKw)}
                  <tspan fill="#64748B" fontSize="10" fontWeight="400" dx="3">
                    kW
                  </tspan>
                </text>
              </g>

              {/* Isometric mint pad */}
              <polygon points="0,-24 56,8 0,40 -56,8" fill="#E8FAF0" />
              <polygon points="0,40 56,8 56,13 0,45" fill="#BCECD0" />
              <polygon points="0,40 -56,8 -56,13 0,45" fill="#D2F4E0" />

              {/* Main factory hall */}
              <polygon points="-34,-12 -4,-28 24,-12 -6,4" fill="#34D399" />
              <polygon points="-34,-12 -6,4 -6,24 -34,8" fill="#10B981" />
              <polygon points="-6,4 24,-12 24,8 -6,24" fill="#059669" />

              {/* Windows */}
              <polygon points="-28,-1 -22,2 -22,7 -28,4" fill="#D1FAE5" />
              <polygon points="-19,4 -13,7 -13,12 -19,9" fill="#D1FAE5" />
              <polygon points="-28,7 -22,10 -22,15 -28,12" fill="#D1FAE5" />
              <polygon points="-19,12 -13,15 -13,20 -19,17" fill="#D1FAE5" />

              {/* Roof vents */}
              <ellipse cx="-16" cy="-14" rx="4" ry="2.2" fill="#A7F3D0" />
              <ellipse cx="-5" cy="-19" rx="4" ry="2.2" fill="#A7F3D0" />

              {/* Chimney */}
              <polygon points="24,-34 32,-34 33,10 23,10" fill="#047857" />
              <polygon points="24,-34 28,-34 28,10 23,10" fill="#10B981" />
              <ellipse cx="28" cy="-34" rx="4" ry="1.8" fill="#A7F3D0" />

              {/* Storage silos */}
              <rect x="-2" y="10" width="9" height="14" rx="2" fill="#34D399" />
              <ellipse cx="2.5" cy="10" rx="4.5" ry="2" fill="#A7F3D0" />
              <rect x="9" y="13" width="9" height="13" rx="2" fill="#10B981" />
              <ellipse cx="13.5" cy="13" rx="4.5" ry="2" fill="#A7F3D0" />
            </g>

            {/* ==================== 6. NODE: 公共电网 (RIGHT) ==================== */}
            <g transform="translate(802, 224)">
              {/* Isometric mint pad */}
              <polygon points="0,-24 56,8 0,40 -56,8" fill="#E8FAF0" />
              <polygon points="0,40 56,8 56,13 0,45" fill="#BCECD0" />
              <polygon points="0,40 -56,8 -56,13 0,45" fill="#D2F4E0" />

              {/* Background mini tower */}
              <g transform="translate(-14, -6) scale(0.76)" opacity="0.65">
                <path
                  d="M 0,-42 L -14,22 M 0,-42 L 14,22 M -16,-24 L 16,-24 M -19,-10 L 19,-10 M -8,-24 L 9,-10 M 8,-24 L -9,-10 M -10,-10 L 12,12 M 10,-10 L -12,12"
                  fill="none"
                  stroke="#10B981"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </g>

              {/* Foreground high-voltage pylon */}
              <g transform="translate(8, 2)">
                <path
                  d="M 0,-48 L -16,24 M 0,-48 L 16,24 M -20,-30 L 20,-30 M -24,-14 L 24,-14 M -9,-30 L 11,-14 M 9,-30 L -11,-14 M -11,-14 L 14,10 M 11,-14 L -14,10 M -13,8 L 13,8"
                  fill="none"
                  stroke="#059669"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <circle cx="-20" cy="-27" r="1.8" fill="#10B981" />
                <circle cx="20" cy="-27" r="1.8" fill="#10B981" />
                <circle cx="-24" cy="-11" r="1.8" fill="#10B981" />
                <circle cx="24" cy="-11" r="1.8" fill="#10B981" />
              </g>

              {/* Clear Node Name + Compact Status Below Grid */}
              <text y="64" textAnchor="middle" fill="#0F172A" fontSize="12.5" fontWeight="600">
                公共电网
              </text>
              <text
                y="82"
                textAnchor="middle"
                fill={
                  flow.feedInKw > 0
                    ? '#0284C7'
                    : flow.gridImportKw > 0
                    ? '#0F766E'
                    : '#64748B'
                }
                fontSize="11"
                fontWeight="500"
              >
                {site.status === 'offline'
                  ? '通信离线'
                  : flow.gridImportKw > 0 && flow.feedInKw > 0
                  ? '市电补给 / 余电上网'
                  : flow.gridImportKw > 0
                  ? '市电补给中'
                  : flow.feedInKw > 0
                  ? '余电上网中'
                  : '零交互平衡'}
              </text>
            </g>

            {/* ==================== 7. NODE: 储能系统 (BOTTOM CENTER) ==================== */}
            <g transform="translate(460, 382)">
              {/* Isometric pad */}
              <polygon
                points="0,-24 58,8 0,40 -58,8"
                fill={hasStorage ? '#E8FAF0' : '#F1F5F9'}
                stroke={hasStorage ? 'none' : '#CBD5E1'}
                strokeWidth={hasStorage ? 0 : 1.2}
                strokeDasharray={hasStorage ? undefined : '4 3'}
              />
              <polygon
                points="0,40 58,8 58,13 0,45"
                fill={hasStorage ? '#BCECD0' : '#E2E8F0'}
              />
              <polygon
                points="0,40 -58,8 -58,13 0,45"
                fill={hasStorage ? '#D2F4E0' : '#E2E8F0'}
              />

              {/* Liquid-Cooled BESS Cabinets */}
              <g opacity={hasStorage ? 1 : 0.65}>
                <polygon
                  points="-34,-12 -14,-23 4,-13 -16,-2"
                  fill={hasStorage ? '#34D399' : '#CBD5E1'}
                />
                <polygon
                  points="-34,-12 -16,-2 -16,18 -34,8"
                  fill={hasStorage ? '#10B981' : '#94A3B8'}
                />
                <polygon
                  points="-16,-2 4,-13 4,7 -16,18"
                  fill={hasStorage ? '#059669' : '#64748B'}
                />

                <polygon
                  points="-12,0 8,-11 28,0 8,11"
                  fill={hasStorage ? '#6EE7B7' : '#E2E8F0'}
                />
                <polygon
                  points="-12,0 8,11 8,30 -12,19"
                  fill={hasStorage ? '#10B981' : '#94A3B8'}
                />
                <polygon
                  points="8,11 28,0 28,19 8,30"
                  fill={hasStorage ? '#047857' : '#64748B'}
                />

                {hasStorage ? (
                  <>
                    <polygon points="-8,7 4,13.5 4,17 -8,10.5" fill="#D1FAE5" />
                    <polygon points="-8,13 4,19.5 4,23 -8,16.5" fill="#FDE68A" />
                    <path
                      d="M 18 7 L 14 14 L 18 14 L 16 21 L 22 12.5 L 18 12.5 Z"
                      fill="#FEF3C7"
                    />
                  </>
                ) : (
                  <line
                    x1="-7"
                    y1="9"
                    x2="3"
                    y2="14.5"
                    stroke="#E2E8F0"
                    strokeWidth="2"
                    strokeLinecap="round"
                  />
                )}
              </g>

              {/* Clear Node Name + Compact Status Below BESS */}
              <text y="63" textAnchor="middle" fill="#0F172A" fontSize="12.5" fontWeight="600">
                储能系统
              </text>
              {hasStorage ? (
                <text
                  y="83"
                  textAnchor="middle"
                  fill="#B45309"
                  fontSize="14"
                  fontWeight="600"
                  className="font-num"
                >
                  {flow.storagePowerKw > 0 ? '+' : ''}
                  {fmtPower(flow.storagePowerKw)}
                  <tspan fill="#64748B" fontSize="10" fontWeight="400" dx="3">
                    kW
                  </tspan>
                  <tspan fill="#0F766E" fontSize="10.5" fontWeight="500" dx="6">
                    SOC {storageSoc}% ·{' '}
                    {flow.storagePowerKw > 0
                      ? '放电中'
                      : flow.storagePowerKw < 0
                      ? '充电中'
                      : '待机'}
                  </tspan>
                </text>
              ) : (
                <text y="82" textAnchor="middle" fill="#94A3B8" fontSize="12" fontWeight="500">
                  未配储
                </text>
              )}
            </g>
          </svg>
        </div>
      </div>
    </div>
  );
};
