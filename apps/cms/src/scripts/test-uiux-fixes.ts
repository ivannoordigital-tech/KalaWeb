/**
 * Test regresi untuk perbaikan UI/UX P0:
 * - media kosong tidak boleh menyebabkan crash
 * - skor SEO 0/default tidak boleh disalahartikan sebagai skor valid
 */
import {
  getMediaDisplay,
  getMediaThumbUrl,
  hasMediaValue,
} from '../components/admin/builder/media-utils';
import {
  hasUsableSeoMetrics,
  resolveSeoScore,
} from '../lib/seo-engine/display';
import { shouldCancelScheduleOnChange } from '../utilities/scheduleLifecycle';
import { hasHeroImageInput, heroImageAltError } from '../lib/heroImageAlt';
import { seoScoreField } from '../fields/seoAuditFields';
import { buildMediaQuery } from '../lib/mediaQuery';
import { readFileSync, readdirSync } from 'node:fs';
import { Articles } from '../collections/Articles';
import { SiteSettings } from '../globals/SiteSettings';

let passed = 0;
let failed = 0;

function assert(description: string, condition: boolean) {
  if (condition) {
    console.log(`✓ LULUS: ${description}`);
    passed += 1;
  } else {
    console.error(`✗ GAGAL: ${description}`);
    failed += 1;
  }
}

console.log('\n=== Media utils (P0-02) ===');
assert('getMediaDisplay(null) tidak melempar error', getMediaDisplay(null) === '');
assert('getMediaDisplay(undefined) aman', getMediaDisplay(undefined) === '');
assert('getMediaDisplay({ alt }) memakai alt', getMediaDisplay({ alt: 'Bayi tidur' }) === 'Bayi tidur');
assert('getMediaDisplay({ filename }) memakai filename', getMediaDisplay({ filename: 'foto.webp' }) === 'foto.webp');
assert('getMediaDisplay({ id }) memakai fallback id', getMediaDisplay({ id: 7 }) === 'Media #7');
assert('getMediaDisplay("12") menjadi ID Media', getMediaDisplay('12') === 'ID Media: 12');
assert('getMediaThumbUrl(null) mengembalikan null', getMediaThumbUrl(null) === null);
assert('getMediaThumbUrl({ url }) mengembalikan url', getMediaThumbUrl({ url: '/media/a.webp' }) === '/media/a.webp');
assert('hasMediaValue(null) false', hasMediaValue(null) === false);
assert('hasMediaValue(0) true (ID media 0 tetap nilai)', hasMediaValue(0) === true);

console.log('\n=== SEO display (P0-03) ===');
const emptyMetrics = {
  titleScore: 0,
  descScore: 0,
  keywordScore: 0,
  h1Score: 0,
  altScore: 0,
  slugScore: 0,
  ogScore: 0,
  contentScore: 0,
  wordCount: 0,
};

const validMetrics = { ...emptyMetrics, titleScore: 15, descScore: 10 };

assert('metrik kosong tidak dianggap valid', hasUsableSeoMetrics(emptyMetrics) === false);
assert('metrik dengan satu nilai > 0 dianggap valid', hasUsableSeoMetrics(validMetrics) === true);
assert('skor 0 tanpa metrik menjadi null', resolveSeoScore({ seoScore: 0, metrics: emptyMetrics }) === null);
assert('skor 0 dengan metrik valid tetap 0', resolveSeoScore({ seoScore: 0, metrics: validMetrics }) === 0);
assert('skor 80 dengan metrik kosong tetap 80', resolveSeoScore({ seoScore: 80, metrics: emptyMetrics }) === 80);
assert('skor dari auditScore diprioritaskan', resolveSeoScore({ seoScore: 50, auditScore: 82 }) === 82);
assert('tanpa skor menjadi null', resolveSeoScore({}) === null);

console.log('\n=== Regresi sumber (P0-02/P0-03) ===');
const backfillSource = readFileSync(new URL('./audit-backfill.ts', import.meta.url), 'utf8');
const mediaPickerSource = readFileSync(
  new URL('../components/admin/builder/MediaPickerModal.tsx', import.meta.url),
  'utf8',
);

assert(
  'backfill menyimpan metrics audit',
  backfillSource.includes('metrics: audit.metrics'),
);
assert(
  'backfill menyimpan engineVersion audit',
  backfillSource.includes("engineVersion: audit.engineVersion || '2.1.0'"),
);
assert(
  'media picker tidak memakai nama file sebagai alt',
  !mediaPickerSource.includes("formData.append('alt', file.name"),
);
assert(
  'media picker mengirim alt melalui _payload (Payload multipart)',
  mediaPickerSource.includes("formData.append('_payload'"),
);

console.log('\n=== Config field group (P0-01) ===');

function findTab(collection: any, label: string): any | null {
  for (const field of collection?.fields || []) {
    if (field?.type === 'tabs' && Array.isArray(field.tabs)) {
      const tab = field.tabs.find((t: any) => t?.label === label);
      if (tab) return tab;
    }
  }
  return null;
}

function findField(fields: any[] | undefined, name: string): any | null {
  for (const field of fields || []) {
    if (field?.name === name) return field;
    if (Array.isArray(field?.fields)) {
      const nested = findField(field.fields, name);
      if (nested) return nested;
    }
    if (Array.isArray(field?.tabs)) {
      for (const tab of field.tabs) {
        const nested = findField(tab?.fields, name);
        if (nested) return nested;
      }
    }
  }
  return null;
}

const articleSeoGroup = findField(Articles.fields as any[], 'seo');
const analyticsGroup = findField(SiteSettings.fields as any[], 'analytics');

assert('config Artikel memiliki group seo', Boolean(articleSeoGroup));
assert(
  'group seo memiliki field anak',
  Array.isArray(articleSeoGroup?.fields) && articleSeoGroup.fields.length > 0,
);
assert(
  'group seo memiliki metaTitle',
  Boolean(findField(articleSeoGroup?.fields, 'metaTitle')),
);
assert('config SiteSettings memiliki group analytics', Boolean(analyticsGroup));
assert(
  'group analytics memiliki field anak',
  Array.isArray(analyticsGroup?.fields) && analyticsGroup.fields.length > 0,
);

console.log('\n=== Schedule lifecycle (Fase 1) ===');

