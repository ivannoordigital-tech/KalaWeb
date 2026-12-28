/**
 * Counter agregat Undangan Digital Kala (Fase 5) - buffer batch in-memory per isolate.
 *
 * Prinsip (PRD 7.8 / 10.5):
 * - TIDAK ada UPDATE DB per view/klik. Event `view` dan `cta_click` ditampung di
 *   Map in-memory lalu di-flush berkala ke endpoint internal CMS
 *   `POST /api/invitations/public/counter` (satu UPDATE batch per slug).
 * - Flush dipicu saat total event >= 10 ATAU >= 60 detik sejak flush terakhir
 *   **pada panggilan berikutnya** (tanpa setInterval/timer global).
 * - Tidak menyimpan/mengirim IP, cookie, atau User-Agent. Payload hanya
 *   `{ slug, views, clicks }`.
 * - Kegagalan jaringan di-swallow + log ringkas (tanpa token/body); tidak
 *   pernah mengganggu render halaman.
 * - Buffer di-reset (swap) sebelum request jaringan agar tidak dobel kirim;
 *   event yang gagal terkirim dibuang (best-effort) demi menjaga memori isolate.
 */
import { readInvitationEnv } from './env';
import { DEFAULT_PAYLOAD_URL } from './url';
import { isValidCustomerSlug, normalizeCustomerSlug } from './format';

export const COUNTER_FLUSH_BATCH_THRESHOLD = 10;
export const COUNTER_FLUSH_INTERVAL_MS = 60_000;
export const COUNTER_REQUEST_TIMEOUT_MS = 5_000;
export const COUNTER_MAX_BATCH_PER_REQUEST = 1000;

export interface CounterEntry {
  views: number;
  clicks: number;
}

interface CounterState {
  entries: Map<string, CounterEntry>;
  lastFlushAt: number;
}

const state: CounterState = {
  entries: new Map(),
  lastFlushAt: 0,
};

export type WaitUntil = (promise: Promise<unknown>) => void;

function pendingTotal(): number {
  let total = 0;
  for (const entry of state.entries.values()) {
    total += entry.views + entry.clicks;
  }
  return total;
}

export function getCounterPendingTotal(): number {
  return pendingTotal();
}

/** Hanya untuk test: kosongkan buffer & reset jendela waktu flush. */
export function resetCounters(): void {
  state.entries.clear();
  state.lastFlushAt = 0;
}

function resolveCounterBase(runtimeEnv: any): string {
  const raw = readInvitationEnv(runtimeEnv, 'PAYLOAD_URL', DEFAULT_PAYLOAD_URL);
  try {
    const parsed = new URL(raw);
    const host = parsed.hostname.toLowerCase();
    const isLocal = host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
    if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLocal)) return '';
    if (!parsed.hostname) return '';
    return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export interface CounterFlushResult {
  ok: boolean;
  sent: number;
  failed: number;
  events: number;
}

function recordEvent(
  kind: 'view' | 'click',
  slugInput: unknown,
  runtimeEnv: any,
  waitUntil?: WaitUntil,
  now: number = Date.now()
): boolean {
  const slug = normalizeCustomerSlug(typeof slugInput === 'string' ? slugInput : '');
  if (!isValidCustomerSlug(slug)) return false;

  if (state.lastFlushAt === 0) state.lastFlushAt = now;

  const entry = state.entries.get(slug) || { views: 0, clicks: 0 };
  if (kind === 'view') entry.views += 1;
  else entry.clicks += 1;
  state.entries.set(slug, entry);

  if (
    pendingTotal() >= COUNTER_FLUSH_BATCH_THRESHOLD ||
    now - state.lastFlushAt >= COUNTER_FLUSH_INTERVAL_MS
  ) {
    const flushPromise = flushCounters(runtimeEnv, undefined, now).catch(() => undefined);
    if (typeof waitUntil === 'function') {
      try {
        waitUntil(flushPromise);
      } catch {
        // abaikan; flush tetap berjalan fire-and-forget
      }
    }
  }
  return true;
}

export function recordView(
  slug: string,
  runtimeEnv?: any,
  waitUntil?: WaitUntil,
  now?: number
): boolean {
  return recordEvent('view', slug, runtimeEnv, waitUntil, now);
}

export function recordClick(
  slug: string,
  runtimeEnv?: any,
  waitUntil?: WaitUntil,
  now?: number
): boolean {
  return recordEvent('click', slug, runtimeEnv, waitUntil, now);
}

/**
 * Kirim isi buffer saat ini ke CMS sebagai batch per slug.
 * Buffer diambil (swap) secara sinkron sebelum await -> panggilan berikutnya
 * tidak mengirim event yang sama dua kali.
 */
export async function flushCounters(
  runtimeEnv?: any,
  fetchImpl?: typeof fetch,
  now: number = Date.now()
): Promise<CounterFlushResult> {
  const snapshot: Array<{ slug: string; views: number; clicks: number }> = [];
  for (const [slug, entry] of state.entries) {
    if (entry.views > 0 || entry.clicks > 0) {
      snapshot.push({ slug, views: entry.views, clicks: entry.clicks });
    }
  }
  state.entries.clear();
  state.lastFlushAt = now;

  if (snapshot.length === 0) {
    return { ok: true, sent: 0, failed: 0, events: 0 };
  }

  const secret = readInvitationEnv(runtimeEnv, 'INVITATION_INTERNAL_SECRET');
  const base = resolveCounterBase(runtimeEnv);
  const doFetch = fetchImpl || (typeof fetch === 'function' ? fetch : undefined);
  if (!secret || !base || !doFetch) {
    console.error('[undangan-counter] Konfigurasi counter belum lengkap; batch dilewati.');
    return { ok: false, sent: 0, failed: snapshot.length, events: 0 };
  }

  let sent = 0;
  let failed = 0;
  let events = 0;
  let ok = true;

  for (const item of snapshot) {
    let viewsLeft = item.views;
    let clicksLeft = item.clicks;
    // Endpoint membatasi maks 1000 per field per request -> pecah batch bila perlu.
    while (viewsLeft > 0 || clicksLeft > 0) {
      const views = Math.min(viewsLeft, COUNTER_MAX_BATCH_PER_REQUEST);
      const clicks = Math.min(clicksLeft, COUNTER_MAX_BATCH_PER_REQUEST);
      viewsLeft -= views;
      clicksLeft -= clicks;
      events += views + clicks;
      try {
        const res = await doFetch(`${base}/api/invitations/public/counter`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'X-Kala-Proxy-Key': secret,
          },
          body: JSON.stringify({ slug: item.slug, views, clicks }),
          cache: 'no-store',
          redirect: 'manual',
          signal: AbortSignal.timeout(COUNTER_REQUEST_TIMEOUT_MS),
        });
        if (res && res.ok) {
          sent += 1;
        } else {
          failed += 1;
          ok = false;
          console.error(
            `[undangan-counter] Counter ditolak CMS (status HTTP ${res?.status ?? 'unknown'}).`
          );
        }
      } catch (err: any) {
        failed += 1;
        ok = false;
        console.error(
          '[undangan-counter] Gagal mengirim counter:',
          err?.name === 'TimeoutError' || err?.name === 'AbortError'
            ? 'timeout'
            : 'network_error'
        );
        // Hentikan sisa batch untuk slug ini. Batch yang gagal sudah dibuang dari
        // buffer (best-effort); event baru akan dikirim pada flush berikutnya.
        break;
      }
    }
  }

  return { ok, sent, failed, events };
}
