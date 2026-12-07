import { useRef, useState } from 'react';
import { useSearchParams, useNavigate, Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, Trash2, Save, Send } from 'lucide-react';
import { invalidateListings, listingPublicationError, useMarketplace } from '@/lib/marketplaceData';
import { useAuth } from '@/lib/AuthContext';
import ImageUploader from '@/components/marketplace/ImageUploader';
import ListingAssistant from '@/components/marketplace/ListingAssistant';
import { Button } from '@/components/ui/button';
import { CONDITION_LABELS } from '@/lib/marketplace';

const emptyForm = {
  title: '',
  description: '',
  listing_type: 'good',
  price: '',
  currency: 'NOK',
  category_id: '',
  category: '',
  subcategory: '',
  condition: 'not_applicable',
  location: '',
  images: [],
  tags: '',
};

export default function Sell() {
  const [params] = useSearchParams();
  const editId = params.get('edit');
  const { user } = useAuth();
  const market = useMarketplace();

  const { data: existing, isPending, isError, refetch } = useQuery({
    queryKey: ['listing', editId, user?.id],
    queryFn: () => market.listing(editId),
    enabled: !!editId,
  });

  if (editId === '') return <p role="alert" className="p-8">Mangler annonse-ID.</p>;
  if (editId && isPending) return <p className="p-8">Laster annonse…</p>;
  if (editId && isError && existing === undefined) {
    return (
      <div className="space-y-3 p-8">
        <p role="alert" className="text-destructive">Kunne ikke hente annonsen for redigering.</p>
        <Button variant="outline" onClick={() => refetch()}>Prøv igjen</Button>
      </div>
    );
  }
  if (editId && (!existing || (market.legacy ? existing.created_by_id : existing.seller_id) !== user?.id)) {
    return <h1 className="p-8 text-2xl">Du har ikke tilgang til å redigere annonsen</h1>;
  }

  return <ListingEditor key={JSON.stringify([user?.id, editId])} editId={editId} existing={existing} />;
}

