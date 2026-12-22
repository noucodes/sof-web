import { proxyJson } from '@/lib/serverFetch';

export async function GET() {
  return proxyJson('/api/sku-audit/old-skus', { cache: 'no-store' });
}
