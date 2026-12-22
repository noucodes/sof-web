'use client';
import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, CircleAlert, Download, TriangleAlert, X } from 'lucide-react';
import { toast } from 'sonner';
import SkuAuditColumnFilter, { type ColumnFilter } from '@/components/SkuAuditColumnFilter';
import SkuAuditVendorFilter from '@/components/SkuAuditVendorFilter';
import SkuSearch from '@/components/SkuSearch';
import StatusPill from '@/components/StatusPill';
import RowSheet from '@/components/RowSheet';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

export type FrameworksStatus = 'active' | 'inactive' | 'missing';
type ShopifyStatus = 'ACTIVE' | 'DRAFT' | 'ARCHIVED';
type Store = 'burdens' | 'bathroomhq' | 'plumbershq';
// enabled = on Catsy for the store: Enabled flag AND in the store's Catsy channel (sof-api combines them).
type StoreCell = { enabled: boolean | null; flag?: boolean | null; inChannel?: boolean | null; shopify: ShopifyStatus | null };
type SkuRow = {
  sku: string;
  vendorSku?: string; // Catsy vendor_catalog_no
  title?: string; // Catsy current_title
  vendor?: string; // Catsy frameworks_supplier_name ("Frameworks Vendor")
  desc: string; // Frameworks description
  frameworks: FrameworksStatus;
  branches?: Record<string, string>;
  stores?: Record<Store, StoreCell>;
  catsyParent?: boolean; // parent made in Catsy: its variants are the Frameworks codes
  catsyArchived?: boolean; // Catsy already archives it, Shopify sync still pending
};
type ShopifyOnly = { sku: string; title: string; status: ShopifyStatus };

type Filter = 'all' | FrameworksStatus | 'notLive' | 'notEnabled' | 'shopifyOnly';

export type Counts = {
  frameworks: Record<'all' | FrameworksStatus, number>;
  stores: Record<Store, { notLive: number; notEnabled: number; shopifyOnly: number }>;
  vendors?: [string, number][]; // [vendor, SKU count]; missing on runs from before the Vendor column
};

// Keys are what sof-api stores; labels follow Frameworks' own branch types.
const FW_LABEL: Record<FrameworksStatus, string> = { active: 'Stocked', inactive: 'Non-stocked', missing: 'Not in Frameworks' };
const FW_TONE = { active: 'success', inactive: 'neutral', missing: 'failed' } as const;
const SHOP_LABEL: Record<ShopifyStatus, string> = { ACTIVE: 'Live', DRAFT: 'Draft', ARCHIVED: 'Archived' };

const STORES: { key: Store; label: string }[] = [
  { key: 'burdens', label: 'Burdens' },
  { key: 'bathroomhq', label: 'BHQ' },
  { key: 'plumbershq', label: 'PHQ' },
];

// One-line explanation under the tabs, so the current view reads on its own.
const HINTS: Record<Filter, (store: string) => string> = {
  all: s => (s ? `Every Catsy SKU, with its ${s} Shopify status highlighted.` : 'Every SKU in Catsy, with its Frameworks status and its status on each Shopify store.'),
  active: () => 'In Catsy and Stocked in at least one Frameworks branch (kept on the shelf).',
  inactive: () => 'In Catsy and in Frameworks, but not Stocked in any branch. Usually ordered in from the supplier when sold.',
  missing: () => 'In Catsy, but the SKU does not exist in Frameworks. Usually a typo or a deleted product.',
  notLive: s => `On Catsy for ${s} (enabled and in the ${s} channel), but not live on the ${s} Shopify site (missing, draft or archived).`,
  notEnabled: s => `Live on the ${s} Shopify site, but not on Catsy for ${s} (switched off, or not in the ${s} channel).`,
  shopifyOnly: s => `On the ${s} Shopify site, but not in Catsy at all, so Catsy can't update them.`,
};

// Same rules as sof-api (sku-diff.ts); only used to colour the store pills.
const notLive = (c?: StoreCell) => c?.enabled === true && c.shopify !== 'ACTIVE';
const notEnabled = (c?: StoreCell) => c?.enabled === false && c.shopify === 'ACTIVE';

// e.g. "8: Stocked · 20: Non-Stocked"
const branchText = (b?: Record<string, string>) =>
  b ? Object.entries(b).map(([id, type]) => `${id}: ${type || '?'}`).join(' · ') : '';

