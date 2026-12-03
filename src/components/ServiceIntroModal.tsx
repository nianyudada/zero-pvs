import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  BatteryCharging,
  BellRing,
  Building2,
  Coins,
  Layers,
  MessageSquare,
  Receipt,
  Scale,
  ScanSearch,
  ShieldAlert,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import promoUnifiedImg from '../assets/images/promo_unified_sites_1796266812594.jpg';
import promoAnomalyImg from '../assets/images/promo_anomaly_detect_1796266813950.jpg';
import promoRevenueImg from '../assets/images/promo_revenue_growth_1796266814769.jpg';

interface ServiceIntroModalProps {
  open: boolean;
  onClose: () => void;
  onOpenConsult: () => void;
}

interface PromoFeature {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
}

interface PromoCardItem {
  id: string;
  step: string;
  title: string;
  tagline: string;
  summary: string;
  bgImage: string;
  bgAlt: string;
  mainIcon: React.ComponentType<{ className?: string }>;
  taglineClass: string;
  iconAccentClass: string;
  features: PromoFeature[];
}

const PROMO_CARDS: PromoCardItem[] = [
  {
    id: 'unified',
    step: '01',
    title: '多站统管',
    tagline: '跨企业光储资产一屏汇聚，告别多平台割裂',
    summary:
      '面向同时持有多家企业屋顶光伏与储能资源的资产方，统一纳管异构站点设备，实现全局、企业、单站及设备测点级一站式透明管控。',
    bgImage: promoUnifiedImg,
    bgAlt: '现代化工业园区屋顶光伏阵列与分布式储能柜航拍背景',
    mainIcon: Layers,
    taglineClass: 'text-teal-200',
    iconAccentClass: 'text-teal-300',
    features: [
      { icon: Building2, label: '多企业层级纳管' },
      { icon: Zap, label: '实时拓扑与测点回看' },
      { icon: BellRing, label: '跨站告警工单闭环' },
    ],
  },
  {
    id: 'diagnostics',
    step: '02',
    title: '异常速判',
    tagline: '同口径能效对标与损失分级，及时拦截隐性掉电',
    summary:
      '消除不同站点装机规模差异，通过多站归一化排序与组串重、中、轻度损失分级，第一时间锁定低效站点与异常支路，减少盲目上屋顶巡检。',
    bgImage: promoAnomalyImg,
    bgAlt: '阳光照射下的高效光伏组件细节背景',
    mainIcon: ScanSearch,
    taglineClass: 'text-amber-200',
    iconAccentClass: 'text-amber-300',
    features: [
      { icon: Scale, label: '多站归一化对标' },
      { icon: ShieldAlert, label: '组串异常损失分级' },
      { icon: Activity, label: '支路离散波动监测' },
    ],
  },
  {
    id: 'revenue',
    step: '03',
    title: '收益明算',
    tagline: '多协议自动核算资产回报，平滑拓展增值服务',
    summary:
      '兼容各企业固定电价与分时电价协议，自动拆解自发自用、余电上网及储能套利收益，并可按需开通定制报表、配储测容与聚合交易。',
    bgImage: promoRevenueImg,
    bgAlt: '黄昏光影下的大型工商业光储一体园区背景',
    mainIcon: Wallet,
    taglineClass: 'text-emerald-200',
    iconAccentClass: 'text-emerald-300',
    features: [
      { icon: Receipt, label: '固定/分时合同自动算费' },
      { icon: BatteryCharging, label: '配储测容回本评估' },
      { icon: Coins, label: '聚合交易持续增收' },
    ],
  },
];