const trashEnteredRest = shouldCancelScheduleOnChange({
  doc: { deletedAt: '2026-12-18T00:00:00.000Z', _status: 'draft' },
  previousDoc: { deletedAt: null, _status: 'draft' },
  req: { payloadAPI: 'REST', query: {} },
});
assert('trash masuk (REST) -> batalkan jadwal', trashEnteredRest.cancel === true && trashEnteredRest.reason === 'entered-trash');

const trashEnteredLocal = shouldCancelScheduleOnChange({
  doc: { deletedAt: '2026-12-18T00:00:00.000Z', _status: 'published' },
  previousDoc: { deletedAt: null, _status: 'published' },
  req: { payloadAPI: 'local', query: {} },
});
assert('trash masuk (local) -> batalkan jadwal', trashEnteredLocal.cancel === true && trashEnteredLocal.reason === 'entered-trash');

const restoreCase = shouldCancelScheduleOnChange({
  doc: { deletedAt: null, _status: 'draft' },
  previousDoc: { deletedAt: '2026-12-18T00:00:00.000Z', _status: 'draft' },
  req: { payloadAPI: 'REST', query: {} },
});
assert('restore dari sampah -> tidak batalkan jadwal', restoreCase.cancel === false && restoreCase.reason === null);

const publishTransition = shouldCancelScheduleOnChange({
  doc: { deletedAt: null, _status: 'published' },
  previousDoc: { deletedAt: null, _status: 'draft' },
  req: { payloadAPI: 'REST', query: {} },
});
assert('publish (REST, transisi nyata) -> batalkan jadwal', publishTransition.cancel === true && publishTransition.reason === 'status-transition');

const autosaveCase = shouldCancelScheduleOnChange({
  doc: { deletedAt: null, _status: 'draft' },
  previousDoc: { deletedAt: null, _status: 'published' },
  req: { payloadAPI: 'REST', query: { draft: true } },
});
assert('autosave draft -> tidak batalkan jadwal', autosaveCase.cancel === false);

const localTransition = shouldCancelScheduleOnChange({
  doc: { deletedAt: null, _status: 'published' },
  previousDoc: { deletedAt: null, _status: 'draft' },
  req: { payloadAPI: 'local', query: {} },
});
assert('transisi status local (bukan trash) -> tidak batalkan jadwal', localTransition.cancel === false);

console.log('\n=== Regresi sumber (Fase 1) ===');
const articleListSource = readFileSync(
  new URL('../components/admin/ArticleListView.tsx', import.meta.url),
  'utf8',
);
const scheduleEndpointSource = readFileSync(
  new URL('../endpoints/schedule.ts', import.meta.url),
  'utf8',
);

assert(
  'ArticleListView tidak memakai window.confirm',
  !articleListSource.includes('window.confirm'),
);
assert(
  'ArticleListView trash memakai PATCH deletedAt (bukan DELETE biasa)',
  articleListSource.includes("method: 'PATCH'") && articleListSource.includes('deletedAt: new Date().toISOString()'),
);
assert(
  'ArticleListView punya aksi permanen dengan ?trash=true',
  articleListSource.includes('?trash=true') && articleListSource.includes("method: 'DELETE'"),
);
assert(
  'ArticleListView punya mode Sampah (?view=trash / trash=true)',
  articleListSource.includes("view', 'trash'") && articleListSource.includes("params.set('trash', 'true')"),
);
assert(
  'endpoint articles-admin-list mendukung param trash',
  scheduleEndpointSource.includes('trashParam') && scheduleEndpointSource.includes('trashOnly') && scheduleEndpointSource.includes('deletedAt'),
);


console.log('\n=== Hero image alt helper (Fase 2) ===');
assert(
  'tanpa gambar & alt kosong -> tidak wajib (null)',
  heroImageAltError({ heroImage: null, heroImageUrlFallback: '', heroImageAlt: '' }) === null,
);
assert(
  'upload id tanpa alt -> pesan wajib',
  heroImageAltError({ heroImage: 'media-123', heroImageAlt: '' }) === 'Alt text wajib diisi bila Foto Sampul Utama atau URL Fallback diisi.',
);
assert(
  'upload object id tanpa alt -> pesan wajib',
  heroImageAltError({ heroImage: { id: 'media-obj' }, heroImageAlt: '' }) === 'Alt text wajib diisi bila Foto Sampul Utama atau URL Fallback diisi.',
);
assert(
  'upload object value tanpa alt -> pesan wajib',
  heroImageAltError({ heroImage: { value: 'media-val' }, heroImageAlt: '   ' }) === 'Alt text wajib diisi bila Foto Sampul Utama atau URL Fallback diisi.',
);
assert(
  'fallback saja tanpa alt -> pesan wajib',
  heroImageAltError({ heroImage: null, heroImageUrlFallback: '/images/blog/bayi-kolik.svg', heroImageAlt: '' }) === 'Alt text wajib diisi bila Foto Sampul Utama atau URL Fallback diisi.',
);
assert(
  'alt terisi saat ada gambar -> null',
  heroImageAltError({ heroImage: { id: 'media-obj' }, heroImageAlt: 'Bidan memijat bayi' }) === null,
);
assert(
  'upload string kosong -> tidak wajib (null)',
  hasHeroImageInput({ heroImage: '', heroImageUrlFallback: '' }) === false &&
    heroImageAltError({ heroImage: '', heroImageUrlFallback: '', heroImageAlt: '' }) === null,
);

console.log('\n=== Regresi config (Fase 2) ===');
const articleHeroAltField = findField(findTab(Articles, 'Konten Artikel')?.fields, 'heroImageAlt');
assert('Articles heroImageAlt.required !== true', (articleHeroAltField as any)?.required !== true);
assert('Articles heroImageAlt punya validate function', typeof (articleHeroAltField as any)?.validate === 'function');
assert('seoScoreField.defaultValue === undefined', (seoScoreField as any)?.defaultValue === undefined);

const articleRootFields = (Articles.fields || []) as any[];
const siteIndex = articleRootFields.findIndex((f) => f?.name === 'site');
const categoryIndex = articleRootFields.findIndex((f) => f?.name === 'category');
const slugIndex = articleRootFields.findIndex((f) => f?.name === 'slug');
const categoryField = articleRootFields[categoryIndex];
const categoryAfterInput = categoryField?.admin?.components?.afterInput || [];
assert('sidebar: category tepat setelah site', siteIndex >= 0 && categoryIndex === siteIndex + 1);
assert('sidebar: slug setelah category (panel dipindah ke puncak)', categoryIndex >= 0 && slugIndex === categoryIndex + 1);
assert(
  'sidebar: afterInput category memuat PublishChecklist/WhyLive/OneClickRollback',
  categoryAfterInput.includes('/components/admin/PublishChecklistPanel#PublishChecklistPanel') &&
    categoryAfterInput.includes('/components/admin/WhyLivePanel#WhyLivePanel') &&
    categoryAfterInput.includes('/components/admin/OneClickRollbackButton#OneClickRollbackButton'),
);

