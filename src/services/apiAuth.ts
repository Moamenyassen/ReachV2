/**
 * Authenticated fetch for the Reach FastAPI backend.
 *
 * Every backend route now requires a bearer token, so calls must go
 * through `authedFetch` instead of plain `fetch`.
 */
import { supabase } from './supabase';

export async function getApiAuthHeader(): Promise<Record<string, string>> {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (token) return { Authorization: `Bearer ${token}` };
    // Sysadmins sign in through the backend and hold their own token.
    const sysadminToken = localStorage.getItem('rg_sysadmin_token');
    if (sysadminToken) return { Authorization: `Bearer ${sysadminToken}` };
    throw new Error('Please sign in again to use this feature.');
}

export async function authedFetch(input: string, init: RequestInit = {}): Promise<Response> {
    const auth = await getApiAuthHeader();
    const headers = new Headers(init.headers || {});
    for (const [k, v] of Object.entries(auth)) headers.set(k, v);
    return fetch(input, { ...init, headers });
}
