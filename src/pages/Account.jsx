import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { useTheme } from '@/lib/useTheme';

export default function Account() {
  const { preference, setTheme } = useTheme();
  return (
    <section className="mx-auto max-w-xl space-y-6 px-4 py-8">
      <h1 className="font-display text-3xl font-bold">Min profil</h1>
      <Link to="/my-listings" className="flex items-center justify-between rounded-xl border bg-card p-4 font-medium">
        Mine annonser <ChevronRight aria-hidden="true" />
      </Link>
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
