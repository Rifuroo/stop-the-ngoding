-- Seed data mirroring src/data/mockData.js. Not idempotent: run on a fresh public schema.
-- Values for offers TL-202..TL-206, buyers, farmers and prices are copied verbatim from the mock.

insert into public.commodities (id, name, unit) values
  ('cabai_rawit_merah', 'Cabai Rawit Merah', 'kg'),
  ('bawang_merah', 'Bawang Merah', 'kg'),
  ('tomat', 'Tomat', 'kg'),
  ('beras', 'Beras', 'kg');

-- Eight daily points per commodity (mock sparkline); newest point is today and equals the reference price.
insert into public.market_prices (commodity_id, region, price_per_kg, recorded_at)
select p.commodity_id, p.region, p.price, now() - make_interval(days => 8 - p.seq)
from (values
  ('cabai_rawit_merah', 'Bogor', 1, 43200), ('cabai_rawit_merah', 'Bogor', 2, 44100),
  ('cabai_rawit_merah', 'Bogor', 3, 44900), ('cabai_rawit_merah', 'Bogor', 4, 45600),
  ('cabai_rawit_merah', 'Bogor', 5, 46300), ('cabai_rawit_merah', 'Bogor', 6, 46100),
  ('cabai_rawit_merah', 'Bogor', 7, 47200), ('cabai_rawit_merah', 'Bogor', 8, 48000),
  ('bawang_merah', 'Brebes / Bogor', 1, 32600), ('bawang_merah', 'Brebes / Bogor', 2, 32900),
  ('bawang_merah', 'Brebes / Bogor', 3, 33100), ('bawang_merah', 'Brebes / Bogor', 4, 33500),
  ('bawang_merah', 'Brebes / Bogor', 5, 33400), ('bawang_merah', 'Brebes / Bogor', 6, 33700),
  ('bawang_merah', 'Brebes / Bogor', 7, 33900), ('bawang_merah', 'Brebes / Bogor', 8, 34000),
  ('tomat', 'Puncak / Bogor', 1, 12900), ('tomat', 'Puncak / Bogor', 2, 12700),
  ('tomat', 'Puncak / Bogor', 3, 12500), ('tomat', 'Puncak / Bogor', 4, 12600),
  ('tomat', 'Puncak / Bogor', 5, 12400), ('tomat', 'Puncak / Bogor', 6, 12200),
  ('tomat', 'Puncak / Bogor', 7, 12100), ('tomat', 'Puncak / Bogor', 8, 12000),
  ('beras', 'Cianjur / Bogor', 1, 14300), ('beras', 'Cianjur / Bogor', 2, 14350),
  ('beras', 'Cianjur / Bogor', 3, 14400), ('beras', 'Cianjur / Bogor', 4, 14380),
  ('beras', 'Cianjur / Bogor', 5, 14420), ('beras', 'Cianjur / Bogor', 6, 14450),
  ('beras', 'Cianjur / Bogor', 7, 14480), ('beras', 'Cianjur / Bogor', 8, 14500)
) as p(commodity_id, region, seq, price);

insert into public.farmers (id, name, village) values
  ('F-01', 'Anggota 01 (Ciawi)', 'Ciawi'),
  ('F-02', 'Anggota 02 (Megamendung)', 'Megamendung'),
  ('F-03', 'Anggota 03 (Dramaga)', 'Dramaga'),
  ('F-04', 'Anggota 04 (Cisarua)', 'Cisarua'),
  ('F-05', 'Anggota 05 (Cibungbulang)', 'Cibungbulang'),
  ('F-06', 'Anggota 06 (Cisarua)', 'Cisarua'),
  ('F-07', 'Kelompok Tani Contoh', 'Rancabungur');

-- "Siap kirim" (F-07) has no fixed harvest date, so harvest_date stays null.
insert into public.harvest_lots (id, farmer_id, commodity_id, volume_kg, harvest_date, quality) values
  ('L-CR-01', 'F-01', 'cabai_rawit_merah', 90, '2026-12-24', 'Grade A'),
  ('L-CR-02', 'F-02', 'cabai_rawit_merah', 85, '2026-12-25', 'Grade A'),
  ('L-CR-03', 'F-03', 'cabai_rawit_merah', 75, '2026-12-25', 'Grade A'),
  ('L-CR-04', 'F-04', 'cabai_rawit_merah', 70, '2026-12-26', 'Grade B+'),
  ('L-BM-01', 'F-05', 'bawang_merah', 240, '2026-12-27', 'Grade A'),
  ('L-TM-01', 'F-06', 'tomat', 410, '2026-12-23', 'Grade A'),
  ('L-BR-01', 'F-07', 'beras', 1250, null, 'Premium');

