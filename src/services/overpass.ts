/**
 * Overpass API client for the market scanners.
 *
 * The main public server (overpass-api.de) has permanently banned requests
 * coming from the Reach site (it answers HTTP 200 with an "error" JSON), and
 * overpass.kumi.systems answers 200 with an XML runtime error. Both used to be
 * read as "0 results". This client tries each server in turn and treats any
 * reply that is not a valid result as a failure, so the next one is tried.
 *
 * First choice is our own /api/overpass Vercel Function, which calls the
 * servers from the server side (no banned browser origin). If it is missing
 * (local dev) or fails, the browser tries the public servers directly, each
 * with a time limit so one hanging server cannot block the scan.
 *
 * Public Overpass servers are shared and best effort. For a paying product,
 * run our own Overpass instance or use a commercial places API.
 */
import { fetchTilePois } from './tilePois';

const PROXY_ENDPOINT = '/api/overpass';

export const OVERPASS_ENDPOINTS = [
    'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
    'https://overpass.private.coffee/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter',
    'https://overpass-api.de/api/interpreter',
];

export interface OverpassResult {
    elements: any[];
    [key: string]: any;
}

const tryEndpoint = async (
    endpoint: string,
    query: string,
    signal: AbortSignal | undefined,
    timeoutMs: number,
): Promise<OverpassResult> => {
    const ac = new AbortController();
    const onAbort = () => ac.abort();
    signal?.addEventListener('abort', onAbort);
    const timer = setTimeout(() => ac.abort(), timeoutMs);
    try {
        return await tryEndpointOnce(endpoint, query, ac.signal);
    } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
    }
};

const tryEndpointOnce = async (endpoint: string, query: string, signal: AbortSignal): Promise<OverpassResult> => {
    const res = await fetch(endpoint, { method: 'POST', body: query, signal });
    if (res.status === 429) throw new Error('Rate limited');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    let data: any;
    try {
        data = JSON.parse(text);
    } catch {
        throw new Error('Server returned an error page');
    }
    if (data?.error) throw new Error(String(data.error));
    if (typeof data?.remark === 'string' && /runtime error|timed out|out of memory/i.test(data.remark)) {
        throw new Error(data.remark);
    }
    if (!Array.isArray(data?.elements)) throw new Error('Unexpected reply');
    return data;
};

/** South, west, north, east from the first "(s,w,n,e)" bbox in the query. */
const bboxOf = (query: string): [number, number, number, number] | null => {
    const m = query.match(/\((-?[\d.]+),(-?[\d.]+),(-?[\d.]+),(-?[\d.]+)\)/);
    return m ? (m.slice(1, 5).map(Number) as [number, number, number, number]) : null;
};

/**
 * Run a scanner query. Our /api/overpass function is asked first (full
 * OpenStreetMap details: phone, address). At the same time the shops are read
 * from the map's own vector tiles, which takes about a second; if Overpass
 * fails or is slow, those are returned instead, so a scan never hangs.
 */
export const fetchOverpass = async (query: string, signal?: AbortSignal): Promise<OverpassResult> => {
    const bbox = bboxOf(query);
    const tiles = bbox ? fetchTilePois(...bbox, signal) : Promise.reject(new Error('no bbox'));
    tiles.catch(() => {}); // handled below

    const errors: string[] = [];
    try {
        return await tryEndpoint(PROXY_ENDPOINT, query, signal, 20000);
    } catch (e: any) {
        if (signal?.aborted) throw e;
        errors.push(`${PROXY_ENDPOINT}: ${e?.message || e}`);
    }
    try {
        const data = await tiles;
        console.warn('[overpass] Overpass failed, used map tiles instead', errors);
        return data;
    } catch (e: any) {
        if (signal?.aborted) throw e;
        errors.push(`map tiles: ${e?.message || e}`);
    }
    console.warn('[overpass] all sources failed', errors);
    throw new Error('Map data servers are busy or unavailable right now. Please try again in a minute.');
};
