# Panduan Integrasi Agen AI & Otomasi KalaWeb (Agent Onboarding Guide)
**Target Audiens:** AI Coding Assistants, Agen Penulis Konten, Integrator n8n/Zapier, Developer Backend.  
**Versi Protokol:** MCP 2024-11-05 / REST v1.0  
**Catatan Regulasi (diperbarui 2026-12-30):** Guard klaim medis otomatis (Permenkes 1787/2010, ED-003) **deprecated** di CMS & Automation. Sistem tidak lagi memblokir frasa klaim medis secara otomatis; kepatuhan menjadi tanggung jawab editorial manusia. Daftar frasa di dokumen ini tetap dipertahankan sebagai panduan penulisan. 

---

## 1. Ikhtisar & Arsitektur

Agen AI yang berinteraksi dengan KalaWeb bekerja di bawah prinsip **Least Privilege** menggunakan peran `automation`. Agen tidak memiliki akses langsung ke database PostgreSQL, melainkan melalui **Kala Automation Gateway** atau **MCP Server**.

```
[Agen AI / Bot] ──(MCP stdio / REST API)──> [Kala Automation Gateway]
                                                    │
                   ┌────────────────────────────────┴────────────────────────────────┐
                   ▼                                                                 ▼
      [Validasi Struktur & Panjang]                                            [Idempotency Cache]
   (guard klaim medis deprecated 2026-12-30)                                            (Kunci Idempotency 24h)
                   │                                                                 │
                   └────────────────────────────────┬────────────────────────────────┘
                                                    ▼
                                          [Payload CMS 3.0 Core]
                                            (Articles, Media)
```

---

## 2. Kredensial & Autentikasi

Setiap agen wajib mengirimkan API Key pada header HTTP:

```http
Authorization: users API-Key <KALA_AUTOMATION_API_KEY>
Idempotency-Key: <UUID-v4>
Content-Type: application/json
```

> [!IMPORTANT]
> **Batasan Hak Akses Peran `automation`:**
> - ✅ Boleh membaca: `articles`, `services`, `service-areas`, `faq`, `testimonials`, `media`.
> - ✅ Boleh membuat/memperbarui: `articles` (status `draft` atau `in_review`), mengunggah `media`.
> - ❌ **DILARANG (403 Forbidden):** Mengubah tarif `services`, memodifikasi halaman `pages`/`landing-pages`, mengubah data staf `midwives`, atau mengelola akun `users`.

---

## 3. Daftar 12 Tool Resmi (MCP & API)

| Tool Name | Fungsi | Kapan Digunakan |
|---|---|---|
| `get_articles` | Ambil daftar artikel terbit/draf | Memeriksa artikel yang sudah ada sebelum menulis topik baru |
| `get_article_by_slug` | Ambil artikel lengkap per slug | Membaca referensi atau memperbarui isi artikel |
| `create_article` | Buat artikel baru dari Markdown | Menulis draf edukasi kesehatan baru (idempoten) |
| `update_article` | Perbarui isi atau metadata draf | Merevisi teks atau menyempurnakan SEO |
| `validate_content` | Dry-run validasi struktur & panjang | **Wajib dijalankan sebelum menyimpan** untuk mengecek kelengkapan struktur dan panjang kata (tanpa pemblokiran klaim medis otomatis) |
| `get_services` | Ambil katalog resmi paket layanan & tarif | Mengambil data harga dan durasi resmi |
| `get_service_areas` | Ambil jangkauan kota & estimasi waktu | Mengetahui cakupan kecamatan di Surabaya & Sidoarjo |
| `get_faq` | Ambil tanya-jawab resmi klinik | Menjawab pertanyaan umum orang tua |
| `upload_media` | Unggah gambar/PDF dengan alt text | Menyematkan foto ke artikel (menghasilkan URL CDN absolut) |
| `get_seo_audit` | Audit skor SEO substantif | Mengevaluasi panjang judul, deskripsi, dan kedalaman kata |
| `trigger_deploy` | Memicu antrean build Cloudflare Pages | Setelah konten disetujui terbit |
| `get_deploy_status` | Cek status build Cloudflare Pages | Menunggu hingga situs publik live |

