import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { useAuth } from '@/lib/AuthContext';
import { useMarketplace } from '@/lib/marketplaceData';
import { Button } from '@/components/ui/button';

/** @param {{subscribeToSessionAccount: (onAccount: (id: string | null) => void) => () => void}} props */
export default function SupabaseConversations({ subscribeToSessionAccount }) {
  const { user } = useAuth();
  const market = useMarketplace();
  const userId = user?.id;
  const [sessionAccount, setSessionAccount] = useState(/** @type {string | null | undefined} */ (undefined));
  useEffect(() => subscribeToSessionAccount(setSessionAccount), [subscribeToSessionAccount]);
  const accountChanged = sessionAccount !== undefined && sessionAccount !== userId;
  const conversations = useQuery({
    queryKey: ['supabase-conversations', userId],
    queryFn: () => market.conversations(userId),
    enabled: !!userId && sessionAccount === userId,
    retry: false,
  });

  return (
    <div className="mx-auto max-w-3xl space-y-4 px-4 py-10 sm:px-6">
      <h1 className="font-display text-3xl font-semibold">Samtaler</h1>
      <p className="text-sm text-muted-foreground">Her kan du se samtalene dine. Meldingsinnhold er foreløpig utilgjengelig.</p>
      {accountChanged ? (
        <div className="space-y-2">
          <p role="alert">Kontoen har endret seg. Last inn siden på nytt for å se samtalene dine.</p>
          <Button variant="outline" onClick={() => window.location.reload()}>Last inn på nytt</Button>
        </div>
      ) : conversations.isPending ? (
        <p role="status">Henter samtaler …</p>
      ) : conversations.isError ? (
        <div className="space-y-2">
          <p role="alert" className="text-destructive">Kunne ikke hente samtalene.</p>
          <Button variant="outline" disabled={conversations.isFetching} onClick={() => conversations.refetch()}>Prøv igjen</Button>
        </div>
      ) : conversations.data.length ? (
        <ul className="divide-y rounded-xl border">
          {conversations.data.map((conversation) => (
            <li key={conversation.id} className="px-4 py-3">
              {conversation.listings ? (
                <Link className="break-words font-medium hover:underline" to={`/listing/${conversation.listing_id}`}>
                  {conversation.listings.title}
                </Link>
              ) : (
                <p>Annonsen er utilgjengelig</p>
              )}
              <p className="text-sm text-muted-foreground">
                {conversation.buyer_id === userId ? 'Du er kjøper' : 'Du er selger'}
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <p>Ingen samtaler ennå.</p>
      )}
    </div>
  );
}
