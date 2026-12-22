'use client';
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, Loader2, Search } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import StatusPill, { type Tone } from '@/components/StatusPill';
import { useCanAct } from '@/components/RoleProvider';
import { cn } from '@/lib/utils';

export type OldSku = {
  sku: string; title: string; live: string[]; check: string | null;
  status: 'pending' | 'approved' | 'held' | 'archived';
  decidedBy: string | null; decidedAt: string | null; archivedAt: string | null; note: string | null;
};
type Decision = 'approved' | 'held' | 'pending';

const TABS: { id: OldSku['status']; label: string; hint: string }[] = [
  { id: 'pending', label: 'Needs approval', hint: 'Tick the ones to take off the websites, then Approve: they’re archived in Catsy within a minute. Rows marked “check first” need a closer look.' },
  { id: 'approved', label: 'Approved', hint: 'Being archived now. A red note means it couldn’t be: fix it, then Approve again.' },
  { id: 'held', label: 'On hold', hint: 'Left alone on every run. Move back to Needs approval to change your mind.' },
  { id: 'archived', label: 'Archived', hint: 'Archived in Catsy. Shopify follows at the next Catsy sync.' },
];
const STATUS: Record<OldSku['status'], { label: string; tone: Tone }> = {
  pending: { label: 'Needs approval', tone: 'pending' },
  approved: { label: 'Archiving…', tone: 'info' },
  held: { label: 'On hold', tone: 'neutral' },
  archived: { label: 'Archived', tone: 'success' },
};
const STORE: Record<string, string> = { burdens: 'Burdens', bathroomhq: 'BHQ', plumbershq: 'PHQ' };
const who = (email: string | null) => (email ? email.split('@')[0].replace(/\./g, ' ').replace(/\b\w/g, c => c.toUpperCase()) : '');
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', timeZone: 'Australia/Sydney' }) : '');

