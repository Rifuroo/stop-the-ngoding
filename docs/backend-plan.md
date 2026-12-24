# Rencana Backend TaniLink

Status: draf rencana, belum diimplementasikan.
Tanggal: 22 Desember 2026.
Target: backend untuk frontend `src/` TaniLink (sistem penawaran panen koperasi dengan agen ADK dan gerbang persetujuan pengurus).

## 1. Keputusan yang sudah disepakati

| Area | Keputusan |
| --- | --- |
| Bahasa dan framework | TypeScript + Fastify + Zod |
| Database | Supabase Postgres (lokal dulu via Supabase CLI + Docker) |
| Akses database | Backend memakai service role key. Frontend tidak akses Supabase langsung. RLS aktif dan menolak akses anon. |
| Agen | Google ADK JS (`@google/adk`, versi 2.7.0 terlihat di npm saat perencanaan) |
| LLM | Gemini API key, model flash (bisa diatur lewat env) |
| Pengiriman pesan | Simulasi outbox di database. Tidak ada pengiriman WhatsApp/Telegram/Email asli. |
| Harga pasar | Histori harga acuan dari import PIHPS Bank Indonesia nasional (`Semua Provinsi`) ke tabel `market_prices`. Import manual, belum ada scheduler. |
| Stok | Reservasi stok transaksional per lot panen. Approve mengonsumsi reservasi, reject melepas reservasi. |
| Update frontend | REST + polling ringan. Realtime ditunda. |
| Deploy | Lokal dulu. Serverless ditunda dan direncanakan sebagai fase terpisah. |
| Auth | Ditunda, direncanakan opsional di akhir. Sementara aktor dicatat sebagai label `Pengurus`. |

## 2. Arsitektur

```
Frontend React (root repo)
        |  REST /api, polling ringan
        v
Fastify + TypeScript (folder backend/)
        |-- Supabase JS (service role) --> Supabase Postgres lokal
        |-- RPC Postgres (transaksi stok, offer, outbox, audit)
        |-- @google/adk --> Gemini API
```

Prinsip:

1. Semua uang dalam rupiah bulat (`integer`), volume dalam kg bulat. Tidak ada float untuk uang.
2. Backend adalah satu-satunya sumber kebenaran status, harga acuan, ongkos kirim, gate, dan stok.
3. LLM tidak boleh dipercaya menghitung atau menentukan gate. Agen hanya memilih kombinasi yang masuk akal; backend menghitung ulang dan memvalidasi sebelum menyimpan draf.
4. Agen tidak punya tool untuk mengirim pesan. Pengiriman hanya terjadi setelah approve manusia lewat endpoint deterministik.
5. Mutasi yang menyentuh stok, status offer, outbox, dan audit dijalankan dalam satu fungsi Postgres (RPC) agar atomik.
6. Backend memakai service role key. Semua tabel mengaktifkan RLS tanpa policy untuk anon/authenticated.

### Struktur folder

```
backend/
  package.json
  tsconfig.json
  .env.example
  src/
    server.ts
    env.ts
    supabase.ts
    routes/
      health.ts
      market.ts
      commodities.ts
      offers.ts
      agent-runs.ts
      farmers.ts
      buyers.ts
      logs.ts
    services/
      offers.ts
      stock.ts
      outbox.ts
      audit.ts
      agent-runs.ts
    agent/
      runner.ts
      instructions.ts
      tools.ts
      trace.ts
    lib/
      money.ts
      validation.ts
      errors.ts
  supabase/
    migrations/
      0001_schema.sql
      0002_functions.sql
    seed.sql
  test/
```

Frontend tetap di root. Folder `backend/` berdiri sendiri agar `package.json` tidak bentrok.

### Environment

Backend:

- `PORT` (default 3000)
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `GEMINI_API_KEY` (nama env persis mengikuti dokumentasi `@google/adk` saat implementasi)
- `GEMINI_MODEL` (default model flash)
- `CORS_ORIGIN` (default `http://localhost:5173`)

Frontend:

- `VITE_API_URL` (default `/api`; di dev Vite mem-proxy `/api` ke `http://localhost:3000`)

`.env` tidak masuk git. `.env.example` mencantumkan semua nama variabel.

## 3. Model data

Semua tabel di schema `public`, dengan `created_at timestamptz default now()`.

### Enums

