import { UploadCloud, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { useMarketplace } from '@/lib/marketplaceData';
import ListingImage from './ListingImage';

export default function ImageUploader({ images = [], onChange, onUploading = (_busy) => {}, max = 8, disabled = false, sellerId }) {
  const market = useMarketplace();
  const inputRef = useRef(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');

  const handleFiles = async (files) => {
    if (disabled || uploading) return;
    const remaining = max - images.length;
    const toUpload = Array.from(files);
    if (remaining <= 0 || !toUpload.length) return;
    setUploading(true);
    onUploading(true);
    setError('');
    const urls = [];
    const failures = new Set();
    try {
      for (const file of toUpload) {
        if (urls.length === remaining) {
          failures.add(`Du kan ha maks ${max} bilder per annonse. Resten av filene ble ikke lastet opp.`);
          break;
        }
        try {
          urls.push(await market.uploadImage(file, sellerId));
        } catch (e) {
          failures.add(e?.message || 'Opplastingen feilet.');
          if (market.legacy) break;
        }
      }
    } finally {
      setError([...failures].join(' '));
      if (urls.length) onChange([...images, ...urls]);
      setUploading(false);
      onUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const remove = (idx) => {
    const next = [...images];
    next.splice(idx, 1);
    onChange(next);
  };

  const makeCover = (idx) => {
    onChange([images[idx], ...images.slice(0, idx), ...images.slice(idx + 1)]);
  };

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
        {images.map((url, idx) => (
          <div key={idx} className="relative aspect-square overflow-hidden rounded-xl border border-border bg-muted">
            <ListingImage src={url} alt={`Image ${idx + 1}`} fittingType="fill" className="h-full w-full object-cover" />
            <button
              type="button"
              disabled={disabled || uploading}
              onClick={() => remove(idx)}
              className="absolute right-1.5 top-1.5 rounded-full bg-background/90 p-1 shadow-sm transition hover:bg-background"
              aria-label="Remove image"
            >
              <X className="h-3.5 w-3.5" />
            </button>
            {idx === 0 && (
              <span className="absolute bottom-1.5 left-1.5 rounded-md bg-background/90 px-1.5 py-0.5 text-[10px] font-medium">Cover</span>
            )}
            {idx > 0 && (
              <button
                type="button"
                disabled={disabled || uploading}
                onClick={() => makeCover(idx)}
                className="absolute bottom-1.5 right-1.5 rounded-md bg-background/90 px-1.5 py-0.5 text-[10px] font-medium"
              >
                Make cover
              </button>
            )}
          </div>
        ))}

        {images.length < max && (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={disabled || uploading}
            className="flex aspect-square flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-border bg-muted/30 text-muted-foreground transition hover:border-ring hover:bg-muted/50 disabled:opacity-50"
          >
            <UploadCloud className="h-6 w-6" />
            <span className="text-xs font-medium">{uploading ? 'Uploading…' : 'Add image'}</span>
          </button>
        )}
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        disabled={disabled || uploading}
        multiple
        className="hidden"
        onChange={(e) => e.target.files?.length && handleFiles(e.target.files)}
      />

      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <p className="text-xs text-muted-foreground">Upload up to {max} images. The first image is the cover. JPG/PNG/WebP.</p>
    </div>
  );
}
