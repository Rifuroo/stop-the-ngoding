# TaniLink

Sistem penawaran panen koperasi untuk **Tech League 2026 (GDGoC IPB University)**: pengurus koperasi memberi instruksi singkat, agen AI (`@google/adk` + Gemini) memeriksa harga pasar, stok anggota, dan pembeli yang cocok, lalu berhenti di **gerbang persetujuan manusia (HITL)** sebelum penawaran diproses dan dicatat ke `outbox_messages`.

Two processes: a React frontend at the repo root, a Fastify backend in `backend/`.

## Key Features

- **Perencanaan & Tool Calling Otomatis:** agen memanggil `get_market_price`, `check_farmer_stock`, `query_buyers`, `calculate_offer`, dan `draft_offer_message` secara berurutan (termasuk pemecahan volume adaptif, mis. 300 kg → 180 kg + 120 kg).
- **Gerbang Persetujuan Manusia (HITL):** seluruh draf penawaran berhenti di status `pending_approval` (atau `gate_price_low` jika harga di bawah acuan pasar) untuk di-**Approve / Edit / Reject**.
- **Reservasi Stok Transaksional:** saat penawaran disetujui, reservasi stok berpindah dari `reserved` ke `consumed` secara atomik di PostgreSQL.
- **Peta Rute & Audit Log:** peta interaktif Leaflet untuk distribusi pembeli serta catatan kronologis setiap aksi agen dan keputusan pengurus.
- **Proteksi Kuota LLM:** `POST /api/agent/runs` dibatasi rate limit **5 permintaan/menit per IP** (`429 RATE_LIMITED`), panjang prompt maks 500 karakter, maks 12 langkah tool, dan timeout 60 detik.

## Tech Stack

- **Frontend:** React 19, Vite 6, Tailwind CSS 4, Leaflet, Lucide Icons
- **Backend:** Fastify 5, TypeScript, Node.js, PostgreSQL (`pg`), Zod 4, `@google/adk` 2.7.0
- **Database:** Supabase (PostgreSQL)

## Prerequisites

- Node.js 24+ (or 26)
- `psql` (PostgreSQL client) for migrations and the demo reset (or Supabase SQL Editor)
- A Postgres database (Supabase project or local) reachable from `SUPABASE_DB_URL`

## Environment Variables

Copy `backend/.env.example` to `backend/.env` and fill in the required keys:

- `SUPABASE_DB_URL` (wajib): Postgres connection string
- `TEST_SUPABASE_DB_URL` (untuk `npm test`): connection string ke database `tanilink_test`
- `GEMINI_API_KEY` (opsional): API key untuk menjalankan `POST /api/agent/runs` secara live
- `GEMINI_MODEL` (opsional, default `gemini-2.5-flash`): ID model Gemini
- `PORT` (opsional, default `3001`), `CORS_ORIGIN` (opsional, default `http://localhost:5173`)

Details are in [`backend/README.md`](backend/README.md#environment).

## Getting Started

```bash
npm install                            # frontend deps (repo root)
cd backend && npm install              # backend deps
cp backend/.env.example backend/.env   # then fill SUPABASE_DB_URL
```

### Migrate and seed

```bash
bash backend/scripts/migrate.sh
```

Not idempotent: it expects a fresh `public` schema. See [`backend/README.md`](backend/README.md#migrations-and-seed) for reset commands.

### Run

```bash
cd backend && npm run dev    # API on http://localhost:3001
npm run dev                  # in another shell, repo root: UI on http://localhost:5173
```

Vite proxies `/api` to `http://localhost:3001`.

## Usage Example

1. Buka `http://localhost:5173` lalu pindah ke tab **Alur Agen**.
2. Jalankan instruksi contoh:
   > `Anggota kami panen cabai rawit merah 300 kg minggu depan, carikan pembeli dan buatkan penawaran.`
3. Atau lewat API:

```bash
curl -X POST http://localhost:3001/api/agent/runs \
  -H "Content-Type: application/json" \
  -d '{"prompt":"Anggota kami panen cabai rawit merah 300 kg minggu depan, carikan pembeli dan buatkan penawaran."}'
# -> 202 {"runId":"..."}

curl http://localhost:3001/api/agent/runs/<runId>
# -> {"status":"completed", ...}
```

4. Tinjau draf penawaran di tab **Approval** (`Approve`, `Edit`, atau `Reject`).

## Demo Credentials

Akses demo bersifat **publik tanpa login** (tidak memerlukan username/password) sesuai ketentuan pengujian mandiri dewan juri Tech League 2026.

## Test

```bash
cd backend && npm test       # 84 tests (uses TEST_SUPABASE_DB_URL)
cd backend && npm run typecheck
npm run build                # frontend production build
```

## License & Acknowledgments

- **Lisensi:** MIT (atau untuk keperluan demonstrasi kompetisi Tech League 2026).
- **Data:** Seluruh data petani, pembeli, kontak, dan transaksi pada aplikasi ini adalah **data sintetis/dummy**. Referensi harga komoditas mengacu pada struktur harga pasar publik (PIHPS).
- **Batasan Teknis:** Pengiriman penawaran keluar pada MVP ini dicatat ke tabel `outbox_messages` (simulasi outbox) dan belum terhubung ke WhatsApp Business API resmi; integrasi WhatsApp/Telegram/Email berada pada roadmap pengembangan lanjutan.
- **Deklarasi AI:** Pengembangan dibantu alat AI untuk brainstorming, dokumentasi, dan debugging sesuai ketentuan Tech League 2026.
