import config from '@payload-config'
import { getPayload } from 'payload'
import { convertLegacyLandingToBlocks } from './migrate-landing-pages'

export async function seed() {
  const payload = await getPayload({ config })

  console.log('Seeding initial Kala Moms & Baby Spa data into Payload CMS...')

  // 1. Create Superadmin if not exists
  const existingUsers = await payload.find({
    collection: 'users',
    where: {
      email: {
        equals: 'admin@kalababyspa.com',
      },
    },
  })

  if (existingUsers.totalDocs === 0) {
    console.log('Creating initial admin user: admin@kalababyspa.com')
    await payload.create({
      collection: 'users',
      data: {
        email: 'admin@kalababyspa.com',
        password: process.env.ADMIN_SEED_PASSWORD || (process.env.NODE_ENV === 'production' ? '' : 'dev-admin-seed-pass'),
        name: 'Admin Utama Kala',
        role: 'superadmin',
      },
    })
  }

    // 1b. Create Bot Operator user with API Key if not exists
  const existingBot = await payload.find({
    collection: 'users',
    where: {
      email: {
        equals: 'bot@kalababyspa.com',
      },
    },
  });

  if (existingBot.totalDocs === 0) {
    const botApiKey = process.env.CMS_BOT_API_KEY;
    const botPassword = process.env.BOT_OPERATOR_PASSWORD;

    if (process.env.NODE_ENV === 'production' && (!botApiKey || !botPassword)) {
      throw new Error(
        'CMS_BOT_API_KEY dan BOT_OPERATOR_PASSWORD wajib diisi di production sebelum membuat akun bot.',
      );
    }

    console.log('Creating bot operator user: bot@kalababyspa.com');
    const botUser = await (payload.create as any)({
      collection: 'users',
      data: {
        email: 'bot@kalababyspa.com',
        password: botPassword || (process.env.NODE_ENV === 'production' ? '' : 'dev-bot-password-change-me'),
        name: 'Kala Clinic Bot Service',
        role: 'operator',
        enableAPIKey: true,
        apiKey: botApiKey || (process.env.NODE_ENV === 'production' ? '' : 'dev-bot-api-key-change-me'),
      },
    });

    if (botApiKey && botUser?.apiKey && botUser.apiKey !== botApiKey) {
      console.warn(
        'PERINGATAN: API key akun bot berbeda dari CMS_BOT_API_KEY. Salin nilai api_key dari panel admin / tabel users ke env bot klinik.',
      );
    }
  }

  // 2. Seed Services
  const initialServices = [
    {
      slug: 'bundle-duo',
      name: 'Kala Bundle Duo (Mom & Baby Ceria)',
      target: '1 Ibu + 1 Bayi',
      duration: '100 Menit',
      originalPrice: 'Rp190.000',
      price: 'Rp150.000',
      numericPrice: 150000,
      description: 'Perawatan komplit relaksasi pasca-persalinan untuk Bunda dan pijat lembut stimulasi ceria untuk si kecil dalam satu kali kunjungan hangat.',
      badge: 'Paling Diminati Bunda',
      popular: true,
      refCode: 'KALA-SRV-DUO',
      message: 'Halo Bidan Kala, saya mau reservasi Kala Bundle Duo (Mom & Baby Ceria) Rp150.000 [ref: KALA-SRV-DUO]',
    },
    {
      slug: 'baby-newborn',
      name: 'Kala Baby – Pijat Ceria Newborn',
      target: 'Bayi 0 - 6 Bulan',
      duration: '40 Menit',
      originalPrice: 'Rp80.000',
      price: 'Rp60.000',
      numericPrice: 60000,
      description: 'Pijat stimulasi taktil lembut oleh bidan dengan minyak food-grade steril. Membantu si kecil lebih rileks, meredakan ketegangan adaptasi lahir, dan tidur lebih lelap.',
      badge: 'Best Entry Baru Lahir',
      popular: false,
      refCode: 'KALA-SRV-NEWBORN',
      message: 'Halo Bidan Kala, saya mau reservasi Kala Baby Pijat Ceria Newborn Rp60.000 [ref: KALA-SRV-NEWBORN]',
    },
    {
      slug: 'bundle-selapan',
      name: 'Kala Bundle Selapan Full',
      target: 'Bayi 0 - 12 Bulan',
      duration: '80 Menit',
      originalPrice: 'Rp155.000',
      price: 'Rp100.000',
      numericPrice: 100000,
      description: 'Tradisi selapanan praktis dan higienis: cukur bersih/gundul dengan alat steril, pijat ceria rileks, dan mandi air hangat didampingi bidan penuh kehangatan.',
      badge: 'Tradisi Praktis Steril',
      popular: false,
      refCode: 'KALA-SRV-SELAPAN',
      message: 'Halo Bidan Kala, saya mau reservasi Kala Bundle Selapan Full Rp100.000 [ref: KALA-SRV-SELAPAN]',
    },
  ]

  for (const srv of initialServices) {
    const existing = await payload.find({
      collection: 'services',
      where: { slug: { equals: srv.slug } },
    })
    if (existing.totalDocs === 0) {
      console.log(`Seeding service: ${srv.name}`)
      await (payload.create as any)({
        collection: 'services',
        data: srv,
      })
    }
  }

  // 3. Seed Testimonials
  const initialTestimonials = [
    {
      quote: 'Setelah melahirkan sesar rasanya badan remuk dan cemas banget pegang newborn. Begitu Bidan Kala datang, langsung diajak ngobrol santai tanpa disalah-salahin soal ASI. Pijatan lembutnya bikin anakku tidur tenang banget.',
      author: 'Bunda Sarah & Baby Arka (2 bulan)',
      area: 'Rungkut, Surabaya Timur',
      service: 'Kala Bundle Duo',
      active: true,
      permissionGranted: true,
    },
    {
      quote: 'Si kecil sempat sering nangis histeris tiap malam karena kembung. Bidan Kala sabar banget ngajarin gerakan ILU dan posisi sendawa yang benar. Sekarang jauh lebih tenang dan kami nggak panikan lagi.',
      author: 'Bunda Nadhira & Baby Zayn (3 minggu)',
      area: 'Waru, Sidoarjo',
      service: 'Pijat Ceria Newborn',
      active: true,
      permissionGranted: true,
    },
    {
      quote: 'Cukur selapanan di rumah sama Bidan Kala higienis banget. Alatnya steril dan bidannya telaten ngalihin perhatian bayi sampai nggak nangis sama sekali. Praktis nggak perlu keluar rumah.',
      author: 'Bunda Clarissa & Baby Kenzo (1 bulan)',
      area: 'Wiyung, Surabaya Barat',
      service: 'Kala Bundle Selapan Full',
      active: true,
      permissionGranted: true,
    },
  ]

  for (const test of initialTestimonials) {
    const existing = await payload.find({
      collection: 'testimonials',
      where: { author: { equals: test.author } },
    })
    if (existing.totalDocs === 0) {
      console.log(`Seeding testimonial from: ${test.author}`)
      await (payload.create as any)({
        collection: 'testimonials',
        data: test,
      })
    }
  }

  // 3b. Seed Midwives
  const initialMidwives = [
    {
      name: 'Bidan Ayu Lestari, A.Md.Keb',
      slug: 'bidan-ayu-lestari',
      title: 'Lead Midwife & Certified Infant Massage Practitioner',
      strNumber: 'STR-KEMENKES-3578-2022-08912',
      experienceYears: 6,
      specialties: [
        { specialty: 'Pijat Taktil Stimulasi Bayi & Kolik' },
        { specialty: 'Konseling Fisiologi Laktasi & Pijat Oksitosin' },
        { specialty: 'Perawatan Tali Pusat & Neonatal' },
      ],
      bio: 'Bidan Ayu berpengalaman mendampingi ratusan ibu nifas dan bayi baru lahir di Surabaya. Memiliki sertifikasi resmi Pediatric Touch Therapy.',
      active: true,
    },
    {
      name: 'Bidan Dwi Rahmawati, S.Tr.Keb',
      slug: 'bidan-dwi-rahmawati',
      title: 'Senior Clinical Midwife & Postnatal Care Specialist',
      strNumber: 'STR-KEMENKES-3515-2021-04561',
      experienceYears: 5,
      specialties: [
        { specialty: 'Pijat Tradisi Selapanan & Cukur Bersih Steril' },
        { specialty: 'Pemulihan Pasca-Sesar (Post-Sectio Caesarea)' },
        { specialty: 'Edukasi Manajemen Kolik & Sendawa Bayi' },
      ],
      bio: 'Fokus pada kenyamanan ibu pasca persalinan normal maupun sesar di wilayah Sidoarjo dan Surabaya Selatan.',
      active: true,
    },
    {
      name: 'Bidan Nurul Hidayah, A.Md.Keb',
      slug: 'bidan-nurul-hidayah',
      title: 'Homecare Midwife & Baby Wellness Therapist',
      strNumber: 'STR-KEMENKES-3578-2023-11203',
      experienceYears: 4,
      specialties: [
        { specialty: 'Stimulasi Motorik Kasar & Halus Bayi' },
        { specialty: 'Relaksasi Tidur Bayi Gelisah (Fussy Baby)' },
        { specialty: 'Pijat Payudara & Bendungan ASI' },
      ],
      bio: 'Layanan stimulasi motorik dan pijat relaksasi bayi di rumah dengan pendekatan penuh empati.',
      active: true,
    },
  ];

  const seededMidwifeMap: Record<string, any> = {};
  for (const m of initialMidwives) {
    const existing = await payload.find({
      collection: 'midwives',
      where: { strNumber: { equals: m.strNumber } },
    });
    if (existing.totalDocs === 0) {
      console.log(`Seeding midwife: ${m.name}`);
      const created = await (payload.create as any)({
        collection: 'midwives',
        data: m,
      });
      seededMidwifeMap[m.slug] = created.id;
    } else {
      seededMidwifeMap[m.slug] = existing.docs[0].id;
    }
  }

  // 4. Seed 3 Pillar Articles
  const initialArticles = [
    {
      title: 'Cara Mengatasi Bayi Kolik Malam Hari: Panduan Bidan Tenangkan Tangisan Si Kecil',
      slug: 'bayi-kolik-malam-hari',
      description: 'Panduan praktis dan ilmiah cara mengatasi bayi kolik malam hari. Penjelasan fisiologis, teknik pijat ILU, pertolongan pertama, dan tanda kapan harus ke dokter anak.',
      author: 'Bidan Annisa, S.Tr.Keb',
      authorTitle: 'Bidan Praktisi Homecare Kala',
      category: 'bayi' as const,
      medicalReviewer: 'Tim Medis & Kebidanan Kala Moms and Baby Spa',
      heroImageUrlFallback: '/images/blog/bayi-kolik.svg',
      heroImageAlt: 'Bidan mengedukasi Bunda teknik relaksasi bayi kembung dan kolik di rumah',
      keywords: [
        { keyword: 'cara mengatasi bayi kolik malam hari' },
        { keyword: 'bayi kolik menangis terus' },
        { keyword: 'pijat kolik bayi ILU' },
        { keyword: 'bayi kembung malam hari' },
      ],
      // Sengaja draft: artikel seed hanya metadata, belum punya body.
      // Isi artikel dengan `npm run import:articles` di apps/cms.
    },
    {
      title: 'Manfaat Pijat Oksitosin untuk Ibu Menyusui: Rahasia ASI Lancar Bebas Cemas',
      slug: 'manfaat-pijat-oksitosin-ibu-menyusui',
      description: 'Panduan medis pijat oksitosin untuk melancarkan let-down reflex ASI pada ibu menyusui. Manfaat relaksasi, cara stimulasi hormon cinta, dan panduan praktis untuk Ayah di rumah.',
      author: 'Bidan Annisa, S.Tr.Keb',
      authorTitle: 'Bidan Praktisi Homecare Kala',
      category: 'ibu-menyusui' as const,
      medicalReviewer: 'Tim Medis & Kebidanan Kala Moms and Baby Spa',
      heroImageUrlFallback: '/images/blog/pijat-oksitosin.svg',
      heroImageAlt: 'Sentuhan pijat oksitosin di area punggung ibu menyusui dengan suasana tenang',
      keywords: [
        { keyword: 'manfaat pijat oksitosin ibu menyusui' },
        { keyword: 'cara melancarkan ASI mampet' },
        { keyword: 'titik pijat oksitosin punggung' },
      ],
      // Sengaja draft: artikel seed hanya metadata, belum punya body.
      // Isi artikel dengan `npm run import:articles` di apps/cms.
    },
    {
      title: 'Panduan Memilih Jasa Pijat Bayi Homecare di Surabaya: Waspada Malpraktik & Mom-Shaming',
      slug: 'panduan-memilih-pijat-bayi-homecare-surabaya',
      description: 'Panduan lengkap bagi orang tua di Surabaya dan Sidoarjo dalam memilih layanan spa dan pijat bayi homecare profesional. Kriteria legalitas STR bidan, higienitas steril, dan kenyamanan tanpa penghakiman.',
      author: 'Bidan Annisa, S.Tr.Keb',
      authorTitle: 'Bidan Praktisi Homecare Kala',
      category: 'layanan' as const,
      medicalReviewer: 'Tim Medis & Kebidanan Kala Moms and Baby Spa',
      heroImageUrlFallback: '/images/blog/homecare-surabaya.svg',
      heroImageAlt: 'Bidan homecare Kala memeriksa kondisi bayi dengan hangat di kamar tidur pasien',
      keywords: [
        { keyword: 'pijat bayi homecare surabaya' },
        { keyword: 'baby spa panggilan surabaya sidoarjo' },
        { keyword: 'bidan homecare bayi bersertifikat' },
      ],
      // Sengaja draft: artikel seed hanya metadata, belum punya body.
      // Isi artikel dengan `npm run import:articles` di apps/cms.
    },
  ]

  for (const art of initialArticles) {
    const existing = await payload.find({
      collection: 'articles',
      where: { slug: { equals: art.slug } },
    })
    if (existing.totalDocs === 0) {
      console.log(`Seeding article: ${art.title}`)
      await (payload.create as any)({
        collection: 'articles',
        data: {
          ...art,
          pubDate: new Date().toISOString(),
          updatedDate: new Date().toISOString(),
        },
      })
    }
  }

  // 5. Seed Landing Pages for Ads
  const initialLandingPages = [
    {
      title: 'Solusi Tangis Kolik & Perut Kembung Bayi di Surabaya & Sidoarjo',
      slug: 'bayi-kolik',
      headline: 'Atasi Tangis Bayi Akibat Kolik & Kembung Tanpa Panik',
      subheadline: 'Bidan ber-STR resmi hadir langsung ke rumah Bunda. Terapi pijat ILU anatomi medis + evaluasi perlekatan menyusui untuk meredakan tangisan si kecil.',
      refCode: 'LP-KOLIK-ADS',
      price: 'Rp60.000',
      duration: '40 Menit',
      active: true,
      painPoints: [
        { point: 'Bayi menangis histeris di sore atau malam hari dengan kaki menekuk ke dada' },
        { point: 'Perut si kecil terasa kencang, begah, atau berbunyi keras saat disentuh' },
        { point: 'Bunda dan Ayah kelelahan, kurang tidur, dan merasa cemas bingung harus berbuat apa' },
        { point: 'Takut mencoba obat sembarangan atau pijat urut tradisional yang terlalu keras' },
      ],
      solutions: [
        {
          title: 'Teknik Pijat ILU Klinis & Gerakan Kayuh Sepeda',
          desc: 'Stimulasi gerak peristaltik usus yang terbukti ilmiah membantu mengeluarkan gas terjebak secara alami dan tanpa rasa sakit.',
        },
        {
          title: 'Evaluasi Sendawa & Pelekatan Menyusui',
          desc: 'Bidan memeriksa posisi menyusui Bunda untuk mencegah udara tertelan (aerofagia) saat bayi minum ASI atau susu botol.',
        },
        {
          title: 'Zero Mom-Shaming Guarantee',
          desc: 'Rasa lelah dan cemas Bunda kami validasi dengan penuh kehangatan. Tidak ada nada menghakimi.',
        },
      ],
      steps: [
        { num: '1', title: 'Chat WhatsApp', desc: 'Sampaikan keluhan tangis bayi Bunda dan tentukan jam kedatangan bidan.' },
        { num: '2', title: 'Bidan Tiba di Rumah', desc: 'Bidan memeriksa tanda vital, membawa perlak steril & minyak food-grade.' },
        { num: '3', title: 'Bayi Rileks & Tenang', desc: 'Gas keluar, perut si kecil lebih nyaman, dan Bunda bisa beristirahat lega.' },
      ],
      testimonial: {
        quote: 'Baby Zayn sempat nangis 3 jam tiap malam. Bidan Kala datang dan sabar banget ngeluarin gas di perutnya pakai pijatan lembut. Malam itu Zayn bisa tidur nyenyak 4 jam berturut-turut. Terima kasih banyak!',
        author: 'Bunda Nadhira & Baby Zayn (3 minggu)',
        area: 'Waru, Sidoarjo',
      },
      faqs: [
        {
          q: 'Kapan waktu terbaik untuk pijat kolik?',
          a: 'Paling baik dilakukan saat bayi dalam kondisi tenang atau di antara jadwal minum (sekitar 45 menit setelah menyusui), bukan saat bayi sedang kelaparan atau tepat setelah minum kenyang.',
        },
        {
          q: 'Apakah bidannya aman dan terpercaya?',
          a: 'Seluruh tim Kala adalah bidan berijazah kebidanan dengan Surat Tanda Registrasi (STR) aktif dari Kemenkes RI serta sertifikasi pijat bayi.',
        },
        {
          q: 'Bagaimana jika bayi menangis saat dipijat?',
          a: 'Bidan tidak akan pernah memaksa tindakan. Jika bayi butuh jeda, bidan akan menenangkan si kecil atau membiarkan Bunda menyusui terlebih dahulu.',
        },
      ],
    },
    {
      title: 'Pijat Ceria Newborn Homecare Surabaya & Sidoarjo | Bidan Ber-STR',
      slug: 'pijat-newborn',
      headline: 'Sentuhan Lembut Pertama untuk Kenyamanan Tumbuh Kembang Si Kecil',
      subheadline: 'Perawatan homecare khusus bayi baru lahir (0-6 bulan) langsung di kamar Bunda. Higienis steril, minyak food-grade, dan ditangani 100% oleh bidan resmi.',
      refCode: 'LP-NEWBORN-ADS',
      price: 'Rp60.000',
      duration: '40 Menit',
      active: true,
      painPoints: [
        { point: 'Kekhawatiran memegang dan merawat tubuh newborn yang masih sangat mungil dan rentan' },
        { point: 'Bayi sering kaget, rewel saat tidur, atau sulit beradaptasi dengan lingkungan luar rahim' },
        { point: 'Bunda masih dalam masa pemulihan nifas atau sesar, sulit keluar rumah menembus macet' },
        { point: 'Ragu dengan kebersihan terapis pijat umum yang belum memahami anatomi bayi baru lahir' },
      ],
      solutions: [
        {
          title: 'Stimulasi Taktil & Sensori Berstandar Medis',
          desc: 'Membantu menurunkan hormon stres kortisol bayi dan meningkatkan hormon relaksasi untuk kualitas tidur yang jauh lebih lelap.',
        },
        {
          title: 'Higienitas Medis & Minyak Food-Grade Steril',
          desc: 'Menggunakan perlak steril dan minyak alami tanpa pewangi sintetis yang 100% aman bagi kulit sensitif bayi baru lahir.',
        },
        {
          title: 'Praktis di Rumah Tanpa Macet',
          desc: 'Bunda cukup beristirahat di rumah dengan tenang. Bidan datang tepat waktu membawa seluruh perlengkapan bersih.',
        },
      ],
      steps: [
        { num: '1', title: 'Pilih Jadwal Kunjungan', desc: 'Hubungi WhatsApp Bidan Kala dan infokan usia si kecil serta alamat rumah Bunda.' },
        { num: '2', title: 'Kunjungan Bidan Bersih', desc: 'Bidan mencuci tangan aseptik, cek suhu tubuh bayi, dan menyiapkan perlak higienis.' },
        { num: '3', title: 'Tumbuh Ceria & Tidur Lelap', desc: 'Si kecil rileks, tidur lebih pulas, dan Bunda mendapatkan panduan stimulasi mandiri.' },
      ],
      testimonial: {
        quote: 'Setelah melahirkan sesar badan rasanya nyeri semua dan takut mandiin atau megang bayi. Bidan Kala telaten banget, ngajarin posisi gendong dan pijat stimulasi lembut. Rasanya tenang banget!',
        author: 'Bunda Clarissa & Baby Kenzo (1 bulan)',
        area: 'Wiyung, Surabaya Barat',
      },
      faqs: [
        {
          q: 'Usia berapa bayi sudah boleh dipijat oleh bidan?',
          a: 'Sejak usia beberapa hari setelah lahir (newborn) sudah sangat aman dilakukan pijatan stimulasi lembut, asalkan kondisi tanda vital stabil dan tali pusat dirawat secara benar.',
        },
        {
          q: 'Apakah Bunda perlu menyiapkan minyak sendiri?',
          a: 'Tidak perlu. Bidan Kala membawa minyak pijat food-grade alami steril yang telah disetujui standar medis untuk kulit bayi.',
        },
        {
          q: 'Apakah melayani seluruh area Surabaya dan Sidoarjo?',
          a: 'Ya, kami melayani seluruh kawasan Surabaya (Barat, Timur, Selatan, Pusat, Utara) serta Sidoarjo Kota dan sekitarnya.',
        },
      ],
    },
    {
      title: 'Reservasi Online Homecare Bidan Kala | Surabaya & Sidoarjo',
      slug: 'reservasi-online',
      headline: 'Si Kecil Lebih Tenang, Tidur Lebih Nyenyak, Tumbuh Lebih Optimal',
      subheadline: 'Layanan pijat & perawatan profesional untuk bayi dan ibu nifas langsung di rumah Bunda oleh bidan ber-STR resmi Kemenkes.',
      refCode: 'LP-RESERVASI-ONLINE',
      price: 'Mulai Rp60.000',
      duration: '40 - 100 Menit',
      active: true,
      layout: [
        {
          blockType: 'hero',
          badge: '✨ Pilihan #1 Orang Tua di Surabaya & Sidoarjo',
          headline: 'Si Kecil Lebih Tenang, Tidur Lebih Nyenyak, Tumbuh Lebih Optimal',
          subheadline: 'Layanan pijat & perawatan profesional untuk bayi dan ibu nifas langsung di rumah Bunda oleh bidan ber-STR resmi Kemenkes RI.',
          price: 'Mulai Rp60.000',
          duration: '40 - 100 Menit',
          ctaText: 'Konsultasi Gratis via WhatsApp',
          ctaMessage: 'Halo Bidan Kala, saya mau reservasi homecare untuk si kecil',
          bgStyle: 'gradient',
        },
        {
          blockType: 'painPoints',
          title: 'Apakah Bunda Kerap Khawatir dengan Kondisi Ini?',
          subtitle: 'Bunda tidak sendiri. Ratusan orang tua baru di Surabaya & Sidoarjo merasakan hal yang sama:',
          points: [
            { icon: '😭', title: 'Bayi Sering Rewel & Sulit Tidur', description: 'Si kecil terus menangis di malam hari akibat perut kembung atau kolik yang tak kunjung reda.' },
            { icon: '🚗', title: 'Mager Keluar Rumah & Macet', description: 'Membawa newborn ke luar rumah menembus kemacetan dan antrean klinik sangat melelahkan bagi Bunda pasca-persalinan.' },
            { icon: '⚠️', title: 'Khawatir Pijat Tradisional Sembarangan', description: 'Ragu dengan terapis pijat urut umum yang tidak memahami anatomi dan fisiologi bayi yang masih rentan.' },
            { icon: '🥺', title: 'Kelelahan & Cemas Tanpa Arahan', description: 'Butuh teman konsultasi seputar menyusui, tali pusat, dan tumbuh kembang anak yang ramah tanpa menghakimi.' },
          ],
        },
        {
          blockType: 'solutions',
          title: 'Mengapa Memilih Layanan Homecare Bidan Kala?',
          subtitle: 'Bukan sekadar pijat relaksasi biasa, melainkan perawatan holistik berbasis kebidanan profesional.',
          items: [
            { icon: '👩‍⚕️', title: '100% Bidan Resmi Ber-STR', description: 'Ditangani langsung oleh bidan berijazah kebidanan dengan STR aktif Kemenkes RI dan bersertifikat baby massage.' },
            { icon: '🏡', title: 'Nyaman di Kamar Bunda', description: 'Bidan hadir tepat waktu ke rumah membawa seluruh perlengkapan steril (perlak, handuk bersih, dan minyak food-grade).' },
            { icon: '🌿', title: 'Minyak Organik Food-Grade', description: 'Tanpa minyak mineral sintetis atau pewangi keras. 100% aman untuk kulit sensitif bayi baru lahir.' },
          ],
          highlightQuote: {
            quote: 'Bidan Kala sangat telaten dan sabar. Bayiku yang tadinya rewel karena kembung langsung rileks dan tidur pulas 4 jam berturut-turut.',
            author: 'Bunda Nadhira & Baby Zayn (Surabaya)',
          },
        },
        {
          blockType: 'pricing',
          badge: 'Paket Favorit Bunda',
          title: 'Pilihan Paket Perawatan Terbaik Buah Hati & Bunda',
          subtitle: 'Semua paket sudah termasuk konsultasi kebidanan gratis dan peralatan steril lengkap.',
          packages: [
            {
              name: 'Pijat Ceria Newborn',
              target: 'Bayi 0 - 6 Bulan',
              price: 'Rp60.000',
              originalPrice: 'Rp80.000',
              duration: '40 Menit',
              description: 'Pijat stimulasi taktil lembut oleh bidan untuk meredakan kolik dan membantu si kecil tidur lelap.',
              isPopular: false,
              features: [
                { feature: 'Minyak food-grade steril' },
                { feature: 'Pijat perut ILU pereda kolik' },
                { feature: 'Evaluasi tumbuh kembang dasar' },
              ],
              ctaText: 'Pilih Paket Newborn',
              refCode: 'PKG-NEWBORN',
            },
            {
              name: 'Kala Bundle Duo (Mom & Baby)',
              target: '1 Ibu + 1 Bayi',
              price: 'Rp150.000',
              originalPrice: 'Rp190.000',
              duration: '100 Menit',
              description: 'Paket komplit relaksasi pasca-persalinan untuk Bunda dan pijat ceria untuk buah hati.',
              isPopular: true,
              popularBadge: 'Paling Diminati Bunda ⭐',
              features: [
                { feature: 'Pijat rileksasi nifas / laktasi Bunda' },
                { feature: 'Pijat ceria stimulasi bayi' },
                { feature: 'Konsultasi menyusui & pelekatan' },
                { feature: 'Peralatan higienis steril lengkap' },
              ],
              ctaText: 'Reservasi Paket Duo',
              refCode: 'PKG-DUO',
            },
            {
              name: 'Kala Bundle Selapan Full',
              target: 'Bayi 0 - 12 Bulan',
              price: 'Rp100.000',
              originalPrice: 'Rp155.000',
              duration: '80 Menit',
              description: 'Tradisi selapanan praktis dan higienis: cukur bersih dengan silet steril sekali pakai, pijat relaksasi, dan mandi air hangat.',
              isPopular: false,
              features: [
                { feature: 'Cukur gundul steril silet baru' },
                { feature: 'Pijat relaksasi bayi lembut' },
                { feature: 'Mandi air hangat aromaterapi' },
              ],
              ctaText: 'Pilih Paket Selapan',
              refCode: 'PKG-SELAPAN',
            },
          ],
        },
        {
          blockType: 'comparison',
          title: 'Beda Layanan Bidan Kala dengan Pijat Urut Biasa',
          subtitle: 'Keamanan dan ketenangan buah hati Bunda adalah prioritas utama kami.',
          kalaLabel: 'Kala Moms & Baby Spa',
          otherLabel: 'Pijat Urut Umum / Keliling',
          rows: [
            { feature: 'Kualifikasi Praktisi', kalaValue: '100% Bidan Lulusan Kebidanan & Ber-STR Kemenkes', otherValue: 'Terapis otodidak tanpa legalitas medis resmi' },
            { feature: 'Higienitas & Alat', kalaValue: 'Perlak steril, alat sekali pakai, cuci tangan aseptik', otherValue: 'Alat seadanya dan risiko kontaminasi silang' },
            { feature: 'Teknik Pemijatan', kalaValue: 'Sentuhan anatomis lembut berbasis stimulasi sensori', otherValue: 'Pijatan keras yang berisiko cedera otot/sendi bayi' },
            { feature: 'Konseling Bunda', kalaValue: 'Pendampingan ramah, empati, tanpa mom-shaming', otherValue: 'Kerap memberi komentar menghakimi seputar ASI/pola asuh' },
          ],
        },
        {
          blockType: 'steps',
          title: 'Cara Reservasi Mudah & Cepat',
          subtitle: 'Hanya perlu 3 langkah praktis dari ponsel Bunda:',
          steps: [
            { num: '1', title: 'Hubungi WhatsApp Bidan', description: 'Ceritakan usia si kecil, keluhan (bila ada), dan alamat rumah Bunda di Surabaya / Sidoarjo.' },
            { num: '2', title: 'Pilih Hari & Jam', description: 'Tentukan jadwal kunjungan yang paling nyaman sesuai waktu bangun dan tidur si kecil.' },
            { num: '3', title: 'Bidan Tiba di Rumah', description: 'Bidan kami hadir tepat waktu dengan seragam rapi dan perlengkapan higienis steril.' },
          ],
        },
        {
          blockType: 'testimonials',
          title: 'Apa Kata Bunda yang Telah Menggunakan Kala?',
          subtitle: 'Kepuasan dan kebahagiaan keluarga Anda adalah energi kami.',
          items: [
            { quote: 'Setelah sesi pertama baby massage, Zayn langsung tidur nyenyak 4 jam berturut-turut. Bidan sangat ramah dan telaten!', author: 'Bunda Nadhira', role: 'Mama dari Baby Zayn (3 minggu)', area: 'Waru, Sidoarjo' },
            { quote: 'Pasca operasi caesar gerak serba nyeri. Bidan Kala datang bantu pijat laktasi dan baby massage. ASI langsung lancar dan badan enteng!', author: 'Bunda Clarissa', role: 'Mama dari Baby Kenzo (1 bulan)', area: 'Wiyung, Surabaya Barat' },
            { quote: 'Pijatannya lembut banget, beda sama dukun urut zaman dulu. Bidan jelasin fungsi tiap gerakan dengan jelas. Sangat recommended!', author: 'Bunda Sarah', role: 'Mama dari Baby Arka (2 bulan)', area: 'Rungkut, Surabaya Timur' },
          ],
        },
        {
          blockType: 'guarantee',
          badge: '🛡️ Komitmen Kepuasan 100%',
          title: 'Garansi Kenyamanan Buah Hati Bunda',
          description: 'Jika si kecil rewel atau Bunda merasa pelayanan bidan kami tidak sesuai standar kebidanan ramah yang kami janjikan, kami sediakan sesi evaluasi ulang gratis tanpa ribet.',
          note: '*Kenyamanan dan ketenangan Bunda serta si kecil adalah kehormatan bagi kami.',
        },
        {
          blockType: 'faq',
          title: 'Pertanyaan yang Sering Diajukan',
          subtitle: 'Informasi lengkap seputar kunjungan homecare Bidan Kala.',
          faqs: [
            { q: 'Kapan waktu terbaik untuk memijat bayi?', a: 'Waktu terbaik adalah saat bayi dalam kondisi tenang dan tidak mengantuk berat, sekitar 45 menit setelah menyusui agar tidak muntah.' },
            { q: 'Apakah Bunda perlu menyiapkan peralatan khusus?', a: 'Tidak perlu repot. Bidan Kala membawa perlak steril, minyak food-grade, serta perlengkapan pendukung bersih. Bunda cukup sediakan pakaian ganti si kecil.' },
            { q: 'Bagaimana jika si kecil menangis saat treatment?', a: 'Bidan kami tidak pernah memaksakan tindakan. Kami akan memberi jeda, menenangkan si kecil, atau mempersilakan Bunda menyusui terlebih dahulu.' },
          ],
        },
        {
          blockType: 'cta',
          badge: 'Slot Terbatas Setiap Hari',
          headline: 'Berikan Sentuhan Terbaik untuk Tumbuh Kembang Buah Hati',
          description: 'Konsultasikan kebutuhan perawatan si kecil bersama Bidan Kala sekarang juga via WhatsApp.',
          buttonText: 'Chat Bidan Kala via WhatsApp',
          buttonMessage: 'Halo Bidan Kala, saya mau reservasi homecare untuk si kecil',
          footnote: '⚡ Balas cepat dalam 5 menit · Bebas mom-shaming',
        },
      ],
    },
  ]

  if ((payload.collections as any)?.['landing-pages']) {
    for (const lp of initialLandingPages) {
      const existing = await (payload.find as any)({
        collection: 'landing-pages',
        where: { slug: { equals: lp.slug } },
      })
      if (existing.totalDocs === 0) {
        console.log(`Seeding landing page: ${lp.title}`)
        await (payload.create as any)({
          collection: 'landing-pages',
          data: lp,
        })
      } else if ((lp as any).layout && existing.docs[0]) {
        console.log(`Updating landing page with layout: ${lp.title}`)
        await (payload.update as any)({
          collection: 'landing-pages',
          id: existing.docs[0].id,
          data: {
            layout: (lp as any).layout,
          },
        })
      }
    }
  } else {
    console.log('ℹ️ Koleksi landing-pages legacy nonaktif; seed landing dilewati (Pages tetap di-seed).')
  }

  // 6. Seed Custom Pages (Unified: Theme & Canvas Sales Pages)
  // AG-001: Helper Lexical JSON sederhana untuk halaman statis yang dimigrasi ke CMS
  const lexicalParagraph = (text: string) => ({
    type: 'paragraph',
    version: 1,
    children: [{ type: 'text', version: 1, text, format: 0, detail: 0, mode: 'normal', style: '' }],
    direction: 'ltr',
    format: '',
    indent: 0,
  })
  const lexicalHeading = (tag: 'h2' | 'h3', text: string) => ({
    type: 'heading',
    tag,
    version: 1,
    children: [{ type: 'text', version: 1, text, format: 0, detail: 0, mode: 'normal', style: '' }],
    direction: 'ltr',
    format: '',
    indent: 0,
  })
  const lexicalList = (items: string[]) => ({
    type: 'list',
    listType: 'bullet',
    tag: 'ul',
    start: 1,
    version: 1,
    direction: 'ltr',
    format: '',
    indent: 0,
    children: items.map((item, idx) => ({
      type: 'listitem',
      version: 1,
      value: idx + 1,
      direction: 'ltr',
      format: '',
      indent: 0,
      children: [{ type: 'text', version: 1, text: item, format: 0, detail: 0, mode: 'normal', style: '' }],
    })),
  })
  const makeLexicalDoc = (children: any[]) => ({
    root: {
      type: 'root',
      version: 1,
      direction: 'ltr',
      format: '',
      indent: 0,
      children,
    },
  })

  const initialPages = [
    {
      title: 'Syarat dan Ketentuan Layanan',
      slug: 'syarat-ketentuan',
      description: 'Ketentuan pemesanan, reservasi homecare, higienitas medis, dan pembatalan kunjungan bidan Kala Moms and Baby Spa.',
      content: makeLexicalDoc([
        lexicalHeading('h2', '1. Pemesanan & Konfirmasi Jadwal'),
        lexicalParagraph('Reservasi layanan homecare Kala Moms and Baby Spa dilakukan melalui WhatsApp resmi dengan kuota terbatas maksimal 5 sesi per hari demi menjaga kualitas pendampingan bidan.'),
        lexicalHeading('h2', '2. Kebijakan Penjadwalan Ulang & Pembatalan'),
        lexicalParagraph('Perubahan jadwal kunjungan dapat dilakukan maksimal 3 jam sebelum waktu kedatangan bidan agar tim kami dapat mengatur rute kunjungan keluarga lain.'),
        lexicalHeading('h2', '3. Standar Keselamatan & Higienitas Medis'),
        lexicalParagraph('Seluruh tindakan dilakukan oleh bidan ber-STR aktif menggunakan perlak steril sekali pakai dan minyak pijat food-grade yang aman untuk kulit bayi.'),
      ]),
      showWhatsAppCta: true,
      whatsappCustomMessage: 'Halo Bidan Kala, saya mau tanya mengenai syarat dan ketentuan pemesanan',
      pageType: 'standard' as const,
      pageLayout: 'default' as const,
      _status: 'published',
    },
    {
      title: 'Tentang Kami',
      slug: 'tentang-kami',
      description: 'Mengenal Kala Moms and Baby Spa: Layanan homecare ibu dan bayi berstandar medis oleh bidan profesional ber-STR resmi di Surabaya dan Sidoarjo dengan prinsip zero mom-shaming.',
      showWhatsAppCta: true,
      whatsappCustomMessage: 'Halo Bu Bidan, saya membaca halaman Tentang Kami dan ingin konsultasi jadwal homecare',
      pageType: 'standard' as const,
      pageLayout: 'full_width' as const,
      layout: [
        {
          blockType: 'hero',
          badge: 'Filosofi & Nilai Layanan Kala',
          headline: 'Tumbuh Berkembang Bersama Kala — Bidan Sahabat Bunda',
          subheadline: 'Kala lahir dari pemahaman mendalam bahwa masa pasca-persalinan dan merawat bayi baru lahir adalah fase yang luar biasa indah, namun sekaligus rentan rasa cemas, lelah fisik, dan keraguan bagi orang tua baru.',
          ctaText: 'Hubungi Bidan Kala Sekarang',
          ctaMessage: 'Halo Bu Bidan, saya membaca halaman Tentang Kami dan ingin konsultasi jadwal homecare',
          bgStyle: 'gradient',
        },
        {
          blockType: 'solutions',
          title: 'Tiga Komitmen Utama Kala Homecare',
          subtitle: 'Setiap kunjungan ke rumah Bunda dilandasi oleh standar etika profesi kebidanan dan kehangatan manusiawi.',
          items: [
            {
              title: '01. 100% Bidan Bersertifikat',
              description: 'Bukan sekadar terapis pijat umum. Semua tenaga yang datang ke rumah Bunda adalah lulusan kebidanan berizin resmi, menguasai ilmu anatomi bayi, tanda bahaya neonatal, dan fisiologi laktasi. ✓ Verifikasi Kemenkes RI',
            },
            {
              title: '02. Zero Mom-Shaming',
              description: 'Kami percaya tidak ada Bunda yang sempurna, yang ada hanyalah Bunda yang selalu berusaha memberikan yang terbaik. Kami hadir untuk memvalidasi rasa lelah, bukan menghakimi pilihan menyusui atau pola asuh. ✓ Ruang Aman & Nyaman',
            },
            {
              title: '03. Higienitas Medis Ketat',
              description: 'Kulit bayi baru lahir sangat sensitif. Kala menggunakan linen steril sekali pakai, sterilisasi alat sebelum tindakan, dan minyak murni food-grade tanpa pewangi sintetik yang aman jika tertelan. ✓ Minyak Food-Grade Alami',
            },
          ],
        },
        {
          blockType: 'cta',
          badge: 'Homecare Surabaya & Sidoarjo',
          headline: 'Siap Merasakan Perawatan Hangat Bersama Bidan Kala?',
          description: 'Konsultasikan kebutuhan Bunda dan si kecil hari ini. Tim kami melayani area Surabaya dan Sidoarjo setiap hari.',
          buttonText: 'Hubungi Bidan Kala Sekarang',
          buttonMessage: 'Halo Bu Bidan, saya membaca halaman Tentang Kami dan ingin konsultasi jadwal homecare',
          footnote: 'Kunjungi juga halaman /tim-bidan untuk melihat profil lengkap bidan ber-STR kami.',
        },
      ],
      _status: 'published',
    },
    {
      title: 'Kebijakan Privasi & Perlindungan Data',
      slug: 'kebijakan-privasi',
      description: 'Kebijakan privasi resmi Kala Moms and Baby Spa. Transparansi perlindungan data kesehatan keluarga, penggunaan analitik website, dan komunikasi aman via WhatsApp.',
      content: makeLexicalDoc([
        lexicalParagraph('Selamat datang di situs resmi Kala Moms and Baby Spa ("Kala", "kami"). Kami sangat menghargai dan menjunjung tinggi privasi Bunda, buah hati, dan keluarga tercinta. Dokumen Kebijakan Privasi ini menjelaskan bagaimana kami mengumpulkan, menggunakan, menyimpan, dan melindungi informasi pribadi Anda saat mengakses website maupun saat berkomunikasi melalui kanal reservasi kami.'),
        lexicalHeading('h2', '1. Informasi yang Kami Kumpulkan'),
        lexicalParagraph('Kami membatasi pengumpulan data hanya pada hal-hal yang relevan untuk kebutuhan konsultasi kebidanan dan kenyamanan operasional homecare:'),
        lexicalList([
          'Data Teknis & Analitik Anonim: Data agregat seperti jenis perangkat, browser, halaman yang diakses, serta parameter kampanye (UTM) untuk mengukur performa situs.',
          'Data Komunikasi & Reservasi (via WhatsApp): Nomor telepon, nama sapaan Bunda, nama/usia si kecil, serta alamat kunjungan di Surabaya atau Sidoarjo untuk penjadwalan bidan.',
          'Informasi Riwayat Kesehatan Fisiologis: Riwayat singkat proses persalinan (normal/SC), keluhan bayi, atau kondisi laktasi dicatat secara tertutup demi keselamatan tindakan kebidanan.',
        ]),
        lexicalHeading('h2', '2. Penggunaan Kode Referensi dan Pelacakan Iklan'),
        lexicalParagraph('Untuk memahami efektivitas konten edukasi kami, sistem mencatat asal halaman atau promo yang Anda akses. Kami tidak menempelkan pelacak pihak ketiga yang menjual data Anda ke jaringan iklan pihak luar.'),
        lexicalHeading('h2', '3. Perlindungan & Kerahasiaan Data Medis'),
        lexicalList([
          'Data riwayat kesehatan dan alamat rumah Anda tidak akan pernah dijual, disewakan, atau dibagikan kepada pihak ketiga untuk tujuan pemasaran komersial.',
          'Foto atau video dokumentasi tindakan bayi hanya dapat diambil dan ditayangkan bila telah memperoleh persetujuan tertulis eksplisit dari orang tua.',
        ]),
        lexicalHeading('h2', '4. Hak Anda atas Data Pribadi'),
        lexicalList([
          'Mengetahui data kontak apa saja yang tersimpan di sistem administrasi kami.',
          'Meminta pembaruan atau koreksi data riwayat kunjungan rumah.',
          'Meminta penghapusan nomor telepon dan riwayat obrolan dari kontak reservasi kami setelah layanan selesai.',
        ]),
        lexicalHeading('h2', '5. Kontak & Pertanyaan Privasi'),
        lexicalParagraph('Bila Bunda memiliki pertanyaan, masukan, atau permohonan terkait privasi data, silakan menghubungi tim manajemen Kala melalui WhatsApp resmi atau Instagram @kala.babyspa (Area Operasional: Surabaya & Sidoarjo, Jawa Timur).'),
      ]),
      showWhatsAppCta: true,
      whatsappCustomMessage: 'Halo Bu Bidan, saya mau tanya seputar kebijakan layanan Kala',
      pageType: 'standard' as const,
      pageLayout: 'default' as const,
      _status: 'published',
    },
    {
      title: 'Solusi Tangis Kolik & Perut Kembung Bayi di Surabaya & Sidoarjo',
      slug: 'bayi-kolik',
      description: 'Perawatan homecare oleh bidan ber-STR resmi hadir langsung ke rumah Bunda. Terapi pijat ILU anatomi medis + evaluasi perlekatan menyusui untuk meredakan tangisan si kecil.',
      refCode: 'KALA-LP-BAYI-KOLIK-A',
      pageType: 'landing' as const,
      pageLayout: 'canvas' as const,
      showWhatsAppCta: true,
      whatsappCustomMessage: 'Halo Bidan Kala, saya mau konsultasi keluhan kolik si kecil',
      layout: convertLegacyLandingToBlocks(initialLandingPages.find((l) => l.slug === 'bayi-kolik') as any),
      _status: 'published',
    },
    {
      title: 'Pijat Ceria Newborn Homecare Surabaya & Sidoarjo | Bidan Ber-STR',
      slug: 'pijat-newborn',
      description: 'Sentuhan lembut pertama untuk kenyamanan tumbuh kembang si kecil. Perawatan homecare khusus bayi baru lahir (0-6 bulan) langsung di kamar Bunda.',
      refCode: 'KALA-LP-PIJAT-NEWBORN-A',
      pageType: 'landing' as const,
      pageLayout: 'canvas' as const,
      showWhatsAppCta: true,
      whatsappCustomMessage: 'Halo Bidan Kala, saya mau reservasi pijat ceria newborn',
      layout: convertLegacyLandingToBlocks(initialLandingPages.find((l) => l.slug === 'pijat-newborn') as any),
      _status: 'published',
    },
    {
      title: 'Reservasi Online Homecare Bidan Kala | Surabaya & Sidoarjo',
      slug: 'reservasi-online',
      description: 'Si kecil lebih tenang, tidur lebih nyenyak, tumbuh lebih optimal. Layanan pijat & perawatan profesional untuk bayi dan ibu nifas langsung di rumah Bunda.',
      refCode: 'KALA-LP-RESERVASI-ONLINE-A',
      pageType: 'landing' as const,
      pageLayout: 'canvas' as const,
      showWhatsAppCta: true,
      whatsappCustomMessage: 'Halo Bidan Kala, saya mau reservasi homecare untuk si kecil',
      layout: (initialLandingPages.find((l) => l.slug === 'reservasi-online') as any)?.layout || [],
      _status: 'published',
    },
  ]

  for (const pg of initialPages) {
    const existing = await payload.find({
      collection: 'pages',
      where: { slug: { equals: pg.slug } },
    })
    if (existing.totalDocs === 0) {
      console.log(`Seeding custom page: ${pg.title}`)
      await (payload.create as any)({
        collection: 'pages',
        data: pg,
        draft: false,
      })
    } else {
      console.log(`Updating custom page metadata: ${pg.title}`)
      await (payload.update as any)({
        collection: 'pages',
        id: existing.docs[0].id,
        data: {
          pageType: pg.pageType,
          pageLayout: pg.pageLayout,
          refCode: pg.refCode,
          layout: (pg as any).layout || existing.docs[0].layout,
        },
      })
    }
  }

  // AG-001: 6b. Seed ServiceAreas (Area Jangkauan Homecare termasuk Surabaya Utara)
  const initialServiceAreas = [
    {
      name: 'Surabaya Timur',
      slug: 'surabaya-timur',
      city: 'Surabaya' as const,
      uniqueDescription: 'Area padat residensial keluarga muda Surabaya Timur meliputi Rungkut, Gunung Anyar, Sukolilo, Mulyorejo, dan sekitarnya. Terhubung cepat via jalur MERR (Middle East Ring Road) dan OERR.',
      landmarks: [{ name: 'Galaxy Mall & MERR' }, { name: 'Rungkut Asri & Pandugo' }, { name: 'Klampis & Manyar' }, { name: 'Pakuwon City Laguna' }],
      estimatedArrivalMinutes: '20-35 menit',
      availableServices: [{ serviceName: 'Kala Bundle Duo (Mom & Baby)' }, { serviceName: 'Pijat Ceria Newborn' }, { serviceName: 'Pijat Laktasi & Oksitosin' }, { serviceName: 'Cukur Rambut & Pijat Selapanan' }],
      active: true,
    },
    {
      name: 'Surabaya Barat',
      slug: 'surabaya-barat',
      city: 'Surabaya' as const,
      uniqueDescription: 'Kawasan pemukiman modern Surabaya Barat mencakup Wiyung, CitraLand, Graha Family, Sambikerep, HR Muhammad, hingga Pakuwon Mall. Tim bidan kami siap berkunjung tanpa Bunda perlu terjebak kemacetan Mayjen Sungkono.',
      landmarks: [{ name: 'Pakuwon Mall & Supermall' }, { name: 'CitraLand Fresh Market' }, { name: 'Graha Family & Dian Istana' }, { name: 'Wiyung Royal Residence' }],
      estimatedArrivalMinutes: '25-45 menit',
      availableServices: [{ serviceName: 'Kala Bundle Duo' }, { serviceName: 'Pijat Ceria Newborn' }, { serviceName: 'Pijat Kolik & Kembung' }, { serviceName: 'Perawatan Tali Pusat & Mandi Bayi' }],
      active: true,
    },
    {
      name: 'Surabaya Selatan',
      slug: 'surabaya-selatan',
      city: 'Surabaya' as const,
      uniqueDescription: 'Mencakup area Wonokromo, Ketintang, Gayungan, Pagesangan, Jemursari, hingga Kutisari. Akses cepat dekat jalur frontage Ahmad Yani memudahkan jadwal kunjungan homecare tepat waktu.',
      landmarks: [{ name: 'Royal Plaza & Ahmad Yani' }, { name: 'Jemursari & Margorejo' }, { name: 'Ketintang & Gayungan' }, { name: 'Kutisari & Prapen' }],
      estimatedArrivalMinutes: '25-40 menit',
      availableServices: [{ serviceName: 'Kala Bundle Duo' }, { serviceName: 'Pijat Ceria Newborn' }, { serviceName: 'Pijat Nifas & Laktasi' }, { serviceName: 'Kala Bundle Selapan Full' }],
      active: true,
    },
    {
      name: 'Surabaya Pusat',
      slug: 'surabaya-pusat',
      city: 'Surabaya' as const,
      uniqueDescription: 'Menjangkau kawasan jantung kota: Tegalsari, Gubeng, Genteng, Bubutan, dan sekitarnya. Cocok bagi Bunda bekerja maupun keluarga urban yang mengutamakan privasi dan kenyamanan homecare profesional.',
      landmarks: [{ name: 'Tunjungan Plaza' }, { name: 'Stasiun Gubeng & Kertajaya' }, { name: 'Embong Malang & Basuki Rahmat' }, { name: 'Kusuma Bangsa' }],
      estimatedArrivalMinutes: '25-40 menit',
      availableServices: [{ serviceName: 'Kala Bundle Duo' }, { serviceName: 'Pijat Bayi Stimulasi' }, { serviceName: 'Pijat Laktasi' }, { name: 'Paket Newborn Care' }],
      active: true,
    },
    {
      name: 'Surabaya Utara',
      slug: 'surabaya-utara',
      city: 'Surabaya' as const,
      uniqueDescription: 'Layanan homecare bidan menjangkau Tambaksari, Kenjeran, Semampir, Pabean Cantian, hingga kawasan perbatasan Jembatan Suramadu dengan protokol higienis tinggi.',
      landmarks: [{ name: 'Kapas Krampung' }, { name: 'Kenjeran Park' }, { name: 'Perak Barat & Timur' }, { name: 'Plaza Marina / Kertajaya Indah' }],
      estimatedArrivalMinutes: '30-50 menit',
      availableServices: [{ serviceName: 'Pijat Ceria Newborn' }, { serviceName: 'Kala Bundle Duo' }, { serviceName: 'Cukur Rambut Bayi Steril' }, { serviceName: 'Perawatan Payudara Bengkak' }],
      active: true,
    },
    {
      name: 'Sidoarjo Kota & Sekitarnya',
      slug: 'sidoarjo',
      city: 'Sidoarjo' as const,
      uniqueDescription: 'Menjangkau area Waru, Sedati, Aloha, Buduran, Gedangan, Candi, Sukodono, hingga Sidoarjo Kota. Akses mudah dari perbatasan Surabaya Selatan dengan waktu tempuh terukur dan bebas ribet keluar rumah.',
      landmarks: [{ name: 'Bundaran Waru & Aloha' }, { name: 'Taman Pinang Indah' }, { name: 'Kahuripan Nirwana' }, { name: 'Juanda & Sedati' }],
      estimatedArrivalMinutes: '25-45 menit',
      availableServices: [{ serviceName: 'Kala Bundle Duo' }, { serviceName: 'Pijat Ceria Newborn' }, { serviceName: 'Kala Bundle Selapan Full' }, { serviceName: 'Pijat Terapi Kolik' }],
      active: true,
    },
  ]

  for (const area of initialServiceAreas) {
    const existing = await payload.find({
      collection: 'service-areas',
      where: { slug: { equals: area.slug } },
    })
    if (existing.totalDocs === 0) {
      console.log(`Seeding service area: ${area.name}`)
      await (payload.create as any)({
        collection: 'service-areas',
        data: area,
      })
    }
  }

  // 7. Seed Block Templates (Pustaka Template Blok)
  const initialTemplates = [
    {
      name: 'Template Galeri Momen & Testimoni',
      slug: 'template-galeri-testimoni',
      category: 'galeri',
      description: 'Kombinasi blok dokumentasi foto tindakan bidan dan ulasan kepuasan Bunda untuk meningkatkan rasa percaya (social proof).',
      layout: [
        {
          blockType: 'gallery',
          badge: 'Dokumentasi Kala',
          title: 'Momen Hangat & Ceria Buah Hati Bersama Bidan',
          subtitle: 'Dokumentasi asli kenyamanan penanganan homecare langsung di kamar Bunda di Surabaya & Sidoarjo.',
          columns: '3',
          bgStyle: 'warm',
          images: [
            {
              imageUrlFallback: '/images/hero-baby.jpg',
              caption: 'Pijat kolik meredakan perut begah Baby Zayn',
              tag: 'Baby Massage · 1 Bulan',
            },
            {
              imageUrlFallback: '/images/hero-baby.jpg',
              caption: 'Stimulasi sensori taktil lembut untuk newborn',
              tag: 'Newborn Ceria · 2 Minggu',
            },
            {
              imageUrlFallback: '/images/hero-baby.jpg',
              caption: 'Pijat laktasi nifas melancarkan ASI Bunda',
              tag: 'Postpartum Mom Care',
            },
          ],
        },
        {
          blockType: 'testimonials',
          title: 'Apa Kata Bunda yang Telah Menggunakan Kala?',
          subtitle: 'Kepuasan dan kebahagiaan keluarga Anda adalah energi utama kami.',
          items: [
            {
              quote: 'Setelah sesi pertama baby massage, Zayn langsung tidur nyenyak 4 jam berturut-turut. Bidan sangat ramah dan telaten!',
              author: 'Bunda Nadhira',
              role: 'Mama dari Baby Zayn (3 minggu)',
              area: 'Waru, Sidoarjo',
            },
            {
              quote: 'Pasca operasi caesar gerak serba nyeri. Bidan Kala datang bantu pijat laktasi dan baby massage. ASI langsung lancar dan badan enteng!',
              author: 'Bunda Clarissa',
              role: 'Mama dari Baby Kenzo (1 bulan)',
              area: 'Wiyung, Surabaya Barat',
            },
          ],
        },
      ],
    },
    {
      name: 'Template Penawaran Promo & WhatsApp Langsung',
      slug: 'template-promo-kilat',
      category: 'promo',
      description: 'Template ringkas untuk promo kilat: Hero banner diskon langsung ke WhatsApp CTA.',
      layout: [
        {
          blockType: 'hero',
          badge: '⚡ Promo Terbatas Khusus Pekan Ini',
          headline: 'Booking Homecare Bidan Kala, Diskon Spesial Treatment Pertama',
          subheadline: 'Perawatan lembut penuh kasih untuk Bunda & Bayi langsung di rumah oleh bidan ber-STR resmi.',
          price: 'Mulai Rp60.000',
          duration: '40 Menit',
          ctaText: 'Klaim Promo via WhatsApp',
          ctaMessage: 'Halo Bidan Kala, saya mau klaim promo diskon treatment pertama',
          bgStyle: 'gradient',
        },
        {
          blockType: 'cta',
          badge: 'Slot Terbatas',
          headline: 'Amankan Jadwal Bidan ke Rumah Anda Sekarang',
          description: 'Tim kami merespons cepat setiap hari demi kenyamanan buah hati Anda.',
          buttonText: '💬 Chat WhatsApp Bidan Sekarang',
          buttonMessage: 'Halo Bidan Kala, saya mau reservasi homecare promo',
          footnote: '⚡ Respon cepat dalam 5 menit · Bebas mom-shaming',
        },
      ],
    },
  ]

  for (const tmpl of initialTemplates) {
    const existing = await payload.find({
      collection: 'block-templates',
      where: { slug: { equals: tmpl.slug } },
    })
    if (existing.totalDocs === 0) {
      console.log(`Seeding block template: ${tmpl.name}`)
      await (payload.create as any)({
        collection: 'block-templates',
        data: tmpl,
      })
    }
  }

  // 12. Seed Help Center & Admin SOP Guides
  const initialGuides = [
    {
      title: 'Tutorial 3 Menit: Membuat Landing Page Baru dari Template',
      category: 'panduan-lp',
      order: 1,
      summary: 'Cara tercepat membuat landing page iklan: pilih PageTemplate yang sudah ada, sesuaikan judul & harga, lalu terbitkan dalam 3 menit.',
      steps: [
        {
          stepNumber: '1',
          stepTitle: 'Pilih Template di Menu Page Templates',
          stepDetail: 'Buka menu "📑 Pustaka Template Halaman", pilih blueprint yang sesuai (misal: "LP Standar Kolik"). Klik tombol Duplikat untuk menyalin seluruh susunan blok secara instan.',
        },
        {
          stepNumber: '2',
          stepTitle: 'Ganti Teks Headline & Harga Promo',
          stepDetail: 'Pada panel Side-by-Side Live Preview, ganti judul Hero dan teks paket harga. Anda dapat langsung melihat hasil tampilannya di simulasi layar HP sebelah kanan secara real-time.',
        },
        {
          stepNumber: '3',
          stepTitle: 'Biarkan Ref Code Otomatis',
          stepDetail: 'Kosongkan kolom Ref Code. Sistem akan otomatis membuat kode pelacak terstandar (misal: KALA-LP-KOLIK-A) dan menyematkannya di tombol WhatsApp.',
        },
        {
          stepNumber: '4',
          stepTitle: 'Periksa Checklist Pra-Publish & Terbitkan',
          stepDetail: 'Pastikan checklist pra-publish berwarna hijau, lalu klik "Publish". Perhatikan widget status di atas editor: status akan berubah menjadi hijau saat website live di CDN.',
        },
      ],
      dosAndDonts: {
        dos: [
          { item: 'Gunakan selalu Page Template agar struktur konversi tetap teratur' },
          { item: 'Tulis kalimat empati bunda di baris pembuka hero' },
          { item: 'Periksa tampilan live preview di ukuran Mobile (375px)' },
        ],
        donts: [
          { item: 'Jangan menambahkan lebih dari satu blok Hero (H1 ganda)' },
          { item: 'Jangan menghapus tombol WhatsApp CTA' },
          { item: 'Jangan menjanjikan kesembuhan instan medis' },
        ],
      },
    },
    {
      title: 'Pedoman Etika Bahasa Iklan Kesehatan & Regulasi Kemenkes',
      category: 'etika-iklan-medis',
      order: 2,
      summary: 'Kamus kata terlarang dan aturan klaim etis kebidanan demi melindungi kredibilitas klinis dan legalitas izin operasional Kala.',
      steps: [
        {
          stepNumber: '1',
          stepTitle: 'Gunakan Kata Empati & Validasi Rasa Lelah',
          stepDetail: 'Alih-alih menakut-nakuti, gunakan bahasa validasi kehangatan: "Bayi rewel wajar Bunda, kami hadir mendampingi di rumah tanpa mom-shaming."',
        },
        {
          stepNumber: '2',
          stepTitle: 'Hindari Klaim Kesembuhan Mutlak',
          stepDetail: 'Layanan homecare kebidanan adalah stimulasi relaksasi dan kenyamanan tumbuh kembang, bukan terapi kuratif obat medis.',
        },
      ],
      dosAndDonts: {
        dos: [
          { item: 'Sebutkan "100% Ditangani Bidan Ber-STR Resmi"' },
          { item: 'Sebutkan "Minyak Alami Food-Grade Steril"' },
          { item: 'Sebutkan "Edukasi & Pijat Stimulasi Ilmiah"' },
        ],
        donts: [
          { item: 'DILARANG: "Menyembuhkan kolik seketika / pasti sembuh"' },
          { item: 'DILARANG: "100% aman tanpa risiko apapun"' },
          { item: 'DILARANG: Memberi diagnosis medis (misal: mendiagnosis infeksi)' },
        ],
      },
    },
    {
      title: 'Standar Foto & Format Media Gambar',
      category: 'standar-foto-media',
      order: 3,
      summary: 'Panduan upload foto langsung dari ponsel agar website tetap super cepat dimuat calon Bunda.',
      steps: [
        {
          stepNumber: '1',
          stepTitle: 'Foto Langsung dari Ponsel',
          stepDetail: 'Admin bebas mengunggah foto langsung dari kamera HP. Sistem otomatis mengecilkan dan mengonversi menjadi WebP ringan (<200KB).',
        },
        {
          stepNumber: '2',
          stepTitle: 'Isi Teks Deskripsi (Alt Text)',
          stepDetail: 'Tuliskan deskripsi singkat foto dalam 4-8 kata (misal: "Bidan Kala sedang melakukan pijat relaksasi bayi di rumah"). Ini penting untuk Google SEO dan aksesibilitas.',
        },
      ],
      dosAndDonts: {
        dos: [
          { item: 'Pastikan pencahayaan foto bayi hangat dan jelas' },
          { item: 'Pastikan linen dan seragam bidan tampak rapi dan bersih' },
        ],
        donts: [
          { item: 'Jangan upload foto tanpa izin tertulis dari orang tua bayi' },
          { item: 'Jangan biarkan kolom Alt Text kosong saat upload' },
        ],
      },
    },
  ]

  for (const guide of initialGuides) {
    const existing = await (payload.find as any)({
      collection: 'help-center',
      where: { title: { equals: guide.title } },
    })
    if (existing.totalDocs === 0) {
      console.log(`Seeding help guide: ${guide.title}`)
      await (payload.create as any)({
        collection: 'help-center',
        data: guide,
      })
    }
  }

    // 7. Seed initial SiteSettings if needed
  try {
    const settings = await (payload as any).findGlobal({
      slug: 'site-settings',
    });
    if (!settings?.whatsappNumber) {
      console.log('Seeding initial SiteSettings...');
      await (payload as any).updateGlobal({
        slug: 'site-settings',
        data: {
          whatsappNumber: '6281234567890',
          whatsappNumberFormatted: '+62 812-3456-7890',
          instagram: '@kala.babyspa',
          operationalHours: 'Senin - Minggu: 08.00 - 17.00 WIB',
          operationalSchedule: {
            timezone: 'Asia/Jakarta',
            days: [
              { day: '0', closed: false, open: '08:00', close: '17:00' },
              { day: '1', closed: false, open: '08:00', close: '17:00' },
              { day: '2', closed: false, open: '08:00', close: '17:00' },
              { day: '3', closed: false, open: '08:00', close: '17:00' },
              { day: '4', closed: false, open: '08:00', close: '17:00' },
              { day: '5', closed: false, open: '08:00', close: '17:00' },
              { day: '6', closed: false, open: '08:00', close: '17:00' },
            ],
            afterHoursAnnouncement: 'Terima kasih telah menghubungi Kala Moms & Baby Spa. Layanan konsultasi saat ini sedang di luar jam operasional (08.00–17.00 WIB). Pesan Bunda telah tercatat dalam antrean dan akan segera dihubungi oleh Bidan kami besok pagi.',
          },
          heroBadgeText: '✨ 100% Bidan Resmi Ber-STR & Terverifikasi Kemenkes',
          socialProofText: 'Dipercaya 1000+ Orang Tua di Surabaya & Sidoarjo',
          coverageAreas: [
            { area: 'Surabaya Barat (Wiyung, Lakarsantri, Sambikerep, CitraLand)' },
            { area: 'Surabaya Timur (Rungkut, Sukolilo, Mulyorejo, Pakuwon City)' },
            { area: 'Surabaya Selatan (Wonokromo, Gayungan, Jambangan)' },
            { area: 'Surabaya Pusat (Tegalsari, Genteng, Gubeng)' },
            { area: 'Surabaya Utara (Kenjeran, Tambaksari)' },
            { area: 'Sidoarjo (Waru, Gedangan, Sedati, Candi, Buduran)' },
          ],
        },
      });
    }
  } catch (err) {
    console.debug('SiteSettings global init skipped or failed:', (err as Error).message);
  }

  console.log('Seeding completed successfully!')
  process.exit(0)
}

if (process.argv[1]?.includes('seed')) {
  seed().catch((err) => {
    console.error('Seed error:', err)
    process.exit(1)
  })
}
