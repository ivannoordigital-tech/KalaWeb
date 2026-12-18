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
import {
  cancelPendingScheduledEvents,
  getPendingScheduledEvents,
  getUpcomingScheduledEvents,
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
    'Event publish -> detail memuat "Terbit" dan WIB',
    publishDisplay.detail.includes('Terbit') && publishDisplay.detail.includes('WIB'),
    publishDisplay.detail,
  );

  const unpublishDisplay = deriveScheduleDisplay({ isPublished: true, event: unpublishEvent });
  assert('Event unpublish -> label Terjadwal Turun', unpublishDisplay.label === 'Terjadwal Turun', JSON.stringify(unpublishDisplay));
  assert('Event unpublish -> isScheduled true', unpublishDisplay.isScheduled === true);
  assert(
    'Event unpublish -> detail memuat "Turun" dan WIB',
    unpublishDisplay.detail.includes('Turun') && unpublishDisplay.detail.includes('WIB'),
    unpublishDisplay.detail,
  );

  const publishedDisplay = deriveScheduleDisplay({ isPublished: true, event: null });
  assert('Published tanpa event -> label Published', publishedDisplay.label === 'Published', JSON.stringify(publishedDisplay));
  assert('Published tanpa event -> isScheduled false', publishedDisplay.isScheduled === false);

  const draftDisplay = deriveScheduleDisplay({ isPublished: false, event: null });
  assert('Draft tanpa event -> label Draft', draftDisplay.label === 'Draft', JSON.stringify(draftDisplay));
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