insert into public.buyers
  (id, name, city, type, max_order_kg, channel, latitude, longitude, reliability, avg_price_vs_market_pct, logistics_cost_idr)
values
  ('B-01', 'Resto Sambal Nusantara', 'Jakarta Selatan', 'Restoran', 180, 'WhatsApp', -6.2615, 106.8106, 98, 2.1, 450000),
  ('B-02', 'Pasar Induk Kramat Jati', 'Jakarta Timur', 'Pasar Grosir', 500, 'Telegram', -6.2760, 106.8720, 95, 0.0, 400000),
  ('B-03', 'Hotel Purnama Bogor', 'Bogor Tengah', 'Perhotelan', 250, 'Email', -6.5950, 106.8166, 92, -4.2, 180000),
  ('B-04', 'Catering Sari Rasa', 'Depok', 'Catering', 200, 'Email', -6.4025, 106.7942, 96, 1.5, 220000),
  ('B-05', 'Koperasi Mitra Sejahtera', 'Jakarta Barat', 'Koperasi Mitra', 1000, 'Email', -6.1683, 106.7588, 99, 0.0, 650000);

insert into public.buyer_commodities (buyer_id, commodity_id) values
  ('B-01', 'cabai_rawit_merah'), ('B-01', 'bawang_merah'),
  ('B-02', 'cabai_rawit_merah'), ('B-02', 'tomat'), ('B-02', 'bawang_merah'),
  ('B-03', 'tomat'), ('B-03', 'cabai_rawit_merah'),
  ('B-04', 'bawang_merah'), ('B-04', 'beras'),
  ('B-05', 'beras');

-- created_at keeps the mock ordering: TL-204/205 newest, TL-206 25 mnt, TL-203 2 jam, TL-202 kemarin.
insert into public.offers
  (id, commodity_id, buyer_id, volume_kg, market_ref_price, offer_price, logistics_cost,
   status, gate_level, delivery_date, split_note, reasons, message_draft, created_at,
   approved_at, approved_by, sent_at)
