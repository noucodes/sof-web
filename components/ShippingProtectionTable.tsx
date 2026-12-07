'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';

type Row = { name: string; id: string; createdAt: string; status: string; protection: string };
type Result = { done: number; results: { name: string; ok: boolean; error?: string }[]; notProtectionOnly: string[] };

// Untick an order to leave it alone. First click arms, second click sends (no customer email).
export default function ShippingProtectionTable({ rows }: { rows: Row[] }) {
  const router = useRouter();
  const [off, setOff] = useState<Set<string>>(new Set());
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const names = rows.map(r => r.name).filter(n => !off.has(n));

  async function complete() {
    if (!armed) return setArmed(true);
    setBusy(true); setMsg(null);
    try {
      const res = await fetch('/api/jobs/shipping-protection/complete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ names }) });
      if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
      const j = (await res.json()) as Result;
      const failed = j.results.filter(r => !r.ok);
      setMsg(`${j.done} completed.` + (failed.length ? ` Failed: ${failed.map(f => `${f.name} (${f.error})`).join('; ')}.` : '') + (j.notProtectionOnly.length ? ` No longer protection-only, left alone: ${j.notProtectionOnly.join(', ')}.` : ''));
      router.refresh();
    } catch (e) {
      setMsg(`Failed: ${(e as Error).message.slice(0, 300)}`);
    } finally {
      setBusy(false); setArmed(false);
    }
  }

  const toggle = (n: string) => setOff(s => { const t = new Set(s); if (t.has(n)) t.delete(n); else t.add(n); return t; });

  return (
    <div className="space-y-3">
      {rows.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={complete}
            disabled={busy || !names.length}
            className={`rounded-md px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50 ${armed ? 'bg-red-600' : 'bg-ink'}`}
          >
            {busy ? 'Completing…' : armed ? `Click again to complete ${names.length} in Shopify` : `Complete ${names.length} ticked order${names.length === 1 ? '' : 's'}`}
          </button>
          {armed && !busy && <button onClick={() => setArmed(false)} className="text-sm text-muted underline">Cancel</button>}
          <span className="text-xs text-muted">Marks only the Shipping Protection line fulfilled (no customer email) and tags the order shipping-protection-cleared.</span>
        </div>
      )}
      {msg && <p className="rounded-md border border-hair bg-surface px-3 py-2 text-sm text-ink">{msg}</p>}
      <div className="overflow-x-auto rounded-md border border-hair">
        <table className="w-full text-sm">
          <thead className="bg-surface text-left text-muted">
            <tr><th className="w-8 px-3 py-2"></th><th className="px-3 py-2">Order</th><th className="px-3 py-2">Placed</th><th className="px-3 py-2">Shopify status</th><th className="px-3 py-2">Open line</th></tr>
          </thead>
          <tbody>
            {rows.map(o => (
              <tr key={o.id} className="border-t border-hair">
                <td className="px-3 py-2"><input type="checkbox" aria-label={`Include ${o.name}`} checked={!off.has(o.name)} onChange={() => toggle(o.name)} /></td>
                <td className="px-3 py-2">
                  <a className="underline" href={`https://admin.shopify.com/store/bathroomhq/orders/${o.id}`} target="_blank" rel="noreferrer">{o.name}</a>
                </td>
                <td className="px-3 py-2">{new Date(o.createdAt).toLocaleDateString('en-AU', { timeZone: 'Australia/Melbourne' })}</td>
                <td className="px-3 py-2">{o.status.replace(/_/g, ' ').toLowerCase()}</td>
                <td className="px-3 py-2">{o.protection}</td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={5} className="px-3 py-6 text-center text-muted">None found.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