- `offer_status`: `pending_approval`, `gate_price_low`, `sent`, `rejected`
- `gate_level`: `standard`, `elevated`
- `run_status`: `queued`, `running`, `completed`, `failed`
- `reservation_status`: `reserved`, `consumed`, `released`
- `trace_status`: `done`, `warning`, `error`
- `audit_type`: `tool`, `plan`, `gate`, `warning`, `approved`, `rejected`, `edit`

### Tabel

**commodities**

- `id text primary key` (contoh `cabai_rawit_merah`)
- `name text not null`
- `unit text not null default 'kg'`

**market_prices**

- `id bigserial primary key`
- `commodity_id text references commodities`
- `region text not null`
- `price_per_kg integer not null check (price_per_kg > 0)`
- `recorded_at timestamptz not null`
- `source text not null default 'seed'`
- index `(commodity_id, region, recorded_at desc)`

Harga acuan untuk pembuatan/edit offer adalah baris terbaru komoditas di region tersebut, lalu disalin sebagai snapshot ke `offers.market_ref_price`.

**farmers**

- `id text primary key` (contoh `F-01`)
- `name text not null`
- `village text not null`

**harvest_lots**

- `id text primary key`
- `farmer_id text references farmers`
- `commodity_id text references commodities`
- `volume_kg integer not null check (volume_kg > 0)` (total panen)
- `harvest_date date`
- `quality text`
- index `(commodity_id, harvest_date)`

Stok tersedia tidak disimpan sebagai kolom. Dihitung dari:

```
available_kg = volume_kg - sum(reservasi reserved) - sum(reservasi consumed)
```

**stock_reservations**

- `id bigserial primary key`
- `offer_id text references offers`
- `harvest_lot_id text references harvest_lots`
- `volume_kg integer not null check (volume_kg > 0)`
- `status reservation_status not null`
- unique parsial `(offer_id, harvest_lot_id)` untuk baris berstatus `reserved`
- index `(harvest_lot_id, status)`

Alokasi ke lot dipilih backend secara deterministik (FIFO `harvest_date`, lalu `id`), bukan oleh LLM. Satu offer bisa memakai beberapa lot.

**buyers**

- `id text primary key`
- `name text not null`
- `city text not null`
- `type text not null`
- `max_order_kg integer not null check (max_order_kg > 0)`
- `channel text not null check (channel in ('WhatsApp','Telegram','Email'))`
- `coords_x numeric not null`, `coords_y numeric not null`
- `reliability integer not null check (reliability between 0 and 100)`
- `avg_price_vs_market_pct numeric(6,2)` (API memformat menjadi string seperti `+2.1%`)
- `logistics_cost_idr integer not null check (logistics_cost_idr >= 0)` (tarif datar per pembeli untuk simulasi)

**buyer_commodities**

- `buyer_id text references buyers`
- `commodity_id text references commodities`
- primary key `(buyer_id, commodity_id)`

**agent_runs**

- `id uuid primary key default gen_random_uuid()`
- `prompt text not null`
- `status run_status not null default 'queued'`
- `error text`
- `started_at timestamptz`
- `completed_at timestamptz`

**offers**

- `id text primary key default 'TL-' || nextval('offer_id_seq')`, sequence mulai 207
- `commodity_id text references commodities`
- `buyer_id text references buyers`
- `volume_kg integer not null check (volume_kg >= 10)`
- `market_ref_price integer not null check (market_ref_price > 0)`
- `offer_price integer not null check (offer_price >= 1000)`
- `logistics_cost integer not null check (logistics_cost >= 0)`
- `status offer_status not null`
- `gate_level gate_level not null`
- `delivery_date date`
- `split_note text not null default ''`
- `reasons jsonb not null default '[]'` (array string)
- `message_draft text not null`
- `run_id uuid references agent_runs`
- `approved_at timestamptz`, `approved_by text`
- `rejected_at timestamptz`, `rejected_by text`, `reject_reason text`
- `sent_at timestamptz`
- index `(status)`, `(commodity_id)`, `(buyer_id)`, `(created_at desc)`

Aturan gate:

- `offer_price < market_ref_price` berarti `status` dibuat `gate_price_low` dan `gate_level = 'elevated'`.
- Selain itu `status = 'pending_approval'` dan `gate_level = 'standard'`.
- Untuk offer yang masih pending, edit harga menghitung ulang keduanya.

**offer_trace_steps**

