import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Heart } from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { useMarketplace } from '@/lib/marketplaceData';
import { formatPrice } from '@/lib/marketplace';
import EmptyState from '@/components/marketplace/EmptyState';
import ListingImage from '@/components/marketplace/ListingImage';
import { Button } from '@/components/ui/button';

export default function SupabaseFavorites() {
  const { user, isAuthenticated } = useAuth();
  const market = useMarketplace();
  const queryClient = useQueryClient();
  const userId = user?.id;
  const favorites = useQuery({
    queryKey: ['supabase-favorites', userId, 'listings'],
    queryFn: () => market.favoriteListings(userId),
    enabled: isAuthenticated && !!userId,
    retry: false,
  });
  const remove = useMutation({
    /** @param {{userId: string, listingId: string}} favorite */
    mutationFn: (favorite) => market.removeFavorite(favorite.userId, favorite.listingId),
    onSuccess: (_, { userId }) => queryClient.invalidateQueries({
      queryKey: ['supabase-favorites', userId],
    }),
  });

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <h1 className="mb-8 font-display text-3xl font-semibold tracking-tight">Favoritter</h1>
      {remove.isError && remove.variables?.userId === userId && (
        <p role="alert" className="mb-4 text-sm text-destructive">
          Kunne ikke fjerne favoritten. {remove.error.message}
        </p>
      )}
      {favorites.isPending ? (
        <p role="status" className="text-muted-foreground">Henter favoritter …</p>
      ) : favorites.isError ? (
        <div className="space-y-3">
          <p role="alert" className="text-destructive">Kunne ikke hente favoritter.</p>
          <Button variant="outline" disabled={favorites.isFetching} onClick={() => favorites.refetch()}>Prøv igjen</Button>
        </div>
      ) : favorites.data.length ? (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {favorites.data.map(({ listingId, listing }) => (
            <li key={listingId} className="flex items-center gap-3 rounded-xl border p-3">
              {listing?.images?.[0] && (
                <div className="h-16 w-16 shrink-0 overflow-hidden rounded-md bg-muted">
                  <ListingImage src={listing.images[0]} alt="" className="h-full w-full object-cover" />
                </div>
              )}
              <div className="min-w-0 flex-1">
                {listing ? (
                  <>
                    <Link to={`/listing/${listing.id}`} className="block break-words font-medium hover:underline">{listing.title}</Link>
                    <p className="text-sm text-muted-foreground">{formatPrice(listing.price, listing.currency)}</p>
                  </>
                ) : (
                  <p className="text-sm text-muted-foreground">Annonsen er utilgjengelig</p>
                )}
              </div>
              <Button variant="ghost" size="sm" disabled={remove.isPending}
                aria-label={listing ? `Fjern ${listing.title} fra favoritter` : 'Fjern utilgjengelig favoritt'}
                onClick={() => remove.mutate({ userId, listingId })}>
                Fjern
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState icon={Heart} title="Ingen favoritter ennå" description="Lagre en annonse for å finne den igjen her."
          actionLabel="Se annonser" actionTo="/browse" />
      )}
    </div>
  );
}
