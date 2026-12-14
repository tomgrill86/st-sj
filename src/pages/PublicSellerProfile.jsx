import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import ListingImage from '@/components/marketplace/ListingImage';
import { Button } from '@/components/ui/button';
import { useMarketplace } from '@/lib/marketplaceData';

export default function PublicSellerProfile() {
  const { id } = useParams();
  const market = useMarketplace();
  const { data: seller, isPending, isError, isFetching, refetch } = useQuery({
    queryKey: ['public-seller-profile', id],
    queryFn: () => market.sellerProfile(id),
    retry: false,
  });

  return (
    <section className="mx-auto max-w-xl space-y-4 px-4 py-8">
      {isPending ? (
        <p role="status">Laster selgerprofil …</p>
      ) : isError ? (
        <div className="space-y-3">
          <p role="alert" className="text-destructive">Kunne ikke hente selgerprofilen.</p>
          <Button variant="outline" disabled={isFetching} onClick={() => refetch()}>Prøv igjen</Button>
        </div>
      ) : (
        <div className="flex items-center gap-4">
          {seller?.avatar_path && (
            <ListingImage src={seller.avatar_path} alt="Selgeravatar" sellerAvatar
              className="h-16 w-16 shrink-0 rounded-full object-cover" />
          )}
          <h1 className="min-w-0 break-words font-display text-3xl font-bold">
            {seller?.display_name ?? 'Selgerprofilen er ikke tilgjengelig'}
          </h1>
        </div>
      )}
      <Link to="/browse" className="inline-block underline">Til annonser</Link>
    </section>
  );
}