values
  ('TL-204', 'cabai_rawit_merah', 'B-01', 150, 48000, 49000, 450000,
   'pending_approval', 'standard', '2026-12-28',
   'Agen memecah panen 300 kg menjadi 150 kg dan 150 kg agar sesuai batas order mingguan pembeli (180 kg) dan menjaga harga +2.1% di atas acuan pasar.',
   '["Stok empat anggota terverifikasi sebesar 320 kg (sisa 20 kg sebagai cadangan susut kirim).", "Batas order mingguan pembeli adalah 180 kg, sehingga alokasi 150 kg masuk kapasitas.", "Harga Rp 49.000/kg berada Rp 1.000 (+2.1%) di atas harga acuan pasar Bogor."]'::jsonb,
   $draft$Halo Tim Resto Sambal Nusantara,

Kami dari Koperasi Tani Makmur (Bogor) siap mengirim 150 kg Cabai Rawit Merah segar Grade A pada Senin, 28 Des 2026.

Volume: 150 kg
Harga penawaran: Rp 49.000/kg
Total nilai: Rp 7.350.000 (termasuk pengiriman)

Mohon balas pesan ini jika penawaran dapat dikunci. Terima kasih.$draft$,
   now() - interval '2 minutes', null, null, null),
  ('TL-205', 'cabai_rawit_merah', 'B-02', 150, 48000, 48000, 400000,
   'pending_approval', 'standard', '2026-12-28',
   'Bagian kedua dari pembagian 300 kg Cabai Rawit Merah untuk menyerap sisa 150 kg dengan biaya kirim konsolidasi.',
   '["Menyerap sisa 150 kg dari total instruksi panen 300 kg.", "Pembeli memiliki catatan pembayaran tepat waktu 95%.", "Harga sesuai acuan pasar (Rp 48.000/kg) dengan estimasi ongkir Rp 400.000."]'::jsonb,
   $draft$Selamat pagi Pengelola Lapak Grosir Pasar Induk Kramat Jati,

Koperasi Tani Makmur menawarkan 150 kg Cabai Rawit Merah Grade A untuk jadwal kirim Senin, 28 Des 2026.

Volume: 150 kg
Harga: Rp 48.000/kg
Total: Rp 7.200.000

Silakan balas pesan ini untuk konfirmasi penerimaan.$draft$,
   now() - interval '2 minutes', null, null, null),
  ('TL-206', 'tomat', 'B-03', 200, 12000, 11500, 180000,
   'gate_price_low', 'elevated', '2026-12-23',
   'Peringatan gerbang kedua: harga tawar berada 4.2% di bawah acuan pasar. Pengurus wajib meninjau manual sebelum agen mengirim penawaran.',
   '["Harga Rp 11.500/kg berada Rp 500 (-4.2%) di bawah harga acuan pasar Rp 12.000/kg.", "Stok tomat perlu segera disalurkan (410 kg tersedia), ongkir Rp 180.000.", "Aturan batas harga menahan penawaran ini agar agen tidak mengirim harga rendah tanpa izin."]'::jsonb,
   $draft$Kepada Tim Purchasing Hotel Purnama Bogor,

Kami dari Koperasi Tani Makmur dapat mengirim 200 kg Tomat Grade A pada Rabu, 23 Des 2026.

Volume: 200 kg
Harga penawaran: Rp 11.500/kg
Total: Rp 2.300.000

Menunggu konfirmasi PO dari tim Hotel Purnama.$draft$,
   now() - interval '25 minutes', null, null, null),
  ('TL-203', 'bawang_merah', 'B-04', 120, 34000, 34500, 220000,
   'sent', 'standard', '2026-12-27',
   'Pengurus telah menyetujui penawaran ini dan sistem telah mengirimkannya melalui Email.',
   '["Harga +1.5% di atas harga acuan pasar.", "Pembeli rutin dengan catatan pembayaran 96%."]'::jsonb,
   $draft$Penawaran 120 kg Bawang Merah Grade A @ Rp 34.500/kg telah dikirim ke alamat email pembeli.$draft$,
   now() - interval '2 hours', now() - interval '2 hours', 'Pengurus', now() - interval '2 hours'),
  ('TL-202', 'beras', 'B-05', 500, 14500, 14500, 650000,
   'sent', 'standard', '2026-12-25',
   'Kontrak besar terkirim setelah pengurus koperasi menekan Approve.',
   '["Volume 500 kg sesuai kapasitas gudang pembeli.", "Stok tersedia 1.250 kg pada anggota kelompok tani."]'::jsonb,
   $draft$Penawaran 500 kg Beras Premium @ Rp 14.500/kg telah dikirim ke Koperasi Mitra Sejahtera.$draft$,
   now() - interval '1 day', now() - interval '1 day', 'Pengurus', now() - interval '1 day');

-- Allocation is FIFO over harvest_date, id. Leaves cabai 20 kg, bawang 120, tomat 210, beras 750 available.
insert into public.stock_reservations (offer_id, harvest_lot_id, volume_kg, status) values
  ('TL-204', 'L-CR-01', 90, 'reserved'),
  ('TL-204', 'L-CR-02', 60, 'reserved'),
  ('TL-205', 'L-CR-02', 25, 'reserved'),
  ('TL-205', 'L-CR-03', 75, 'reserved'),
  ('TL-205', 'L-CR-04', 50, 'reserved'),
  ('TL-206', 'L-TM-01', 200, 'reserved'),
  ('TL-203', 'L-BM-01', 120, 'consumed'),
  ('TL-202', 'L-BR-01', 500, 'consumed');