const loyaltyCollapsible = articleRootFields.find((f) => f?.type === 'collapsible' && f?.label === 'Khusus Loyalty');
const loyaltyFieldNames = (loyaltyCollapsible?.fields || []).map((f: any) => f?.name);
assert('sidebar: loyalty dibungkus collapsible Khusus Loyalty', Boolean(loyaltyCollapsible));
assert('sidebar: collapsible loyalty initCollapsed true', loyaltyCollapsible?.admin?.initCollapsed === true);
assert('sidebar: collapsible loyalty di sidebar', loyaltyCollapsible?.admin?.position === 'sidebar');
assert(
  'sidebar: field loyalty tetap ada (nama tidak berubah)',
  loyaltyFieldNames.includes('showInLoyaltyGuidance') &&
    loyaltyFieldNames.includes('minAgeMonths') &&
    loyaltyFieldNames.includes('maxAgeMonths') &&
    loyaltyFieldNames.includes('targetMomStage'),
);

console.log('\n=== Fase 3: capability (client-safe) ===');
const { roleHasCapability, CAPABILITY_ROLES, canUploadMedia } = await import('../access/capabilities');
const { hasSeoAttention } = await import('../lib/seo-engine/attention');

const allRoles = ['superadmin', 'operator', 'author', 'seo', 'midwife_coordinator', 'marketing', 'automation'] as const;
const expectRole = (cap: any, role: string, expected: boolean) =>
  assert(`${String(cap)}:${role}=${expected}`, roleHasCapability(role, cap) === expected);

// manageArticles: SA/author/seo/operator/automation
for (const r of allRoles) expectRole('manageArticles', r, ['superadmin','author','seo','operator','automation'].includes(r));
// managePages: SA/operator/marketing/seo
for (const r of allRoles) expectRole('managePages', r, ['superadmin','operator','marketing','seo'].includes(r));
// manageSites / retryDeploy / rollback: SA/operator
for (const cap of ['manageSites', 'retryDeploy', 'rollback'] as const) {
  for (const r of allRoles) expectRole(cap, r, ['superadmin','operator'].includes(r));
}
// manageSiteSettings: SA/operator/marketing (tanpa seo)
for (const r of allRoles) expectRole('manageSiteSettings', r, ['superadmin','operator','marketing'].includes(r));
// manageRedirects: SA/operator/marketing (tanpa seo) - seo TIDAK boleh
for (const r of allRoles) expectRole('manageRedirects', r, ['superadmin','operator','marketing'].includes(r));
expectRole('manageRedirects', 'seo', false);
// Services/Areas/FAQ: SA/operator/seo
for (const cap of ['manageServices','manageAreas','manageFAQ'] as const) {
  for (const r of allRoles) expectRole(cap, r, ['superadmin','operator','seo'].includes(r));
}
// Midwives/Testimonials: SA/operator/midwife_coordinator/seo
for (const cap of ['manageMidwives','manageTestimonials'] as const) {
  for (const r of allRoles) expectRole(cap, r, ['superadmin','operator','midwife_coordinator','seo'].includes(r));
}

// canUploadMedia Boolean(role) pertahankan
assert('canUploadMedia(superadmin)=true', canUploadMedia('superadmin') === true);
assert('canUploadMedia(author)=true', canUploadMedia('author') === true);
assert('canUploadMedia(null)=false', canUploadMedia(null) === false);
assert('canUploadMedia(undefined)=false', canUploadMedia(undefined) === false);
assert('canUploadMedia(unknown string)=true (Boolean(role) dipertahankan)', canUploadMedia('random') === true);
assert('roleHasCapability menerima objek user {role}', roleHasCapability({ role: 'operator' }, 'manageSites') === true);
assert('roleHasCapability menolak null', roleHasCapability(null, 'manageArticles') === false);

console.log('\n=== Fase 3: hasSeoAttention ===');
assert('issues>0 => perhatian', hasSeoAttention({ score: 100, issues: [{ code: 'x' }] }) === true);
assert('score<80 & issues kosong => perhatian', hasSeoAttention({ score: 79, issues: [] }) === true);
assert('score==80 & issues kosong => aman', hasSeoAttention({ score: 80, issues: [] }) === false);
assert('score null & issues kosong => aman', hasSeoAttention({ score: null, issues: [] }) === false);
assert('score undefined & no issues => aman', hasSeoAttention({ score: undefined, issues: undefined }) === false);
assert('score 60 & issues kosong => perhatian', hasSeoAttention({ score: 60, issues: [] }) === true);
assert('score 0 & issues kosong => perhatian (skor ada < 80)', hasSeoAttention({ score: 0, issues: [] }) === true);

console.log('\n=== Fase 3: regresi source ===');
const dashboardSource = readFileSync(new URL('../components/admin/CustomDashboard.tsx', import.meta.url), 'utf8');
const siteSwitcherSource = readFileSync(new URL('../components/admin/SiteSwitcher.tsx', import.meta.url), 'utf8');
const deployRetrySource = readFileSync(new URL('../components/admin/DeployRetryButton.tsx', import.meta.url), 'utf8');
const rollbackSource = readFileSync(new URL('../components/admin/OneClickRollbackButton.tsx', import.meta.url), 'utf8');
const articleListSource2 = readFileSync(new URL('../components/admin/ArticleListView.tsx', import.meta.url), 'utf8');
const scheduleEndpointSource2 = readFileSync(new URL('../endpoints/schedule.ts', import.meta.url), 'utf8');
const redirectsSource = readFileSync(new URL('../collections/Redirects.ts', import.meta.url), 'utf8');
const sitesSource = readFileSync(new URL('../collections/Sites.ts', import.meta.url), 'utf8');
const usersSource = readFileSync(new URL('../collections/Users.ts', import.meta.url), 'utf8');

