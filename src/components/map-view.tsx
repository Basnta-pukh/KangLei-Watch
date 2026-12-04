"use client";

import { CircleMarker, MapContainer, Popup, TileLayer, useMap } from "react-leaflet";
import { useEffect } from "react";
import { InspectionTask, Report, Site } from "@/lib/types";

const colors: Record<Site["status"], string> = {
  REPORTED: "#2874c6",
  PENDING_VERIFICATION: "#db8b20",
  VERIFIED: "#2874c6",
  CLEANED: "#059669",
  MONITORING: "#059669",
  REDUMPED: "#dc3e36",
  REJECTED: "#849087",
};

function FitSites({ sites }: { sites: Site[] }) {
  const map = useMap();
  useEffect(() => {
    if (sites.length) map.fitBounds(sites.map((site) => [site.lat, site.lng]), { padding: [28, 28], maxZoom: 14 });
  }, [map, sites]);
  return null;
}

export function MapView({ sites, reports = [], inspections = [], onSelect }: {
  sites: Site[];
  reports?: Report[];
  inspections?: InspectionTask[];
  onSelect?: (site: Site) => void;
}) {
  return (
    <MapContainer className="map-canvas" center={[24.81, 93.935]} zoom={13} scrollWheelZoom>
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      <FitSites sites={sites} />
      {sites.map((site) => (
        <CircleMarker
          key={site.id}
          center={[site.lat, site.lng]}
          radius={9}
          pathOptions={{ color: "#fff", weight: 2, fillColor: colors[site.status], fillOpacity: 0.95 }}
          eventHandlers={{ click: () => onSelect?.(site) }}
        >
          <Popup>
            <div className="popup-title">{site.locationName}{site.isDemo && <span className="sample-mark">SAMPLE</span>}</div>
            <div className="popup-meta">
              {site.lat.toFixed(5)}, {site.lng.toFixed(5)}
            </div>
            <span className="popup-status">{site.status.replaceAll("_", " ")}</span>
            <div className="popup-meta" style={{ marginTop: 6 }}>
              Report: {reports.find((report) => report.id === site.reportId)?.id ?? "—"}
            </div>
            {(() => {
              const latest = inspections
                .filter((inspection) => inspection.siteId === site.id && inspection.completedAt)
                .sort((a, b) => (b.completedAt ?? "").localeCompare(a.completedAt ?? ""))[0];
              return latest ? <div className="popup-meta">Latest inspection: {new Date(latest.completedAt!).toLocaleDateString()} · {latest.condition ?? "recorded"}</div> : null;
            })()}
            <div className="popup-meta">
              {reports.find((report) => report.id === site.reportId)?.photos.length
                ? "Report photographs are available to reviewers and are not published on the map."
                : "No report photographs attached."}
            </div>
          </Popup>
        </CircleMarker>
      ))}
    </MapContainer>
  );
}
