import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/AuthContext';
import { useMarketplace } from '@/lib/marketplaceData';
import { useTheme } from '@/lib/useTheme';

function ProfileNameForm({ userId, isPublic = false }) {
  const market = useMarketplace();
  const client = useQueryClient();
  const [name, setName] = useState(null);
  const fieldId = isPublic ? 'seller-name' : 'private-name';
  const queryKey = [isPublic ? 'public-seller-profile' : 'private-profile', userId];
  const profile = useQuery({
    queryKey,
    queryFn: () => isPublic ? market.sellerProfile(userId) : market.privateProfile(userId),
    retry: false,
    gcTime: isPublic ? undefined : 0,
  });
  const save = useMutation({
    mutationFn: (value) => isPublic ? market.saveSellerName(userId, value) : market.savePrivateName(userId, value),
    gcTime: isPublic ? undefined : 0,
    onSuccess: (savedProfile) => {
      client.setQueryData(queryKey, savedProfile);
      setName(null);
    },
  });
  const displayName = name ?? profile.data?.display_name ?? '';

  return (
    <form className="space-y-3 rounded-xl border bg-card p-4" onSubmit={(event) => {
      event.preventDefault();
      if (!save.isPending && !profile.isPending && !profile.isError) save.mutate(displayName);
    }}>
      <label htmlFor={fieldId} className="block font-semibold">{isPublic ? 'Offentlig selgernavn' : 'Privat profilnavn'}</label>
      <p id={fieldId + '-help'} className="text-sm text-muted-foreground">
        {isPublic ? 'Alle kan se dette navnet på selgersiden når du lagrer det.' : 'Profilnavnet er bare synlig for deg.'}
      </p>
      {profile.isError && (
        <div className="space-y-2">
          <p role="alert">{isPublic ? 'Kunne ikke hente selgerprofilen.' : 'Kunne ikke hente den private profilen.'}</p>
          <Button type="button" variant="outline" disabled={profile.isFetching} onClick={() => profile.refetch()}>Prøv igjen</Button>
        </div>
      )}
      <input id={fieldId} aria-describedby={fieldId + '-help'} required
        className="w-full rounded-md border bg-background px-3 py-2"
        value={profile.isError ? '' : displayName} disabled={profile.isPending || profile.isError || save.isPending}
        onChange={(event) => { setName(event.target.value); save.reset(); }} />
      <Button type="submit" disabled={profile.isPending || profile.isError || save.isPending}>
        {isPublic ? 'Lagre offentlig navn' : 'Lagre privat navn'}
      </Button>
      {save.isError && <p role="alert" className="text-destructive">{save.error.message}</p>}
      {save.isSuccess && <p role="status">{isPublic ? 'Offentlig selgernavn er lagret.' : 'Privat profilnavn er lagret.'}</p>}
    </form>
  );
}

function SellerAvatarForm({ userId }) {
  const market = useMarketplace();
  const client = useQueryClient();
  const [file, setFile] = useState(null);
  const queryKey = ['public-seller-profile', userId];
  const { data: seller } = useQuery({ queryKey, queryFn: () => market.sellerProfile(userId), retry: false });
  const save = useMutation({
    mutationFn: (/** @type {File | null} */ image) => market.saveSellerAvatar(userId, image),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey, exact: true });
    },
  });

  if (!seller) return null;

  return (
    <form className="space-y-3 rounded-xl border bg-card p-4" onSubmit={(event) => {
      event.preventDefault();
      if (!file || save.isPending) return;
      const form = event.currentTarget;
      save.mutate(file, { onSuccess: () => { form.reset(); setFile(null); } });
    }}>
      <label htmlFor="seller-avatar" className="block font-semibold">Offentlig selgeravatar</label>
      <p id="seller-avatar-help" className="text-sm text-muted-foreground">
        Bildet blir offentlig når du publiserer det. Velg JPG, PNG eller WebP på maks 2 MiB.
      </p>
      <input id="seller-avatar" type="file" accept="image/jpeg,image/png,image/webp"
        aria-describedby="seller-avatar-help" disabled={save.isPending}
        className="block w-full text-sm"
        onChange={(event) => { setFile(event.target.files?.[0] ?? null); save.reset(); }} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={!file || save.isPending}>Publiser avatar</Button>
        {seller.avatar_path && (
          <Button type="button" variant="outline" disabled={save.isPending} onClick={() => save.mutate(null)}>
            Fjern offentlig avatar
          </Button>
        )}
      </div>
      {save.isError && <p role="alert" className="text-destructive">{save.error.message}</p>}
      {save.isSuccess && <p role="status">{save.variables ? 'Avataren er publisert.' : 'Avataren er fjernet fra profilen.'}</p>}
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
      {user?.id && <ProfileNameForm key={user.id + '-private'} userId={user.id} />}
      {user?.id && <ProfileNameForm key={user.id + '-public'} userId={user.id} isPublic />}
      {user?.id && <SellerAvatarForm key={user.id} userId={user.id} />}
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