- `id bigserial primary key`
- `run_id uuid references agent_runs` (nullable)
- `offer_id text references offers` (nullable)
- `seq integer not null`
- `tool text not null`
- `result text not null`
- `duration_ms integer`
- `status trace_status not null default 'done'`
- constraint: minimal salah satu `run_id` atau `offer_id` terisi
- index `(offer_id, seq)`, `(run_id, seq)`

Trace milik run dilampirkan ke offer lewat `offers.run_id`. Offer seed boleh punya trace langsung lewat `offer_id`.

**outbox_messages**

- `id bigserial primary key`
- `offer_id text not null unique references offers` (satu offer hanya bisa terkirim sekali)
- `channel text not null`
- `recipient_name text not null`
- `body text not null`
- `status text not null default 'sent'` (simulasi)
- `simulated boolean not null default true`
- `created_at`, `sent_at`

**audit_logs**

- `id bigserial primary key`
- `offer_id text references offers` (nullable)
- `run_id uuid references agent_runs` (nullable)
- `actor text not null`
- `actor_type text not null check (actor_type in ('agent','human','system'))`
- `action text not null`
- `type audit_type not null`
- `metadata jsonb not null default '{}'`
- index `(created_at desc)`, `(offer_id)`

Audit hanya di-insert. Tidak ada endpoint update/delete. ID dikembalikan ke frontend sebagai `L-<id>`.

### State machine offer

```
                   approve                 (outbox dibuat)
pending_approval ---------------> sent
gate_price_low   ---------------> sent
      |  ^
 edit |  | edit (harga >= acuan jadi pending_approval)
      v  |
 pending_approval / gate_price_low
      |
      | reject
      v
   rejected

sent -> final, tolak approve/reject/edit (409)
rejected -> final, tolak approve/reject/edit (409)
```

Reservasi:

- Buat draf agen: alokasi lot + reservasi `reserved` dalam satu transaksi. Gagal stok cukup = batal semua.
- Edit volume: lepas reservasi `reserved` lama dan buat ulang alokasi sesuai volume baru dalam satu transaksi. Gagal stok cukup = rollback, offer tidak berubah.
- Approve: `reserved` menjadi `consumed`, offer `sent`, outbox dibuat, audit ditulis.
- Reject: `reserved` menjadi `released`, offer `rejected`, audit ditulis.
- Approve/reject bersamaan: kunci baris offer (`SELECT ... FOR UPDATE`) dan cek status di transaksi. Hanya satu yang menang; sisanya 409.

## 4. Kontrak API

Prefix `/api`. JSON. Error seragam:

```json
{ "error": { "code": "CONFLICT", "message": "Offer sudah diproses", "details": {} } }
```

Status: 400 validasi input, 404 tidak ditemukan, 409 konflik status, 422 aturan bisnis (stok kurang, net negatif), 500 error internal.

| Method | Path | Fungsi |
| --- | --- | --- |
| GET | `/health` | cek server + koneksi Supabase |
| GET | `/market-prices` | ticker: harga terbaru per komoditas + delta + sparkline + stok tersedia |
| GET | `/commodities` | daftar komoditas untuk filter |
| GET | `/offers` | daftar offer (bentuk sama dengan state frontend saat ini) |
| GET | `/offers/:id` | detail offer termasuk trace, alokasi lot, outbox status |
| POST | `/offers/:id/approve` | approve + konsumsi stok + outbox simulasi + audit |
| POST | `/offers/:id/reject` | reject dengan alasan + lepas stok + audit |
| PATCH | `/offers/:id` | edit `offerPrice` dan/atau `volumeKg` + realokasi stok + hitung ulang gate |
| POST | `/offers/bulk-approve` | approve semua offer pending untuk satu komoditas, atomik |
| POST | `/agent/runs` | mulai run ADK dari prompt, balas 202 `{ runId }` |
| GET | `/agent/runs/:runId` | status run + trace + offer yang dihasilkan |
| GET | `/farmers` | anggota + lot + stok tersedia/reservasi |
| GET | `/buyers` | direktori pembeli |
| GET | `/logs` | log audit terbaru, opsional `?offerId=` dan `?limit=` |

Bentuk response mengikuti nama field yang sudah dipakai frontend agar perubahan kecil: `commodityId`, `commodity`, `buyerId`, `buyer`, `city`, `channel`, `volumeKg`, `marketRefPrice`, `offerPrice`, `logisticsCost`, `status`, `gateLevel`, `createdAt` (ISO, diformat relatif oleh frontend), `deliveryDate`, `splitNote`, `reasons`, `messageDraft`, `trace`, `coords`. Field turunan dari join (`commodity`, `buyer`, `city`, `channel`, `coords`) diisi backend.

