import { createContext, useContext } from 'react';

const MarketplaceData = /** @type {import('react').Context<any>} */ (createContext(null));

export const MarketplaceDataProvider = MarketplaceData.Provider;

export function useMarketplace() {
  const data = useContext(MarketplaceData);
  if (!data) throw new Error('Marketplace data provider is missing');
  return data;
}

export function invalidateListings(queryClient) {
  return Promise.all(['listing', 'my-listings', 'browse-listings', 'recent-listings'].map((key) =>
    queryClient.invalidateQueries({ queryKey: [key] })));
}

export function listingPublicationError({ description, images }) {
  if (!description?.trim()) return 'Legg til en beskrivelse før du publiserer.';
  if (!images?.length) return 'Legg til minst ett bilde før du publiserer.';
  return '';
}
