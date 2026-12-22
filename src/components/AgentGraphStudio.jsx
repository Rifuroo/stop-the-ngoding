import { useState } from 'react'
import {
  Play,
  RotateCcw,
  CheckCircle2,
  PauseCircle,
  Loader2,
  Send,
  Pencil,
  XCircle,
  AlertTriangle,
} from 'lucide-react'
import { formatRp } from '../lib/format'

function NodeCard({ title, subtitle, status, highlight }) {
  const styleClass = highlight
    ? status === 'paused'
      ? 'border-2 border-[#B45309] bg-[#FFFBEB]'
      : status === 'done'
        ? 'border-[#166534] bg-[#ECFDF5]'
        : 'border-dashed border-stone-400 bg-white'
    : status === 'done'
      ? 'border-[#166534]/60 bg-white'
      : status === 'running'
        ? 'border-2 border-[#164E30] bg-[#ECFDF5]'
        : 'border-stone-300 bg-white'

  return (
    <div
      className={`w-full max-w-[248px] rounded-lg border px-3.5 py-2.5 transition-colors ${styleClass}`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[11px] font-semibold text-[#1C1917]">
          {title}
        </span>
        {status === 'done' && (
          <CheckCircle2 className="h-4 w-4 shrink-0 text-[#166534]" aria-hidden="true" />
        )}
        {status === 'running' && (
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#164E30]" aria-hidden="true" />
        )}
        {status === 'paused' && (
          <PauseCircle className="h-4 w-4 shrink-0 text-[#B45309]" aria-hidden="true" />
        )}
      </div>
      <p className="mt-1 text-xs text-[#44403C]">{subtitle}</p>
    </div>
  )
}

// Trace results are short prose written by the tool itself; a node without an entry has no data yet.
function lastTraceResult(trace, toolPrefix) {
  const entry = [...trace].reverse().find((item) => item.tool.startsWith(toolPrefix))
  return entry?.result ?? null
}

const NO_TRACE = 'Menunggu data run'

export default function AgentGraphStudio({
  offers,
  agentRun,
  onStartAgentRun,
  onApprove,
  onReject,
  onGoToApproval,
}) {
  const defaultPrompt =
    'Anggota kami panen cabai rawit 300 kg minggu depan, carikan pembeli dan buatkan penawaran.'
  const [prompt, setPrompt] = useState(defaultPrompt)
  const [simError, setSimError] = useState('')
  const [inspectorTab, setInspectorTab] = useState('state')
  // The reset button returns the diagram to idle without touching the stored run.
  const [resetStep, setResetStep] = useState(null)

  const runStatus = agentRun?.status ?? null
  const trace = agentRun?.trace ?? []
  const isRunning = runStatus === 'queued' || runStatus === 'running'

  const pendingCabai =
    offers.find((o) => o.status === 'pending_approval' || o.status === 'gate_price_low') ||
    null

  // Prefer the live offer rows so approving after the poll stopped still moves the diagram to node 6.
  const runOffers = (agentRun?.offers ?? []).map(
    (runOffer) => offers.find((offer) => offer.id === runOffer.id) || runOffer,
  )
  const runAllSent = runOffers.length > 0 && runOffers.every((o) => o.status === 'sent')
  const runFinishedEmpty = runStatus === 'completed' && runOffers.length === 0 && !pendingCabai

  // Ruling: the trace drives the diagram; a completed run rests at the approval gate unless all its offers went out.
  // A run that produced no offers has nothing to approve, so it must not look paused at HITL.
  const derivedStep = isRunning
    ? Math.min(trace.length + 1, 5)
    : runStatus === 'completed'
      ? runFinishedEmpty
        ? 0
        : runAllSent
          ? 6
          : 5
      : 0
  const effectiveStep = isRunning ? derivedStep : (resetStep ?? derivedStep)
  const errorMessage =
    simError ||
    agentRun?.error ||
    (runFinishedEmpty
      ? 'Agen selesai tanpa draf. Data referensi (komoditas, stok, pembeli) kosong atau tidak cocok; periksa trace.'
      : '')

  const marketSubtitle = lastTraceResult(trace, 'get_market_price') ?? NO_TRACE
  const stockSubtitle = lastTraceResult(trace, 'check_farmer_stock') ?? NO_TRACE
  const buyersSubtitle = lastTraceResult(trace, 'query_buyers') ?? NO_TRACE
  const offerSubtitle = lastTraceResult(trace, 'calculate_offer') ?? NO_TRACE

  function runSimulation() {
    if (isRunning) return
    const trimmedPrompt = prompt.trim()
    if (!trimmedPrompt) {
      setSimError('Tuliskan instruksi panen terlebih dahulu sebelum menjalankan agen.')
      return
    }
    setSimError('')
    setResetStep(null)
    onStartAgentRun(trimmedPrompt)
  }

  function handleReset() {
    setSimError('')
    setResetStep(0)
  }

  function handleResumeApprove() {
    if (pendingCabai) {
      onApprove(pendingCabai.id)
    }
  }

  const nodeStatus = (index) => {
    if (effectiveStep > index || effectiveStep === 6) return 'done'
    if (effectiveStep === index && isRunning) return 'running'
    if (effectiveStep === index && index === 5) return 'paused'
    if (effectiveStep === 5 && index < 5) return 'done'
    return null
  }

  return (
    <div className="space-y-4">
      <section className="rounded-lg border border-stone-300 bg-white p-4">
        <label htmlFor="agent-prompt" className="block text-xs font-semibold text-[#292524]">
          Instruksi Pengurus Koperasi
        </label>
        <div className="mt-2 flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <input
            id="agent-prompt"
            type="text"
            value={prompt}
            onChange={(e) => {
              setPrompt(e.target.value)
              if (simError) setSimError('')
            }}
            placeholder="Contoh: Anggota panen cabai rawit 300 kg minggu depan, carikan pembeli"
            className="min-h-[44px] flex-1 rounded-md border border-stone-400 bg-[#FAF9F6] px-3 py-2 text-sm text-[#1C1917]"
          />
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={runSimulation}
              disabled={isRunning}
              className="tap-target inline-flex flex-1 items-center justify-center gap-1.5 rounded-md bg-[#164E30] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#14532D] disabled:opacity-65 sm:flex-none"
            >
              {isRunning ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Play className="h-4 w-4" aria-hidden="true" />
              )}
              {isRunning ? 'Menjalankan langkah...' : 'Jalankan Agen'}
            </button>
            <button
              type="button"
              onClick={handleReset}
              aria-label="Ulangi agen dari awal"
              className="tap-target inline-flex items-center justify-center rounded-md border border-stone-400 bg-white px-3 py-2 text-xs font-semibold text-[#1C1917] hover:bg-stone-100"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
        {errorMessage && (
          <p role="alert" className="mt-2 flex items-center gap-1.5 text-xs font-medium text-[#881337]">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {errorMessage}
          </p>
        )}
      </section>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <aside className="rounded-lg border border-stone-300 bg-white p-4 xl:col-span-3">
          <div className="flex items-center justify-between border-b border-stone-200 pb-2.5">
            <h2 className="text-xs font-semibold text-[#1C1917]">
              Antrean Checkpoint
            </h2>
            <span className="rounded-sm bg-[#FEF3C7] px-2 py-0.5 text-xs font-medium text-[#78350F]">
              {offers.filter((o) => o.status === 'pending_approval' || o.status === 'gate_price_low').length} jeda
            </span>
          </div>
          <ul className="mt-3 space-y-2">
            {offers.slice(0, 4).map((o) => {
              const paused =
                o.status === 'pending_approval' || o.status === 'gate_price_low'
              return (
                <li
                  key={o.id}
                  className={`rounded-md border p-2.5 text-xs ${
                    o.id === pendingCabai?.id
                      ? 'border-[#164E30] bg-[#ECFDF5]'
                      : 'border-stone-200 bg-[#FAF9F6]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-[#1C1917]">
                      #{o.id} {o.commodity}
                    </span>
                    <span className="text-[11px] font-medium text-[#44403C]">
                      {o.status === 'gate_price_low'
                        ? 'Harga rendah'
                        : paused
                          ? 'Jeda'
                          : 'Selesai'}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-[#57534E]">
                    {o.volumeKg} kg ke {o.buyer}
                  </p>
                </li>
              )
            })}
          </ul>
          <p className="mt-4 rounded-md border border-stone-200 bg-[#FAF9F6] p-3 text-xs leading-relaxed text-[#44403C]">
            Eksekusi selalu berhenti di node persetujuan pengurus sebelum pesan penawaran dikirim keluar.
          </p>
        </aside>

        <section
          className="relative flex flex-col items-center justify-center rounded-lg border border-stone-300 bg-[#EFECE5] px-4 py-7 xl:col-span-6"
          aria-label="Diagram alur eksekusi agen"
        >
          <div
            className="mb-5 rounded-sm border border-stone-300 bg-white px-3 py-1 text-xs font-semibold text-[#1C1917]"
            aria-live="polite"
          >
            {runFinishedEmpty
              ? 'Status: Selesai tanpa draf penawaran'
              : effectiveStep === 5
                ? 'Status: Dijeda di Gerbang Persetujuan'
                : effectiveStep === 6
                  ? 'Status: Disetujui dan Terkirim'
                  : isRunning
                    ? `Status: Menjalankan langkah ${Math.min(effectiveStep, 5)} dari 5`
                    : 'Status: Siap dijalankan'}
          </div>

          <div className="flex w-full flex-col items-center gap-2">
            <NodeCard
              title="Prompt Pengurus"
              subtitle={`"${prompt.slice(0, 44)}${prompt.length > 44 ? '...' : ''}"`}
              status={nodeStatus(0) || (effectiveStep >= 1 ? 'done' : null)}
            />
            <div className="h-5 w-0.5 bg-[#166534]" aria-hidden="true" />

            <NodeCard
              title="get_market_price()"
              subtitle={marketSubtitle}
              status={nodeStatus(1)}
            />

            <div className="relative hidden h-6 w-52 sm:block" aria-hidden="true">
              <svg viewBox="0 0 208 24" className="h-full w-full">
                <path
                  d="M104 0 C104 12, 42 12, 42 24"
                  fill="none"
                  stroke={effectiveStep >= 2 ? '#166534' : '#78716C'}
                  strokeWidth="2"
                />
                <path
                  d="M104 0 C104 12, 166 12, 166 24"
                  fill="none"
                  stroke={effectiveStep >= 2 ? '#166534' : '#78716C'}
                  strokeWidth="2"
                />
              </svg>
            </div>

            <div className="grid w-full max-w-[520px] grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex justify-center">
                <NodeCard
                  title="check_farmer_stock()"
                  subtitle={stockSubtitle}
                  status={nodeStatus(2)}
                />
              </div>
              <div className="flex justify-center">
                <NodeCard
                  title="query_buyers()"
                  subtitle={buyersSubtitle}
                  status={nodeStatus(3)}
                />
              </div>
            </div>

            <div className="relative hidden h-6 w-52 sm:block" aria-hidden="true">
              <svg viewBox="0 0 208 24" className="h-full w-full">
                <path
                  d="M42 0 C42 12, 104 12, 104 24"
                  fill="none"
                  stroke={effectiveStep >= 4 ? '#166534' : '#78716C'}
                  strokeWidth="2"
                />
                <path
                  d="M166 0 C166 12, 104 12, 104 24"
                  fill="none"
                  stroke={effectiveStep >= 4 ? '#166534' : '#78716C'}
                  strokeWidth="2"
                />
              </svg>
            </div>

            <NodeCard
              title="calculate_offer()"
              subtitle={offerSubtitle}
              status={nodeStatus(4)}
            />
            <div className="h-5 w-0.5 bg-[#B45309]" aria-hidden="true" />

            <NodeCard
              title="HITL: interrupt()"
              subtitle={
                runFinishedEmpty
                  ? 'Tidak ada draf untuk disetujui'
                  : effectiveStep === 6
                    ? 'Disetujui pengurus, lanjut kirim'
                    : 'Menunggu persetujuan pengurus'
              }
              status={
                effectiveStep === 5
                  ? 'paused'
                  : effectiveStep === 6
                    ? 'done'
                    : null
              }
              highlight
            />
            <div className="h-5 w-0.5 border-l-2 border-dashed border-stone-500" aria-hidden="true" />

            <NodeCard
              title="send_offer()"
              subtitle={
                effectiveStep === 6
                  ? 'Terkirim via WhatsApp & Telegram'
                  : runFinishedEmpty
                    ? 'Tidak ada pesan untuk dikirim'
                    : 'Terkunci hingga disetujui'
              }
              status={effectiveStep === 6 ? 'done' : null}
              highlight
            />
          </div>
        </section>

        <aside className="flex flex-col justify-between rounded-lg border border-stone-300 bg-white p-4 xl:col-span-3">
          <div>
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[#1C1917]">
                Checkpoint{pendingCabai ? ` #${pendingCabai.id}` : ''}
              </h2>
              <span
                className={`rounded-sm px-2 py-0.5 text-xs font-semibold ${
                  !pendingCabai
                    ? 'bg-stone-200 text-[#292524]'
                    : effectiveStep === 6
                      ? 'bg-[#DCFCE7] text-[#14532D]'
                      : 'bg-[#FEF3C7] text-[#78350F]'
                }`}
              >
                {!pendingCabai ? 'Kosong' : effectiveStep === 6 ? 'Selesai' : 'Dijeda'}
              </span>
            </div>

            <div className="mt-3 flex border-b border-stone-200 text-xs font-semibold" role="tablist">
              {[
                ['state', 'Ringkasan'],
                ['json', 'Data JSON'],
              ].map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={inspectorTab === key}
                  onClick={() => setInspectorTab(key)}
                  className={`tap-target border-b-2 px-3 py-2 ${
                    inspectorTab === key
                      ? 'border-[#164E30] text-[#164E30]'
                      : 'border-transparent text-[#57534E]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {inspectorTab === 'state' && !pendingCabai && (
              <p className="mt-3 rounded-md border border-stone-200 bg-[#FAF9F6] p-3 text-xs text-[#44403C]">
                Belum ada penawaran untuk ditinjau. Jalankan agen terlebih dahulu.
              </p>
            )}

            {inspectorTab === 'state' && pendingCabai && (
              <div className="mt-3 space-y-3 text-xs">
                <dl className="divide-y divide-stone-200 rounded-md border border-stone-300">
                  <div className="flex justify-between gap-2 px-3 py-2">
                    <dt className="text-[#57534E]">Pembeli</dt>
                    <dd className="text-right font-medium text-[#1C1917]">
                      {pendingCabai.buyer}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2 px-3 py-2">
                    <dt className="text-[#57534E]">Volume</dt>
                    <dd className="font-mono font-medium text-[#1C1917]">
                      {pendingCabai.volumeKg} kg
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2 px-3 py-2">
                    <dt className="text-[#57534E]">Harga</dt>
                    <dd className="font-mono font-medium text-[#1C1917]">
                      {formatRp(pendingCabai.offerPrice)}/kg
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2 bg-[#ECFDF5] px-3 py-2">
                    <dt className="font-semibold text-[#14532D]">Net Petani</dt>
                    <dd className="font-mono font-semibold text-[#14532D]">
                      {formatRp(
                        pendingCabai.offerPrice * pendingCabai.volumeKg -
                          pendingCabai.logisticsCost,
                      )}
                    </dd>
                  </div>
                </dl>

                <div className="rounded-md border border-stone-300 bg-[#FAF9F6] p-3">
                  <p className="font-semibold text-[#1C1917]">Alasan Pembagian</p>
                  <p className="mt-1 leading-relaxed text-[#292524]">
                    {pendingCabai.splitNote}
                  </p>
                </div>
              </div>
            )}

            {inspectorTab === 'json' && !pendingCabai && (
              <p className="mt-3 rounded-md border border-stone-200 bg-[#FAF9F6] p-3 text-xs text-[#44403C]">
                Belum ada data JSON. Jalankan agen terlebih dahulu.
              </p>
            )}

            {inspectorTab === 'json' && pendingCabai && (
              <pre className="mt-3 overflow-x-auto rounded-md bg-[#1C1917] p-3 font-mono text-[11px] leading-relaxed text-[#ECFDF5]">
{`{
  "checkpoint_id": "${pendingCabai.id}",
  "status": "${effectiveStep === 6 ? 'sent' : 'pending_approval'}",
  "commodity": "${pendingCabai.commodityId}",
  "volume_kg": ${pendingCabai.volumeKg},
  "price_per_kg": ${pendingCabai.offerPrice},
  "market_ref": ${pendingCabai.marketRefPrice},
  "hitl_gate": "interrupt_before_send"
}`}
              </pre>
            )}
          </div>

          <div className="mt-5 space-y-2 border-t border-stone-200 pt-3">
            <button
              type="button"
              onClick={handleResumeApprove}
              disabled={effectiveStep === 6 || !pendingCabai}
              className="tap-target flex w-full items-center justify-center gap-1.5 rounded-md bg-[#164E30] px-3 py-2.5 text-xs font-semibold text-white transition hover:bg-[#14532D] disabled:opacity-60"
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              {effectiveStep === 6 ? 'Sudah Disetujui & Terkirim' : 'Setujui & Lanjutkan'}
            </button>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={onGoToApproval}
                className="tap-target flex items-center justify-center gap-1 rounded-md border border-stone-400 bg-white px-3 py-2 text-xs font-semibold text-[#1C1917] hover:bg-stone-100"
              >
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                Ubah
              </button>
              <button
                type="button"
                onClick={() => pendingCabai && onReject(pendingCabai.id)}
                className="tap-target flex items-center justify-center gap-1 rounded-md border border-[#9F1239]/50 bg-[#FFF1F2] px-3 py-2 text-xs font-semibold text-[#881337] hover:bg-[#FFE4E6]"
              >
                <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                Tolak
              </button>
            </div>
          </div>
        </aside>
      </div>
    </div>
  )
}