export const ServiceIntroModal: React.FC<ServiceIntroModalProps> = ({
  open,
  onClose,
  onOpenConsult,
}) => {
  const [activeIndex, setActiveIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const wheelLockRef = useRef<number>(0);

  const scrollToSlide = useCallback((idx: number) => {
    const wrapped = (idx + PROMO_CARDS.length) % PROMO_CARDS.length;
    setActiveIndex(wrapped);
    const el = trackRef.current;
    if (el) {
      el.scrollTo({
        left: wrapped * el.clientWidth,
        behavior: 'smooth',
      });
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setActiveIndex(0);
    setIsPaused(false);
    const el = trackRef.current;
    if (el) {
      el.scrollTo({ left: 0, behavior: 'auto' });
    }
  }, [open]);

  // Auto-rolling carousel (pauses while hovered)
  useEffect(() => {
    if (!open || isPaused) return;
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => {
        const next = (prev + 1) % PROMO_CARDS.length;
        const el = trackRef.current;
        if (el) {
          el.scrollTo({
            left: next * el.clientWidth,
            behavior: 'smooth',
          });
        }
        return next;
      });
    }, 5200);
    return () => window.clearInterval(timer);
  }, [open, isPaused]);

  // Keyboard support
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight') scrollToSlide(activeIndex + 1);
      else if (e.key === 'ArrowLeft') scrollToSlide(activeIndex - 1);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose, activeIndex, scrollToSlide]);

  if (!open) return null;

  const handleTrackScroll = () => {
    const el = trackRef.current;
    if (!el || el.clientWidth === 0) return;
    const nextIdx = Math.round(el.scrollLeft / el.clientWidth);
    if (nextIdx >= 0 && nextIdx < PROMO_CARDS.length && nextIdx !== activeIndex) {
      setActiveIndex(nextIdx);
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const absX = Math.abs(e.deltaX);
    const absY = Math.abs(e.deltaY);
    if (absY <= absX || absY < 16) return;
    const now = Date.now();
    if (now - wheelLockRef.current < 420) return;
    wheelLockRef.current = now;
    if (e.deltaY > 0) {
      scrollToSlide(activeIndex + 1);
    } else {
      scrollToSlide(activeIndex - 1);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-[2px] p-4 sm:p-6"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="多企业光储资产管理平台核心服务介绍"
    >
      <div
        className="relative w-full max-w-5xl rounded-2xl overflow-hidden shadow-2xl bg-slate-900"
        onClick={(e) => e.stopPropagation()}
        onMouseEnter={() => setIsPaused(true)}
        onMouseLeave={() => setIsPaused(false)}
        onWheel={handleWheel}
      >
        {/* Floating Top Overlay: Brand Eyebrow + Close Button */}
        <div className="pointer-events-none absolute top-0 inset-x-0 z-20 px-6 sm:px-9 pt-5 flex items-center justify-between gap-4">
          <span className="text-xs font-medium text-white/70 tracking-wider">
            多企业光储资产管理平台 · 核心服务价值
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭服务介绍"
            className="pointer-events-auto p-2 rounded-full bg-black/35 hover:bg-black/55 text-white/85 hover:text-white backdrop-blur-sm transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Full-Bleed Borderless Horizontal Scroll-Snap Carousel */}
        <div
          ref={trackRef}
          onScroll={handleTrackScroll}
          className="flex overflow-x-auto snap-x snap-mandatory scroll-smooth [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {PROMO_CARDS.map((card) => {
            const MainIcon = card.mainIcon;
            return (
              <section
                key={card.id}
                className="relative w-full shrink-0 snap-center h-[470px] sm:h-[530px] flex items-center"
              >
                {/* Full-Bleed Generated Background */}
                <img
                  src={card.bgImage}
                  alt={card.bgAlt}
                  referrerPolicy="no-referrer"
                  className="absolute inset-0 w-full h-full object-cover object-right select-none"
                />

                {/* Smooth Editorial Scrim */}
                <div
                  className="absolute inset-0 bg-gradient-to-r from-slate-950/92 via-slate-900/76 to-slate-900/10"
                  aria-hidden="true"
                />
                <div
                  className="absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-slate-950/80 to-transparent"
                  aria-hidden="true"
                />

                {/* Unified Foreground Content */}
                <div className="relative z-10 w-full px-7 sm:px-12 pb-12 pt-10">
                  <div className="max-w-xl space-y-5">
                    <div className="flex items-center gap-3.5">
                      <div className="w-12 h-12 rounded-xl bg-white/14 backdrop-blur-sm flex items-center justify-center text-white shrink-0">
                        <MainIcon className="w-6 h-6" />
                      </div>
                      <div className="flex items-baseline gap-3">
                        <span className="font-num text-sm font-semibold text-white/55 tracking-widest">
                          {card.step}
                        </span>
                        <h4 className="text-3xl sm:text-4xl font-bold text-white tracking-tight">
                          {card.title}
                        </h4>
                      </div>
                    </div>

                    <div className={`text-base sm:text-lg font-medium ${card.taglineClass}`}>
                      {card.tagline}
                    </div>

                    <p className="text-sm text-slate-200/90 leading-relaxed">
                      {card.summary}
                    </p>

                    <div className="pt-2 flex flex-wrap items-center gap-2.5">
                      {card.features.map((feat) => {
                        const FeatIcon = feat.icon;
                        return (
                          <div
                            key={feat.label}
                            className="inline-flex items-center gap-2 text-xs sm:text-sm font-medium text-white/95 bg-white/12 rounded-lg px-3.5 py-2 backdrop-blur-sm"
                          >
                            <FeatIcon className={`w-4 h-4 shrink-0 ${card.iconAccentClass}`} />
                            <span>{feat.label}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </section>
            );
          })}
        </div>

        {/* Floating Bottom Bar: 3 Scroll/Click Slide Indicators + Consult CTA */}
        <div className="absolute bottom-0 inset-x-0 z-20 px-7 sm:px-12 pb-6 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3 sm:gap-5">
            {PROMO_CARDS.map((card, idx) => {
              const active = idx === activeIndex;
              return (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => scrollToSlide(idx)}
                  className="group text-left cursor-pointer focus:outline-none"
                >
                  <div
                    className={`flex items-center gap-1.5 text-xs transition-colors ${
                      active
                        ? 'text-white font-semibold'
                        : 'text-white/55 group-hover:text-white/85'
                    }`}
                  >
                    <span className="font-num">{card.step}</span>
                    <span>{card.title}</span>
                  </div>
                  <div className="mt-1.5 h-1 w-20 sm:w-24 rounded-full bg-white/20 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        active ? 'w-full bg-teal-400' : 'w-0 bg-white/60'
                      }`}
                    />
                  </div>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenConsult();
            }}
            className="h-10 px-5 text-sm font-semibold text-white bg-teal-600 hover:bg-teal-500 rounded-lg inline-flex items-center gap-2 transition-colors cursor-pointer shadow-lg"
          >
            <MessageSquare className="w-4 h-4" />
            咨询开通
          </button>
        </div>
      </div>
    </div>
  );
};
