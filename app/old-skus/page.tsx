import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import AppShell from '@/components/AppShell';
import PageHeader from '@/components/PageHeader';
import OldSkus, { type OldSku } from '@/components/old-skus/OldSkus';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

function formatDate(iso?: string | null) {
  if (!iso) return '—';
  const d = new Date(iso);
  return `${d.toLocaleDateString('en-AU', { timeZone: 'Australia/Sydney' })} ${d.toLocaleTimeString('en-AU', { timeZone: 'Australia/Sydney', hour: 'numeric', minute: '2-digit' })}`;
}

// Products still live on Shopify after leaving Frameworks (from the 5am SKU audit). Staff approve or
// hold each one; burdens-workers old-sku-retire archives approved ones in Catsy at 8am Melbourne.
export default async function OldSkusPage() {
  const cookieStore = await cookies();
  const cookie = cookieStore.getAll().map(c => `${c.name}=${c.value}`).join('; ');
  const res = await fetch(`${API}/api/sku-audit/old-skus`, { headers: { cookie }, cache: 'no-store' });
  if (res.status === 401) redirect('/login');
  if (!res.ok) throw new Error(`Failed to load old SKUs: ${res.status} ${await res.text()}`);
  const { rows, auditAt } = (await res.json()) as { rows: OldSku[]; auditAt: string | null };

  return (
    <AppShell>
      <PageHeader crumbs={['Products & stock', 'Old SKUs']} />
      <div className="space-y-5 p-4 md:p-6">
        <div className="space-y-0.5">
          <h1 className="text-[0.9375rem] font-semibold tracking-tight text-ink">Old SKUs</h1>
          <p className="max-w-3xl text-sm text-muted">
            Products still live on Burdens, BHQ or PHQ that are no longer in Frameworks. Approve the ones to take off the
            websites: they&rsquo;re archived in Catsy straight away and Shopify follows at the next Catsy sync. The
            Burdens title is cleared the morning after, once they&rsquo;re off every store. You&rsquo;re emailed each morning when there are new ones to approve. They stay in Catsy for 12 months and come back on their own if the code returns to Frameworks.
            Hold anything that should stay. List from the SKU audit of {formatDate(auditAt)}.
          </p>
        </div>
        <OldSkus rows={rows} />
      </div>
    </AppShell>
  );
}