const shopText = (c?: StoreCell) => (c?.shopify ? SHOP_LABEL[c.shopify] : 'Not listed');
const catsyText = (c?: StoreCell) => (c?.enabled === true ? 'on' : c?.enabled === false ? 'off' : '?');
// Enabled flag and channel disagree: something's set up wrong in Catsy.
const channelWarn = (c?: StoreCell) =>
  c?.flag == null || c.inChannel == null || c.flag === c.inChannel ? null : c.flag ? 'enabled, not in channel' : 'in channel, not enabled';
const yesNo = (v?: boolean | null) => (v === true ? 'yes' : v === false ? 'no' : '?');
// Older runs have no flag/inChannel; their "on" was the Enabled flag alone.
const catsyDetail = (c?: StoreCell) => (c && 'inChannel' in c ? ` (enabled ${yesNo(c.flag)}, in channel ${yesNo(c.inChannel)})` : '');

// Severity: error = customers see wrong data or can't be supplied; warning = worth a look, may be on purpose.
type Sev = 'error' | 'warning';
const TAB_SEV: Partial<Record<Filter, Sev>> = { missing: 'warning', notLive: 'warning', notEnabled: 'error', shopifyOnly: 'error' };
const SEV_LABEL: Record<Sev, string> = { error: 'Error', warning: 'Warning' };
const SEV_TONE = { error: 'failed', warning: 'pending' } as const;

function SevIcon({ sev, title }: { sev: Sev; title?: string }) {
  const Icon = sev === 'error' ? CircleAlert : TriangleAlert;
  return <Icon role="img" aria-label={title ?? SEV_LABEL[sev]} className={`inline size-3.5 shrink-0 ${sev === 'error' ? 'text-failed' : 'text-pending'}`}><title>{title ?? SEV_LABEL[sev]}</title></Icon>;
}

// Problems on one row; with a store picked, only that store counts (matches the tabs).
function rowIssues(r: SkuRow, only: Store | ''): { sev: Sev; text: string }[] {
  const out: { sev: Sev; text: string }[] = [];
  let live = '';
  for (const s of STORES) {
    if (only && s.key !== only) continue;
    const c = r.stores?.[s.key];
    if (c?.shopify === 'ACTIVE') live ||= s.label;
    if (notEnabled(c)) out.push({ sev: 'error', text: `${s.label}: live on Shopify but off in Catsy` });
    if (notLive(c)) out.push({ sev: 'warning', text: `${s.label}: on in Catsy but not live` });
    const w = channelWarn(c);
    if (w) out.push({ sev: 'warning', text: `${s.label}: Catsy ${w}` });
  }
  if (r.frameworks === 'missing')
    out.unshift(
      r.catsyParent
        ? { sev: 'warning', text: 'Parent product made in Catsy, its variants are in Frameworks (expected)' }
        : r.catsyArchived
          ? { sev: 'warning', text: `Archived in Catsy, waiting for the Shopify sync${live ? ` (still live on ${live})` : ''}` }
          : live
            ? { sev: 'error', text: `Live on ${live} but not in Frameworks, can't be ordered` }
            : { sev: 'warning', text: 'Not in Frameworks' },
    );
  return out.sort((a, b) => (a.sev === b.sev ? 0 : a.sev === 'error' ? -1 : 1));
}

const PAGE = 500;

// Parses sof-api's export CSV (RFC 4180 quoting) back into rows, so Excel and copy
// reuse the same filtered rows as the CSV download.
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') cell += text[++i];
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') (row.push(cell), (cell = ''));
    else if (ch === '\n') (row.push(cell), rows.push(row), (row = []), (cell = ''));
    else if (ch !== '\r') cell += ch;
  }
  if (cell || row.length) (row.push(cell), rows.push(row));
  return rows;
}

// Tabs/newlines inside a cell would break the pasted grid.
const toTsv = (rows: string[][]) => rows.map(r => r.map(c => c.replace(/[\t\r\n]+/g, ' ')).join('\t')).join('\n');

