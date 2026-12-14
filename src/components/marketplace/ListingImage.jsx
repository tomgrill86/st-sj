import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Image } from '@/components/ui/image';
import { useMarketplace } from '@/lib/marketplaceData';
import { useAuth } from '@/lib/AuthContext';

export default function ListingImage({ src, alt, className, fittingType = 'fill', retryOnError = false, sellerAvatar = false }) {
  const market = useMarketplace();
  const download = sellerAvatar ? market.downloadSellerAvatar : market.downloadImage;
  const { user } = useAuth();
  const [loaded, setLoaded] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!src || market.legacy) return;
    const controller = new AbortController();
    let objectUrl;
    const key = user?.id;
    download(src, controller.signal).then((image) => {
      if (!controller.signal.aborted) {
        objectUrl = URL.createObjectURL(image);
        setLoaded({ src, key, objectUrl });
      }
    }).catch(() => {
      if (!controller.signal.aborted) setLoaded({ src, key, failed: true });
    });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [market, download, src, user?.id, attempt]);

  const current = loaded && loaded.src === src && loaded.key === user?.id ? loaded : null;
  const image = market.legacy ? src : current?.objectUrl;
  if (!market.legacy && retryOnError && current?.failed) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 px-12 text-center">
        <p role="alert" className="text-sm text-muted-foreground">Kunne ikke laste bildet.</p>
        <Button variant="outline" size="sm" onClick={() => {
          setLoaded(null);
          setAttempt((previous) => previous + 1);
        }}>Prøv bildet igjen</Button>
      </div>
    );
  }
  return image ? <Image src={image} alt={alt} fittingType={fittingType} className={className} /> : null;
}
