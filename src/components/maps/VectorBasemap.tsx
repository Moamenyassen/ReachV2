/**
 * Vector basemap for react-leaflet maps, from OpenFreeMap (free, no API key).
 *
 * Replaces the CARTO raster tiles, which started requiring an API key in
 * December 2026. Vector tiles give sharp maps at every zoom level, with city,
 * district and street names in English and Arabic.
 *
 * On top of the base style it draws retail points of interest from
 * OpenStreetMap, colour coded: fuel stations (orange), supermarkets and
 * grocery / mini markets (green), shops and malls (violet), pharmacies (blue)
 * and bakeries (yellow). Dots from zoom 12, names from zoom 15.
 *
 * Use inside a <MapContainer>:  <VectorBasemap variant="dark" />
 */
import React, { useEffect } from 'react';
import { useMap } from 'react-leaflet';
import L from 'leaflet';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import '@maplibre/maplibre-gl-leaflet';
// Arabic shaping: without this plugin MapLibre draws Arabic names as separate,
// reversed letters. Served from public/vendor (no CDN), loaded once, lazily.
const rtlTextPluginUrl = `${import.meta.env.BASE_URL}vendor/mapbox-gl-rtl-text.js`;

const ensureRtlTextPlugin = () => {
    try {
        const status = (maplibregl as any).getRTLTextPluginStatus?.();
        if (status && status !== 'unavailable') return;
        (maplibregl as any).setRTLTextPlugin(rtlTextPluginUrl, true)?.catch?.(() => {});
    } catch {
        // Already set: ignore.
    }
};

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

/** OpenMapTiles poi classes shown as retail. Mini markets are class "grocery". */
export const RETAIL_POI_COLORS: Record<string, string> = {
    fuel: '#f97316',
    grocery: '#22c55e',
    shop: '#a78bfa',
    pharmacy: '#38bdf8',
    bakery: '#eab308',
};

const retailFilter = ['match', ['get', 'class'], Object.keys(RETAIL_POI_COLORS), true, false];
const retailColor = [
    'match', ['get', 'class'],
    ...Object.entries(RETAIL_POI_COLORS).flat(),
    '#a78bfa',
];
const poiName = [
    'case', ['has', 'name:nonlatin'],
    ['concat', ['get', 'name:latin'], '\n', ['get', 'name:nonlatin']],
    ['coalesce', ['get', 'name_en'], ['get', 'name']],
];

const retailLayers = (variant: BasemapVariant) => {
    const halo = variant === 'dark' ? '#0b1020' : '#ffffff';
    return [
        {
            id: 'reach_retail_dot',
            type: 'circle',
            source: 'openmaptiles',
            'source-layer': 'poi',
            minzoom: 12,
            filter: retailFilter,
            paint: {
                'circle-color': retailColor,
                'circle-radius': ['interpolate', ['linear'], ['zoom'], 12, 2.5, 16, 6],
                'circle-stroke-color': halo,
                'circle-stroke-width': 1,
            },
        },
        {
            id: 'reach_retail_label',
            type: 'symbol',
            source: 'openmaptiles',
            'source-layer': 'poi',
            minzoom: 15,
            filter: retailFilter,
            layout: {
                'text-field': poiName,
                'text-font': ['Noto Sans Regular'],
                'text-size': 11,
                'text-anchor': 'top',
                'text-offset': [0, 0.7],
                'text-max-width': 9,
            },
            paint: {
                'text-color': retailColor,
                'text-halo-color': halo,
                'text-halo-width': 1.2,
            },
        },
    ];
};

const styleCache: Record<string, Promise<any>> = {};

/**
 * showRetail true: base style + coloured retail dots.
 * showRetail false: base style with every point of interest removed, so a
 * scanner map stays clean until a scan draws its own results.
 */
const loadStyle = (variant: BasemapVariant, showRetail: boolean): Promise<any> => {
    const key = `${variant}:${showRetail}`;
    if (!styleCache[key]) {
        styleCache[key] = fetch(STYLE_URLS[variant])
            .then(r => {
                if (!r.ok) throw new Error(`Map style ${r.status}`);
                return r.json();
            })
            .then(style => ({
                ...style,
                layers: showRetail
                    ? [...style.layers, ...retailLayers(variant)]
                    : style.layers.filter((l: any) => l['source-layer'] !== 'poi'),
            }))
            .catch(err => {
                delete styleCache[key];
                throw err;
            });
    }
    return styleCache[key];
};

const VectorBasemap: React.FC<{ variant?: BasemapVariant; showRetail?: boolean }> = ({
    variant = 'dark',
    showRetail = true,
}) => {
    const map = useMap();

    useEffect(() => {
        ensureRtlTextPlugin();
        let layer: any = null;
        let cancelled = false;

        const add = (style: any) => {
            if (cancelled) return;
            layer = (L as any).maplibreGL({ style, attribution: ATTRIBUTION, interactive: false });
            layer.addTo(map);
        };

        // If the style cannot be fetched, fall back to the plain style URL.
        loadStyle(variant, showRetail).then(add).catch(() => add(STYLE_URLS[variant]));

        return () => {
            cancelled = true;
            if (layer) map.removeLayer(layer);
        };
    }, [map, variant, showRetail]);

    return null;
};

export default VectorBasemap;
