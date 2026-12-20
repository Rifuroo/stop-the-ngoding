import { useEffect, useState } from 'react'
import {
  LayoutDashboard,
  ShieldCheck,
  GitBranch,
  Map,
  Sprout,
  Users,
  ScrollText,
  Search,
  CheckCircle2,
  Menu,
  X,
} from 'lucide-react'
import LiveTicker from './components/LiveTicker'
import OverviewTable from './components/OverviewTable'
import ApprovalQueue from './components/ApprovalQueue'
import AgentGraphStudio from './components/AgentGraphStudio'
import RouteMapView from './components/RouteMapView'
import { FarmersView, BuyersView, LogsView } from './components/DataViews'
import {
  COMMODITIES,
  INITIAL_OFFERS,
  INITIAL_LOGS,
  formatRp,
} from './data/mockData'

function nowTime() {
  return new Date().toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}

export default function App() {
  const [activeTab, setActiveTab] = useState('overview')
  const [offers, setOffers] = useState(INITIAL_OFFERS)
  const [logs, setLogs] = useState(INITIAL_LOGS)
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedOfferId, setSelectedOfferId] = useState('TL-204')
  const [toast, setToast] = useState(null)
  const [mobileNavOpen, setMobileNavOpen] = useState(false)

  useEffect(() => {
    function onKeyDown(e) {
      if (e.key === 'Escape' && mobileNavOpen) {
        setMobileNavOpen(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [mobileNavOpen])

  const pendingCount = offers.filter(
    (o) => o.status === 'pending_approval' || o.status === 'gate_price_low',
  ).length

  function showToast(message, tone = 'success') {
    setToast({ message, tone })
    window.clearTimeout(window.__tanilinkToast)
    window.__tanilinkToast = window.setTimeout(() => setToast(null), 3500)
  }

  function pushLog(offerId, actor, action, type) {
    setLogs((prev) => [
      {
        id: `L-${Date.now()}`,
        time: nowTime(),
        offerId,
        actor,
        action,
        type,
      },
      ...prev,
    ])
  }

  function handleApprove(offerId) {
    const target = offers.find((o) => o.id === offerId)
    if (!target || target.status === 'sent') return
    setOffers((prev) =>
      prev.map((o) => (o.id === offerId ? { ...o, status: 'sent' } : o)),
    )
    pushLog(
      offerId,
      'Pengurus',
      `Menyetujui #${offerId} dan mengirim ke ${target.buyer} via ${target.channel}`,
      'approved',
    )
    showToast(
      `Penawaran #${offerId} disetujui dan dikirim ke ${target.buyer}.`,
    )
  }

  function handleApproveAllCabai() {
    const targets = offers.filter(
      (o) => o.commodity === 'Cabai Rawit' && o.status !== 'sent',
    )
    if (!targets.length) return
    setOffers((prev) =>
      prev.map((o) =>
        o.commodity === 'Cabai Rawit' && o.status !== 'rejected'
          ? { ...o, status: 'sent' }
          : o,
      ),
    )
    targets.forEach((t) =>
      pushLog(
        t.id,
        'Pengurus',
        `Menyetujui rute #${t.id} ke ${t.buyer} (${t.volumeKg} kg)`,
        'approved',
      ),
    )
    showToast(`${targets.length} rute Cabai Rawit disetujui dan dikirim.`)
  }

  function handleReject(offerId, reason = 'Ditolak oleh pengurus koperasi') {
    setOffers((prev) =>
      prev.map((o) => (o.id === offerId ? { ...o, status: 'rejected' } : o)),
    )
    pushLog(offerId, 'Pengurus', `Menolak #${offerId}: ${reason}`, 'warning')
    showToast(`Penawaran #${offerId} ditolak dan dicatat ke log audit.`, 'warn')
  }

  function handleUpdateOffer(offerId, patch) {
    setOffers((prev) =>
      prev.map((o) => {
        if (o.id !== offerId) return o
        const updated = { ...o, ...patch }
        updated.status =
          updated.offerPrice < updated.marketRefPrice
            ? 'gate_price_low'
            : 'pending_approval'
        return updated
      }),
    )
    pushLog(
      offerId,
      'Pengurus',
      `Mengoreksi #${offerId}: ${formatRp(patch.offerPrice)}/kg, ${patch.volumeKg} kg`,
      'plan',
    )
    showToast(`Koreksi manual untuk #${offerId} tersimpan.`)
  }

  function handleSimulatedRun(promptText) {
    const newId = `TL-${207 + offers.length}`
    const newOffer = {
      id: newId,
      commodityId: 'bawang_merah',
      commodity: 'Bawang Merah',
      buyerId: 'B-04',
      buyer: 'Catering Sari Rasa (Simulasi)',
      city: 'Depok',
      channel: 'Email',
      volumeKg: 100,
      marketRefPrice: 34000,
      offerPrice: 34800,
      logisticsCost: 200000,
      status: 'pending_approval',
      gateLevel: 'standard',
      createdAt: 'Baru saja',
      deliveryDate: 'Minggu depan',
      splitNote: `Dihasilkan dari instruksi simulasi: "${promptText}"`,
      reasons: [
        'Stok Bawang Merah mencukupi (240 kg tersedia pada data sintetis).',
        'Harga Rp 34.800/kg berada +2.4% di atas acuan pasar.',
      ],
      messageDraft: `Halo Catering Sari Rasa,\n\nKoperasi Tani Makmur menawarkan 100 kg Bawang Merah Grade A dengan harga Rp 34.800/kg.\nTotal nilai: Rp 3.480.000.`,
      trace: [
        { id: 'nt1', tool: 'parse_instruction()', result: promptText, durationMs: 90, status: 'done' },
        { id: 'nt2', tool: 'get_market_price("bawang_merah")', result: 'Rp 34.000/kg', durationMs: 110, status: 'done' },
        { id: 'nt3', tool: 'calculate_offer(34800, 100)', result: 'Net petani Rp 3.280.000', durationMs: 55, status: 'done' },
      ],
      coords: { x: 390, y: 215 },
    }
    setOffers((prev) => [newOffer, ...prev])
    pushLog(newId, 'Agen', `Membuat draf baru dari instruksi: "${promptText}"`, 'gate')
    showToast(`Draf baru #${newId} masuk ke Antrean Approval.`)
  }

  const navItems = [
    { id: 'overview', label: 'Ringkasan', icon: LayoutDashboard },
    { id: 'approval', label: 'Approval', icon: ShieldCheck, badge: pendingCount },
    { id: 'graph', label: 'Alur Agen', icon: GitBranch },
    { id: 'map', label: 'Peta Rute', icon: Map },
    { id: 'farmers', label: 'Stok Anggota', icon: Sprout },
    { id: 'buyers', label: 'Pembeli', icon: Users },
    { id: 'logs', label: 'Log Audit', icon: ScrollText },
  ]

  const primaryMobileNav = navItems.slice(0, 4)

  const pageMeta = {
    overview: {
      title: 'Penawaran Panen Koperasi',
      subtitle: 'Tinjau draf penawaran yang dibuat agen dan kelola alokasi stok anggota.',
    },
    approval: {
      title: 'Antrean Persetujuan Pengurus',
      subtitle: 'Bandingkan harga usulan terhadap acuan pasar sebelum pesan dikirim ke pembeli.',
    },
    graph: {
      title: 'Alur Eksekusi Agen',
      subtitle: 'Amati urutan pemanggilan alat dan jeda wajib di gerbang persetujuan manusia.',
    },
    map: {
      title: 'Peta Rute Pengiriman',
      subtitle: 'Visualisasi pembagian volume 300 kg Cabai Rawit ke dua pembeli di Jabodetabek.',
    },
    farmers: {
      title: 'Stok Siap Panen Anggota',
      subtitle: 'Inventaris sintetis untuk simulasi pemeriksaan stok panen koperasi.',
    },
    buyers: {
      title: 'Direktori Pembeli Mitra',
      subtitle: 'Daftar pembeli simulasi beserta batas order mingguan dan kanal komunikasi.',
    },
    logs: {
      title: 'Log Eksekusi dan Audit',
      subtitle: 'Catatan kronologis setiap aksi agen dan keputusan pengurus koperasi.',
    },
  }

  const currentMeta = pageMeta[activeTab]

  return (
    <div className="flex min-h-screen flex-col bg-[#F7F6F2]">
      <LiveTicker commodities={COMMODITIES} />

      <div className="mx-auto flex w-full max-w-[1600px] flex-1">
        <aside
          className="hidden w-[232px] shrink-0 flex-col justify-between border-r border-stone-300 bg-white px-3 py-5 lg:flex"
          aria-label="Navigasi utama"
        >
          <div>
            <div className="mb-6 px-3">
              <p className="text-lg font-bold tracking-tight text-[#164E30]">
                TaniLink
              </p>
              <p className="mt-0.5 text-xs text-[#57534E]">
                Operasional Koperasi
              </p>
            </div>

            <nav className="space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon
                const active = activeTab === item.id
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-current={active ? 'page' : undefined}
                    onClick={() => setActiveTab(item.id)}
                              className={`flex w - full items - center justify - between rounded - md px - 3 py - 2 text - xs font - semibold transition ${
                active
                ? 'bg-[#164E30] text-white'
                  : 'text-[#292524] hover:bg-stone-100'
              }`}
                            >
                              <span className="flex items-center gap-2.5">
                                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                                {item.label}
                              </span>
                              {item.badge > 0 && (
                                <span className="rounded-sm bg-[#FEF3C7] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[#78350F]">
                                  {item.badge}
                                </span>
                    )}
                  </button>
                )
              })}
            </nav>
          </div>

          <div className="rounded-md border border-stone-300 bg-[#FAF9F6] p-3">
            <div className="flex items-center gap-2.5">
              <div
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[#164E30] text-xs font-bold text-white"
                aria-hidden="true"
              >
                KT
              </div>
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-[#1C1917]">
                  Koperasi Contoh
                </p>
                <p className="truncate text-[11px] text-[#57534E]">
                  Bogor (Data Simulasi)
                </p>
              </div>
            </div>
          </div>
        </aside>

        {mobileNavOpen && (
          <div className="fixed inset-0 z-40 flex lg:hidden">
            <div
              className="fixed inset-0 bg-stone-900/45"
              onClick={() => setMobileNavOpen(false)}
              aria-hidden="true"
            />
            <aside
              className="relative z-50 flex w-[260px] flex-col bg-white p-4 shadow-xl"
              aria-label="Menu navigasi mobile"
            >
              <div className="mb-4 flex items-center justify-between border-b border-stone-200 pb-3">
                <span className="text-base font-bold text-[#164E30]">TaniLink</span>
                <button
                  type="button"
                  onClick={() => setMobileNavOpen(false)}
                  aria-label="Tutup menu navigasi"
                  className="tap-target flex h-11 w-11 items-center justify-center rounded-md border border-stone-300 text-[#1C1917]"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              <nav className="space-y-1">
                {navItems.map((item) => {
                  const Icon = item.icon
                  const active = activeTab === item.id
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-current={active ? 'page' : undefined}
                      onClick={() => {
                        setActiveTab(item.id)
                        setMobileNavOpen(false)
                      }}
                            className = {`tap - target flex w - full items - center justify - between rounded - md px - 3 py - 2.5 text - sm font - medium ${
                active
                ? 'bg-[#164E30] text-white'
                  : 'text-[#292524] hover:bg-stone-100'
              }`
                          }
                    >
                            <span className="flex items-center gap-2.5">
                              <Icon className="h-4 w-4" aria-hidden="true" />
                              {item.label}
                            </span>
                          {
                            item.badge > 0 && (
                                <span className="rounded-sm bg-[#FEF3C7] px-1.5 py-0.5 font-mono text-xs font-semibold text-[#78350F]">
                                  {item.badge}
                                </span>
                      )}
                              </button>
                            )
                          })}
                      </nav>
                    </aside>
                  </div>
        )}

                        <main className="min-w-0 flex-1 px-4 pb-24 pt-5 sm:px-6 lg:pb-8">
                          <header className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                            <div className="flex items-start gap-3">
                              <button
                                type="button"
                                onClick={() => setMobileNavOpen(true)}
                                aria-label="Buka menu navigasi"
                                className="tap-target inline-flex items-center gap-1.5 rounded-md border border-stone-400 bg-white px-3 py-2 text-xs font-semibold text-[#1C1917] lg:hidden"
                              >
                                <Menu className="h-4 w-4" aria-hidden="true" />
                                Menu
                              </button>
                              <div>
                                  <h1 className="text-xl font-bold tracking-tight text-[#1C1917]">
                                    {currentMeta.title}
                                  </h1>
                                  <p className="mt-0.5 text-xs text-[#57534E] sm:text-sm">
                                    {currentMeta.subtitle}
                                  </p>
                              </div>
                            </div>

                                {activeTab === 'overview' && (
              <div className="relative w-full sm:w-64">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#57534E]"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  aria-label="Cari penawaran"
                  placeholder="Cari komoditas atau pembeli"
                  className="min-h-[44px] w-full rounded-md border border-stone-400 bg-white py-2 pl-9 pr-3 text-xs text-[#1C1917] lg:min-h-0"
                />
              </div>
            )}
                          </header>

                          {activeTab === 'overview' && (
                            <OverviewTable
                              offers={offers}
                              searchQuery={searchQuery}
                              onClearSearch={() => setSearchQuery('')}
                              selectedOfferId={selectedOfferId}
                              onSelectOffer={setSelectedOfferId}
                              onApprove={handleApprove}
                              onReject={handleReject}
                              onOpenApprovalTab={() => setActiveTab('approval')}
                              onOpenGraphTab={() => setActiveTab('graph')}
                            />
                          )}

                          {activeTab === 'approval' && (
                            <ApprovalQueue
                              offers={offers}
                              onApprove={handleApprove}
                              onReject={handleReject}
                              onUpdateOffer={handleUpdateOffer}
                              onOpenGraphTab={() => setActiveTab('graph')}
                            />
                          )}

                          {activeTab === 'graph' && (
                            <AgentGraphStudio
                              offers={offers}
                              onApprove={handleApprove}
                              onReject={handleReject}
                              onGoToApproval={() => setActiveTab('approval')}
                              onCreateSimulatedRun={handleSimulatedRun}
                            />
                          )}

                          {activeTab === 'map' && (
                            <RouteMapView
                              offers={offers}
                              onApproveAllCabai={handleApproveAllCabai}
                              onGoToApproval={() => setActiveTab('approval')}
                            />
                          )}

                          {activeTab === 'farmers' && <FarmersView />}
                          {activeTab === 'buyers' && <BuyersView />}
                          {activeTab === 'logs' && <LogsView logs={logs} />}
                        </main>
                      </div>

                      {/* Bottom mobile navigation for primary destinations; content reserves pb-24 */}
                      <nav
                        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-stone-300 bg-white lg:hidden"
                        aria-label="Navigasi cepat mobile"
                      >
                        {primaryMobileNav.map((item) => {
                          const Icon = item.icon
                          const active = activeTab === item.id
                          return (
                            <button
                              key={item.id}
                              type="button"
                              aria-current={active ? 'page' : undefined}
                              onClick={() => setActiveTab(item.id)}
                              className={`flex min - h - [56px] flex - col items - center justify - center gap - 1 px - 1 py - 2 text - [11px] font - semibold ${
                active? 'bg-[#ECFDF5] text-[#164E30]': 'text-[#44403C]'
              }`}
                            >
                              <span className="relative">
                                <Icon className="h-4 w-4" aria-hidden="true" />
                                {item.badge > 0 && (
                                  <span className="absolute -right-2.5 -top-1.5 rounded-sm bg-[#B45309] px-1 font-mono text-[9px] font-bold text-white">
                                    {item.badge}
                                  </span>
                                )}
                              </span>
                              <span className="truncate">{item.label}</span>
                            </button>
                          )
                        })}
                      </nav>

                      {toast && (
                          <div
                            role="status"
                            aria-live="polite"
                            className="fixed bottom-16 right-4 z-50 flex max-w-sm items-center gap-2 rounded-md border border-stone-700 bg-[#1C1917] px-4 py-3 text-xs font-medium text-white shadow-lg lg:bottom-5 lg:right-5"
                          >
                            <CheckCircle2
            className={`h - 4 w - 4 shrink - 0 ${
                toast.tone === 'warn' ? 'text-[#FCD34D]' : 'text-[#86EFAC]'
              }`}
                              aria-hidden="true"
                            />
                            <span>{toast.message}</span>
                          </div>
      )}
                        </div>
                      )
                      }