assert('dashboard pakai roleHasCapability (tanpa gate inline role===...)', dashboardSource.includes("roleHasCapability(user, 'manageArticles')") && dashboardSource.includes("roleHasCapability(user, 'managePages')") && dashboardSource.includes("roleHasCapability(user, 'manageMidwives')"));
assert('dashboard tidak punya gate inline role === superadmin untuk createArticles', !dashboardSource.includes("const canCreateArticles = role === 'superadmin'"));
assert('dashboard pakai hasSeoAttention', dashboardSource.includes('hasSeoAttention('));
assert('dashboard link artikel seoAttention=1', dashboardSource.includes('/admin/collections/articles?seoAttention=1'));
assert('dashboard link pages seoAttention=1 (setara definisi endpoint)', dashboardSource.includes('/admin/collections/pages?seoAttention=1'));
assert('dashboard kartu belum terbit pakai count unpublished', dashboardSource.includes("articleUnpublishedCount") && dashboardSource.includes("pageUnpublishedCount") && dashboardSource.includes("status=unpublished"));
assert('dashboard label sampel jujur (sampel 50)', dashboardSource.includes('konten terbaru (sampel 50)'));

assert('SiteSwitcher pakai roleHasCapability manageSites', siteSwitcherSource.includes("roleHasCapability(user, 'manageSites')"));
assert('SiteSwitcher sembunyikan tambah website bila tak berhak', siteSwitcherSource.includes("canManageSites ? <option value=\"__add\">+ Tambah website</option> : null"));
assert('DeployRetryButton gate retryDeploy', deployRetrySource.includes("roleHasCapability(user, 'retryDeploy')") && deployRetrySource.includes('if (!canRetryDeploy) return null'));
assert('RollbackButton gate rollback', rollbackSource.includes("roleHasCapability(user, 'rollback')") && rollbackSource.includes("if (!roleHasCapability(user, 'rollback'))"));

assert('ArticleListView baca/param seoAttention', articleListSource2.includes("seoAttentionParam") && articleListSource2.includes("params.set('seoAttention', '1')") && articleListSource2.includes('Perlu perhatian SEO'));
assert('ArticleListView ada opsi Belum terbit', articleListSource2.includes('value="unpublished"') && articleListSource2.includes('Belum terbit'));
assert('ArticleListView empty state filter aktif + reset', articleListSource2.includes('Tidak ada artikel yang cocok. Coba hapus filter.') && articleListSource2.includes('Reset filter') && articleListSource2.includes('clearFilters'));
assert('ArticleListView empty state kosong + CTA buat', articleListSource2.includes('Belum ada artikel.') && articleListSource2.includes('Buat Artikel'));

assert('endpoint validasi seoAttention 1/0/true/false', scheduleEndpointSource2.includes("seoAttentionParam") && scheduleEndpointSource2.includes("['1', '0', 'true', 'false']"));
assert('endpoint filter hasSeoAttention', scheduleEndpointSource2.includes('hasSeoAttention({ score, issues })'));
assert('endpoint status unpublished diterima', scheduleEndpointSource2.includes("'unpublished'") && scheduleEndpointSource2.includes("!r._publishedDisplay"));
assert('endpoint search multi-field OR', scheduleEndpointSource2.includes("{ title: { contains: q } }") && scheduleEndpointSource2.includes("{ slug: { contains: q } }") && scheduleEndpointSource2.includes("{ author: { contains: q } }") && scheduleEndpointSource2.includes("{ tags: { contains: q } }") && scheduleEndpointSource2.includes("{ category: { contains: q } }"));

assert('Redirects hidden pakai manageRedirects', redirectsSource.includes("roleHasCapability(user, 'manageRedirects')") && !redirectsSource.includes("role === 'author' || role === 'midwife_coordinator'"));
assert('Redirects access pakai manageRedirects', redirectsSource.includes('canManageRedirects'));
assert('Sites hidden pakai manageSites', sitesSource.includes("hidden: ({ user }) => !roleHasCapability(user, 'manageSites')"));
assert('Users label SEO tanpa Redirects', !usersSource.includes('Optimasi Metadata & Redirects') && usersSource.includes('SEO Specialist (Optimasi Metadata & Konten SEO)'));

console.log('\n=== Fase 4: formDirtyStore ===');
const dirtyStore = await import('../lib/formDirtyStore');
dirtyStore.setFormDirty(false);
assert('dirty store awal false', dirtyStore.getFormDirtySnapshot() === false);
assert('dirty store server snapshot false', dirtyStore.getFormDirtyServerSnapshot() === false);
let dirtySeen: boolean | null = null;
const unsubDirty = dirtyStore.subscribeFormDirty(() => { dirtySeen = dirtyStore.getFormDirtySnapshot(); });
dirtyStore.setFormDirty(true);
assert('dirty store set true -> snapshot true', dirtyStore.getFormDirtySnapshot() === true);
assert('dirty store listener terpanggil', dirtySeen === true);
const seenBefore = dirtySeen;
dirtyStore.setFormDirty(true);
assert('dirty store set sama tidak memicu listener ulang', dirtySeen === seenBefore);
dirtyStore.setFormDirty(false);
assert('dirty store kembali false', dirtyStore.getFormDirtySnapshot() === false);
unsubDirty();
dirtyStore.setFormDirty(false);

console.log('\n=== Fase 4: validateRollbackRequest ===');
const { validateRollbackRequest } = await import('../lib/rollbackRequest');
assert('preview true -> mode preview', validateRollbackRequest({ preview: true }).mode === 'preview');
assert('preview true abaikan versionId/confirm', validateRollbackRequest({ preview: true, versionId: 9, confirm: false }).mode === 'preview');
for (const bad of [undefined, null, 0, -1, 1.2, '0', '-1', 'abc', '', '1.2', {}, []]) {
  const r = validateRollbackRequest({ versionId: bad, confirm: true });
  assert("versionId invalid (${JSON.stringify(bad)}) -> invalid", r.mode === 'invalid');
}
assert('versionId valid tapi confirm bukan true -> invalid', validateRollbackRequest({ versionId: 12, confirm: false }).mode === 'invalid');
assert('versionId valid tapi confirm hilang -> invalid', validateRollbackRequest({ versionId: 12 }).mode === 'invalid');
const okNum = validateRollbackRequest({ versionId: 12, confirm: true });
assert('versionId number + confirm true -> execute', okNum.mode === 'execute' && (okNum as any).versionId === 12);
const okStr = validateRollbackRequest({ versionId: '34', confirm: true });
assert('versionId string numerik + confirm true -> execute', okStr.mode === 'execute' && (okStr as any).versionId === '34');
assert('body kosong -> invalid', validateRollbackRequest({}).mode === 'invalid');
assert('body bukan object -> invalid', validateRollbackRequest(null).mode === 'invalid');

