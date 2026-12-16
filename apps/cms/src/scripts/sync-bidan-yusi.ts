/**
 * Sync profil Bidan Yusi ke Payload CMS & arahkan artikel published ke
 * profil beliau sebagai penulis (relasi authorMidwife + teks author).
 *
 * Jalankan (dari apps/cms, mengikuti pola script lain):
 *   npm run sync:bidan-yusi --workspace=cms-kala -- --dry-run   (default, tanpa menulis)
 *   npm run sync:bidan-yusi --workspace=cms-kala -- --apply     (menulis, butuh .env)
 *
 * Sifat:
 * - Default DRY-RUN: tanpa flag --apply (atau DRY_RUN=true) script TIDAK
 *   menghubungi database sama sekali dan hanya mencetak rencana. Pola ini
 *   mengikuti import-articles.ts (payload dibuat null saat dry-run).
 * - --apply menjalankan Payload Local API dengan overrideAccess.
 * - IDEMPOTEN: midwife dicari berdasarkan slug (site main); artikel yang
 *   sudah authorMidwife=Yusi dan author=nama Yusi dilewati tanpa update
 *   (tidak memicu updatedDate / deploy hook).
 * - Field opsional (title/STR/bio/foto/pengalaman/keahlian) HANYA diisi
 *   bila diberikan lewat env; tidak ada data karangan. Lihat daftar env
 *   di bawah fungsi optionalEnvData().
 * - Update artikel mengubah updatedDate secara otomatis lewat hook
 *   Articles.ts dan memicu deploy hook bila artikel published — peringatan
 *   ini dicetak pada mode apply.
 * - Tidak ada field reviewer yang disentuh.
 */
import { getPayload } from 'payload';
import config from '../payload.config';

const BIDAN_NAME = 'Yusi Febyan Asyifa M.Keb';
const BIDAN_SLUG = 'bidan-yusi-febyan-asyifa';
const DEFAULT_ARTICLE_SLUGS = [
  'bayi-kolik-malam-hari',
  'manfaat-pijat-oksitosin-ibu-menyusui',
  'panduan-memilih-pijat-bayi-homecare-surabaya',
  'kapan-bayi-boleh-dipijat',
];

function parseArgs() {
  const argv = process.argv.slice(2);
  const applyFlag = argv.some((a) => a === '--apply' || a.startsWith('--apply='));
  const applyValue = argv.find((a) => a.startsWith('--apply='));
  const applyExplicit =
    applyFlag && (!applyValue || applyValue.split('=')[1] !== 'false');
  const dryFlag = argv.includes('--dry-run') || process.env.DRY_RUN === 'true';
  const updateProfile = argv.includes('--update-profile');
  const slugsArg = argv.find((a) => a.startsWith('--article-slugs='));
  const articleSlugs = slugsArg
    ? slugsArg
        .slice('--article-slugs='.length)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : DEFAULT_ARTICLE_SLUGS;
  return { apply: applyExplicit && !dryFlag, dryRun: !applyExplicit || dryFlag, updateProfile, articleSlugs };
}

function envTrim(name: string): string | undefined {
  const v = process.env[name];
  const t = v?.trim();
  return t ? t : undefined;
}

/** Field opsional: hanya dimasukkan bila env terkait benar-benar diberikan. */
function optionalEnvData(): Record<string, unknown> {
  const data: Record<string, unknown> = {};
  const title = envTrim('BIDAN_YUSI_TITLE');
  if (title) data.title = title;
  const str = envTrim('BIDAN_YUSI_STR');
  if (str) data.strNumber = str;
  const bio = envTrim('BIDAN_YUSI_BIO');
  if (bio) data.bio = bio;
  const exp = envTrim('BIDAN_YUSI_EXPERIENCE_YEARS');
  if (exp) {
    const n = Number(exp);
    if (!Number.isNaN(n)) data.experienceYears = n;
  }
  const photoId = envTrim('BIDAN_YUSI_PHOTO_ID');
  if (photoId) data.photo = /^\d+$/.test(photoId) ? Number(photoId) : photoId;
  const specs = envTrim('BIDAN_YUSI_SPECIALTIES');
  if (specs) {
    const list = specs
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((specialty) => ({ specialty }));
    if (list.length > 0) data.specialties = list;
  }
  return data;
}

