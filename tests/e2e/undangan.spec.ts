import { expect, test, type APIRequestContext } from '@playwright/test'

/**
 * E2E Undangan Digital Kala (Fase 5) - alur utama terhadap CMS + web Worker nyata.
 *
 * Alur:
 *   login admin -> create undangan (token) -> editor isi -> publish ->
 *   halaman publik tampil -> RSVP -> rekap & hapus RSVP di editor ->
 *   purge dry_run -> purge nyata (fixture expired, opsional) -> hapus undangan
 *   -> URL publik 410 & link edit invalid.
 *
 * Default: SEMUA test di file ini di-skip agar `npm run test:smoke` / CI tidak
 * gagal tanpa lingkungan nyata. Untuk menjalankan:
 *
 *   UNDANGAN_E2E=1 \
 *   UNDANGAN_E2E_BASE_URL=http://127.0.0.1:4321 \
 *   UNDANGAN_E2E_CMS_URL=http://127.0.0.1:3005 \
 *   UNDANGAN_E2E_CRON_SECRET=<INVITATION_CRON_SECRET CMS> \
 *   UNDANGAN_E2E_ADMIN_EMAIL=admin@contoh.test \
 *   UNDANGAN_E2E_ADMIN_PASSWORD=<password admin> \
 *   npx playwright test tests/e2e/undangan.spec.ts
 *
 * Prasyarat DB test (bukan produksi):
 * - CMS lokal berjalan dengan migrasi Fase 1 (tabel invitations dst) dan
 *   `TURNSTILE_SECRET_KEY` dikosongkan agar RSVP tidak butuh token Turnstile.
 * - Web dev/Worker lokal berjalan dengan env `INVITATION_INTERNAL_SECRET` yang
 *   sama dengan CMS dan `PAYLOAD_URL` menunjuk CMS test.
 * - Opsional `UNDANGAN_E2E_EXPIRED_SLUG`: slug undangan published yang `purge_at`
 *   sudah lewat di DB test (seed manual via SQL/script) untuk menguji purge nyata
 *   + tombstone 410. Tanpa fixture ini, test purge nyata di-skip jujur.
 * - Foto tidak diunggah di spec ini (upload gambar diuji unit test Fase 3).
 */

const E2E_ENABLED = process.env.UNDANGAN_E2E === '1'
const BASE_URL = (process.env.UNDANGAN_E2E_BASE_URL || '').replace(/\/+$/, '')
const CMS_URL = (process.env.UNDANGAN_E2E_CMS_URL || '').replace(/\/+$/, '')
const CRON_SECRET = process.env.UNDANGAN_E2E_CRON_SECRET || ''
const ADMIN_EMAIL = process.env.UNDANGAN_E2E_ADMIN_EMAIL || ''
const ADMIN_PASSWORD = process.env.UNDANGAN_E2E_ADMIN_PASSWORD || ''
const EXPIRED_SLUG = (process.env.UNDANGAN_E2E_EXPIRED_SLUG || '').trim()

const missingEnv: string[] = []
if (!E2E_ENABLED) missingEnv.push('UNDANGAN_E2E=1')
if (!BASE_URL) missingEnv.push('UNDANGAN_E2E_BASE_URL')
if (!CMS_URL) missingEnv.push('UNDANGAN_E2E_CMS_URL')
if (!CRON_SECRET) missingEnv.push('UNDANGAN_E2E_CRON_SECRET')
if (!ADMIN_EMAIL) missingEnv.push('UNDANGAN_E2E_ADMIN_EMAIL')
if (!ADMIN_PASSWORD) missingEnv.push('UNDANGAN_E2E_ADMIN_PASSWORD')

test.describe.configure({ mode: 'serial' })
test.skip(
  missingEnv.length > 0,
  `E2E Undangan butuh lingkungan nyata (DB test + CMS + web). Env belum lengkap: ${missingEnv.join(', ')}`
)