---

## 4. Alur Kerja Standar Agen Penulis Artikel (Workflow)

```mermaid
sequenceDiagram
    participant Agent as Agen AI
    participant Gateway as Automation Gateway
    participant CMS as Payload CMS
    participant CF as Cloudflare Pages

    Agent->>Gateway: 1. validate_content(title, markdownContent)
    Note over Gateway: Cek struktur & panjang kata (tanpa guard klaim medis; deprecated 2026-12-30)
    Gateway-->>Agent: valid: true, violations: []

    Agent->>Gateway: 2. create_article(dryRun: true, idempotencyKey: "uuid-1")
    Gateway-->>Agent: dryRun: true, astNodesCount: 14

    Agent->>Gateway: 3. create_article(dryRun: false, idempotencyKey: "uuid-1")
    Gateway->>CMS: Simpan artikel (status: 'draft')
    CMS-->>Gateway: OK (id: art-123)
    Gateway-->>Agent: success: true, status: 'draft'

    Note over Agent: Bidan Koordinator memeriksa & menyetujui di CMS Admin
```

---

## 5. Regulasi Etika Medis (Permenkes No. 1787/2010) — Panduan Editorial

Kala Moms and Baby Spa beroperasi dengan standar etika kebidanan klinis tertinggi. **(Diperbarui 2026-12-30)** Guard klaim medis otomatis (ED-003, Permenkes 1787/2010) telah **deprecated/dihapus** di CMS & Automation; sistem **tidak lagi memblokir** frasa klaim medis secara otomatis. Kepatuhan terhadap etika medis menjadi tanggung jawab editorial manusia (reviewer medis/bidan).

Sebagai panduan penulisan, **hindari** frasa klaim absolut berikut (daftar ini panduan editorial, bukan daftar blokir otomatis):

- ⚠️ `pasti sembuh`
- ⚠️ `dijamin sembuh`
- ⚠️ `100% sembuh` / `garansi sembuh`
- ⚠️ `100% aman`
- ⚠️ `tanpa efek samping apapun`
- ⚠️ `bebas komplikasi mutlak`

### Contoh Penulisan yang Benar vs Salah:
- ❌ **Hindari:** "Pijat ILU dijamin sembuh 100% mengatasi kolik si kecil."
- ✅ **Disarankan:** "Pijat taktil berbasis anatomi ILU membantu merelaksasi dinding perut bayi dan melancarkan pelepasan gas penyebab kembung."

---

## 6. Contoh Pemanggilan via MCP (JSON-RPC)

### Request:
```json
{
  "jsonrpc": "2.0",
  "id": 101,
  "method": "tools/call",
  "params": {
    "name": "create_article",
    "arguments": {
      "title": "Panduan Stimulasi Tumbuh Kembang Bayi 3 Bulan",
      "slug": "stimulasi-bayi-3-bulan",
      "excerpt": "Panduan bidan mengenai tahapan motorik kasar dan stimulasi visual bayi usia 3 bulan.",
      "contentMarkdown": "## Perkembangan Bayi 3 Bulan\nPada usia ini si kecil mulai dapat menegakkan kepala...\n\n### Stimulasi yang Disarankan\n- Tummy time teratur di matras rata\n- Mengajak berbicara tatap muka",
      "category": "tumbuh-kembang",
      "focusKeyword": "stimulasi bayi 3 bulan",
      "status": "draft",
      "dryRun": false,
      "idempotencyKey": "kala-agent-article-20261103-001"
    }
  }
}
```

### Response Sukses:
```json
{
  "jsonrpc": "2.0",
  "id": 101,
  "result": {
    "content": [
      {
        "type": "text",
        "text": "{\n  \"success\": true,\n  \"action\": \"created\",\n  \"data\": {\n    \"slug\": \"stimulasi-bayi-3-bulan\",\n    \"status\": \"draft\"\n  }\n}"
      }
    ]
  }
}
```
