import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import { Maximize2 } from 'lucide-react';
import { PVStation } from '../types';

interface AmapStationMapProps {
  stations: PVStation[];
  selectedSiteId: string;
  onSelectSite: (siteId: string) => void;
}

// Desktop Amap vector tiles (preserves administrative boundaries & compact desktop labels; softened via .amap-muted-tiles)
const AMAP_CLEAN_URL =
  'https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}';

const STATUS_HEX: Record<PVStation['status'], string> = {
  normal: '#0F766E',
  warning: '#B45309',
  fault: '#DC2626',
  offline: '#64748B',
};

export const AmapStationMap: React.FC<AmapStationMapProps> = ({
  stations,
  selectedSiteId,
  onSelectSite,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerLayerRef = useRef<L.LayerGroup | null>(null);
  const lastPannedSiteIdRef = useRef<string | null>(null);
  const hasInitializedViewRef = useRef(false);

  // Initialize Leaflet map with softened Amap desktop tiles
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [30.2, 117.2],
      zoom: 5,
      minZoom: 4,
      maxZoom: 16,
      zoomControl: false,
      attributionControl: false,
    });

    L.control.zoom({ position: 'bottomright' }).addTo(map);

    L.tileLayer(AMAP_CLEAN_URL, {
      subdomains: ['1', '2', '3', '4'],
      maxZoom: 16,
      className: 'amap-muted-tiles',
    }).addTo(map);

    markerLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      markerLayerRef.current = null;
      hasInitializedViewRef.current = false;
      lastPannedSiteIdRef.current = null;
    };
  }, []);

  // Render station pins & sync selection
  useEffect(() => {
    const markerGroup = markerLayerRef.current;
    const map = mapRef.current;
    if (!markerGroup || !map) return;

    markerGroup.clearLayers();

    stations.forEach((site) => {
      const isSelected = site.id === selectedSiteId;
      const color = STATUS_HEX[site.status];
      const safeName = site.name.replace(/[<>&"']/g, '');
      const storageSuffix = site.storage
        ? `<span style="color:${isSelected ? '#5EEAD4' : '#0F766E'};margin-left:5px;font-weight:700;">[光储]</span>`
        : '';

      const icon = L.divIcon({
        className: 'amap-station-marker',
        html: `
          <div style="display:flex;align-items:center;gap:6px;transform:translate(-10px,-10px);cursor:pointer;">
            <span style="
              width:${isSelected ? '18px' : '15px'};
              height:${isSelected ? '18px' : '15px'};
              border-radius:9999px;
              background:${color};
              border:2.5px solid #ffffff;
              box-shadow:0 2px 6px rgba(15,23,42,0.35)${
                isSelected ? `, 0 0 0 4px ${color}33` : ''
              };
              display:inline-block;
              flex-shrink:0;
            "></span>
            <span style="
              background:${isSelected ? '#0F172A' : '#FFFFFF'};
              color:${isSelected ? '#FFFFFF' : '#0F172A'};
              border:1px solid ${isSelected ? '#0F172A' : '#94A3B8'};
              padding:${isSelected ? '4px 10px' : '3px 9px'};
              border-radius:5px;
              font-size:${isSelected ? '13.5px' : '12.5px'};
              line-height:1.25;
              font-weight:${isSelected ? '700' : '600'};
              letter-spacing:0.01em;
              white-space:nowrap;
              box-shadow:${
                isSelected
                  ? '0 3px 10px rgba(15,23,42,0.28)'
                  : '0 2px 6px rgba(15,23,42,0.14)'
              };
            ">${safeName}${storageSuffix}</span>
          </div>
        `,
        iconSize: [20, 20],
        iconAnchor: [10, 10],
      });

      const marker = L.marker([site.lat, site.lng], {
        icon,
        zIndexOffset: isSelected ? 500 : 100,
      });

      marker.on('click', () => {
        onSelectSite(site.id);
      });

      marker.addTo(markerGroup);
    });

    // Fit national overview once on initial load
    if (!hasInitializedViewRef.current && stations.length > 0) {
      hasInitializedViewRef.current = true;
      lastPannedSiteIdRef.current = selectedSiteId;
      const bounds = L.latLngBounds(stations.map((s) => [s.lat, s.lng] as [number, number]));
      map.fitBounds(bounds.pad(0.22), { animate: false, maxZoom: 9 });
    }
  }, [stations, selectedSiteId, onSelectSite]);

  // Smoothly pan to selected station when user changes selection after initial mount
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !hasInitializedViewRef.current) return;
    if (lastPannedSiteIdRef.current === selectedSiteId) return;
    lastPannedSiteIdRef.current = selectedSiteId;

    const target = stations.find((s) => s.id === selectedSiteId);
    if (target) {
      map.flyTo([target.lat, target.lng], Math.max(map.getZoom(), 8), {
        duration: 0.45,
      });
    }
  }, [selectedSiteId, stations]);

  const handleNationalOverview = () => {
    const map = mapRef.current;
    if (!map) return;

    if (stations.length > 0) {
      const bounds = L.latLngBounds(stations.map((s) => [s.lat, s.lng] as [number, number]));
      map.fitBounds(bounds.pad(0.22), { animate: true, duration: 0.45, maxZoom: 9 });
    } else {
      map.flyTo([30.2, 117.2], 5, { duration: 0.45 });
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-lg overflow-hidden flex flex-col h-full min-h-[460px]">
      {/* Map Header Controls */}
      <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h2 className="text-sm font-semibold text-slate-900">站点地理分布</h2>
          <span className="text-xs text-slate-500">
            共 <span className="font-num font-medium text-slate-800">{stations.length}</span> 座电站
          </span>
        </div>

        <button
          type="button"
          onClick={handleNationalOverview}
          className="inline-flex items-center gap-1.5 h-7 px-2.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 hover:text-teal-700 hover:border-teal-300 rounded-md transition-colors whitespace-nowrap"
        >
          <Maximize2 className="w-3.5 h-3.5" />
          全国总览
        </button>
      </div>

      {/* Interactive Amap Viewport */}
      <div className="relative flex-1 min-h-[390px]">
        <div ref={containerRef} className="w-full h-full min-h-[390px]" />

        {/* Subtle Legend & Amap Attribution Overlay */}
        <div className="pointer-events-none absolute left-3 bottom-3 z-20 flex flex-wrap items-center gap-3 bg-white/95 border border-slate-200 rounded-md px-3 py-1.5 text-[11px] text-slate-600">
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-teal-700 inline-block" />
            正常
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-red-600 inline-block" />
            故障
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-slate-500 inline-block" />
            离线
          </span>
        </div>
      </div>
    </div>
  );
};
