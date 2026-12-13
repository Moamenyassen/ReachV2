/**
 * Fallback source of shops for the market scanners: the OpenFreeMap vector
 * tiles that already draw the map (free, no key, very reliable).
 *
 * Used when every Overpass server fails. The tiles carry fewer details than
 * Overpass (no phone or address), but give the name (English and Arabic),
 * kind of place and location of every point of interest at zoom 14.
 * Results are returned in the same shape as Overpass elements, so the
 * scanners handle them unchanged.
 */
import { VectorTile } from '@mapbox/vector-tile';
import Pbf from 'pbf';
import type { OverpassResult } from './overpass';

const TILEJSON_URL = 'https://tiles.openfreemap.org/planet';
const ZOOM = 14;
const MAX_TILES = 64;

/** OpenMapTiles poi classes that are shops (bus stops, schools, parking... are skipped). */
const SHOP_CLASSES = new Set([
    'shop', 'grocery', 'bakery', 'butcher', 'clothing_store', 'alcohol_shop', 'beer', 'ice_cream',
]);

/** OSM values that are amenity=* (the rest are treated as shop=*). */
const AMENITY_VALUES = new Set([
    'fuel', 'pharmacy', 'cafe', 'restaurant', 'fast_food', 'food_court', 'hospital',
    'clinic', 'doctors', 'dentist', 'veterinary', 'marketplace', 'bar', 'pub', 'ice_cream',
]);

let tileUrlPromise: Promise<string> | null = null;
const tileUrl = (): Promise<string> => {
    if (!tileUrlPromise) {
        tileUrlPromise = fetch(TILEJSON_URL)
            .then(r => {
                if (!r.ok) throw new Error(`tilejson ${r.status}`);
                return r.json();
            })
            .then(j => {
                const url = j?.tiles?.[0];
                if (typeof url !== 'string') throw new Error('no tiles url');
                return url;
            })
            .catch(e => {
                tileUrlPromise = null;
                throw e;
            });
    }
    return tileUrlPromise;
};

const lon2x = (lon: number, z: number) => Math.floor(((lon + 180) / 360) * 2 ** z);
const lat2y = (lat: number, z: number) => {
    const r = (lat * Math.PI) / 180;
    return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z);
};

/** South, west, north, east in degrees. */
export const fetchTilePois = async (
    south: number,
    west: number,
    north: number,
    east: number,
    signal?: AbortSignal,
): Promise<OverpassResult> => {
    const template = await tileUrl();
    const x0 = lon2x(west, ZOOM), x1 = lon2x(east, ZOOM);
    const y0 = lat2y(north, ZOOM), y1 = lat2y(south, ZOOM);
    const tiles: Array<[number, number]> = [];
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) tiles.push([x, y]);
    if (tiles.length > MAX_TILES) throw new Error('Area too large for the backup source. Zoom in a little.');

    const elements: any[] = [];
    const seen = new Set<string>();
    await Promise.all(tiles.map(async ([x, y]) => {
        const url = template.replace('{z}', String(ZOOM)).replace('{x}', String(x)).replace('{y}', String(y));
        const res = await fetch(url, { signal });
        if (res.status === 204 || res.status === 404) return;
        if (!res.ok) throw new Error(`tile ${res.status}`);
        const tile = new VectorTile(new Pbf(new Uint8Array(await res.arrayBuffer())));
        const layer = tile.layers.poi;
        if (!layer) return;
        for (let i = 0; i < layer.length; i++) {
            const f = layer.feature(i);
            const p = f.properties as Record<string, any>;
            const name = p.name || p['name:latin'] || p.name_en;
            if (!name) continue;
            const geo: any = f.toGeoJSON(x, y, ZOOM).geometry;
            const [lon, lat] = geo.type === 'Point' ? geo.coordinates : geo.coordinates?.[0] ?? [];
            if (lat == null || lat < south || lat > north || lon < west || lon > east) continue;
            const key = `${p.class}|${name}|${lat.toFixed(5)}|${lon.toFixed(5)}`;
            if (seen.has(key)) continue;
            seen.add(key);

            const value = String(p.subclass || p.class || '');
            if (!AMENITY_VALUES.has(value) && !SHOP_CLASSES.has(String(p.class))) continue;
            const tags: Record<string, string> = { name: String(name) };
            const en = p['name:en'] || p.name_en || p['name:latin'];
            const ar = p['name:ar'] || p['name:nonlatin'];
            if (en) tags['name:en'] = String(en);
            if (ar && /[؀-ۿ]/.test(String(ar))) tags['name:ar'] = String(ar);
            if (AMENITY_VALUES.has(value)) tags.amenity = value;
            else tags.shop = value === 'grocery' ? 'convenience' : value;
            elements.push({ type: 'node', id: `t${f.id ?? `${x}_${y}_${i}`}`, lat, lon, tags });
        }
    }));
    return { elements, source: 'openfreemap-tiles' };
};
