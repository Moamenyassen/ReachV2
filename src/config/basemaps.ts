/**
 * Basemap tiles that need no API key.
 *
 * CARTO's basemaps (basemaps.cartocdn.com) started requiring an API key in
 * December 2026 and draw an "API KEY REQUIRED" watermark without one, so the
 * dark and light maps now use Esri's Canvas basemaps. These serve tiles up to
 * zoom 16; pass `maxNativeZoom` so Leaflet scales them up past that instead of
 * requesting tiles that do not exist.
 */
const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services';

export const DARK_BASEMAP = {
    url: `${ESRI}/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}`,
    attribution: 'Tiles &copy; Esri &mdash; Esri, HERE, Garmin, &copy; OpenStreetMap contributors',
    maxNativeZoom: 16,
};

export const LIGHT_BASEMAP = {
    url: `${ESRI}/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}`,
    attribution: 'Tiles &copy; Esri &mdash; Esri, HERE, Garmin, &copy; OpenStreetMap contributors',
    maxNativeZoom: 16,
};

export const STREET_BASEMAP = {
    url: `${ESRI}/World_Street_Map/MapServer/tile/{z}/{y}/{x}`,
    attribution: 'Tiles &copy; Esri &mdash; Esri, HERE, Garmin, USGS, &copy; OpenStreetMap contributors',
    maxNativeZoom: 19,
};