## 5. Rencana per fitur

### 5.1 Ticker harga pasar (`LiveTicker`)

Kebutuhan backend:

- Tabel `commodities` dan `market_prices` dengan seed histori (minimal 8 titik per komoditas untuk sparkline).
- `GET /market-prices` mengembalikan per komoditas: `id`, `name`, `price` (harga terbaru), `delta` (persen perubahan terhadap titik 7 hari lalu atau titik paling lama yang tersedia), `unit`, `region`, `sparkline` (array harga), `stockKg` (total stok tersedia).
- `GET /commodities` untuk filter komoditas.

Aturan:

- Harga yang ditampilkan adalah region utama tiap komoditas. Seed lokal memakai region Bogor; setelah import PIHPS semua komoditas hasil import memakai `region = 'Nasional'`. Model region disiapkan untuk harga per wilayah.
- Jika histori kosong, delta = 0 dan sparkline berisi harga terbaru saja.

Catatan (PIHPS):

- Harga acuan berasal dari PIHPS Bank Indonesia, baris nasional (`Semua Provinsi`), bukan harga pasar Bogor. Import dijalankan manual lewat `backend/scripts/scrape-pihps.ts`; 21 komoditas disimpan dengan `region='Nasional'` dan `source='pihps'`.
- Jalankan `npm run scrape:prices -- --days 8` di folder `backend/` (opsinya `--days N` dan `--end YYYY-MM-DD`). Tidak ada scheduler; import ulang aman karena upsert per `(komoditas, tanggal)`.
- Pisah `cabai_rawit` menjadi `cabai_rawit_merah` / `cabai_rawit_hijau` lewat `npm run split:cabai` (idempoten; tidak melakukan apa-apa bila `cabai_rawit` sudah tidak ada).
- Label kanan ticker menyebut sumber dan jendelanya ("Harga nasional PIHPS · perubahan N hari terakhir"), dengan N diambil dari jumlah titik sparkline karena PIHPS hanya melaporkan hari kerja.

Kriteria selesai:

- Ticker menampilkan seluruh komoditas dari API (21 komoditas setelah import PIHPS), bukan `COMMODITIES` mock.
- Polling 30-60 detik; tidak ada error saat API belum siap (tampilkan state kosong/error).

### 5.2 Ringkasan penawaran (`OverviewTable`)

Kebutuhan backend:

- `GET /offers` mengembalikan seluruh offer dengan field lengkap (termasuk `reasons`, `messageDraft`, `trace`) karena volume data kecil.
- `POST /offers/:id/approve`, `POST /offers/:id/reject`, `PATCH /offers/:id`.
- `GET /offers/:id` untuk refresh setelah mutasi.

Aturan:

- Pencarian dan filter komoditas tetap di frontend (data sudah lengkap).
- Approve/reject mengikuti state machine dan menulis audit.
- `PATCH /offers/:id` hanya menerima `offerPrice` (integer >= 1000) dan `volumeKg` (integer >= 10). Tolak field lain.
- Edit offer `sent`/`rejected` dibalas 409.
- Edit volume memicu realokasi stok; jika stok kurang dibalas 422 dan offer tidak berubah.
- Ringkasan angka (pending, kontrak terkirim, penawaran aktif) dihitung frontend dari daftar offer; tidak perlu endpoint summary terpisah.

Kriteria selesai:

- Daftar offer berasal dari DB dan konsisten setelah refresh halaman.
- Approve/reject/edit dari drawer berhasil dan state lain ikut berubah setelah refetch.

### 5.3 Antrean persetujuan HITL (`ApprovalQueue`)

Kebutuhan backend:

- Sumber antrean: `GET /offers` difilter status `pending_approval` dan `gate_price_low`.
- `PATCH /offers/:id` untuk edit harga/volume. Backend menghitung ulang status/gate:
  - harga baru < `marketRefPrice` -> `gate_price_low`, `gate_level=elevated`
  - harga baru >= `marketRefPrice` -> `pending_approval`, `gate_level=standard`