insert into public.offer_trace_steps (offer_id, seq, tool, result, duration_ms, status)
select o.id, t.seq, t.tool, t.result, t.duration_ms, t.status::public.trace_status
from (values
  ('TL-204', 1, 'get_market_price("cabai_rawit_merah", "Bogor")', 'Rp 48.000/kg (+4.2% dalam 7 hari terakhir)', 142, 'done'),
  ('TL-204', 2, 'check_farmer_stock("cabai_rawit_merah")', '320 kg tersedia dari 4 anggota', 115, 'done'),
  ('TL-204', 3, 'query_buyers("cabai_rawit_merah", 300, "Jabodetabek")', '2 pembeli cocok, alokasi dipecah 150/150 kg', 198, 'done'),
  ('TL-204', 4, 'calculate_offer(49000, 150, logistik=450000)', 'Net petani Rp 6.900.000 (+2.1% vs acuan)', 64, 'done'),
  ('TL-204', 5, 'draft_offer_message("Resto Sambal Nusantara")', 'Draf WhatsApp siap ditinjau pengurus', 210, 'done'),
  ('TL-205', 1, 'get_market_price("cabai_rawit_merah", "Jakarta Timur")', 'Rp 48.000/kg', 128, 'done'),
  ('TL-205', 2, 'check_farmer_stock("cabai_rawit_merah")', '150 kg sisa kuota setelah alokasi #TL-204', 92, 'done'),
  ('TL-205', 3, 'query_buyers("cabai_rawit_merah", 150, "Jakarta Timur")', 'Pasar Induk Kramat Jati cocok', 165, 'done'),
  ('TL-205', 4, 'calculate_offer(48000, 150, logistik=400000)', 'Net petani Rp 6.800.000', 58, 'done'),
  ('TL-205', 5, 'draft_offer_message("Pasar Induk Kramat Jati")', 'Draf Telegram siap ditinjau pengurus', 190, 'done'),
  ('TL-206', 1, 'get_market_price("tomat", "Bogor")', 'Rp 12.000/kg (-2.1%)', 118, 'done'),
  ('TL-206', 2, 'check_farmer_stock("tomat")', '410 kg siap panen', 88, 'done'),
  ('TL-206', 3, 'query_buyers("tomat", 200, "Bogor")', 'Hotel Purnama Bogor menawar Rp 11.500/kg', 145, 'done'),
  ('TL-206', 4, 'calculate_offer(11500, 200, logistik=180000)', 'Peringatan: -4.2% di bawah acuan pasar', 60, 'warning'),
  ('TL-206', 5, 'policy_guardrail("below_market_threshold")', 'Gerbang kedua aktif: wajib konfirmasi manual', 32, 'warning'),
  ('TL-203', 1, 'get_market_price("bawang_merah", "Depok")', 'Rp 34.000/kg', 112, 'done'),
  ('TL-203', 2, 'check_farmer_stock("bawang_merah")', '240 kg tersedia', 95, 'done'),
  ('TL-203', 3, 'query_buyers("bawang_merah", 120, "Depok")', 'Catering Sari Rasa cocok', 140, 'done'),
  ('TL-203', 4, 'calculate_offer(34500, 120, logistik=220000)', 'Net petani Rp 3.920.000', 54, 'done'),
  ('TL-203', 5, 'send_offer("Email", "Catering Sari Rasa")', 'Terkirim pada 09:42 WIB', 310, 'done'),
  ('TL-202', 1, 'get_market_price("beras", "Jakarta Barat")', 'Rp 14.500/kg', 120, 'done'),
  ('TL-202', 2, 'check_farmer_stock("beras")', '1.250 kg tersedia', 90, 'done'),
  ('TL-202', 3, 'query_buyers("beras", 500, "Jakarta Barat")', 'Koperasi Mitra Sejahtera cocok', 135, 'done'),
  ('TL-202', 4, 'calculate_offer(14500, 500, logistik=650000)', 'Net petani Rp 6.600.000', 52, 'done'),
  ('TL-202', 5, 'send_offer("Email", "Koperasi Mitra Sejahtera")', 'Terkirim kemarin 16:10 WIB', 295, 'done')
) as t(offer_id, seq, tool, result, duration_ms, status)
join public.offers o on o.id = t.offer_id;

insert into public.outbox_messages (offer_id, channel, recipient_name, body, status, simulated, created_at, sent_at)
select o.id, b.channel, b.name, o.message_draft, 'sent', true, o.sent_at, o.sent_at
from public.offers o
join public.buyers b on b.id = o.buyer_id
where o.id in ('TL-202', 'TL-203');

insert into public.audit_logs (offer_id, actor, actor_type, action, type, created_at) values
  ('TL-204', 'Agen', 'agent', 'get_market_price("cabai_rawit_merah", "Bogor") menghasilkan Rp 48.000/kg', 'tool', now() - interval '6 minutes'),
  ('TL-204', 'Agen', 'agent', 'Pembagian adaptif: 300 kg dipecah menjadi 150 kg (#TL-204) dan 150 kg (#TL-205)', 'plan', now() - interval '5 minutes'),
  ('TL-204', 'Gerbang HITL', 'system', 'Eksekusi dijeda, menunggu keputusan pengurus koperasi', 'gate', now() - interval '4 minutes'),
  ('TL-206', 'Batas Harga', 'system', 'Harga Rp 11.500 (-4.2%) memicu gerbang konfirmasi manual', 'warning', now() - interval '40 minutes'),
  ('TL-203', 'Pengurus', 'human', 'Menyetujui #TL-203 dan mengirim draf via Email', 'approved', now() - interval '3 hours');