function futureDate(daysAhead = 30): string {
  return new Date(Date.now() + daysAhead * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
}

async function adminLogin(request: APIRequestContext): Promise<string> {
  const res = await request.post(`${CMS_URL}/api/users/login`, {
    data: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
  })
  expect(res.status(), 'login admin CMS').toBe(200)
  const body = await res.json()
  expect(body?.token, 'token admin').toBeTruthy()
  return String(body.token)
}

test.describe('Undangan Digital Kala E2E', () => {
  test('alur admin -> editor -> publik -> RSVP -> rekap/hapus -> purge dry_run -> hapus', async ({
    page,
    request,
  }) => {
    const slug = `e2e-${Date.now().toString(36)}`.slice(0, 40)
    const eventTitle = 'E2E Undangan Digital Kala'
    let invitationId: string | number | null = null
    let adminToken = ''

    try {
      adminToken = await adminLogin(request)
      const adminHeaders = {
        Authorization: `JWT ${adminToken}`,
        'Content-Type': 'application/json',
      }

      // 1. Admin create -> link edit sekali (token di fragmen).
      const createRes = await request.post(`${CMS_URL}/api/invitations/admin/create`, {
        headers: adminHeaders,
        data: {
          customer_name: 'Pelanggan E2E',
          customer_slug: slug,
          event_title: eventTitle,
          celebrated_name: 'Aisyah E2E',
          event_date: futureDate(30),
          location_name: 'Surabaya',
          maps_url: 'https://maps.app.goo.gl/e2etest123',
          opening_text: 'Assalamualaikum',
          greeting_text: 'Terima kasih',
          closing_text: 'Sampai jumpa',
        },
      })
      expect(createRes.status(), 'admin create').toBe(201)
      const created = await createRes.json()
      invitationId = created.id
      expect(invitationId, 'id undangan').toBeTruthy()
      const editUrl = String(created.edit_url || '')
      expect(editUrl, 'edit_url berisi fragmen token').toContain('/undangan/edit#')
      const token = editUrl.split('#')[1]
      expect(token, 'token edit 43 karakter').toMatch(/^[A-Za-z0-9_-]{43}$/)
      expect(editUrl, 'token tidak di query/path').not.toContain(`?token=`)

      // 2. Editor (proxy same-origin Worker) isi field + publish.
      const editorHeaders = {
        Authorization: `Bearer ${token}`,
        Origin: BASE_URL,
        'Content-Type': 'application/json',
      }
      const patchRes = await request.patch(`${BASE_URL}/undangan/api/editor/session`, {
        headers: editorHeaders,
        data: {
          template_id: 'kala-01',
          event_title: eventTitle,
          celebrated_name: 'Aisyah E2E',
          event_date: futureDate(30),
          event_time: '09.30',
          location_name: 'Surabaya',
          maps_url: 'https://maps.app.goo.gl/e2etest123',
          opening_text: 'Assalamualaikum',
          greeting_text: 'Terima kasih',
          closing_text: 'Sampai jumpa',
        },
      })
      expect(patchRes.status(), 'editor patch session').toBe(200)
      const sessionBody = await patchRes.json()
      expect(sessionBody?.invitation?.customer_slug).toBe(slug)
      expect(sessionBody?.invitation?.status).toBe('draft')

      const publishRes = await request.post(`${BASE_URL}/undangan/api/editor/publish`, {
        headers: editorHeaders,
        data: {},
      })
      expect(publishRes.status(), 'editor publish').toBe(200)
      const publishBody = await publishRes.json()
      expect(publishBody?.invitation?.status).toBe('published')
      expect(publishBody?.invitation?.purge_at).toBeTruthy()

      // 3. Halaman publik SSR tampil + header + tanpa tracker.
      const publicUrl = `${BASE_URL}/undangan/${slug}`
      const publicRes = await page.goto(publicUrl, { waitUntil: 'load' })
      expect(publicRes?.status(), 'halaman publik 200').toBe(200)
      await expect(page.locator('h1')).toContainText(eventTitle)
      await expect(page.locator('.inv-greeting')).toContainText('Bapak/Ibu/Saudara/i')
      const html = await page.content()
      expect(html, 'tanpa tracker pihak ketiga').not.toMatch(
        /googletagmanager|google-analytics|connect\.facebook\.net|tiktok\.com|clarity\.ms|tracker\.js/i
      )
      const robotsHeader = publicRes?.headers()['x-robots-tag'] || ''
      expect(robotsHeader).toContain('noindex')
      const footerHref = await page.locator('.inv-footer__cta').getAttribute('href')
      expect(footerHref, 'footer CTA lewat route klik same-origin').toBe(`/undangan/klik/${slug}`)

      // Sapaan tamu dari segmen URL (tidak disimpan DB).
      const guestRes = await page.goto(`${BASE_URL}/undangan/${slug}/budi-santoso`, {
        waitUntil: 'load',
      })
      expect(guestRes?.status()).toBe(200)
      await expect(page.locator('.inv-greeting')).toContainText('Kepada Yth. Budi Santoso')

      // 4. RSVP publik.
      const rsvpRes = await request.post(`${BASE_URL}/undangan/api/rsvp`, {
        headers: { Origin: BASE_URL, 'Content-Type': 'application/json' },
        data: {
          slug,
          guest_name: 'Tamu E2E',
          attendance: 'hadir',
          message: 'Selamat ya, E2E',
          consent: true,
          website: '',
        },
      })
      expect([200, 201], 'RSVP publik diterima').toContain(rsvpRes.status())
      const rsvpBody = await rsvpRes.json()
      expect(rsvpBody?.status).toBe('ok')

      await page.goto(publicUrl, { waitUntil: 'load' })
      await expect(page.locator('body')).toContainText('Tamu E2E')
      await expect(page.locator('body')).toContainText('Selamat ya, E2E')

      // 5. Rekap RSVP di editor + hapus entri (hard delete).
      const recapRes = await request.get(`${BASE_URL}/undangan/api/editor/rsvps`, {
        headers: { Authorization: `Bearer ${token}`, Origin: BASE_URL },
      })
      expect(recapRes.status(), 'rekap RSVP editor').toBe(200)
      const recap = await recapRes.json()
      const ourRsvp = (recap?.rsvps || []).find(
        (r: any) => r.guest_name === 'Tamu E2E' && r.message === 'Selamat ya, E2E'
      )
      expect(ourRsvp?.id, 'id RSVP E2E').toBeTruthy()
      expect(Number(recap?.counts?.total || 0)).toBeGreaterThanOrEqual(1)

      const delRsvpRes = await request.delete(
        `${BASE_URL}/undangan/api/editor/rsvps/${encodeURIComponent(String(ourRsvp.id))}`,
        { headers: { Authorization: `Bearer ${token}`, Origin: BASE_URL } }
      )
      expect(delRsvpRes.status(), 'hapus RSVP editor').toBe(200)
      await page.goto(publicUrl, { waitUntil: 'load' })
      await expect(page.locator('body')).not.toContainText('Selamat ya, E2E')

      // 6. Purge dry_run: tidak mengubah data.
      const dryRes = await request.post(
        `${CMS_URL}/api/invitations/internal/purge?dry_run=1`,
        { headers: { Authorization: `Bearer ${CRON_SECRET}` } }
      )
      expect(dryRes.status(), 'purge dry_run').toBe(200)
      const dryBody = await dryRes.json()
      expect(dryBody?.dryRun).toBe(true)
      expect(typeof dryBody?.draftDue).toBe('number')
      expect(typeof dryBody?.publishedDue).toBe('number')
      expect(dryBody?.status).not.toBe('busy')
      const stillThere = await page.goto(publicUrl, { waitUntil: 'load' })
      expect(stillThere?.status(), 'dry_run tidak menghapus undangan').toBe(200)

      // 7. Hapus undangan via admin -> tombstone + URL 410 + link edit invalid.
      const deleteRes = await request.post(`${CMS_URL}/api/invitations/admin/delete`, {
        headers: adminHeaders,
        data: { id: invitationId },
      })
      expect(deleteRes.status(), 'admin delete').toBe(200)
      invitationId = null

      const goneRes = await page.goto(publicUrl, { waitUntil: 'load' })
      expect(goneRes?.status(), 'URL publik setelah dihapus = 410').toBe(410)

      const invalidEdit = await request.get(`${BASE_URL}/undangan/api/editor/session`, {
        headers: {
          Authorization: `Bearer ${token}`,
          'X-Kala-Proxy-Key': 'invalid-check-via-worker',
        },
      })
      // Worker menimpa proxy key dengan secret env; token sudah tidak valid -> 401.
      expect(invalidEdit.status(), 'link edit invalid setelah dihapus').toBe(401)
    } finally {
      if (invitationId !== null && adminToken) {
        try {
          await request.post(`${CMS_URL}/api/invitations/admin/delete`, {
            headers: { Authorization: `JWT ${adminToken}`, 'Content-Type': 'application/json' },
            data: { id: invitationId },
          })
        } catch {
          // best-effort cleanup
        }
      }
    }
  })

  test('purge nyata pada fixture expired -> 410 + idempoten', async ({ request }) => {
    test.skip(
      !EXPIRED_SLUG,
      'Butuh UNDANGAN_E2E_EXPIRED_SLUG (undangan published dengan purge_at lampau di DB test).'
    )

    const first = await request.post(`${CMS_URL}/api/invitations/internal/purge`, {
      headers: { Authorization: `Bearer ${CRON_SECRET}` },
    })
    expect(first.status(), 'purge nyata').toBe(200)
    const body = await first.json()
    expect(body?.dryRun).toBe(false)
    expect(body?.busy, 'lock tidak sedang dipegang proses lain').toBe(false)
    expect(Array.isArray(body?.failures)).toBe(true)
    expect(body?.publishedPurged).toBeGreaterThanOrEqual(1)

    const gone = await request.get(`${BASE_URL}/undangan/${encodeURIComponent(EXPIRED_SLUG)}`, {
      failOnStatusCode: false,
    })
    expect(gone.status(), 'URL fixture expired = 410').toBe(410)

    // Idempoten: run kedua tidak menghapus lagi / tidak error.
    const second = await request.post(`${CMS_URL}/api/invitations/internal/purge`, {
      headers: { Authorization: `Bearer ${CRON_SECRET}` },
    })
    expect(second.status()).toBe(200)
    const secondBody = await second.json()
    expect(secondBody?.busy).toBe(false)
    expect(Array.isArray(secondBody?.failures)).toBe(true)
  })
})
