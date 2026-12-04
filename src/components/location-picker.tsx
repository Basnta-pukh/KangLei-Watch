"use client";

import { CircleMarker, MapContainer, TileLayer, useMapEvents } from "react-leaflet";

function CaptureMapClick({ onSelect }: { onSelect: (lat: number, lng: number) => void }) {
  useMapEvents({
    click(event) {
      onSelect(event.latlng.lat, event.latlng.lng);
    },
  });
  return null;
}

export function LocationPicker({ lat, lng, onSelect }: {
  lat: number;
  lng: number;
  onSelect: (lat: number, lng: number) => void;
}) {
  const coordinates: [number, number] = [lat, lng];
  return (
    <MapContainer className="map-canvas" style={{ height: 230 }} center={coordinates} zoom={14} scrollWheelZoom={false}>
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      <CaptureMapClick onSelect={onSelect} />
      <CircleMarker center={coordinates} radius={8} pathOptions={{ color: "#fff", weight: 2, fillColor: "#2874c6", fillOpacity: 0.95 }} />
    </MapContainer>
  );
}