function relId(value: unknown): unknown {
  return value && typeof value === 'object' ? (value as any).id : value;
}

async function run() {
  const { apply, updateProfile, articleSlugs } = parseArgs();
  const dryRun = !apply;
  const optional = optionalEnvData();

  console.log('=== Sync Bidan Yusi (Fase 4A) ===');
  console.log(`Mode: ${dryRun ? 'DRY-RUN (tidak menulis; database tidak dihubungi)' : 'APPLY (menulis ke database)'}`);
  console.log(`Profil target: name="${BIDAN_NAME}" slug="${BIDAN_SLUG}" site="main" active=true`);
  console.log(
    `Field opsional dari env: ${
      Object.keys(optional).length > 0
        ? Object.keys(optional).join(', ')
        : '(tidak ada — title/STR/bio/foto/pengalaman/keahlian dibiarkan kosong)'
    }`,
  );
  console.log(`Artikel target (${articleSlugs.length}): ${articleSlugs.join(', ')}`);

  if (dryRun) {
    console.log('\nRencana (dry-run):');
    console.log(
      `1. Cari site slug="main"; cari midwives slug="${BIDAN_SLUG}" pada site main.`,
    );
    console.log(
      `2. Bila belum ada, buat midwife { name, slug, active:true, site:mainId${Object.keys(optional).length ? ', ...field env' : ''} } (field lain kosong). Bila sudah ada: lewati, tanpa overwrite${updateProfile ? ' (kecuali --update-profile mengisi field kosong dari env)' : ''}.`,
    );
    console.log(
      '3. Untuk tiap slug artikel published: bila authorMidwife & author sudah menunjuk Yusi → skip (idempoten). Bila belum → update { authorMidwife, author:' +
        ` "${BIDAN_NAME}", authorTitle: titleProfil || authorTitleLama || 'Bidan' } saja; field lain tidak disentuh. PERINGATAN: update memicu hook updatedDate + deploy hook artikel published.`,
    );
    console.log('\n🧪 Dry-run selesai. Tidak ada data yang ditulis. Jalankan dengan --apply untuk mengeksekusi.');
    return;
  }

  console.log('⚠️  PERINGATAN: mode --apply menulis ke database. Update artikel published memicu updatedDate (hook Articles) dan deploy hook.');
  const payload: any = await getPayload({ config });

  const siteRes = await payload.find({
    collection: 'sites',
    where: { slug: { equals: 'main' } },
    limit: 1,
    depth: 0,
    overrideAccess: true,
  });
  const mainSite = siteRes.docs?.[0];
  if (!mainSite) {
    throw new Error('Site "main" tidak ditemukan di database. Pastikan seed sites sudah dijalankan.');
  }
  console.log(`Site main ditemukan (id=${mainSite.id}).`);

  const whereMidwife: Record<string, unknown> = { slug: { equals: BIDAN_SLUG }, site: { equals: mainSite.id } };
  const existingMidwifeRes = await payload.find({
    collection: 'midwives',
    where: whereMidwife,
    limit: 1,
    depth: 0,
    overrideAccess: true,
  });
  let yusi: any = existingMidwifeRes.docs?.[0];
  // Scope site: bila hasil tidak berada di site main, perlakukan sebagai belum ada di site main.
  if (yusi && relId(yusi.site) != null && String(relId(yusi.site)) !== String(mainSite.id)) {
    console.log(`Midwife slug="${BIDAN_SLUG}" ada tetapi di site lain (site=${relId(yusi.site)}); akan dibuat untuk site main.`);
    yusi = undefined;
  }

  if (!yusi) {
    const data: Record<string, unknown> = {
      name: BIDAN_NAME,
      slug: BIDAN_SLUG,
      active: true,
      site: mainSite.id,
      ...optional,
    };
    console.log(`Membuat midwife baru: ${JSON.stringify({ ...data, site: mainSite.id })}`);
    yusi = await payload.create({ collection: 'midwives', data, overrideAccess: true });
    console.log(`✅ Midwife dibuat (id=${yusi.id}).`);
  } else {
    console.log(`Midwife sudah ada (id=${yusi.id}); tidak dibuat duplikat dan tidak di-overwrite.`);
    if (updateProfile && Object.keys(optional).length > 0) {
      const patch: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(optional)) {
        const cur = (yusi as any)[k];
        if (cur == null || cur === '' || (Array.isArray(cur) && cur.length === 0)) patch[k] = v;
      }
      if (Object.keys(patch).length > 0) {
        console.log(`--update-profile: mengisi field kosong ${Object.keys(patch).join(', ')}`);
        yusi = await payload.update({ collection: 'midwives', id: yusi.id, data: patch, overrideAccess: true });
      } else {
        console.log('--update-profile: tidak ada field kosong dari env yang perlu diisi.');
      }
    }
  }

  let updated = 0;
  let skipped = 0;
  let warned = 0;
  for (const slug of articleSlugs) {
    const res = await payload.find({
      collection: 'articles',
      where: { slug: { equals: slug }, site: { equals: mainSite.id } },
      limit: 1,
      depth: 0,
      overrideAccess: true,
    });
    const doc: any = res.docs?.[0];
    if (!doc) {
      console.warn(`⚠️  Artikel tidak ditemukan (slug="${slug}"); dilewati.`);
      warned += 1;
      continue;
    }
    if (doc._status && doc._status !== 'published') {
      console.warn(`⚠️  Artikel "${slug}" berstatus "${doc._status}" (bukan published); dilewati.`);
      warned += 1;
      continue;
    }
    // Verifikasi site sebelum update: query sudah memfilter site main,
    // tetapi periksa ulang relasi dokumen agar tidak pernah menulis
    // artikel milik site lain.
    if (relId(doc.site) != null && String(relId(doc.site)) !== String(mainSite.id)) {
      console.warn(`⚠️  Artikel "${slug}" berada di site lain (site=${relId(doc.site)}, main=${mainSite.id}); dilewati.`);
      warned += 1;
      continue;
    }
    const desiredTitle =
      (typeof yusi.title === 'string' && yusi.title.trim() ? yusi.title : null) ||
      doc.authorTitle ||
      'Bidan';
    if (String(relId(doc.authorMidwife)) === String(yusi.id) && doc.author === BIDAN_NAME) {
      console.log(`⏭️  Sudah menunjuk Yusi (idempoten, skip): ${slug}`);
      skipped += 1;
      continue;
    }
    const before = { authorMidwife: relId(doc.authorMidwife) ?? null, author: doc.author ?? null, authorTitle: doc.authorTitle ?? null };
    const data = { authorMidwife: yusi.id, author: BIDAN_NAME, authorTitle: desiredTitle };
    console.log(`Memperbarui "${slug}": before=${JSON.stringify(before)} after=${JSON.stringify(data)} (catatan: updatedDate & deploy hook terpicu oleh hook)`);
    await payload.update({
      collection: 'articles',
      id: doc.id,
      data,
      draft: false,
      overrideAccess: true,
    });
    updated += 1;
    console.log(`✅ Diperbarui: ${slug}`);
  }

  console.log(`\n🎉 Selesai. Midwife id=${yusi.id}; artikel diperbarui=${updated}, dilewati(idempoten)=${skipped}, peringatan=${warned}.`);
}

run()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error('\n❌ Sync Bidan Yusi gagal:', error);
    process.exit(1);
  });
