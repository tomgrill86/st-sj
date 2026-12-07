import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { useMemo, useState } from 'react';
import { SlidersHorizontal, Package } from 'lucide-react';
import { useMarketplace } from '@/lib/marketplaceData';
import ListingCard from '@/components/marketplace/ListingCard';
import EmptyState from '@/components/marketplace/EmptyState';
import { Button } from '@/components/ui/button';
import { CONDITION_LABELS, SORT_OPTIONS } from '@/lib/marketplace';

const CURRENCIES = ['NOK', 'USD', 'EUR', 'GBP', 'JPY', 'CAD', 'AUD', 'INR', 'BRL', 'ZAR', 'NGN', 'AED'];

export default function Browse() {
  const market = useMarketplace();
  const [params, setParams] = useSearchParams();
  const filters = useMemo(() => ({
    q: params.get('q') || '',
    category: params.get('category') || '',
    condition: params.get('condition') || '',
    currency: params.get('currency') || '',
    minPrice: params.get('minPrice') || '',
    maxPrice: params.get('maxPrice') || '',
    sort: params.get('sort') || 'newest',
  }), [params]);
  const [showFilters, setShowFilters] = useState(false);

  const { data: categories = [], isLoadingError: categoriesUnavailable, isFetching: categoriesFetching,
    refetch: reloadCategories } = useQuery({ queryKey: ['categories'], queryFn: () => market.categories() });

  const { data: listings = [], isLoading, isLoadingError, refetch } = useQuery({
    queryKey: ['browse-listings'],
    queryFn: () => market.published(120),
  });

  // Resolve category name from slug
  const categoryObj = useMemo(
    () => categories.find((c) => c.slug === filters.category),
    [categories, filters.category]
  );
  const missingCategory = !market.legacy && filters.category && !categoryObj;
  const selectedCategoryLabel = missingCategory
    ? listings.find((listing) => listing.category_slug === filters.category)?.category || filters.category
    : '';

  const filtered = useMemo(() => {
    let result = [...listings];
    const q = filters.q.trim().toLowerCase();
    if (q) {
      result = result.filter((l) =>
        [l.title, l.description, l.category, l.subcategory, ...(l.tags || [])]
          .filter(Boolean)
          .some((f) => String(f).toLowerCase().includes(q))
      );
    }
    if (!market.legacy && filters.category) {
      result = result.filter((listing) => listing.category_slug === filters.category);
    } else if (categoryObj) {
      result = result.filter((l) => l.category === categoryObj.name || l.category_id === categoryObj.id);
    }
    if (filters.condition) result = result.filter((l) => l.condition === filters.condition);
    if (filters.currency) result = result.filter((l) => (l.currency || 'USD') === filters.currency);
    if (!market.legacy && (filters.minPrice || filters.maxPrice)) {
      result = result.filter((listing) => listing.price != null);
    }
    if (filters.minPrice) result = result.filter((l) => Number(l.price) >= Number(filters.minPrice));
    if (filters.maxPrice) result = result.filter((l) => Number(l.price) <= Number(filters.maxPrice));

    switch (filters.sort) {
      case 'price_asc':
      case 'price_desc': {
        const direction = filters.sort === 'price_asc' ? 1 : -1;
        result.sort((a, b) => {
          if (!market.legacy && (a.price == null || b.price == null)) {
            return Number(a.price == null) - Number(b.price == null);
          }
          return direction * (Number(a.price) - Number(b.price));
        });
        break;
      }
      default: result.sort((a, b) => new Date(b.created_date).getTime() - new Date(a.created_date).getTime());
    }
    return result;
  }, [listings, filters, categoryObj, market.legacy]);

  const update = (key, value) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };
  const clearAll = () => setParams({}, { replace: true });

  const activeFilterCount = Object.entries(filters).filter(([k, v]) => v && k !== 'sort' && k !== 'q').length;

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="mb-8">
        <h1 className="font-display text-3xl font-semibold tracking-tight">Browse the marketplace</h1>
        <p className="mt-1 text-sm text-muted-foreground">{filtered.length} {filtered.length === 1 ? 'listing' : 'listings'} found</p>
      </div>

      <div className="flex flex-col gap-8 lg:flex-row">
        {/* Filters sidebar */}
        <aside className={`${showFilters ? 'block' : 'hidden'} lg:block lg:w-64 lg:shrink-0`}>
          <div className="space-y-6 rounded-2xl border border-border/60 bg-card p-5 lg:sticky lg:top-20">
            <div className="flex items-center justify-between">
              <h2 className="font-medium">Filters</h2>
              {activeFilterCount > 0 && (
                <button onClick={clearAll} className="text-xs text-muted-foreground hover:text-foreground">Clear all</button>
              )}
            </div>

            <div>
              <label htmlFor="browse-category" className="mb-2 block text-xs font-medium uppercase tracking-wider text-muted-foreground">Category</label>
              <select id="browse-category" value={filters.category} onChange={(e) => update('category', e.target.value)} className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm outline-none focus:border-ring">
                <option value="">All categories</option>
                {missingCategory && <option value={filters.category}>{selectedCategoryLabel}</option>}
                {categories.map((c) => <option key={c.id} value={c.slug}>{c.name}</option>)}
              </select>
              {!market.legacy && categoriesUnavailable && (
                <div className="mt-2 space-y-2">
                  <p role="alert" className="text-sm text-destructive">Kunne ikke hente kategoriene.</p>
                  <Button variant="outline" size="sm" disabled={categoriesFetching} onClick={() => reloadCategories()}>
                    Prøv kategorier igjen
                  </Button>
                </div>
              )}
            </div>

            <div>
              <label className="mb-2 block text-xs font-medium uppercase tracking-wider text-muted-foreground">Condition</label>
              <select value={filters.condition} onChange={(e) => update('condition', e.target.value)} className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm outline-none focus:border-ring">
                <option value="">Any condition</option>
                {Object.entries(CONDITION_LABELS).filter(([k]) => k !== 'not_applicable').map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </div>

            <div>
              <label className="mb-2 block text-xs font-medium uppercase tracking-wider text-muted-foreground">Currency</label>
              <select value={filters.currency} onChange={(e) => update('currency', e.target.value)} className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm outline-none focus:border-ring">
                <option value="">Any currency</option>
                {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>

            <div>
              <label className="mb-2 block text-xs font-medium uppercase tracking-wider text-muted-foreground">Price range</label>
              <div className="flex items-center gap-2">
                <input type="number" placeholder="Min" value={filters.minPrice} onChange={(e) => update('minPrice', e.target.value)} className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm outline-none focus:border-ring" />
                <span className="text-muted-foreground">–</span>
                <input type="number" placeholder="Max" value={filters.maxPrice} onChange={(e) => update('maxPrice', e.target.value)} className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm outline-none focus:border-ring" />
              </div>
            </div>
          </div>
        </aside>

        {/* Results */}
        <div className="flex-1">
          <div className="mb-4 flex items-center justify-between gap-3">
            <Button variant="outline" size="sm" className="lg:hidden" onClick={() => setShowFilters((v) => !v)}>
              <SlidersHorizontal className="mr-2 h-4 w-4" /> Filters {activeFilterCount > 0 && `(${activeFilterCount})`}
            </Button>
            <div className="ml-auto flex items-center gap-2">
              <span className="hidden text-sm text-muted-foreground sm:block">Sort:</span>
              <select value={filters.sort} onChange={(e) => update('sort', e.target.value)} className="h-9 rounded-lg border border-input bg-card px-3 text-sm outline-none focus:border-ring">
                {SORT_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </div>
          </div>

          {isLoading ? (
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
              {Array.from({ length: 8 }).map((_, i) => <div key={i} className="h-72 animate-pulse rounded-2xl bg-muted" />)}
            </div>
          ) : isLoadingError ? (
            <div className="space-y-3">
              <p role="alert" className="text-destructive">Kunne ikke hente annonsene.</p>
              <Button variant="outline" onClick={() => refetch()}>Prøv igjen</Button>
            </div>
          ) : filtered.length ? (
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
              {filtered.map((listing) => (
                <ListingCard key={listing.id} listing={listing} />
              ))}
            </div>
          ) : (
            <EmptyState
              icon={Package}
              title="No listings match your search"
              description="Try adjusting your filters or search terms."
            />
          )}
        </div>
      </div>
    </div>
  );
}
