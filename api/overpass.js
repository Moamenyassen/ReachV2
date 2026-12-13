/**
 * Vercel Function: server-side proxy for Overpass (OpenStreetMap) queries.
 *
 * overpass-api.de permanently banned requests sent from the reach-v1.vercel.app
 * browser origin, and the public mirrors are often down. Calling from the
 * server sends no browser Origin, and lets us try several servers in turn.
 *
 * POST /api/overpass   body: an Overpass QL query starting with [out:json]
 */
export const maxDuration = 25;

// kumi.systems and private.coffee were broken (no database) in Dec 2026.
const ENDPOINTS = [
    'https://overpass-api.de/api/interpreter',
    'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];

const MAX_QUERY_BYTES = 20000;

const readBody = async (req) => {
    if (typeof req.body === 'string') return req.body;
    if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
        return typeof req.body.data === 'string' ? req.body.data : '';
    }
    if (Buffer.isBuffer(req.body)) return req.body.toString('utf8');
    const chunks = [];
    for await (const c of req) chunks.push(c);
    return Buffer.concat(chunks).toString('utf8');
};

const tryEndpoint = async (endpoint, query, timeoutMs) => {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), timeoutMs);
    try {
        const r = await fetch(endpoint, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/x-www-form-urlencoded',
                'User-Agent': 'Reach/1.0 (field sales route planner)',
            },
            body: 'data=' + encodeURIComponent(query),
            signal: ac.signal,
        });
        const text = await r.text();
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        let data;
        try { data = JSON.parse(text); } catch { throw new Error('not JSON'); }
        if (data.error) throw new Error(String(data.error).slice(0, 120));
        if (typeof data.remark === 'string' && /runtime error|timed out|out of memory/i.test(data.remark)) {
            throw new Error(data.remark.slice(0, 120));
        }
        if (!Array.isArray(data.elements)) throw new Error('no elements');
        return data;
    } finally {
        clearTimeout(timer);
    }
};

export default async function handler(req, res) {
    if (req.method !== 'POST') {
        res.status(405).json({ error: 'Use POST' });
        return;
    }
    let query = (await readBody(req)).trim();
    if (query.startsWith('data=')) query = decodeURIComponent(query.slice(5).replace(/\+/g, ' '));
    if (!query || Buffer.byteLength(query) > MAX_QUERY_BYTES || !/^\[out:json\]/.test(query)) {
        res.status(400).json({ error: 'Expected an Overpass QL query starting with [out:json]' });
        return;
    }

    // Ask the two servers that work in parallel; first valid answer wins.
    const errors = [];
    const attempts = ENDPOINTS.map(endpoint =>
        tryEndpoint(endpoint, query, 18000)
            .then(data => ({ endpoint, data }))
            .catch(e => {
                errors.push(`${new URL(endpoint).host}: ${e?.name === 'AbortError' ? 'timeout' : (e?.message || e) + (e?.cause?.code ? ' ' + e.cause.code : '')}`);
                throw e;
            }),
    );
    try {
        const { endpoint, data } = await Promise.any(attempts);
        res.setHeader('X-Overpass-Server', new URL(endpoint).host);
        res.status(200).json(data);
        return;
    } catch {
        // all failed
    }
    console.warn('[overpass proxy] all servers failed', errors);
    res.status(502).json({ error: 'All map data servers failed', details: errors });
}