export default function OldSkus({ rows }: { rows: OldSku[] }) {
  const router = useRouter();
  const canAct = useCanAct();
  const [tab, setTab] = useState<OldSku['status']>('pending');
  const [q, setQ] = useState('');
  const [checkOnly, setCheckOnly] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<Decision | null>(null);

  // Approved rows are archived by burdens-workers within seconds: refresh until they move to Archived (max 3 min).
  const archiving = rows.some(r => r.status === 'approved' && !r.note);
  useEffect(() => {
    if (!archiving) return;
    const started = Date.now();
    const t = setInterval(() => (Date.now() - started > 180_000 ? clearInterval(t) : router.refresh()), 5000);
    return () => clearInterval(t);
  }, [archiving, router]);

  const counts = useMemo(() => Object.fromEntries(TABS.map(t => [t.id, rows.filter(r => r.status === t.id).length])), [rows]);
  const shown = useMemo(() => {
    const term = q.trim().toLowerCase();
    return rows
      .filter(r => r.status === tab && (!checkOnly || r.check) && (!term || r.sku.toLowerCase().includes(term) || r.title.toLowerCase().includes(term)))
      .sort((a, b) => Number(!!a.check) - Number(!!b.check) || a.sku.localeCompare(b.sku));
  }, [rows, tab, q, checkOnly]);
  const pickedShown = shown.filter(r => picked.has(r.sku));
  const allPicked = shown.length > 0 && pickedShown.length === shown.length;
  const canPick = canAct && tab !== 'archived';

  function pickTab(t: OldSku['status']) { setTab(t); setPicked(new Set()); }
  function toggle(sku: string) {
    setPicked(p => { const n = new Set(p); if (n.has(sku)) n.delete(sku); else n.add(sku); return n; });
  }
  function toggleAll() { setPicked(allPicked ? new Set() : new Set(shown.map(r => r.sku))); }

  async function decide(decision: Decision) {
    const skus = pickedShown.map(r => r.sku);
    setBusy(decision);
    try {
      const res = await fetch('/api/old-skus/decide', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ skus, decision }) });
      const data = await res.json();
      if (!res.ok) throw new Error(Array.isArray(data.message) ? data.message.join(', ') : data.message ?? 'Something went wrong');
      const n = data.changed.length;
      const what = decision === 'approved' ? 'approved: archiving in Catsy now' : decision === 'held' ? 'put on hold' : 'moved back to Needs approval';
      toast.success(`${n} SKU${n === 1 ? '' : 's'} ${what}${data.skipped.length ? `. ${data.skipped.length} skipped (no longer on the list or already archived)` : ''}.`);
      setPicked(new Set());
      router.refresh();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setBusy(null);
    }
  }

  const actions: { d: Decision; label: string; variant?: 'outline'; show: boolean }[] = [
    { d: 'approved', label: 'Approve', show: tab === 'pending' || tab === 'held' },
    { d: 'held', label: 'Hold', variant: 'outline', show: tab === 'pending' || tab === 'approved' },
    { d: 'pending', label: 'Back to Needs approval', variant: 'outline', show: tab === 'approved' || tab === 'held' },
  ];

  return (
    <div className="space-y-4">
      <div role="tablist" className="flex flex-wrap gap-2">
        {TABS.map(t => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => pickTab(t.id)}
            className={cn('flex h-10 items-center gap-2 rounded-lg border px-3 text-sm font-medium transition-colors md:h-9',
              tab === t.id ? 'border-primary bg-primary-wash text-primary' : 'border-frame-input text-ink hover:bg-surface-hover')}>
            {t.label}<span className="text-[0.8125rem] text-muted">{counts[t.id]}</span>
          </button>
        ))}
      </div>
      <p className="text-[0.8125rem] text-muted">{TABS.find(t => t.id === tab)!.hint}</p>

      <div className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-[200px] flex-1 md:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Find a SKU or title" aria-label="Find a SKU or title"
            className="h-10 w-full rounded-lg border border-frame-input bg-white pl-9 pr-3 text-base md:h-9 md:text-sm" />
        </label>
        {tab === 'pending' && (
          <label className="flex h-10 items-center gap-2 text-sm md:h-9">
            <Checkbox checked={checkOnly} onCheckedChange={v => setCheckOnly(v === true)} aria-label="Only check-first rows" />
            Only &ldquo;check first&rdquo;
          </label>
        )}
        {canPick && (
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <span className="text-[0.8125rem] text-muted">{pickedShown.length} ticked</span>
            {actions.filter(a => a.show).map(a => (
              <Button key={a.d} size="sm" variant={a.variant} disabled={!pickedShown.length || !!busy} onClick={() => decide(a.d)}>
                {busy === a.d && <Loader2 className="animate-spin" />}{a.label}
              </Button>
            ))}
          </div>
        )}
      </div>

      <div className="overflow-x-auto rounded-xl bg-white shadow-card">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-frame text-left text-xs text-muted">
              {canPick && (
                <th className="w-10 px-4 py-3">
                  <Checkbox checked={allPicked} onCheckedChange={toggleAll} aria-label="Tick every row shown" disabled={!shown.length} />
                </th>
              )}
              <th className="px-4 py-3 font-medium">SKU</th>
              <th className="px-4 py-3 font-medium">Title</th>
              <th className="px-4 py-3 font-medium">Live on</th>
              <th className="px-4 py-3 font-medium">Check</th>
              <th className="px-4 py-3 font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {shown.map(r => (
              <tr key={r.sku} className={cn('border-b border-frame last:border-0', picked.has(r.sku) && 'bg-primary-wash')}>
                {canPick && (
                  <td className="px-4 py-2.5">
                    <Checkbox checked={picked.has(r.sku)} onCheckedChange={() => toggle(r.sku)} aria-label={`Tick ${r.sku}`} />
                  </td>
                )}
                <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[0.8125rem]">{r.sku}</td>
                <td className="min-w-[200px] px-4 py-2.5">{r.title || <span className="text-muted">—</span>}</td>
                <td className="whitespace-nowrap px-4 py-2.5 text-muted">{r.live.map(s => STORE[s] ?? s).join(', ') || '—'}</td>
                <td className="min-w-[220px] px-4 py-2.5">
                  {r.check && <span className="flex items-start gap-1.5 text-pending"><AlertTriangle className="mt-0.5 size-3.5 shrink-0" />Check first: {r.check}</span>}
                  {r.note && <span className="block text-failed">{r.note}</span>}
                  {!r.check && !r.note && <span className="text-muted">Not in Frameworks</span>}
                </td>
                <td className="whitespace-nowrap px-4 py-2.5">
                  <StatusPill tone={r.status === 'approved' && r.note ? 'failed' : STATUS[r.status].tone}>{r.status === 'approved' && r.note ? 'Not archived' : STATUS[r.status].label}</StatusPill>
                  {(r.status === 'archived' ? r.archivedAt : r.decidedAt) && (
                    <span className="mt-0.5 block text-xs text-muted">
                      {r.status === 'archived' ? `${when(r.archivedAt)}${r.live.length ? ' · still on Shopify until the Catsy sync' : ''}` : `${who(r.decidedBy)} · ${when(r.decidedAt)}`}
                    </span>
                  )}
                </td>
              </tr>
            ))}
            {!shown.length && (
              <tr><td colSpan={canPick ? 6 : 5} className="px-4 py-10 text-center text-sm text-muted">Nothing here.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