- `POST /offers/:id/reject` menerima `{ reason?: string }`. Alasan kosong diganti default `Ditolak oleh pengurus koperasi`.
- `POST /offers/:id/approve` idempoten terhadap klik ganda: klik kedua mendapat 409, bukan membuat outbox kedua.
- Net petani dihitung backend/frontend dengan rumus `offerPrice * volumeKg - logisticsCost`; backend memvalidasi hasil tidak negatif (422 jika negatif).
- Shortcut keyboard (J/K/A/E/R) tetap di frontend.

Aturan:

- Approve offer `gate_price_low` diizinkan (manusia sudah meninjau). Tetap dicatat di audit sebagai approve dengan gate elevated.
- Setiap approve/reject/edit menulis `audit_logs` dengan `actor = 'Pengurus'` sampai auth ada.
- Approve menulis `outbox_messages` (simulasi, status `sent`) dalam transaksi yang sama.

Kriteria selesai:

- Edit harga di bawah acuan mengubah badge menjadi `gate_price_low`; edit ke atas mengembalikan ke `pending_approval`.
- Reject menyimpan alasan di `reject_reason` dan muncul di log audit.
- Dua approve bersamaan hanya menghasilkan satu `sent` dan satu baris outbox.

### 5.4 Alur eksekusi agen (`AgentGraphStudio`)

Kebutuhan backend:

- `POST /agent/runs` body `{ prompt }` (string 1-500 karakter). Insert `agent_runs` status `queued`, balas 202 `{ runId }`.
- Proses background lokal di proses Fastify:
  1. status `running`, catat `started_at`;
  2. jalankan agen ADK dengan Gemini;
  3. agen memanggil tool baca dan tool submit;
  4. status `completed` atau `failed` + `error`.
- `GET /agent/runs/:runId` mengembalikan `{ status, error, trace: [...], offers: [...] }`. Frontend polling 750-1000 ms saat status `queued`/`running`.
- Trace disimpan di `offer_trace_steps` dengan `run_id`, `seq`, `tool`, `result`, `duration_ms`, `status`.

Tool ADK:

| Tool | Input | Output | Efek |
| --- | --- | --- | --- |
| `get_market_price` | komoditas, region opsional | harga terbaru, delta, ringkasan | baca |
| `check_farmer_stock` | komoditas | total tersedia, daftar lot + tanggal panen + kualitas | baca |
| `query_buyers` | komoditas, volume, region opsional | pembeli cocok (komoditas, `maxOrderKg`), saran pecah volume bila perlu | baca |
| `calculate_offer` | komoditas, pembeli, harga, volume, tanggal kirim | ongkir dari data pembeli, bruto, net, persen vs acuan, status gate | hitung, tanpa tulis |
| `policy_guardrail` | komoditas, harga | apakah di bawah acuan dan peringatan | baca; backend tetap menegakkan aturan walau tool tidak dipanggil |
| `draft_offer_message` | pembeli, komoditas, volume, harga, tanggal kirim | teks draf pesan deterministik | baca/template |
| `submit_offer_drafts` | array offer final | daftar ID offer yang dibuat atau error validasi | tulis draf + reservasi stok, atomik |

Aturan agen:

- `submit_offer_drafts` memvalidasi setiap item dengan Zod: komoditas dan pembeli harus ada, volume >= 10, harga >= 1000, volume <= `max_order_kg` pembeli (atau dipecah menjadi beberapa offer), persen split sesuai.
- Backend mengambil ulang harga acuan, tarif ongkir, dan status gate. Nilai hitungan dari LLM diabaikan jika berbeda.
- Untuk setiap offer yang disimpan, backend memilih lot secara FIFO dan membuat reservasi dalam satu transaksi. Jika stok total kurang, seluruh submit gagal dan agen menerima error untuk memperbaiki atau melaporkan kekurangan.
- Jika harga di bawah acuan, backend menambah langkah trace `policy_guardrail` (status `warning`) secara otomatis meski LLM tidak memanggilnya.
- Tidak ada tool `send_offer` untuk agen. Node `send_offer()` di UI hanya berjalan saat pengurus menekan approve.
- Timeout run 60 detik dan batas langkah tool (misal 12). Run gagal dicatat `failed`.
- Trace untuk offer hasil run diambil dari `run_id`; endpoint `GET /offers/:id` menggabungkan trace offer langsung dan trace run.
- Run yang masih `queued`/`running` saat server mati ditandai `failed` saat startup (pembersihan).
- Catatan implementasi: API persis `@google/adk` (pembuatan agent, tool, callback trace, model Gemini) diverifikasi dari dokumentasi paket saat implementasi.

Kriteria selesai:

- Prompt contoh "Anggota kami panen cabai rawit 300 kg minggu depan, carikan pembeli dan buatkan penawaran." menghasilkan 2 draf (150/150 kg) atau split valid sesuai data, keduanya `pending_approval`/`gate_price_low`, stok terreservasi 300 kg, dan trace tersimpan.
- Prompt yang menghasilkan harga di bawah acuan otomatis berstatus `gate_price_low` tanpa menunggu LLM.
- Menjalankan agen tidak pernah membuat baris outbox atau mengubah offer menjadi `sent`.
- Prompt kosong ditolak 400; kegagalan Gemini membuat run `failed` tanpa offer parsial.

### 5.5 Peta rute dan setujui semua (`RouteMapView`)

Kebutuhan backend:

- Data rute berasal dari `GET /offers` (koordinat pembeli di-join dari `buyers`).
- `POST /offers/bulk-approve` body `{ commodityId }`:
  - ambil semua offer dengan komoditas itu dan status pending/gate;
  - dalam satu transaksi, approve semuanya (konsumsi reservasi, outbox, audit per offer);
  - jika salah satu gagal, rollback semua;
  - balas `{ approvedCount, offerIds }`.
- Jika tidak ada offer pending untuk komoditas itu, balas 409 atau `{ approvedCount: 0 }`; pilih `{ approvedCount: 0 }` agar tombol tidak error saat sudah kosong.

Aturan:

- Frontend tetap menghitung ringkasan kontrak/ongkir/net dari daftar offer. Backend tidak perlu membuat endpoint khusus peta.
- Koordinat gudang asal boleh tetap konstanta frontend (`COOPERATIVE_ORIGIN`); bukan data bisnis yang berubah. Bisa dipindah ke config backend nanti jika perlu.

Kriteria selesai:

- Rute yang tampil hanya offer komoditas terpilih (default Cabai Rawit) dari DB.
- "Setujui Semua Rute" mengubah semua offer pending komoditas itu menjadi `sent`, membuat outbox masing-masing, dan menulis audit.

### 5.6 Stok siap panen anggota (`FarmersView`)

Kebutuhan backend:

- `GET /farmers` mengembalikan anggota beserta lot:
  - field datar kompatibel UI: `id`, `name`, `village`, `commodity`, `volumeKg` (stok tersedia), `harvestDate`, `quality`
  - field tambahan: `totalVolumeKg`, `reservedKg`, `lots: [{ lotId, quality, totalKg, reservedKg, availableKg, harvestDate }]`
- Stok tersedia dihitung dari `harvest_lots` dan `stock_reservations`.

Aturan:

- `volumeKg` di response adalah stok tersedia (bukan total), agar UI tidak menampilkan stok yang sudah dijanjikan.
- Tidak ada endpoint mutasi stok dari UI; perubahan hanya lewat siklus offer.

Kriteria selesai:

- Setelah approve/reject/edit, angka stok di halaman anggota berubah sesuai reservasi.

### 5.7 Direktori pembeli (`BuyersView`)

Kebutuhan backend:

- `GET /buyers` mengembalikan `id`, `name`, `city`, `type`, `commodities` (array nama), `maxOrderKg`, `channel`, `coords`, `reliability`, `avgPriceVsMarket`, `logisticsCost`.
- Data seed 5 pembeli sama dengan mock.

Aturan:

- Read-only. Perubahan data pembeli lewat seed/migration dulu.

Kriteria selesai:

- Halaman pembeli menampilkan data dari API tanpa perubahan visual.

### 5.8 Log audit (`LogsView`)

Kebutuhan backend:

- `GET /logs?limit=100&offerId=` mengembalikan log terbaru lebih dulu: `{ id: 'L-<n>', createdAt (ISO), time (HH:mm:ss WIB atau ISO), offerId, actor, action, type }`.
- Semua mutasi menulis audit:
  - agen mulai/selesai, tiap tool penting, pembuatan draf (`type: plan`/`gate`/`warning`/`tool`);
  - approve (`approved`), reject (`rejected`), edit (`edit`);
  - aktivasi gerbang harga (`warning`/`gate`).

Aturan:

- Append-only. API tidak menyediakan update/delete.
- Polling 5 detik atau refetch setelah mutasi.

Kriteria selesai:

- Setiap approve, reject, edit, dan run agen menambah baris log yang cocok dengan aksi nyata.

### 5.9 Outbox pengiriman simulasi (backend saja)