console.log('\n=== Fase 4: regresi source ===');
const publishChecklistSource = readFileSync(new URL('../components/admin/PublishChecklistPanel.tsx', import.meta.url), 'utf8');
const sectionTreeSource = readFileSync(new URL('../components/admin/builder/SectionTree.tsx', import.meta.url), 'utf8');
const siteSwitcherSource4 = readFileSync(new URL('../components/admin/SiteSwitcher.tsx', import.meta.url), 'utf8');
const rollbackButtonSource = readFileSync(new URL('../components/admin/OneClickRollbackButton.tsx', import.meta.url), 'utf8');
const operationsSource = readFileSync(new URL('../endpoints/operations.ts', import.meta.url), 'utf8');
const dirtyBridgeSource = readFileSync(new URL('../components/admin/DirtyStateBridge.tsx', import.meta.url), 'utf8');
const payloadConfigSource = readFileSync(new URL('../payload.config.ts', import.meta.url), 'utf8');

assert('PublishChecklistPanel pakai Dialog bersama', publishChecklistSource.includes("from './Dialog'") && publishChecklistSource.includes('<Dialog'));
assert('PublishChecklistPanel tidak punya modal backdrop manual', !publishChecklistSource.includes("rgba(15, 23, 42, 0.55)") && !publishChecklistSource.includes("position: 'fixed'"));
assert('SectionTree pakai ConfirmDialog', sectionTreeSource.includes("ConfirmDialog") && sectionTreeSource.includes('Hapus Bagian'));
assert('SectionTree tidak pakai confirm() native', !sectionTreeSource.includes('confirm('));
assert('SectionTree set pendingDelete saat hapus', sectionTreeSource.includes('setPendingDelete({ id: blockId, label })'));

assert('SiteSwitcher pakai formDirtyStore useSyncExternalStore', siteSwitcherSource4.includes('useSyncExternalStore') && siteSwitcherSource4.includes('subscribeFormDirty') && siteSwitcherSource4.includes('getFormDirtySnapshot'));
assert('SiteSwitcher tampilkan konfirmasi ganti situs', siteSwitcherSource4.includes('Ganti situs tanpa menyimpan?') && siteSwitcherSource4.includes('Buang Perubahan & Ganti Situs'));
assert('SiteSwitcher ada state error loading kosong', siteSwitcherSource4.includes('Gagal memuat daftar situs.') && siteSwitcherSource4.includes('Coba lagi') && siteSwitcherSource4.includes('Belum ada situs.') && siteSwitcherSource4.includes('Memuat situs'));
assert('SiteSwitcher tidak navigasi saat dirty (pendingValue)', siteSwitcherSource4.includes('setPendingValue(value)'));

assert('DirtyStateBridge pakai useFormModified', dirtyBridgeSource.includes("useFormModified") && dirtyBridgeSource.includes('setFormDirty'));
const collectionsSeg = payloadConfigSource.slice(payloadConfigSource.indexOf('collections: (() => {'), payloadConfigSource.indexOf('globals: (() => {'));
const globalsSeg = payloadConfigSource.slice(payloadConfigSource.indexOf('globals: (() => {'), payloadConfigSource.indexOf('i18n:'));
assert('payload.config collections pasang DirtyStateBridge di edit.beforeDocumentControls', collectionsSeg.includes("edit: {") && collectionsSeg.includes('beforeDocumentControls') && collectionsSeg.includes('/components/admin/DirtyStateBridge#DirtyStateBridge'));
assert('payload.config globals pasang DirtyStateBridge di elements.beforeDocumentControls', globalsSeg.includes("elements: {") && globalsSeg.includes('beforeDocumentControls') && globalsSeg.includes('/components/admin/DirtyStateBridge#DirtyStateBridge') && !globalsSeg.includes("edit: {"));

assert('RollbackButton label baru', rollbackButtonSource.includes('Pulihkan Versi Sebelumnya…'));
assert('RollbackButton minta preview dulu', rollbackButtonSource.includes('preview: true') && rollbackButtonSource.includes("requestPreview"));
assert('RollbackButton konfirmasi sebelum eksekusi', rollbackButtonSource.includes('Pulihkan & Deploy') && rollbackButtonSource.includes('confirm: true'));
assert('RollbackButton tidak auto-reload', !rollbackButtonSource.includes('window.location.reload(), 1200') && !rollbackButtonSource.includes('setTimeout(() => window.location.reload()'));
assert('RollbackButton ada tombol muat ulang manual', rollbackButtonSource.includes('Muat Ulang Halaman'));

assert('operations pakai validateRollbackRequest', operationsSource.includes('validateRollbackRequest') && operationsSource.includes("request.mode === 'preview'"));
assert('operations punya resolveRollbackTarget', operationsSource.includes('export function resolveRollbackTarget'));
assert('operations preview return summary tanpa restore', operationsSource.includes('preview: true') && operationsSource.includes('summary: buildRollbackSummary(target)'));
assert('operations eksekusi verifikasi versi milik dokumen', operationsSource.includes('parent: { equals: id }') && operationsSource.includes('id: { equals: request.versionId }'));
assert('operations eksekusi restore + deploy', operationsSource.includes('restoreVersion') && operationsSource.includes('triggerCloudflareDeploy'));

