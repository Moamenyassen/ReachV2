/**
 * Vector basemap for react-leaflet maps, from OpenFreeMap (free, no API key).
 *
 * Replaces the CARTO raster tiles, which started requiring an API key in
 * December 2026. Vector tiles give sharp maps at every zoom level, with city,
 * district and street names in English and Arabic.
 *
 * Use inside a <MapContainer>:  <VectorBasemap variant="dark" />
 */
import React, { useEffect } from 'react';
import { useMap } from 'react-leaflet';
import L from 'leaflet';
import 'maplibre-gl/dist/maplibre-gl.css';
import '@maplibre/maplibre-gl-leaflet';

export type BasemapVariant = 'dark' | 'light' | 'street';

const STYLE_URLS: Record<BasemapVariant, string> = {
    dark: 'https://tiles.openfreemap.org/styles/dark',
    light: 'https://tiles.openfreemap.org/styles/positron',
    street: 'https://tiles.openfreemap.org/styles/liberty',
};

const ATTRIBUTION =
    '<a href="https://openfreemap.org" target="_blank" rel="noreferrer">OpenFreeMap</a> ' +
    '&copy; <a href="https://www.openmaptiles.org/" target="_blank" rel="noreferrer">OpenMapTiles</a> ' +
    'Data from <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>';

const VectorBasemap: React.FC<{ variant?: BasemapVariant }> = ({ variant = 'dark' }) => {
    const map = useMap();

    useEffect(() => {
        const layer = (L as any).maplibreGL({
            style: STYLE_URLS[variant],
            attribution: ATTRIBUTION,
            interactive: false,
        });
        layer.addTo(map);
        return () => {
            map.removeLayer(layer);
        };
    }, [map, variant]);

    return null;
};

export default VectorBasemap;