function ListingEditor({ editId, existing }) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const market = useMarketplace();
  const qc = useQueryClient();
  const priceInput = useRef(null);
  const [edits, setEdits] = useState({});
  const listingFields = existing ? {
    title: existing.title || '',
    description: existing.description || '',
    listing_type: existing.listing_type || 'good',
    price: existing.price ?? '',
    currency: existing.currency || 'NOK',
    category_id: existing.category_id || '',
    category: existing.category || '',
    subcategory: existing.subcategory || '',
    condition: existing.condition || 'not_applicable',
    location: existing.location || '',
    images: existing.images || [],
    tags: (existing.tags || []).join(', '),
  } : emptyForm;
  // Refetches update untouched fields while the editor retains local changes.
  const form = { ...listingFields, ...edits };
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const { data: categories = [], isLoading: categoriesLoading, isLoadingError: categoriesUnavailable, refetch: reloadCategories } = useQuery({
    queryKey: ['categories'], queryFn: () => market.categories(),
  });

  const update = (key, value) => setEdits((previous) => ({ ...previous, [key]: value }));

  const onCategoryChange = (id) => {
    const cat = categories.find((c) => c.id === id);
    update('category_id', id);
    update('category', cat?.name || '');
  };

  const buildPayload = (status) => ({
    title: form.title.trim(),
    description: form.description.trim(),
    listing_type: form.listing_type,
    price: form.price === '' ? 0 : Number(form.price),
    currency: form.currency,
    category_id: form.category_id || null,
    category: form.category || null,
    subcategory: form.subcategory.trim() || null,
    condition: form.condition,
    location: form.location.trim(),
    images: form.images,
    tags: form.tags.split(',').map((t) => t.trim()).filter(Boolean),
    status,
    seller_id: user.id,
    ...(status === 'published' ? { published_at: new Date().toISOString() } : {}),
  });

  const validate = (forPublish) => {
    const title = form.title.trim();
    const titleLength = market.legacy ? title.length : Array.from(title).length;
    if (titleLength < 3) return 'Tittelen må være minst 3 tegn.';
    if (!market.legacy && titleLength > 140) return 'Tittelen kan ha maks 140 tegn.';
    if (form.price === '' || !Number.isSafeInteger(Math.round(Number(form.price) * 100)) || Number(form.price) < 0) return 'Vennligst fyll inn gyldig pris.';
    if (!market.legacy && priceInput.current?.validity.stepMismatch) return 'Prisen kan ha maks to desimaler.';
    return forPublish ? listingPublicationError(form) : '';
  };

  const save = async (status) => {
    if (saving || uploading) return;
    const err = validate(status === 'published');
    if (err) { setError(err); return; }
    setError('');
    setSaving(true);
    try {
      await market.save(editId, buildPayload(status));
      await invalidateListings(qc);
      navigate('/my-listings');
    } catch (e) {
      setError(e?.message || 'Noe gikk galt. Prøv igjen.');
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!editId || saving || uploading) return;
    if (!confirm('Slette denne annonsen permanent?')) return;
    setSaving(true);
    try {
      await market.remove(editId, user.id);
      await invalidateListings(qc);
      navigate('/my-listings');
    } catch (e) {
      setError(e?.message || 'Kunne ikke slette annonsen.');
      setSaving(false);
    }
  };

  const applyDraft = (d) => {
    setEdits((previous) => ({ ...previous, ...d }));
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="mb-8">
        <h1 className="font-display text-3xl font-semibold tracking-tight">{editId ? 'Rediger annonse' : 'Selg noe'}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{editId ? 'Oppdater annonsedetaljene dine.' : 'Opprett en annonse for produktet eller tjenesten din.'}</p>
      </div>

      {error && <div role="alert" className="mb-6 rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">{error}</div>}

      <div className={market.legacy ? "grid grid-cols-1 gap-6 lg:grid-cols-[1fr_320px]" : "max-w-3xl"}>
        <div className="space-y-6">
          {/* Images */}
          <div className="rounded-2xl border border-border/60 bg-card p-5">
            <label className="mb-3 block text-sm font-semibold">Bilder</label>
            <ImageUploader sellerId={user.id} disabled={saving} onUploading={setUploading} images={form.images} onChange={(imgs) => update('images', imgs)} />
          </div>

          {/* Title */}
          <div className="rounded-2xl border border-border/60 bg-card p-5">
            <label className="mb-1.5 block text-sm font-medium">Tittel *</label>
            <input value={form.title} onChange={(e) => update('title', e.target.value)} maxLength={market.legacy ? 140 : undefined} placeholder="Hva selger du?" className="h-11 w-full rounded-lg border border-input bg-background px-3 text-sm outline-none focus:border-ring" />
          </div>

          {/* Description */}
          <div className="rounded-2xl border border-border/60 bg-card p-5">
            <label className="mb-1.5 block text-sm font-medium">Beskrivelse</label>
            <textarea value={form.description} onChange={(e) => update('description', e.target.value)} rows={5} placeholder="Beskriv hva du tilbyr, tilstand, detaljer…" className="w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm outline-none focus:border-ring" />
          </div>

          {/* Price */}
          <div className="rounded-2xl border border-border/60 bg-card p-5">
            <label className="mb-1.5 block text-sm font-medium">Pris * (NOK)</label>
            <input ref={priceInput} type="number" min="0" step="0.01" value={form.price} onChange={(e) => update('price', e.target.value)} placeholder="0,00" className="h-11 w-full rounded-lg border border-input bg-background px-3 text-sm outline-none focus:border-ring" />
          </div>

          {/* Category + condition */}
          <div className="grid grid-cols-1 gap-4 rounded-2xl border border-border/60 bg-card p-5 sm:grid-cols-2">
            <div>
              <label htmlFor="listing-category" className="mb-1.5 block text-sm font-medium">Kategori</label>
              <select id="listing-category" disabled={categoriesLoading || categoriesUnavailable} value={form.category_id} onChange={(e) => onCategoryChange(e.target.value)} className="h-11 w-full rounded-lg border border-input bg-background px-3 text-sm outline-none focus:border-ring">
                <option value="">Velg kategori</option>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              {categoriesUnavailable && (
                <div className="mt-2 space-y-2">
                  <p role="alert" className="text-sm text-destructive">Kunne ikke hente kategoriene.</p>
                  <Button variant="outline" size="sm" onClick={() => reloadCategories()}>Prøv kategorier igjen</Button>
                </div>
              )}
            </div>
            <div>
              <label className="mb-1.5 block text-sm font-medium">Tilstand</label>
              <select value={form.condition} onChange={(e) => update('condition', e.target.value)} className="h-11 w-full rounded-lg border border-input bg-background px-3 text-sm outline-none focus:border-ring">
                {Object.entries(CONDITION_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </div>
            {market.legacy && <div>
              <label className="mb-1.5 block text-sm font-medium">Underkategori (valgfritt)</label>
              <input value={form.subcategory} onChange={(e) => update('subcategory', e.target.value)} placeholder="f.eks. Sedan, Smarttelefon" className="h-11 w-full rounded-lg border border-input bg-background px-3 text-sm outline-none focus:border-ring" />
            </div>}
            <div>
              <label className="mb-1.5 block text-sm font-medium">Sted</label>
              <input value={form.location} onChange={(e) => update('location', e.target.value)} placeholder="By, Land" className="h-11 w-full rounded-lg border border-input bg-background px-3 text-sm outline-none focus:border-ring" />
            </div>
          </div>

          {/* Tags */}
          <div className="rounded-2xl border border-border/60 bg-card p-5">
            <label className="mb-1.5 block text-sm font-medium">Etiketter (valgfritt)</label>
            <input value={form.tags} onChange={(e) => update('tags', e.target.value)} placeholder="kommaseparerte, etiketter" className="h-11 w-full rounded-lg border border-input bg-background px-3 text-sm outline-none focus:border-ring" />
          </div>

          {/* Actions */}
          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={() => save('published')} disabled={saving || uploading} className="bg-accent text-accent-foreground hover:bg-accent/90">
              <Send className="mr-2 h-4 w-4" />{editId ? 'Publiser endringer' : 'Publiser annonse'}
            </Button>
            <Button onClick={() => save('draft')} disabled={saving || uploading} variant="outline">
              <Save className="mr-2 h-4 w-4" />Lagre utkast
            </Button>
            {editId && (
              <Button onClick={remove} disabled={saving || uploading} variant="ghost" className="text-destructive hover:text-destructive">
                <Trash2 className="mr-2 h-4 w-4" />Slett
              </Button>
            )}
            {editId && (
              <Button asChild variant="ghost">
                <Link to={`/listing/${editId}`}><Eye className="mr-2 h-4 w-4" />Forhåndsvis</Link>
              </Button>
            )}
          </div>
        </div>

        {market.legacy && <div className="min-w-0"><ListingAssistant form={form} onApply={applyDraft} /></div>}
      </div>
    </div>
  );
}
