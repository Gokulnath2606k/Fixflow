import { useEffect, useRef } from 'react';
import L from 'leaflet';

export interface DispatchJobPin {
  id: number;
  workOrderNumber: string;
  status: string;
  priority: string;
  title: string | null;
  locationText: string | null;
  latitude: string | null;
  longitude: string | null;
  customerName: string | null;
  technicianName: string | null;
  technicianId: number | null;
}

export interface DispatchTechPin {
  id: number;
  fullName: string;
  availabilityStatus: string;
  baseLatitude: string | null;
  baseLongitude: string | null;
  activeJobsCount: number;
}

export function DispatchMap({
  jobs,
  technicians,
  selectedJobId,
  onSelectJob,
}: {
  jobs: DispatchJobPin[];
  technicians: DispatchTechPin[];
  selectedJobId?: number | null;
  onSelectJob?: (id: number) => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [37.76, -122.39],
      zoom: 10,
      scrollWheelZoom: false,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 18,
    }).addTo(map);

    mapRef.current = map;
    layerGroupRef.current = L.layerGroup().addTo(map);

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();
    const bounds: [number, number][] = [];

    const techLookup = new Map<number, DispatchTechPin>();
    for (const tech of technicians) {
      techLookup.set(tech.id, tech);
      const lat = Number(tech.baseLatitude);
      const lng = Number(tech.baseLongitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) continue;
      bounds.push([lat, lng]);

      const marker = L.circleMarker([lat, lng], {
        radius: 9,
        color: '#0B192C',
        weight: 2,
        fillColor: tech.availabilityStatus === 'AVAILABLE' ? '#16A34A' : '#1D4ED8',
        fillOpacity: 0.9,
      });
      marker.bindPopup(
        `<div style="font-size:12px;line-height:1.4"><strong>${tech.fullName}</strong><br/>Technician · ${tech.availabilityStatus.replace(/_/g, ' ')}<br/>Active jobs: ${tech.activeJobsCount}</div>`,
      );
      marker.addTo(group);
    }

    for (const job of jobs) {
      const lat = Number(job.latitude);
      const lng = Number(job.longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) continue;
      bounds.push([lat, lng]);

      const isEmergency = job.priority === 'EMERGENCY';
      const isSelected = selectedJobId === job.id;
      const pin = L.circleMarker([lat, lng], {
        radius: isSelected ? 11 : 8,
        color: '#FFFFFF',
        weight: 2.5,
        fillColor: isEmergency ? '#DC2626' : '#2563EB',
        fillOpacity: 1,
      });

      pin.bindPopup(
        `<div style="font-size:12px;line-height:1.45"><strong>${job.workOrderNumber}</strong> (${job.priority})<br/>${job.title || 'Service Visit'}<br/>${job.customerName || ''} · ${job.status.replace(/_/g, ' ')}<br/>${job.locationText || ''}<br/>Assigned: ${job.technicianName || 'Unassigned'}</div>`,
      );
      if (onSelectJob) {
        pin.on('click', () => onSelectJob(job.id));
      }
      pin.addTo(group);

      // Draw route line from assigned technician dispatch base to job site
      if (job.technicianId) {
        const assignedTech = techLookup.get(job.technicianId);
        const tLat = Number(assignedTech?.baseLatitude);
        const tLng = Number(assignedTech?.baseLongitude);
        if (Number.isFinite(tLat) && Number.isFinite(tLng) && (tLat !== 0 || tLng !== 0)) {
          L.polyline(
            [
              [tLat, tLng],
              [lat, lng],
            ],
            {
              color: isEmergency ? '#DC2626' : '#1D4ED8',
              weight: isSelected ? 3 : 2,
              dashArray: '6 6',
              opacity: 0.75,
            },
          ).addTo(group);
        }
      }
    }

    if (bounds.length > 0) {
      map.fitBounds(bounds, { padding: [36, 36], maxZoom: 13 });
    }
  }, [jobs, technicians, selectedJobId, onSelectJob]);

  return (
    <div className="w-full overflow-hidden rounded-lg border border-slate-200 bg-white">
      <div ref={containerRef} className="h-[400px] w-full" />
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-600">
        <span>OpenStreetMap Dispatch View · Assigned technician bases and scheduled service locations</span>
        <span>Blue: Scheduled Site · Red: Emergency · Green: Available Technician</span>
      </div>
    </div>
  );
}
