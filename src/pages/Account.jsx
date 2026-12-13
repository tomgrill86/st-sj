import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/AuthContext';
import { useMarketplace } from '@/lib/marketplaceData';
import { useTheme } from '@/lib/useTheme';

function SellerNameForm({ userId }) {
  const market = useMarketplace();
  const client = useQueryClient();
  const [name, setName] = useState(null);
  const queryKey = ['public-seller-profile', userId];
  const profile = useQuery({ queryKey, queryFn: () => market.sellerProfile(userId), retry: false });
  const save = useMutation({
    mutationFn: (value) => market.saveSellerName(userId, value),
    onSuccess: (seller) => {
      client.setQueryData(queryKey, seller);
      setName(null);
    },
  });
  const displayName = name ?? profile.data?.display_name ?? '';

  return (
    <form className="space-y-3 rounded-xl border bg-card p-4" onSubmit={(event) => {
      event.preventDefault();
      if (!save.isPending && !profile.isPending && !profile.isError) save.mutate(displayName);
    }}>
      <label htmlFor="seller-name" className="block font-semibold">Offentlig selgernavn</label>
      <p id="seller-name-help" className="text-sm text-muted-foreground">Alle kan se dette navnet på selgersiden når du lagrer det.</p>
      {profile.isError && (
        <div className="space-y-2">
          <p role="alert">Kunne ikke hente selgerprofilen.</p>
          <Button type="button" variant="outline" disabled={profile.isFetching} onClick={() => profile.refetch()}>Prøv igjen</Button>
        </div>
      )}
      <input id="seller-name" aria-describedby="seller-name-help" required
        className="w-full rounded-md border bg-background px-3 py-2"
        value={displayName} disabled={profile.isPending || profile.isError || save.isPending}
        onChange={(event) => { setName(event.target.value); save.reset(); }} />
      <Button type="submit" disabled={profile.isPending || profile.isError || save.isPending}>Lagre offentlig navn</Button>
      {save.isError && <p role="alert" className="text-destructive">{save.error.message}</p>}
      {save.isSuccess && <p role="status">Offentlig selgernavn er lagret.</p>}
    </form>
  );
}

export default function Account() {
  const { user } = useAuth();
  const { preference, setTheme } = useTheme();
  return (
    <section className="mx-auto max-w-xl space-y-6 px-4 py-8">
      <h1 className="font-display text-3xl font-bold">Min profil</h1>
      <Link to="/my-listings" className="flex items-center justify-between rounded-xl border bg-card p-4 font-medium">
        Mine annonser <ChevronRight aria-hidden="true" />
      </Link>
      {user?.id && <SellerNameForm key={user.id} userId={user.id} />}
      <fieldset className="rounded-xl border bg-card px-4 pb-3">
        <legend className="px-1 font-semibold">Utseende</legend>
        {[
          ['system', 'Følg enheten'],
          ['light', 'Fjord – lys modus'],
          ['dark', 'Natt – mørk modus'],
        ].map(([value, label]) => (
          <label key={value} className="flex min-h-12 cursor-pointer items-center gap-3">
            <input type="radio" name="theme" value={value} checked={preference === value}
              onChange={() => setTheme(value)} className="h-5 w-5 accent-primary" />
            {label}
          </label>
        ))}
        <p className="text-sm text-muted-foreground">Valget lagres i denne nettleseren.</p>
      </fieldset>
    </section>
  );
}
