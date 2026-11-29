import { base44 } from '@/api/base44Client';
import { fetchCategories } from '@/lib/marketplace';

export const base44Marketplace = {
  legacy: true,
  categories: fetchCategories,
  published: (limit) => base44.entities.Listing.filter({ status: 'published' }, '-created_date', limit),
  owned: (userId) => base44.entities.Listing.filter({ created_by_id: userId }, '-created_date', 100),
  listing: (id) => base44.entities.Listing.get(id),
  save: (id, listing) => id ? base44.entities.Listing.update(id, listing) : base44.entities.Listing.create(listing),
  setStatus: (id, status) => base44.entities.Listing.update(id, {
    status,
    ...(status === 'published' ? { published_at: new Date().toISOString() } : {}),
  }),
  remove: (id) => base44.entities.Listing.delete(id),
  async uploadImage(file) {
    const { file_url } = await base44.integrations.Core.UploadFile({ file });
    return file_url;
  },
};