Kebutuhan backend:

- Tabel `outbox_messages`, diisi di transaksi approve.
- Body pesan diambil dari `offers.message_draft`.
- `channel` dan `recipient_name` dari data pembeli.
- `status = 'sent'`, `simulated = true`, `sent_at = now()`.

Aturan:

- Tidak ada panggilan jaringan keluar.
- Unique `offer_id` mencegah pengiriman ganda.
- Antarmuka service `outbox.sendSimulated(offer)` disiapkan agar adapter nyata bisa ditambahkan nanti tanpa mengubah alur approve.

Kriteria selesai:

- Setiap offer `sent` punya tepat satu baris outbox.
- Offer `pending_approval`/`gate_price_low`/`rejected` tidak punya baris outbox.

## 6. Integrasi frontend

- Tambah `src/lib/api.js`: wrapper `fetch` dengan base `import.meta.env.VITE_API_URL || '/api'`, parsing error seragam.
- `vite.config.js`: proxy `/api` ke `http://localhost:3000` untuk dev.
- `App.jsx`: hapus state mock sebagai sumber data. Ambil `offers`, `logs`, `market`, `farmers`, `buyers` dari API. Pertahankan state UI lokal (tab, search, pilihan, toast, modal mobile).
- Setelah mutasi approve/reject/edit: tunggu response, lalu refetch offer + log; tampilkan toast error jika 409/422.
- Polling: ticker 30-60 detik; offer dan log 5 detik; data anggota/pembeli saat tab dibuka atau cache 60 detik. Hentikan interval saat unmount.
- `AgentGraphStudio`: tombol "Jalankan Simulasi" memanggil `POST /agent/runs`, lalu polling `GET /agent/runs/:runId`; animasi langkah node mengikuti trace nyata (bukan timer tetap). Setelah selesai, refetch offers/log. Tampilkan error run.
- Hapus ketergantungan komponen pada `src/data/mockData.js` kecuali helper format (`formatRp`, `getPriceDiff`) yang dipindah ke `src/lib/format.js`. Data seed backend menggantikan mock.
- `formatRp` tetap di frontend untuk tampilan; backend mengirim angka mentah.
- `createdAt` dikirim ISO; frontend memformat relatif ("2 mnt lalu") untuk tampilan.
- `deliveryDate` dikirim ISO tanggal (`YYYY-MM-DD`); frontend memformat tanggal Indonesia.
- Peta: koordinat pembeli dari response offer/buyers; `COOPERATIVE_ORIGIN` tetap konstanta frontend.

## 7. Urutan implementasi

### Fase 0 — Persiapan

- Inisialisasi `backend/` (TypeScript, Fastify, Zod, Supabase client, `@google/adk`).
- `supabase init` + `supabase start` (butuh Docker).
- `.env.example`, validasi env dengan Zod.
- Endpoint `/health` mengecek koneksi Supabase.

Bukti: `GET /api/health` balas 200 dari lokal.

### Fase 1 — Database dan seed

- Migration `0001_schema.sql`: semua tabel, enum, constraint, index, RLS aktif.
- Migration `0002_functions.sql`: RPC transaksi:
  - `create_offer_drafts(p_run_id, p_offers jsonb, p_actor)` — validasi, hitung ulang gate, alokasi FIFO, reservasi, audit;
  - `approve_offer(p_offer_id, p_actor)`;
  - `reject_offer(p_offer_id, p_actor, p_reason)`;
  - `update_offer(p_offer_id, p_offer_price, p_volume_kg, p_actor)`;
  - `bulk_approve_offers(p_commodity_id, p_actor)`.
- Seed `seed.sql`: 4 komoditas, histori harga, 7 anggota + lot, 5 pembeli + relasi komoditas, offer TL-202..206 beserta trace/log, reservasi sesuai status, outbox untuk TL-203 dan TL-202.
- Sequence offer mulai 207.

Bukti: query SQL menunjukkan stok tersedia sesuai catatan mock (Cabai Rawit sisa 20 kg setelah 300 kg direservasi; Tomat sisa 210 kg; Bawang Merah sisa 120 kg; Beras sisa 750 kg).

### Fase 2 — Endpoint baca dan ticker

- Routes market, commodities, offers, buyers, farmers, logs.
- Integrasi frontend untuk ticker dan tab data (read-only).
- Seed ulang seed run untuk memastikan bentuk response sama dengan mock.

