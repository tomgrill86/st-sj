import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Package } from 'lucide-react';
import { useMarketplace } from '@/lib/marketplaceData';
import ListingCard from '@/components/marketplace/ListingCard';
import EmptyState from '@/components/marketplace/EmptyState';
import { Button } from '@/components/ui/button';

export default function Home() {
  const market = useMarketplace();
  const { data: categories = [] } = useQuery({
    queryKey: ['categories'],
    queryFn: async () => market.categories(),
  });

  const { data: recent = [], isLoading, isLoadingError, refetch } = useQuery({
    queryKey: ['recent-listings'],
    queryFn: () => market.published(12),
  });

  return (
    <div className="mx-auto max-w-7xl px-4 pb-10 sm:px-6 lg:px-8">
      <nav aria-label="Kategorier" className="flex gap-2 overflow-x-auto py-4">
        <Link to="/browse" className="rounded-xl bg-primary px-5 py-3 font-medium text-primary-foreground">Alle</Link>
        {categories.map(({ id, slug, name }) => (
          <Link key={id} to={`/browse?category=${encodeURIComponent(slug)}`}
            className="whitespace-nowrap rounded-xl border bg-card px-5 py-3 hover:bg-muted">
            {name}
          </Link>
        ))}
      </nav>
      <section>
        <div className="mb-4 flex items-center justify-between">
          <h1 className="font-display text-2xl font-bold tracking-tight">Nye annonser</h1>
          <Link to="/browse" className="py-3 text-sm font-medium text-primary">Se alle →</Link>
        </div>
        {isLoading ? (
          <p role="status" className="text-sm text-muted-foreground">Henter annonser …</p>
        ) : isLoadingError ? (
          <div className="space-y-3">
            <p role="alert" className="text-destructive">Kunne ikke hente annonsene på forsiden.</p>
            <Button variant="outline" onClick={() => refetch()}>Prøv igjen</Button>
          </div>
        ) : recent.length ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {recent.map((listing) => (
              <ListingCard key={listing.id} listing={listing} />
            ))}
          </div>
        ) : (
          <EmptyState
            icon={Package}
            title="Ingen annonser ennå"
            description="Bli den første til å legge ut noe på STÆSJ."
            actionLabel="Legg ut annonse"
            actionTo="/sell"
          />
        )}
      </section>
    </div>
  );
}
