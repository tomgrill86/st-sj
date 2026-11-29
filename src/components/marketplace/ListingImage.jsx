import { useEffect, useState } from 'react';
import { Image } from '@/components/ui/image';
import { useMarketplace } from '@/lib/marketplaceData';
import { useAuth } from '@/lib/AuthContext';

export default function ListingImage({ src, alt, className, fittingType = 'fill' }) {
  const market = useMarketplace();
  const { user } = useAuth();
  const [loaded, setLoaded] = useState(null);

  useEffect(() => {
    if (!src || market.legacy) return;
    const controller = new AbortController();
    let objectUrl;
    const key = user?.id;
    market.downloadImage(src, controller.signal).then((image) => {
      if (!controller.signal.aborted) {
        objectUrl = URL.createObjectURL(image);
        setLoaded({ src, key, objectUrl });
      }
    }).catch(() => {
      if (!controller.signal.aborted) setLoaded(null);
    });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [market, src, user?.id]);

  const privateUrl = loaded && loaded.src === src && loaded.key === user?.id ? loaded.objectUrl : null;
  const image = market.legacy ? src : privateUrl;
  return image ? <Image src={image} alt={alt} fittingType={fittingType} className={className} /> : null;
}