console.log('\n=== Fase 4: grep native confirm admin ===');
const adminTsx = ['ArticleListView.tsx','CustomDashboard.tsx','DeployRetryButton.tsx','OneClickRollbackButton.tsx','PublishChecklistPanel.tsx','SeoPanelField.tsx','SiteSwitcher.tsx','ConfirmDialog.tsx','Dialog.tsx','DirtyStateBridge.tsx','builder/SectionTree.tsx','builder/useFocusTrap.ts','useFocusTrap.ts','builder/AddSectionMenu.tsx','builder/BuilderCanvas.tsx','builder/BuilderHeader.tsx','builder/BuilderSettingsPanel.tsx','builder/BuilderSidebar.tsx','builder/RowPropertiesPanel.tsx','builder/SectionPropertiesPanel.tsx','builder/SectionRenderer.tsx','builder/SortableSection.tsx','builder/VisualBuilder.tsx','builder/blocks/InnerBlocks.tsx','builder/properties/ArrayProperty.tsx','builder/properties/GroupProperty.tsx','builder/properties/MediaProperty.tsx','builder/properties/PropertyRenderer.tsx','builder/properties/RichTextProperty.tsx','builder/properties/SelectProperty.tsx','builder/properties/TextProperty.tsx','builder/properties/ToggleProperty.tsx','MediaPickerModal.tsx','MediaSeoField.tsx','PublishSettingsPanel.tsx','WhyLivePanel.tsx'];
let confirmHits: string[] = [];
for (const rel of adminTsx) {
  try {
    const src = readFileSync(new URL(`../components/admin/${rel}`, import.meta.url), 'utf8');
    const lines = src.split(/\r?\n/);
    lines.forEach((line, i) => {
      if (/\bwindow\.confirm\b/.test(line) || /(?<![A-Za-z])confirm\(/.test(line)) {
        confirmHits.push(`${rel}:${i + 1}:${line.trim()}`);
      }
    });
  } catch {
    // file may not exist in this tree; ignore
  }
}
assert('tidak ada window.confirm/confirm() native di admin tsx', confirmHits.length === 0);
if (confirmHits.length > 0) console.error(confirmHits.join('\n'));


console.log('\n=== Fase 5: buildMediaQuery (murni) ===');
{
  const qOnly = buildMediaQuery({ query: 'bayi', page: 2, limit: 30 });
  const qp = new URLSearchParams(qOnly);
  assert('buildMediaQuery query set sort -createdAt', qp.get('sort') === '-createdAt');
  assert('buildMediaQuery query set limit/page', qp.get('limit') === '30' && qp.get('page') === '2');
  assert('buildMediaQuery query pakai and[0][or][0] alt contains', qp.get('where[and][0][or][0][alt][contains]') === 'bayi');
  assert('buildMediaQuery query pakai and[0][or][1] filename contains', qp.get('where[and][0][or][1][filename][contains]') === 'bayi');
  assert('buildMediaQuery query pakai and[0][or][2] tags contains', qp.get('where[and][0][or][2][tags][contains]') === 'bayi');
  assert('buildMediaQuery query-only tidak pakai folder equals', qp.get('where[and][1][folder][equals]') === null);

  const qFolder = new URLSearchParams(buildMediaQuery({ query: 'bayi', folder: 'baby-newborn', page: 1, limit: 10 }));
  assert('buildMediaQuery query+folder tetap pakai and[0][or] alt', qFolder.get('where[and][0][or][0][alt][contains]') === 'bayi');
  assert('buildMediaQuery query+folder pakai and[1][folder][equals]', qFolder.get('where[and][1][folder][equals]') === 'baby-newborn');

  const fOnly = new URLSearchParams(buildMediaQuery({ folder: 'documents', page: 1, limit: 30 }));
  assert('buildMediaQuery folder-only pakai where[folder][equals]', fOnly.get('where[folder][equals]') === 'documents');
  assert('buildMediaQuery folder-only tidak pakai or', fOnly.get('where[or][0][alt][contains]') === null);

  const empty = new URLSearchParams(buildMediaQuery({ query: '   ', folder: '', page: 1, limit: 30 }));
  assert('buildMediaQuery kosong tanpa where', empty.get('where[folder][equals]') === null && empty.get('where[and][0][or][0][alt][contains]') === null);
  assert('buildMediaQuery kosong tetap sort -createdAt', empty.get('sort') === '-createdAt');
}

console.log('\n=== Fase 5: source checks (badge/pages/media) ===');
{
  const badge = readFileSync(new URL('../components/admin/ScheduleBadge.tsx', import.meta.url), 'utf8');
  assert('ScheduleBadge pakai deriveScheduleDisplay', badge.includes('deriveScheduleDisplay'));
  assert('ScheduleBadge dukung showDetail', badge.includes('showDetail') && badge.includes('info.detail'));
  assert('ScheduleBadge pakai CSS var token/fallback', badge.includes('var(--theme-'));

  const builder = readFileSync(new URL('../components/admin/builder/BuilderField.tsx', import.meta.url), 'utf8');
  assert('BuilderField import ScheduleBadge', builder.includes("import { ScheduleBadge } from '../ScheduleBadge'"));
  assert('BuilderField fetch schedule-status pages', builder.includes('/api/schedule-status?collection=pages'));
  assert('BuilderField render ScheduleBadge showDetail', builder.includes('<ScheduleBadge isPublished={status === \'published\'} event={pendingEvent} showDetail />'));

  const pagesList = readFileSync(new URL('../components/admin/PagesListView.tsx', import.meta.url), 'utf8');
  assert('PagesListView ada judul Semua Halaman', pagesList.includes('Semua Halaman'));
  assert('PagesListView ada filter status unpublished', pagesList.includes("value=\"unpublished\"") || pagesList.includes("value='unpublished'"));
  assert('PagesListView mapping legacy where[_status][not_equals]=published', pagesList.includes('where[_status][not_equals]'));
  assert('PagesListView mapping legacy where[seoScore][less_than]=80', pagesList.includes('where[seoScore][less_than]'));
  assert('PagesListView pakai endpoint pages-admin-list', pagesList.includes('/api/pages-admin-list'));
  assert('PagesListView punya aksi Batalkan Jadwal', pagesList.includes('Batalkan Jadwal'));
  assert('PagesListView pakai ConfirmDialog', pagesList.includes('ConfirmDialog'));
  assert('PagesListView tampilkan ScheduleBadge', pagesList.includes('ScheduleBadge'));

  const pagesCollection = readFileSync(new URL('../collections/Pages.ts', import.meta.url), 'utf8');
  assert('Pages.ts pasang views.list PagesListView', pagesCollection.includes("Component: '/components/admin/PagesListView#PagesListView'"));
  assert('Pages.ts pertahankan beforeList SiteContextBanner', pagesCollection.includes("beforeList: ['/components/admin/SiteContextBanner#SiteContextBanner']"));

  const mediaPicker = readFileSync(new URL('../components/admin/builder/MediaPickerModal.tsx', import.meta.url), 'utf8');
  assert('MediaPicker debounce 300ms', mediaPicker.includes('300'));
  assert('MediaPicker pakai AbortController', mediaPicker.includes('AbortController'));
  assert('MediaPicker ada Muat lebih banyak', mediaPicker.includes('Muat lebih banyak'));
  assert('MediaPicker placeholder alt/nama/tag', mediaPicker.includes('Cari alt, nama file, atau tag'));
  assert('MediaPicker select folder aria-label', mediaPicker.includes('aria-label="Filter folder media"'));
  assert('MediaPicker tampilkan folder label', mediaPicker.includes('folderLabel'));
  assert('MediaPicker empty filter vs belum ada', mediaPicker.includes('Tidak ada media yang cocok dengan filter') && mediaPicker.includes('Belum ada media ditemukan'));
  assert('MediaPicker upload tetap pakai _payload', mediaPicker.includes("formData.append('_payload'"));
  assert('MediaPicker upload tetap validasi alt', mediaPicker.includes('Alt text wajib diisi'));

  const mediaTs = readFileSync(new URL('../collections/Media.ts', import.meta.url), 'utf8');
  assert('Media.ts pakai MEDIA_FOLDER_OPTIONS', mediaTs.includes('MEDIA_FOLDER_OPTIONS'));
  assert('Media.ts options pakai konstanta spread', mediaTs.includes('options: [...MEDIA_FOLDER_OPTIONS]'));

  const sched = readFileSync(new URL('../endpoints/schedule.ts', import.meta.url), 'utf8');
  assert('schedule.ts punya endpoint pages-admin-list', sched.includes("path: '/pages-admin-list'"));
  assert('schedule-cancel pakai parseScheduleCancelId', sched.includes('parseScheduleCancelId'));
}
console.log('\n=== Fase 7: builder typography guard (9/10/11px) ===');
{
  const builderDir = new URL('../components/admin/builder/', import.meta.url);
  const builderFiles = readdirSync(builderDir).filter((name) => /\.(ts|tsx)$/.test(name)).sort();
  const smallTextPattern = /text-\[(9|10|11)px\]/g;

  for (const name of builderFiles) {
    const source = readFileSync(new URL(name, builderDir), 'utf8');
    const matches = source.match(smallTextPattern) || [];
    assert(`builder/${name} bebas text-[9/10/11px]`, matches.length === 0);
  }

  // Sanity: guard membaca inventaris aktual (bukan daftar kosong)
  assert('guard Fase 7 memeriksa setidaknya 10 file builder', builderFiles.length >= 10);
}


console.log('\n=== Fase 8: glosarium status, nav Dasbor, label admin ===');
{
  const scheduleDisplay = readFileSync(new URL('../lib/scheduleDisplay.ts', import.meta.url), 'utf8');
  assert('scheduleDisplay punya STATUS_GLOSSARY', scheduleDisplay.includes('export const STATUS_GLOSSARY'));
  assert('STATUS_GLOSSARY draft=Draf published=Terbit', scheduleDisplay.includes("draft: 'Draf'") && scheduleDisplay.includes("published: 'Terbit'"));
  assert('STATUS_GLOSSARY scheduled/overdue/inactive lengkap', scheduleDisplay.includes("scheduledPublish: 'Terjadwal'") && scheduleDisplay.includes("scheduledUnpublish: 'Terjadwal Turun'") && scheduleDisplay.includes("overduePublish: 'Terjadwal (Lewat)'") && scheduleDisplay.includes("overdueUnpublish: 'Terjadwal Turun (Lewat)'") && scheduleDisplay.includes("inactive: 'Nonaktif'"));
  assert('deriveScheduleDisplay pakai STATUS_GLOSSARY', scheduleDisplay.includes('STATUS_GLOSSARY.overduePublish') && scheduleDisplay.includes('STATUS_GLOSSARY.scheduledPublish') && scheduleDisplay.includes('STATUS_GLOSSARY.overdueUnpublish') && scheduleDisplay.includes('STATUS_GLOSSARY.scheduledUnpublish') && scheduleDisplay.includes('STATUS_GLOSSARY.published') && scheduleDisplay.includes('STATUS_GLOSSARY.draft'));

  const articleList = readFileSync(new URL('../components/admin/ArticleListView.tsx', import.meta.url), 'utf8');
  assert('ArticleList header Judul/Penulis/Kategori/Tag/Tanggal Terbit', articleList.includes('<th>Judul</th>') && articleList.includes('>Penulis<') && articleList.includes('>Kategori<') && articleList.includes('>Tag<') && articleList.includes('>Tanggal Terbit<'));
  assert('ArticleList aksi Edit Cepat', articleList.includes('Edit Cepat'));
  assert('ArticleList aksi Duplikat', articleList.includes('Duplikat'));
  assert('ArticleList aksi Batal', articleList.includes('Batal'));
  assert('ArticleList aksi Simpan', articleList.includes(": 'Simpan'"));
  assert('ArticleList label Diperbarui', articleList.includes('Diperbarui'));
  assert('ArticleList filter label Draf/Terbit nilai tetap', articleList.includes('<option value="draft">Draf</option>') && articleList.includes('<option value="published">Terbit</option>'));
  assert('ArticleList tidak ada label Inggris Draft/Published pada option', !articleList.includes('<option value="draft">Draft</option>') && !articleList.includes('<option value="published">Published</option>'));

  const config = readFileSync(new URL('../payload.config.ts', import.meta.url), 'utf8');
  assert('payload.config beforeNavLinks punya DashboardNavLink + SiteSwitcher', config.includes("/components/admin/DashboardNavLink#DashboardNavLink") && config.includes("/components/admin/SiteSwitcher#SiteSwitcher"));
  const importMap = readFileSync(new URL('../app/(payload)/admin/importMap.js', import.meta.url), 'utf8');
  assert('importMap memuat DashboardNavLink', importMap.includes('DashboardNavLink'));

  const nav = readFileSync(new URL('../components/admin/DashboardNavLink.tsx', import.meta.url), 'utf8');
  assert('DashboardNavLink ke /admin label Dasbor aria-current', nav.includes('href="/admin"') && nav.includes('Dasbor') && nav.includes("aria-current={isActive ? 'page' : undefined}"));

  const sites = readFileSync(new URL('../collections/Sites.ts', import.meta.url), 'utf8');
  assert('Sites opsi status Draf (value draft tetap)', sites.includes("{ label: 'Draf', value: 'draft' }"));
  assert('Sites description sebut domain/pixel/deploy sebagai tempat utama', sites.includes('Tempat utama mengelola domain, pixel') && sites.includes('deploy hook'));

  const home = readFileSync(new URL('../collections/SiteHomeSettings.ts', import.meta.url), 'utf8');
  assert('SiteHomeSettings description menyebut beranda situs aktif', home.includes('beranda situs aktif'));

  const testimonials = readFileSync(new URL('../collections/Testimonials.ts', import.meta.url), 'utf8');
  assert('Testimonials label Izin Publikasi + ID Booking', testimonials.includes("label: 'Izin Publikasi'") && testimonials.includes("label: 'ID Booking'"));
  assert('Testimonials description izin etis ada', testimonials.includes('izin publikasi dari pasien/Bunda'));

  const services = readFileSync(new URL('../collections/Services.ts', import.meta.url), 'utf8');
  assert('Services recommended label Paket Unggulan + deskripsi rekomendasi utama', services.includes("label: 'Paket Unggulan'") && services.includes('rekomendasi utama'));

  const switcher = readFileSync(new URL('../components/admin/SiteSwitcher.tsx', import.meta.url), 'utf8');
  assert('SiteSwitcher tampilkan Kelola situs', switcher.includes('Kelola situs'));

  const dashboard = readFileSync(new URL('../components/admin/CustomDashboard.tsx', import.meta.url), 'utf8');
  assert('Dashboard tidak bandingkan label Published mentah', !dashboard.includes("scheduleInfo.label === 'Published'"));
}

console.log('\n=== Fase 9: adversarial helper murni (tanpa DB/DOM) ===');
{
  // lifecycle: transisi publish->draft (unpublish) juga membatalkan jadwal via REST
  const unpublishTransition = shouldCancelScheduleOnChange({
    doc: { deletedAt: null, _status: 'draft' },
    previousDoc: { deletedAt: null, _status: 'published' },
    req: { payloadAPI: 'REST', query: {} },
  });
  assert('F9 lifecycle: published->draft REST membatalkan (status-transition)', unpublishTransition.cancel === true && unpublishTransition.reason === 'status-transition');

  // lifecycle: deletedAt string kosong dianggap tidak masuk sampah
  const emptyStringDeletedAt = shouldCancelScheduleOnChange({
    doc: { deletedAt: '', _status: 'draft' },
    previousDoc: { deletedAt: null, _status: 'draft' },
    req: { payloadAPI: 'REST', query: {} },
  });
  assert('F9 lifecycle: deletedAt string kosong tidak dianggap masuk sampah', emptyStringDeletedAt.cancel === false);

  // lifecycle: deletedAt false tidak dianggap masuk sampah
  const falseDeletedAt = shouldCancelScheduleOnChange({
    doc: { deletedAt: false, _status: 'draft' },
    previousDoc: { deletedAt: null, _status: 'draft' },
    req: { payloadAPI: 'REST', query: {} },
  });
  assert('F9 lifecycle: deletedAt false tidak dianggap masuk sampah', falseDeletedAt.cancel === false);

  // seoAttention: issues bukan array diabaikan (tidak crash, tidak false-positive)
  const { hasSeoAttention: hasSeoAttentionF9 } = await import('../lib/seo-engine/attention');
  assert('F9 seoAttention: issues bukan array + score aman => false', hasSeoAttentionF9({ score: 90, issues: 'oops' as any }) === false);
  assert('F9 seoAttention: score 79.9 (<80) => perhatian', hasSeoAttentionF9({ score: 79.9, issues: [] }) === true);

  // heroAlt: heroImage berupa number id (truthy) tetap wajib alt
  assert('F9 heroAlt: heroImage number id tanpa alt => error', heroImageAltError({ heroImage: 123, heroImageAlt: '' }) === 'Alt text wajib diisi bila Foto Sampul Utama atau URL Fallback diisi.');
  assert('F9 heroAlt: heroImage number id dengan alt => ok', heroImageAltError({ heroImage: 123, heroImageAlt: 'Foto bidan' }) === null);

  // rollback validate: batas numerik/id
  const { validateRollbackRequest: validateRollbackF9 } = await import('../lib/rollbackRequest');
  assert('F9 rollback: versionId float ditolak', validateRollbackF9({ versionId: 1.2, confirm: true }).mode === 'invalid');
  assert('F9 rollback: versionId 0 ditolak', validateRollbackF9({ versionId: 0, confirm: true }).mode === 'invalid');
  assert('F9 rollback: versionId "0" ditolak', validateRollbackF9({ versionId: '0', confirm: true }).mode === 'invalid');
  assert('F9 rollback: versionId string spasi " 12 " diterima (trim)', (() => { const r = validateRollbackF9({ versionId: ' 12 ', confirm: true }); return r.mode === 'execute' && r.versionId === '12'; })());
  assert('F9 rollback: versionId negatif ditolak', validateRollbackF9({ versionId: -1, confirm: true }).mode === 'invalid');

  // media query: normalisasi page/limit tidak valid
  const badPage = new URLSearchParams(buildMediaQuery({ query: 'x', page: 0, limit: 30 }));
  assert('F9 mediaQuery: page 0 dinormalisasi ke 1', badPage.get('page') === '1');
  const badLimit = new URLSearchParams(buildMediaQuery({ query: 'x', page: 1, limit: -5 }));
  assert('F9 mediaQuery: limit negatif dinormalisasi ke 30', badLimit.get('limit') === '30');
  const floatPage = new URLSearchParams(buildMediaQuery({ query: 'x', page: 2.7, limit: 10.9 }));
  assert('F9 mediaQuery: page/limit float difloor', floatPage.get('page') === '2' && floatPage.get('limit') === '10');

  // glossary: kunci lengkap & nilai Indonesia (bukan enum Inggris mentah)
  const { STATUS_GLOSSARY: GLOSSARY } = await import('../lib/scheduleDisplay');
  const keys = Object.keys(GLOSSARY).sort();
  assert('F9 glossary: kunci lengkap 6', keys.join(',') === 'draft,inactive,overduePublish,overdueUnpublish,published,scheduledPublish,scheduledUnpublish');
  const glossaryValues = Object.values(GLOSSARY) as string[];
  assert('F9 glossary: tidak ada nilai Inggris mentah draft/published', !glossaryValues.includes('Draft') && !glossaryValues.includes('Published'));
}
console.log(`\nHasil: ${passed} lulus, ${failed} gagal\n`);
if (failed > 0) process.exit(1);