// Rows come from sof-api a page at a time (80k+ SKUs is too much for the browser);
// the counts for every tab arrive with the page summary.
export default function SkuAuditLists({
  runId,
  counts,
  shopifyErrors,
}: {
  runId: number;
  counts: Counts;
  shopifyErrors: Partial<Record<Store, string | null>>;
}) {
  const [store, setStore] = useState<Store | ''>('');
  const storeLabel = STORES.find(s => s.key === store)?.label ?? '';
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [offset, setOffset] = useState(0);
  const [cols, setCols] = useState<Partial<Record<Store, ColumnFilter>>>({});
  const [vendors, setVendors] = useState<string[]>([]);
  const [skus, setSkus] = useState('');
  const colFilterCount = Object.values(cols).filter(f => f?.shopify || f?.catsy).length + (vendors.length ? 1 : 0);
  const [data, setData] = useState<{ total: number; rows: (SkuRow | ShopifyOnly)[] } | null>(null);
  const [loading, setLoading] = useState(false);

  // Wait for typing to pause before searching 80k rows on the server.
  useEffect(() => {
    const t = setTimeout(() => setSearch(q), 300);
    return () => clearTimeout(t);
  }, [q]);

  const params = useMemo(() => {
    const p = new URLSearchParams({ filter, q: search });
    if (store) p.set('store', store);
    for (const [s, f] of Object.entries(cols)) {
      if (f?.shopify) p.set(`${s}_shopify`, f.shopify);
      if (f?.catsy) p.set(`${s}_catsy`, f.catsy);
    }
    for (const v of vendors) p.append('vendor', v);
    if (skus) p.set('skus', skus);
    return p.toString();
  }, [store, filter, search, cols, vendors, skus]);

  useEffect(() => setOffset(0), [params]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetch(`/api/sku-audit/rows?${params}&offset=${offset}&limit=${PAGE}`)
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then(d => !cancelled && setData(d))
      .catch(() => !cancelled && setData({ total: 0, rows: [] }))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [params, offset, runId]);

  const tabs = useMemo(() => {
    const t: { key: Filter; label: string; count: number }[] = [
      { key: 'all', label: 'All', count: counts.frameworks.all },
      ...(['active', 'inactive', 'missing'] as const).map(k => ({ key: k, label: FW_LABEL[k], count: counts.frameworks[k] })),
    ];
    if (store) {
      const c = counts.stores[store];
      t.push(
        { key: 'notLive', label: 'Enabled, not live', count: c?.notLive ?? 0 },
        { key: 'notEnabled', label: 'Live, not enabled', count: c?.notEnabled ?? 0 },
        { key: 'shopifyOnly', label: 'On Shopify, not in Catsy', count: c?.shopifyOnly ?? 0 },
      );
    }
    return t;
  }, [counts, store]);

  const showingShopifyOnly = filter === 'shopifyOnly' && !!store;
  const storeError = store ? shopifyErrors[store] : undefined;
  const total = data?.total ?? 0;
  const rows = data?.rows ?? [];

  const [exporting, setExporting] = useState(false);

  async function exportAs(kind: 'xlsx' | 'table' | 'skus') {
    setExporting(true);
    try {
      const res = await fetch(`/api/sku-audit/export?${params}`);
      if (!res.ok) throw new Error(String(res.status));
      const rows = parseCsv(await res.text());
      const n = rows.length - 1;
      if (kind === 'xlsx') {
        const name = res.headers.get('content-disposition')?.match(/filename="(.+)\.csv"/)?.[1] ?? 'sku-audit';
        const { default: writeExcelFile } = await import('write-excel-file/browser');
        await writeExcelFile(rows).toFile(`${name}.xlsx`);
      } else if (kind === 'table') {
        await navigator.clipboard.writeText(toTsv(rows));
        toast.success(`Copied ${n.toLocaleString()} rows. Paste into Excel or Sheets.`);
      } else {
        await navigator.clipboard.writeText(rows.slice(1).map(r => r[0]).join('\n'));
        toast.success(`Copied ${n.toLocaleString()} SKUs`);
      }
    } catch {
      toast.error(kind === 'xlsx' ? "Couldn't build the Excel file" : "Couldn't copy to the clipboard");
    } finally {
      setExporting(false);
    }
  }

  function pickStore(s: Store | '') {
    setStore(s);
    if (!s && ['notLive', 'notEnabled', 'shopifyOnly'].includes(filter)) setFilter('all');
  }

  return (
    <div className="bg-white rounded-xl shadow-card overflow-hidden">
      <div className="px-4 pt-3 pb-2 flex flex-wrap items-center gap-2 sm:px-5">
        {/* Radix Select can't hold an empty value, so 'all' stands for no store. */}
        <Select value={store || 'all'} onValueChange={v => pickStore(v === 'all' ? '' : (v as Store))}>
          <SelectTrigger aria-label="Store" className="h-10 w-40 text-[0.8125rem] sm:h-8">
            <SelectValue>{store ? `Store: ${storeLabel}` : 'All stores'}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All stores</SelectItem>
            {STORES.map(s => (
              <SelectItem key={s.key} value={s.key}>{s.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="flex w-full flex-wrap items-center gap-2 sm:ml-auto sm:w-auto">
          {colFilterCount > 0 && (
            <Button variant="ghost" size="sm" onClick={() => { setCols({}); setVendors([]); }} className="text-primary">
              <X />
              Clear column filters ({colFilterCount})
            </Button>
          )}
          <Input
            value={q}
            onChange={e => setQ(e.target.value)}
            placeholder="Search SKU, catalogue no., title or vendor"
            aria-label="Search SKU, catalogue no., title, description or vendor"
            className="h-10 w-full text-[0.8125rem] sm:h-8 sm:w-72"
          />
          <SkuSearch value={skus} onApply={setSkus} hint="Matches the SKU or the vendor catalogue no." className="h-9 sm:h-8" />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" disabled={exporting}>
                <Download />
                {exporting ? 'Exporting…' : 'Export'}
                <ChevronDown className="text-muted" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-48">
              <DropdownMenuItem asChild>
                {/* Plain <a>: the server streams the CSV straight to disk. */}
                <a href={`/api/sku-audit/export?${params}`} download>
                  Download CSV
                </a>
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => exportAs('xlsx')}>Download Excel</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => exportAs('table')}>Copy table</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => exportAs('skus')}>Copy SKUs only</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      <div className="px-4 pb-2 border-b border-frame flex items-center gap-1 overflow-x-auto [scrollbar-width:none] [&>*]:shrink-0 sm:flex-wrap">
        {tabs.map(t => (
          <Button
            key={t.key}
            size="sm"
            variant={filter === t.key ? 'secondary' : 'ghost'}
            onClick={() => setFilter(t.key)}
            className={filter === t.key ? 'font-semibold' : 'text-muted'}
          >
            {TAB_SEV[t.key] && t.count > 0 && <SevIcon sev={TAB_SEV[t.key]!} />}
            {t.label} <span className="text-muted font-normal">({t.count.toLocaleString()})</span>
          </Button>
        ))}
      </div>

      <p className="px-5 py-2 text-xs text-muted border-b border-hair flex flex-wrap items-center gap-x-3 gap-y-1">
        {TAB_SEV[filter] && <StatusPill tone={SEV_TONE[TAB_SEV[filter]!]}>{SEV_LABEL[TAB_SEV[filter]!]}</StatusPill>}
        <span>{HINTS[filter](storeLabel)}</span>
        <span className="ml-auto inline-flex items-center gap-3">
          <span className="inline-flex items-center gap-1"><SevIcon sev="error" /> Error: fix it</span>
          <span className="inline-flex items-center gap-1"><SevIcon sev="warning" /> Warning: check it</span>
        </span>
      </p>

      {storeError && (
        <p className="px-5 py-2 text-xs bg-failed-bg text-failed border-b border-hair">
          Couldn&apos;t read this store from Shopify on the last run: {storeError}
        </p>
      )}

      <RowSheet className={loading ? 'opacity-60 transition-opacity' : undefined}>
        {showingShopifyOnly ? (
          <table data-compact className="stack-table w-full text-sm">
            <thead className="bg-surface-strong border-b border-frame">
              <tr>
                <th className="px-4 py-2.5 text-left font-medium text-muted w-56">SKU</th>
                <th className="px-4 py-2.5 text-left font-medium text-muted">Shopify product</th>
                <th className="px-4 py-2.5 text-left font-medium text-muted w-32">Shopify status</th>
              </tr>
            </thead>
            <tbody>
              {!loading && rows.length === 0 && (
                <tr>
                  <td colSpan={3} className="px-4 py-10 text-center text-sm text-muted">Nothing here</td>
                </tr>
              )}
              {(rows as ShopifyOnly[]).map(v => (
                <tr key={v.sku} className="border-t border-hair first:border-t-0 hover:bg-surface-hover">
                  <td data-primary className="px-4 py-2 font-mono text-xs">
                    <span className="inline-flex items-center gap-1.5">
                      <SevIcon sev={v.status === 'ACTIVE' ? 'error' : 'warning'} title={v.status === 'ACTIVE' ? 'Live but not in Catsy: Catsy cannot update it' : 'Not in Catsy'} />
                      {v.sku}
                    </span>
                  </td>
                  <td className="px-4 py-2 text-ink">{v.title}</td>
                  <td data-label="Shopify" data-key className="px-4 py-2">
                    <StatusPill tone={v.status === 'ACTIVE' ? 'failed' : 'neutral'}>{SHOP_LABEL[v.status]}</StatusPill>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <table data-compact className="stack-table w-full text-sm">
            <thead data-filters className="bg-surface-strong border-b border-frame">
              <tr>
                <th className="px-4 py-2.5 text-left font-medium text-muted w-48">SKU</th>
                <th className="px-4 py-2.5 text-left font-medium text-muted">Title</th>
                <th data-filter className="px-4 py-1.5 text-left font-medium text-muted w-44">
                  <SkuAuditVendorFilter vendors={counts.vendors ?? []} value={vendors} onChange={setVendors} />
                </th>
                <th className="px-4 py-2.5 text-left font-medium text-muted w-40">Frameworks</th>
                {STORES.map(s => (
                  <th key={s.key} data-filter className={`px-4 py-1.5 text-left font-medium w-36 ${store === s.key ? 'text-ink' : 'text-muted'}`}>
                    <SkuAuditColumnFilter
                      label={s.label}
                      value={cols[s.key] ?? {}}
                      onChange={v => setCols(c => ({ ...c, [s.key]: v }))}
                    />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {!loading && rows.length === 0 && (
                <tr>
                  <td colSpan={4 + STORES.length} className="px-4 py-10 text-center text-sm text-muted">Nothing here</td>
                </tr>
              )}
              {(rows as SkuRow[]).map(r => {
                const issues = rowIssues(r, store);
                return (
                <tr key={r.sku} className="border-t border-hair first:border-t-0 hover:bg-surface-hover">
                  <td data-primary className="px-4 py-2 font-mono text-xs">
                    <span className="inline-flex items-center gap-1.5">
                      {issues[0] && <SevIcon sev={issues[0].sev} title={issues.map(i => `${SEV_LABEL[i.sev]}: ${i.text}`).join('\n')} />}
                      {r.sku}
                    </span>
                    {r.vendorSku && r.vendorSku !== r.sku && (
                      <span className="block text-[0.6875rem] text-muted mt-0.5" title="Vendor catalogue no.">Cat. {r.vendorSku}</span>
                    )}
                  </td>
                  <td className="px-4 py-2 text-ink">
                    {/* Catsy's current_title; Frameworks' description underneath when it says something different. */}
                    {r.title || r.desc || '—'}
                    {r.title && r.desc && r.desc.toLowerCase() !== r.title.toLowerCase() && (
                      <span className="block text-[0.6875rem] text-muted mt-0.5">Frameworks: {r.desc}</span>
                    )}
                  </td>
                  <td data-label="Vendor" className="px-4 py-2 text-ink">{r.vendor ?? <span className="text-muted">—</span>}</td>
                  <td data-label="Frameworks" data-key className="px-4 py-2">
                    <StatusPill tone={FW_TONE[r.frameworks]}>{FW_LABEL[r.frameworks]}</StatusPill>
                    {r.branches && (
                      <span className="block text-[0.6875rem] text-muted mt-0.5">Branch {branchText(r.branches)}</span>
                    )}
                  </td>
                  {STORES.map(s => {
                    const c = r.stores?.[s.key];
                    const mismatch = notLive(c) || notEnabled(c);
                    return (
                      <td key={s.key} data-label={s.label} data-key={store === s.key ? 'labelled' : undefined} className="px-4 py-2" title={`Catsy: ${catsyText(c)}${catsyDetail(c)} · Shopify: ${shopText(c)}`}>
                        <StatusPill tone={mismatch ? 'failed' : c?.shopify === 'ACTIVE' ? 'success' : 'neutral'}>{shopText(c)}</StatusPill>
                        <span className="block text-[0.6875rem] text-muted mt-0.5">Catsy {catsyText(c)}</span>
                        {channelWarn(c) && <span className="flex items-center gap-1 text-[0.6875rem] font-medium text-pending"><SevIcon sev="warning" /> {channelWarn(c)}</span>}
                      </td>
                    );
                  })}
                </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </RowSheet>

      {total > 0 && (
        <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 border-t border-hair text-xs text-muted sm:px-5">
          <span>
            {(offset + 1).toLocaleString()}–{Math.min(offset + PAGE, total).toLocaleString()} of {total.toLocaleString()}
          </span>
          <div className="flex items-center gap-1">
            <Button variant="outline" size="sm" disabled={offset === 0 || loading} onClick={() => setOffset(o => Math.max(0, o - PAGE))}>
              <ChevronLeft />
              Previous
            </Button>
            <Button variant="outline" size="sm" disabled={offset + PAGE >= total || loading} onClick={() => setOffset(o => o + PAGE)}>
              Next
              <ChevronRight />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
