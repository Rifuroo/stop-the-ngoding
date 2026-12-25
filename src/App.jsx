import { useCallback, useEffect, useRef, useState } from 'react'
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
  approveOffer,
  bulkApprove,
  fetchAgentRun,
  fetchBuyers,
  fetchFarmers,
  fetchLogs,
  fetchMarketPrices,
  fetchOffers,
  fetchRegions,
  rejectOffer,
  startAgentRun,
  updateOffer,
} from './lib/api'

const PENDING_STATUSES = ['pending_approval', 'gate_price_low']
const isPendingOffer = (offer) => PENDING_STATUSES.includes(offer.status)
// The map view is the Cabai Rawit Merah allocation view, so bulk approve targets that commodity.
const CABAI_RAWIT_ID = 'cabai_rawit_merah'

export default function App() {
  const [activeTab, setActiveTab] = useState('overview')
  const [offers, setOffers] = useState([])
  const [logs, setLogs] = useState([])
  const [commodities, setCommodities] = useState([])
  const [farmers, setFarmers] = useState([])
  const [buyers, setBuyers] = useState([])
  const [origin, setOrigin] = useState(null)
  const [loadError, setLoadError] = useState(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedOfferId, setSelectedOfferId] = useState(null)
  const [toast, setToast] = useState(null)
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [agentRun, setAgentRun] = useState(null)

  const userPickedOffer = useRef(false)
  const toastTimer = useRef(null)

  useEffect(() => {
    function onKeyDown(e) {
      if (e.key === 'Escape' && mobileNavOpen) {
        setMobileNavOpen(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [mobileNavOpen])

  useEffect(() => () => window.clearTimeout(toastTimer.current), [])

  const refreshOffers = useCallback(async () => {
    try {
      setOffers(await fetchOffers())
      setLoadError(null)
    } catch (error) {
      setLoadError(error.message)
    }
  }, [])

  const refreshLogs = useCallback(async () => {
    try {
      setLogs(await fetchLogs())
      setLoadError(null)
    } catch (error) {
      setLoadError(error.message)
    }
  }, [])

  const refreshMarket = useCallback(async () => {
    try {
      setCommodities(await fetchMarketPrices())
      setLoadError(null)
    } catch (error) {
      setLoadError(error.message)
    }
  }, [])

  const refreshDirectory = useCallback(async () => {
    try {
      const [nextFarmers, nextBuyers, nextRegions] = await Promise.all([
        fetchFarmers(),
        fetchBuyers(),
        fetchRegions(),
      ])
      setFarmers(nextFarmers)
      setBuyers(nextBuyers)
      setOrigin(nextRegions.origin)
      setLoadError(null)
    } catch (error) {
      setLoadError(error.message)
    }
  }, [])

  useEffect(() => {
    void refreshOffers()
    void refreshLogs()
    void refreshMarket()
    void refreshDirectory()

    const offerLogTimer = window.setInterval(() => {
      void refreshOffers()
      void refreshLogs()
    }, 5000)
    const marketTimer = window.setInterval(() => void refreshMarket(), 45000)
    const directoryTimer = window.setInterval(
      () => void refreshDirectory(),
      60000,
    )

    return () => {
      window.clearInterval(offerLogTimer)
      window.clearInterval(marketTimer)
      window.clearInterval(directoryTimer)
    }
  }, [refreshOffers, refreshLogs, refreshMarket, refreshDirectory])

  // Open the newest pending offer once data lands, unless the user already chose one.
  useEffect(() => {
    if (userPickedOffer.current) return
    const firstPending = offers.find(isPendingOffer)
    if (firstPending) setSelectedOfferId(firstPending.id)
  }, [offers])

  // One poll per run: 800 ms until it ends, then refetch offers and logs so new drafts appear.
  // A single failed poll is usually a blip, so only 3 consecutive errors fail the run.
  const runId = agentRun?.runId
  const runEnded = !agentRun || agentRun.status === 'completed' || agentRun.status === 'failed'
  const pollErrors = useRef(0)
  useEffect(() => {
    if (!runId || runEnded) return
    let cancelled = false
    pollErrors.current = 0
    const timer = window.setInterval(async () => {
      try {
        const nextRun = await fetchAgentRun(runId)
        if (cancelled) return
        pollErrors.current = 0
        setAgentRun(nextRun)
        if (nextRun.status === 'completed' || nextRun.status === 'failed') {
          void refreshOffers()
          void refreshLogs()
        }
      } catch (error) {
        if (cancelled) return
        pollErrors.current += 1
        if (pollErrors.current >= 3) {
          setAgentRun((previous) => ({ ...previous, status: 'failed', error: error.message }))
        }
      }
    }, 800)
    return () => {
      cancelled = true
      pollErrors.current = 0
      window.clearInterval(timer)
    }
  }, [runId, runEnded, refreshOffers, refreshLogs])

  const pendingCount = offers.filter(isPendingOffer).length

  function showToast(message, tone = 'success') {
    setToast({ message, tone })
    window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(null), 3500)
  }

  function handleSelectOffer(offerId) {
    userPickedOffer.current = true
    setSelectedOfferId(offerId)
  }

  // Opening the approval tab without a specific offer (e.g. "Buat penawaran" for a buyer
  // with no queued offer) must not inherit an earlier pick, and must not silently land on
  // another buyer's queue head — `''` tells ApprovalQueue to show its neutral empty state.
  function handleOpenApprovalForOffer(offerId) {
    if (offerId) {
      handleSelectOffer(offerId)
    } else {
      // Keep userPickedOffer true so the offers poll does not re-select a pending offer.
      userPickedOffer.current = true
      setSelectedOfferId('')
    }
    setActiveTab('approval')
  }

  // Leaving the approval tab clears the "no queued offer" sentinel so a later nav click
  // to Approval falls back to its normal queue-head default.
  function handleTabChange(tabId) {
    if (tabId !== 'approval' && selectedOfferId === '') {
      setSelectedOfferId(null)
    }
    setActiveTab(tabId)
  }

  // The approval queue only opens pending drafts; anything else (sent/rejected/cancelled)
  // is inspected in the overview table, which honours any selected offer id.
  function handleOpenOfferDetail(offerId) {
    handleSelectOffer(offerId)
    setActiveTab('overview')
  }

  async function runAndRefresh(action, successMessage) {
    try {
      await action()
      await Promise.all([refreshOffers(), refreshLogs()])
      showToast(successMessage)
    } catch (error) {
      showToast(error.message, 'warn')
    }
  }

  function handleApprove(offerId) {
    const target = offers.find((o) => o.id === offerId)
    if (target?.status === 'sent') return
    return runAndRefresh(
      () => approveOffer(offerId),
      target
        ? `Penawaran #${offerId} disetujui dan dikirim ke ${target.buyer}.`
        : `Penawaran #${offerId} disetujui.`,
    )
  }

  function handleApproveAllCabai() {
    return (async () => {
      try {
        const { approvedCount } = await bulkApprove(CABAI_RAWIT_ID)
        await Promise.all([refreshOffers(), refreshLogs()])
        showToast(
          approvedCount > 0
            ? `${approvedCount} rute Cabai Rawit Merah disetujui dan dikirim.`
            : 'Tidak ada rute yang menunggu persetujuan',
          approvedCount > 0 ? 'success' : 'warn',
        )
      } catch (error) {
        showToast(error.message, 'warn')
      }
    })()
  }

  function handleReject(offerId, reason = 'Ditolak oleh pengurus koperasi') {
    return runAndRefresh(
      () => rejectOffer(offerId, reason),
      `Penawaran #${offerId} ditolak dan dicatat ke log audit.`,
    )
  }

  function handleUpdateOffer(offerId, patch) {
    return runAndRefresh(
      () => updateOffer(offerId, patch),
      `Koreksi manual untuk #${offerId} tersimpan.`,
    )
  }

  async function handleStartAgentRun(promptText) {
    try {
      const { runId: newRunId } = await startAgentRun(promptText)
      setAgentRun({ runId: newRunId, status: 'queued', error: null, trace: [], offers: [] })
      showToast('Agen mulai berjalan. Draf baru muncul di antrean setelah selesai.')
    } catch (error) {
      setAgentRun({ runId: null, status: 'failed', error: error.message, trace: [], offers: [] })
    }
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
      subtitle: 'Visualisasi pembagian volume Cabai Rawit Merah ke pembeli di Jabodetabek.',
    },
    farmers: {
      title: 'Stok Siap Panen Anggota',
      subtitle: 'Stok tersedia per anggota setelah dikurangi reservasi penawaran aktif.',
    },
    buyers: {
      title: 'Direktori Pembeli Mitra',
      subtitle: 'Daftar pembeli mitra beserta batas order mingguan dan kanal komunikasi.',
    },
    logs: {
      title: 'Log Eksekusi dan Audit',
      subtitle: 'Catatan kronologis setiap aksi agen dan keputusan pengurus koperasi.',
    },
  }

  const currentMeta = pageMeta[activeTab]

  return (
    <div className="flex min-h-screen flex-col bg-[#F7F6F2] lg:h-screen lg:overflow-hidden">
      <LiveTicker commodities={commodities} />

      <div className="mx-auto flex w-full max-w-[1600px] flex-1 lg:min-h-0">
        <aside
          className="hidden w-[232px] shrink-0 flex-col justify-between border-r border-stone-300 bg-white px-3 py-5 lg:flex lg:min-h-0"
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
                    onClick={() => handleTabChange(item.id)}
                    className={`flex w-full items-center justify-between rounded-md px-3 py-2 text-xs font-semibold transition ${active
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
                  Koperasi Tani Makmur
                </p>
                <p className="truncate text-[11px] text-[#57534E]">
                  Bogor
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
                        handleTabChange(item.id)
                        setMobileNavOpen(false)
                      }}
                      className={`tap-target flex w-full items-center justify-between rounded-md px-3 py-2.5 text-sm font-medium transition ${active
                          ? 'bg-[#164E30] text-white'
                          : 'text-[#292524] hover:bg-stone-100'
                        }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <Icon className="h-4 w-4" aria-hidden="true" />
                        {item.label}
                      </span>
                      {item.badge > 0 && (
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

        <main className="min-w-0 flex-1 px-4 pb-24 pt-5 sm:px-6 lg:min-h-0 lg:overflow-y-auto lg:pb-8">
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

          {loadError && (
            <div
              role="alert"
              className="mb-4 flex items-start justify-between gap-3 rounded-md border border-[#9F1239]/40 bg-[#FFE4E6] px-4 py-3 text-xs text-[#881337]"
            >
              <span>Gagal memuat data dari server: {loadError}</span>
              <button
                type="button"
                onClick={() => setLoadError(null)}
                aria-label="Tutup peringatan"
                className="shrink-0 font-semibold underline underline-offset-2"
              >
                Tutup
              </button>
            </div>
          )}

          {activeTab === 'overview' && (
            <OverviewTable
              offers={offers}
              searchQuery={searchQuery}
              onClearSearch={() => setSearchQuery('')}
              selectedOfferId={selectedOfferId}
              onSelectOffer={handleSelectOffer}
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
              initialOfferId={selectedOfferId}
            />
          )}

          {activeTab === 'graph' && (
            <AgentGraphStudio
              offers={offers}
              agentRun={agentRun}
              onStartAgentRun={handleStartAgentRun}
              onApprove={handleApprove}
              onReject={handleReject}
              onGoToApproval={() => setActiveTab('approval')}
            />
          )}

          {activeTab === 'map' && (
            <RouteMapView
              offers={offers}
              origin={origin}
              onApproveAllCabai={handleApproveAllCabai}
              onGoToApproval={() => setActiveTab('approval')}
            />
          )}

          {activeTab === 'farmers' && <FarmersView farmers={farmers} />}
          {activeTab === 'buyers' && (
            <BuyersView
              buyers={buyers}
              offers={offers}
              onOpenOffer={handleOpenApprovalForOffer}
              onOpenOfferDetail={handleOpenOfferDetail}
              onOpenMap={() => setActiveTab('map')}
            />
          )}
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
              onClick={() => handleTabChange(item.id)}
              className={`flex min-h-[56px] flex-col items-center justify-center gap-1 px-1 py-2 text-[11px] font-semibold ${active ? 'bg-[#ECFDF5] text-[#164E30]' : 'text-[#44403C]'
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
            className={`h-4 w-4 shrink-0 ${toast.tone === 'warn' ? 'text-[#FCD34D]' : 'text-[#86EFAC]'
              }`}
            aria-hidden="true"
          />
          <span>{toast.message}</span>
        </div>
      )}
    </div>
  )
}