Bukti: semua tab menampilkan data dari API; refresh halaman mempertahankan data.

### Fase 3 — Mutasi offer dan HITL

- Approve, reject, edit, bulk approve dengan RPC.
- Outbox dan audit.
- Integrasi tombol Overview, Approval, Peta.
- Penanganan 409/422 di frontend (refetch + toast).

Bukti: approve/reject/edit mengubah DB dan stok; double approve ditolak; bulk atomik.

### Fase 4 — Agen ADK

- Instruksi agen dalam bahasa Indonesia, daftar tool, skema output submit.
- Callback trace mencatat tool, durasi, status.
- Runner background + endpoint run/poll.
- Integrasi Graph Studio dan refresh otomatis setelah run selesai.

Bukti: prompt contoh menghasilkan draf + trace; tanpa approve tidak ada outbox.

### Fase 5 — Hardening dan verifikasi

- Test unit dan integrasi (lihat bagian 8).
- Uji alur frontend end-to-end manual di desktop dan mobile.
- Rapikan pesan error, loading state, dan dokumentasi cara menjalankan lokal (`README` backend).

## 8. Testing wajib

Unit:

- Perhitungan gate (`offerPrice < marketRefPrice`) dan `gate_level`.
- Net petani `offerPrice * volumeKg - logisticsCost`.
- Format delta/sparkline ticker.
- Validasi Zod input edit, reject, prompt, submit agen.

Integrasi database/RPC:

- Buat draf mereservasi lot FIFO dan jumlah sesuai.
- Buat draf dengan volume melebihi stok gagal total tanpa offer parsial.
- Edit volume naik/turun menyesuaikan reservasi; stok kurang => rollback.
- Edit harga melewati batas acuan mengubah status bolak-balik.
- Approve mengubah `reserved -> consumed`, membuat 1 outbox, menulis audit.
- Approve kedua kali gagal 409.
- Dua approve paralel: satu sukses, satu 409, satu outbox.
- Reject melepas reservasi; offer final tidak bisa diedit.
- Bulk approve atomik: semua sukses atau semua rollback.
- RLS: akses anon ke tabel gagal.

API (Fastify inject) dan agen:

- Kontrak response endpoint baca.
- Error 400/404/409/422.
- Tool agen diuji terpisah dengan data seed (harga, stok, pembeli, kalkulasi, draft template).
- Smoke test live dengan Gemini API key: satu run sukses, trace dan offer tersimpan, status gate benar. Tidak wajib di CI (butuh key).

## 9. Ditunda dan risiko

Ditunda (rencana opsional):

- **Auth dan role**: tambahkan Supabase Auth atau JWT; ganti `approved_by`/`actor` dari label `Pengurus` menjadi user id; endpoint mutasi wajib terautentikasi; review RLS.
- **Serverless deploy**: rekomendasi Cloud Run (container Fastify, scale-to-zero). Fastify + ADK butuh proses Node yang hidup; Supabase Edge Functions (Deno) tidak cocok. Run agen background in-process perlu antrean durable atau pola request-scoped sebelum multi-instance.
- **Pengiriman asli**: adapter WhatsApp Cloud API, Telegram Bot API, Email (Resend/SMTP) menggantikan outbox simulasi.
- **Scraping harga pasar**: job terjadwal menulis baris baru ke `market_prices` dengan `source='pihps'`. Saat ini import masih manual (`npm run scrape:prices -- --days 8` di `backend/`, ambil baris nasional PIHPS `Semua Provinsi` lewat `backend/scripts/scrape-pihps.ts`); penjadwalan tetap ditunda. Harga acuan dan histori tetap kompatibel.
- **Realtime**: ganti polling dengan Supabase Realtime jika diperlukan.
- **Multi koperasi**: tambahkan `cooperative_id` di tabel terkait bila perlu.

Risiko dan catatan:

- API `@google/adk` JS harus diverifikasi dari dokumentasi paket saat implementasi; versi 2.7.0 terlihat di npm pada 22 Des 2026.
- Run agen background di memori hilang jika proses mati; sudah ditangani dengan menandai run stale sebagai `failed` saat startup. Ini cukup untuk lokal.
- Output LLM tidak deterministik; validasi backend dan perhitungan ulang wajib agar harga, stok, dan gate selalu benar.
- Supabase lokal membutuhkan Docker.
- Stok dihitung dari reservasi; semua mutasi wajib lewat RPC agar tidak ada race condition.
