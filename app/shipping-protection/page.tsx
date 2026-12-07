import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import AppShell from '@/components/AppShell';
import PageHeader from '@/components/PageHeader';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

type Row = { name: string; id: string; createdAt: string; status: string; protection: string };
type Report = { store: string; checked: number; withProtection: number; protectionOnly: number; truncated: boolean; rows: Row[] };

// Read-only: open BHQ Shopify orders where everything shipped except the Shipping Protection line (Robyn 7 Dec).
export default async function ShippingProtectionPage() {
  const cookieStore = await cookies();
  const cookie = cookieStore.getAll().map(c => `${c.name}=${c.value}`).join('; ');
  const res = await fetch(`${API}/jobs/shipping-protection`, { headers: { cookie }, cache: 'no-store' });
  if (res.status === 401) redirect('/login');
  if (!res.ok) throw new Error(`Failed to load shipping protection report: ${res.status} ${await res.text()}`);
  const r = (await res.json()) as Report;

  return (
    <AppShell>
      <PageHeader crumbs={['Orders', 'Shipping protection']} />
      <div className="space-y-5 p-6">
        <div className="space-y-0.5">
          <h1 className="text-[0.9375rem] font-semibold tracking-tight text-ink">Shipping protection (BHQ)</h1>
          <p className="text-sm text-muted">
            Open BHQ orders in Shopify where every item has shipped and only the Shipping Protection line is left. Shipping Protection
            isn&rsquo;t a parcel, so nothing ever ships it and the order stays open. Its price is already in Frameworks on the freight line.
            These can be marked complete. Read-only: nothing here changes Shopify.
          </p>
        </div>
        <p className="text-sm text-ink">
          <b>{r.protectionOnly}</b> can be completed, out of {r.checked} open orders checked ({r.withProtection} have Shipping Protection).
          {r.truncated && ' Stopped at 1,000 orders: there may be more.'}
        </p>
        <div className="overflow-x-auto rounded-md border border-hair">
          <table className="w-full text-sm">
            <thead className="bg-surface text-left text-muted">
              <tr><th className="px-3 py-2">Order</th><th className="px-3 py-2">Placed</th><th className="px-3 py-2">Shopify status</th><th className="px-3 py-2">Open line</th></tr>
            </thead>
            <tbody>
              {r.rows.map(o => (
                <tr key={o.id} className="border-t border-hair">
                  <td className="px-3 py-2">
                    <a className="underline" href={`https://admin.shopify.com/store/bathroomhq/orders/${o.id}`} target="_blank" rel="noreferrer">{o.name}</a>
                  </td>
                  <td className="px-3 py-2">{new Date(o.createdAt).toLocaleDateString('en-AU', { timeZone: 'Australia/Melbourne' })}</td>
                  <td className="px-3 py-2">{o.status.replace(/_/g, ' ').toLowerCase()}</td>
                  <td className="px-3 py-2">{o.protection}</td>
                </tr>
              ))}
              {!r.rows.length && <tr><td colSpan={4} className="px-3 py-6 text-center text-muted">None found.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </AppShell>
  );
}
