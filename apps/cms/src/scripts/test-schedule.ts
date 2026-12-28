/**
 * Test regresi khusus scheduled publish (Fase 4, ED-004 lanjutan).
 *
 * Tanpa DB: hanya mengimpor helper murni dari `../lib/scheduleDisplay` dan
 * `../utilities/scheduledPublish` (dengan payload tiruan untuk `find`).
 * Dilarang mengimpor payload config di sini agar tidak membuka koneksi DB.
 */
import {
  deriveScheduleDisplay,
  formatScheduleTimeWIB,
  type ScheduledEvent,
} from '../lib/scheduleDisplay';
import { isFuturePublishDate, parsePublishDate } from '../lib/articleSchedule';
import {
  cancelPendingScheduledEvents,
  getPendingScheduledEvents,
  getSchedulePreview,
  getUpcomingScheduledEvents,
  parseScheduleCancelId,
} from '../utilities/scheduledPublish';

let passed = 0;
let failed = 0;

function assert(description: string, condition: boolean, detail = '') {
  if (condition) {
    console.log(`✅ LULUS: ${description}`);
    passed += 1;
  } else {
    console.error(`❌ GAGAL: ${description}${detail ? ` — ${detail}` : ''}`);
    failed += 1;
  }
}

async function main() {
  console.log('\n========================================================================================');
  console.log('🧪 PENGUJIAN SCHEDULED PUBLISH (tanpa DB)');
  console.log('========================================================================================\n');

  // --- 1. formatScheduleTimeWIB ---
  console.log('--- 1. formatScheduleTimeWIB ---');
  const formatted = formatScheduleTimeWIB('2026-12-18T12:00:00.000Z');
  assert(
    'formatScheduleTimeWIB memuat jam WIB 19.00/19:00 dari 12:00Z',
    formatted.includes('19.00') || formatted.includes('19:00'),
    `Hasil aktual: ${formatted}`,
  );
  assert('formatScheduleTimeWIB memuat label WIB', formatted.includes('WIB'), `Hasil aktual: ${formatted}`);
  assert(
    'formatScheduleTimeWIB tanggal tidak valid mengembalikan "—"',
    formatScheduleTimeWIB('bukan-tanggal') === '—',
    `Hasil aktual: ${formatScheduleTimeWIB('bukan-tanggal')}`,
  );

  // --- 1b. Aturan Tanggal Terbit = jadwal terbit (articleSchedule) ---
  console.log('\n--- 1b. articleSchedule (Tanggal Terbit) ---');
  const fixedNow = Date.parse('2026-12-24T00:00:00.000Z');
  assert(
    'isFuturePublishDate: tanggal masa depan -> true',
    isFuturePublishDate('2026-12-25T00:00:00.000Z', fixedNow) === true,
  );
  assert(
    'isFuturePublishDate: tanggal lampau -> false',
    isFuturePublishDate('2026-12-23T00:00:00.000Z', fixedNow) === false,
  );
  assert('isFuturePublishDate: kosong/invalid -> false', isFuturePublishDate('', fixedNow) === false && isFuturePublishDate('x', fixedNow) === false);
  assert(
    'parsePublishDate: ISO valid -> Date valid',
    parsePublishDate('2026-12-25T10:00:00.000Z')?.getTime() === Date.parse('2026-12-25T10:00:00.000Z'),
  );

  // --- 2. deriveScheduleDisplay ---
  console.log('\n--- 2. deriveScheduleDisplay ---');
  const publishEvent: ScheduledEvent = {
    jobId: 1,
    collection: 'articles',
    docId: '42',
    type: 'publish',
    // Jauh di masa depan agar kasus dasar tetap "belum lewat" kapan pun test dijalankan.
    waitUntil: '2099-12-19T12:00:00.000Z',
    timezone: 'Asia/Jakarta',
  };
  const unpublishEvent: ScheduledEvent = { ...publishEvent, jobId: 2, type: 'unpublish' };

  const publishDisplay = deriveScheduleDisplay({ isPublished: false, event: publishEvent });
  assert('Event publish -> label Terjadwal', publishDisplay.label === 'Terjadwal', JSON.stringify(publishDisplay));
  assert('Event publish -> isScheduled true', publishDisplay.isScheduled === true);
  assert(
    'Event publish -> detail memuat "terbit" (dijadwalkan) dan WIB',
    publishDisplay.detail.toLowerCase().includes('terbit') &&
      publishDisplay.detail.includes('Dijadwalkan') &&
      publishDisplay.detail.includes('WIB'),
    publishDisplay.detail,
  );

  const unpublishDisplay = deriveScheduleDisplay({ isPublished: true, event: unpublishEvent });
  assert('Event unpublish -> label Terjadwal Turun', unpublishDisplay.label === 'Terjadwal Turun', JSON.stringify(unpublishDisplay));
  assert('Event unpublish -> isScheduled true', unpublishDisplay.isScheduled === true);
  assert(
    'Event unpublish -> detail memuat "turun" (dijadwalkan) dan WIB',
    unpublishDisplay.detail.toLowerCase().includes('turun') &&
      unpublishDisplay.detail.includes('Dijadwalkan') &&
      unpublishDisplay.detail.includes('WIB'),
    unpublishDisplay.detail,
  );

  const publishedDisplay = deriveScheduleDisplay({ isPublished: true, event: null });
  assert('Published tanpa event -> label Terbit', publishedDisplay.label === 'Terbit', JSON.stringify(publishedDisplay));
  assert('Published tanpa event -> isScheduled false', publishedDisplay.isScheduled === false);

  const draftDisplay = deriveScheduleDisplay({ isPublished: false, event: null });
  assert('Draft tanpa event -> label Draf', draftDisplay.label === 'Draf', JSON.stringify(draftDisplay));
  assert('Draft tanpa event -> isScheduled false', draftDisplay.isScheduled === false);

  // Overdue: waitUntil lampau, tetap terjadwal tapi diberi indikasi lewat.
  const overduePublishEvent: ScheduledEvent = {
    ...publishEvent,
    jobId: 3,
    waitUntil: '2000-01-01T12:00:00.000Z',
  };
  const overduePublishDisplay = deriveScheduleDisplay({ isPublished: false, event: overduePublishEvent });
  assert(
    'Event publish lewat -> label memuat Terjadwal + indikasi lewat',
    overduePublishDisplay.label.includes('Terjadwal') && overduePublishDisplay.label.includes('Lewat'),
    JSON.stringify(overduePublishDisplay),
  );
  assert('Event publish lewat -> isScheduled true', overduePublishDisplay.isScheduled === true);
  assert(
    'Event publish lewat -> detail diawali "Seharusnya terbit"',
    overduePublishDisplay.detail.startsWith('Seharusnya terbit'),
    overduePublishDisplay.detail,
  );

  const overdueUnpublishEvent: ScheduledEvent = {
    ...overduePublishEvent,
    jobId: 4,
    type: 'unpublish',
  };
  const overdueUnpublishDisplay = deriveScheduleDisplay({ isPublished: true, event: overdueUnpublishEvent });
  assert(
    'Event unpublish lewat -> label memuat Terjadwal Turun + indikasi lewat',
    overdueUnpublishDisplay.label.includes('Terjadwal Turun') && overdueUnpublishDisplay.label.includes('Lewat'),
    JSON.stringify(overdueUnpublishDisplay),
  );
  assert('Event unpublish lewat -> isScheduled true', overdueUnpublishDisplay.isScheduled === true);
  assert(
    'Event unpublish lewat -> detail diawali "Seharusnya turun"',
    overdueUnpublishDisplay.detail.startsWith('Seharusnya turun'),
    overdueUnpublishDisplay.detail,
  );

  // --- 3. getUpcomingScheduledEvents dengan payload tiruan ---
  console.log('\n--- 3. getUpcomingScheduledEvents (payload tiruan) ---');
  let capturedFindArgs: any = null;
  const mockPayload = {
    find: async (args: any) => {
      capturedFindArgs = args;
      return {
        docs: [
          {
            id: 1,
            waitUntil: '2026-12-19T12:00:00.000Z',
            input: {
              type: 'publish',
              doc: { relationTo: 'articles', value: '42' },
              timezone: 'Asia/Jakarta',
            },
          },
        ],
      };
    },
  };

  const events = await getUpcomingScheduledEvents(mockPayload as any);
  assert('getUpcomingScheduledEvents mengembalikan tepat 1 event', events.length === 1, JSON.stringify(events));
  assert('Event hasil mock memiliki docId "42"', events[0]?.docId === '42', JSON.stringify(events[0]));
  assert('Event hasil mock memiliki type "publish"', events[0]?.type === 'publish', JSON.stringify(events[0]));
  assert('Event hasil mock memiliki collection "articles"', events[0]?.collection === 'articles', JSON.stringify(events[0]));
  assert('Event hasil mock memiliki jobId 1', events[0]?.jobId === 1, JSON.stringify(events[0]));
  assert('Event hasil mock mempertahankan timezone Asia/Jakarta', events[0]?.timezone === 'Asia/Jakarta', JSON.stringify(events[0]));
  assert(
    'Helper menanyakan payload-jobs taskSlug schedulePublish',
    capturedFindArgs?.collection === 'payload-jobs' &&
      Array.isArray(capturedFindArgs?.where?.and) &&
      capturedFindArgs.where.and.some(
        (clause: any) => clause?.taskSlug?.equals === 'schedulePublish',
      ),
    JSON.stringify(capturedFindArgs),
  );
  assert(
    'getUpcoming where memuat waitUntil greater_than (mendatang saja)',
    capturedFindArgs?.where?.and?.some(
      (clause: any) => typeof clause?.waitUntil?.greater_than === 'string',
    ),
    JSON.stringify(capturedFindArgs),
  );
  assert(
    'getUpcoming where memuat completedAt exists false',
    capturedFindArgs?.where?.and?.some((clause: any) => clause?.completedAt?.exists === false),
    JSON.stringify(capturedFindArgs),
  );
  assert(
    'getUpcoming where memuat processing equals false',
    capturedFindArgs?.where?.and?.some((clause: any) => clause?.processing?.equals === false),
    JSON.stringify(capturedFindArgs),
  );
  assert('getUpcoming sort waitUntil', capturedFindArgs?.sort === 'waitUntil', JSON.stringify(capturedFindArgs));
  assert(
    'getUpcoming pagination false',
    capturedFindArgs?.pagination === false,
    JSON.stringify(capturedFindArgs),
  );

  await getUpcomingScheduledEvents(mockPayload as any, { collection: 'articles', docIds: [42] });
  assert(
    "getUpcoming dengan argumen memuat input.doc.relationTo equals 'articles'",
    capturedFindArgs?.where?.and?.some(
      (clause: any) => clause?.['input.doc.relationTo']?.equals === 'articles',
    ),
    JSON.stringify(capturedFindArgs),
  );
  assert(
    "getUpcoming dengan argumen memuat input.doc.value in ['42'] (string)",
    capturedFindArgs?.where?.and?.some(
      (clause: any) =>
        Array.isArray(clause?.['input.doc.value']?.in) &&
        clause['input.doc.value'].in.length === 1 &&
        clause['input.doc.value'].in[0] === '42',
    ),
    JSON.stringify(capturedFindArgs),
  );

  // --- 4. getPendingScheduledEvents dengan payload tiruan ---
  console.log('\n--- 4. getPendingScheduledEvents (payload tiruan) ---');
  const pendingEvents = await getPendingScheduledEvents(mockPayload as any, {
    collection: 'pages',
    docIds: ['7', 8],
  });
  assert('getPendingScheduledEvents mengembalikan tepat 1 event dari mock', pendingEvents.length === 1, JSON.stringify(pendingEvents));
  assert(
    'getPending where TANPA filter waitUntil',
    Array.isArray(capturedFindArgs?.where?.and) &&
      !capturedFindArgs.where.and.some((clause: any) => 'waitUntil' in clause),
    JSON.stringify(capturedFindArgs),
  );
  assert(
    'getPending where memuat completedAt exists false + processing equals false + taskSlug schedulePublish',
    capturedFindArgs?.where?.and?.some((clause: any) => clause?.completedAt?.exists === false) &&
      capturedFindArgs?.where?.and?.some((clause: any) => clause?.processing?.equals === false) &&
      capturedFindArgs?.where?.and?.some((clause: any) => clause?.taskSlug?.equals === 'schedulePublish'),
    JSON.stringify(capturedFindArgs),
  );
  assert(
    "getPending where memuat input.doc.relationTo equals 'pages' + input.doc.value in ['7','8']",
    capturedFindArgs?.where?.and?.some(
      (clause: any) => clause?.['input.doc.relationTo']?.equals === 'pages',
    ) &&
      capturedFindArgs?.where?.and?.some(
        (clause: any) =>
          Array.isArray(clause?.['input.doc.value']?.in) &&
          clause['input.doc.value'].in.join(',') === '7,8',
      ),
    JSON.stringify(capturedFindArgs),
  );
  assert('getPending sort waitUntil', capturedFindArgs?.sort === 'waitUntil', JSON.stringify(capturedFindArgs));
  assert(
    'getPending pagination false',
    capturedFindArgs?.pagination === false,
    JSON.stringify(capturedFindArgs),
  );

  // --- 5. cancelPendingScheduledEvents dengan payload tiruan ---
  console.log('\n--- 5. cancelPendingScheduledEvents (payload tiruan) ---');
  const deleteCalls: any[] = [];
  let cancelFindArgs: any = null;
  const cancelMockPayload = {
    find: async (args: any) => {
      cancelFindArgs = args;
      return {
        docs: [
          {
            id: 11,
            waitUntil: '2099-01-01T12:00:00.000Z',
            input: {
              type: 'publish',
              doc: { relationTo: 'articles', value: '99' },
              timezone: 'Asia/Jakarta',
            },
          },
          {
            id: 12,
            // Lampau: job overdue yang belum tereksekusi wajib ikut terhapus.
            waitUntil: '2000-01-01T12:00:00.000Z',
            input: {
              type: 'unpublish',
              doc: { relationTo: 'articles', value: '99' },
              timezone: 'Asia/Jakarta',
            },
          },
        ],
      };
    },
    delete: async (args: any) => {
      deleteCalls.push(args);
      return {};
    },
  };

  const deletedCount = await cancelPendingScheduledEvents(cancelMockPayload as any, {
    collection: 'articles',
    docId: 99,
  });
  assert('cancelPending menghapus 2 pending termasuk yang overdue -> deleted=2', deletedCount === 2, String(deletedCount));
  assert(
    'cancelPending memanggil delete untuk payload-jobs dengan kedua id (11,12)',
    deleteCalls.length === 2 &&
      deleteCalls.every((call: any) => call?.collection === 'payload-jobs') &&
      deleteCalls.map((call: any) => call?.id).join(',') === '11,12',
    JSON.stringify(deleteCalls),
  );
  assert(
    'cancelPending where TANPA filter waitUntil',
    Array.isArray(cancelFindArgs?.where?.and) &&
      !cancelFindArgs.where.and.some((clause: any) => 'waitUntil' in clause),
    JSON.stringify(cancelFindArgs),
  );

  const emptyDeleteCalls: any[] = [];
  const emptyMockPayload = {
    find: async () => ({ docs: [] }),
    delete: async (args: any) => {
      emptyDeleteCalls.push(args);
      return {};
    },
  };
  const emptyDeleted = await cancelPendingScheduledEvents(emptyMockPayload as any, {
    collection: 'articles',
    docId: 99,
  });
  assert('cancelPending hasil kosong -> deleted 0', emptyDeleted === 0, String(emptyDeleted));
  assert('cancelPending hasil kosong -> delete tidak dipanggil', emptyDeleteCalls.length === 0, JSON.stringify(emptyDeleteCalls));


  // --- 6. parseScheduleCancelId ---
  console.log('\n--- 6. parseScheduleCancelId ---');
  assert('parseScheduleCancelId(1) => "1"', parseScheduleCancelId(1) === '1', String(parseScheduleCancelId(1)));
  assert('parseScheduleCancelId(42) => "42"', parseScheduleCancelId(42) === '42', String(parseScheduleCancelId(42)));
  assert('parseScheduleCancelId("7") => "7"', parseScheduleCancelId('7') === '7', String(parseScheduleCancelId('7')));
  assert('parseScheduleCancelId(" 12 ") trim => "12"', parseScheduleCancelId(' 12 ') === '12', String(parseScheduleCancelId(' 12 ')));
  for (const [name, value] of [
    ['array', [1]],
    ['object', { id: 1 }],
    ['bool true', true],
    ['bool false', false],
    ['null', null],
    ['undefined', undefined],
    ['empty string', ''],
    ['whitespace', '   '],
    ['NaN', NaN],
    ['0', 0],
    ['neg', -1],
    ['float', 1.2],
    ['12.5 string', '12.5'],
    ['float number 12.5', 12.5],
    ['Infinity', Infinity],
    ['-1 string', '-1'],
  ]) {
    assert(`parseScheduleCancelId tolak ${name}`, parseScheduleCancelId(value) === null, JSON.stringify(value));
  }

  // --- 7. getSchedulePreview (batched, limit, site, overdue, kosong) ---
  console.log('\n--- 7. getSchedulePreview (payload tiruan) ---');
  const previewFindCalls: any[] = [];
  const previewPayload = {
    find: async (args: any) => {
      previewFindCalls.push(args);
      if (args.collection === 'payload-jobs') {
        if (args.page === 1) {
          return {
            docs: [
              { id: 101, waitUntil: '2000-01-01T00:00:00.000Z', input: { type: 'publish', doc: { relationTo: 'articles', value: 'a1' }, timezone: 'Asia/Jakarta' } },
              { id: 102, waitUntil: '2099-01-01T00:00:00.000Z', input: { type: 'unpublish', doc: { relationTo: 'pages', value: 'p1' }, timezone: 'Asia/Jakarta' } },
            ],
            hasNextPage: true,
          };
        }
        if (args.page === 2) {
          return {
            docs: [
              { id: 103, waitUntil: '2099-02-01T00:00:00.000Z', input: { type: 'publish', doc: { relationTo: 'articles', value: 'a2' }, timezone: 'Asia/Jakarta' } },
            ],
            hasNextPage: false,
          };
        }
        return { docs: [], hasNextPage: false };
      }
      if (args.collection === 'articles') {
        // site filter aktif: hanya a1 yang cocok situs aktif
        const ids = args?.where?.and?.[0]?.id?.in || args?.where?.id?.in || [];
        const docs = [{ id: 'a1', title: 'Artikel A1' }, { id: 'a2', title: 'Artikel A2' }].filter((d) => ids.includes(d.id));
        const filtered = args?.where?.and ? docs.filter((d) => d.id === 'a1') : docs;
        return { docs: filtered };
      }
      if (args.collection === 'pages') {
        return { docs: [{ id: 'p1', title: 'Halaman P1' }] };
      }
      return { docs: [] };
    },
  };

  const previewSite = await getSchedulePreview(previewPayload as any, { siteId: 'site-1', limit: 5 });
  assert('getSchedulePreview site filter mengembalikan item yang cocok', previewSite.length === 2, JSON.stringify(previewSite));
  assert('getSchedulePreview item pertama overdue publish', previewSite[0]?.event.type === 'publish' && previewSite[0]?.event.waitUntil.startsWith('2000-'), JSON.stringify(previewSite[0]));
  assert('getSchedulePreview item kedua page unpublish', previewSite[1]?.event.collection === 'pages' && previewSite[1]?.event.type === 'unpublish', JSON.stringify(previewSite[1]));
  assert('getSchedulePreview mengembalikan title', previewSite[0]?.title === 'Artikel A1' && previewSite[1]?.title === 'Halaman P1', JSON.stringify(previewSite));

  const jobCalls = previewFindCalls.filter((c: any) => c.collection === 'payload-jobs');
  assert('getSchedulePreview jobs query batched page+limit (bukan pagination:false universe)', jobCalls.length >= 1 && jobCalls.every((c: any) => c.pagination !== false && c.limit === 50), JSON.stringify(jobCalls.map((c: any) => ({ page: c.page, limit: c.limit, pagination: c.pagination }))));
  assert('getSchedulePreview jobs sort waitUntil', jobCalls.every((c: any) => c.sort === 'waitUntil'), JSON.stringify(jobCalls));
  assert('getSchedulePreview jobs where pending (completedAt exists false, processing false, taskSlug schedulePublish)', jobCalls[0]?.where?.and?.some((c: any) => c?.completedAt?.exists === false) && jobCalls[0]?.where?.and?.some((c: any) => c?.processing?.equals === false) && jobCalls[0]?.where?.and?.some((c: any) => c?.taskSlug?.equals === 'schedulePublish'), JSON.stringify(jobCalls[0]?.where));

  // stop saat limit tercapai
  const previewFindCalls2: any[] = [];
  const previewPayloadLimit = {
    find: async (args: any) => {
      previewFindCalls2.push(args);
      if (args.collection === 'payload-jobs') {
        return {
          docs: [
            { id: 201, waitUntil: '2099-01-01T00:00:00.000Z', input: { type: 'publish', doc: { relationTo: 'articles', value: 'x1' } } },
            { id: 202, waitUntil: '2099-01-02T00:00:00.000Z', input: { type: 'publish', doc: { relationTo: 'articles', value: 'x2' } } },
          ],
          hasNextPage: true,
        };
      }
      if (args.collection === 'articles') {
        return { docs: [{ id: 'x1', title: 'X1' }, { id: 'x2', title: 'X2' }] };
      }
      return { docs: [] };
    },
  };
  const limited = await getSchedulePreview(previewPayloadLimit as any, { limit: 1 });
  assert('getSchedulePreview stop saat limit tercapai', limited.length === 1 && limited[0]?.title === 'X1', JSON.stringify(limited));
  const jobCalls2 = previewFindCalls2.filter((c: any) => c.collection === 'payload-jobs');
  assert('getSchedulePreview limit tercapai -> tidak fetch batch jobs berikutnya', jobCalls2.length === 1, JSON.stringify(jobCalls2.map((c: any) => c.page)));

  // kosong
  const emptyPreview = await getSchedulePreview({ find: async () => ({ docs: [], hasNextPage: false }) } as any, { limit: 5 });
  assert('getSchedulePreview kosong -> []', Array.isArray(emptyPreview) && emptyPreview.length === 0, JSON.stringify(emptyPreview));
  console.log('\n========================================================================================');
  if (failed === 0) {
    console.log(`🎉 SEMUA ${passed} PENGUJIAN SCHEDULED PUBLISH LULUS (0 GAGAL)!`);
    console.log('========================================================================================\n');
    process.exit(0);
  } else {
    console.error(`❌ TERDAPAT ${failed} PENGUJIAN GAGAL DARI TOTAL ${passed + failed}!`);
    console.log('========================================================================================\n');
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('❌ GAGAL: test-schedule melempar error tak tertangani:', err);
  process.exit(1);
});

