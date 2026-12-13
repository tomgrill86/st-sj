import { cn } from '@/lib/utils';

function Signature() {
  return (
    <svg aria-hidden="true" viewBox="0 0 48 40" className="h-[0.74em] w-auto fill-current">
      <path fillRule="evenodd" d="M0 40 21 0H48V9H34V16H47V24H34V31H48V40H24V30H16L10 40ZM11 29 24 20V10Z" />
    </svg>
  );
}

export function Wordmark({ className = '', sizeClass = 'text-2xl' }) {
  return (
    <span role="img" aria-label="STÆSJ"
      className={cn('inline-flex select-none items-center font-body font-extrabold leading-none tracking-tight text-primary', sizeClass, className)}>
      ST<Signature />SJ
    </span>
  );
}

export function LogoMark({ className = '', size = 36 }) {
  return (
    <span role="img" aria-label="STÆSJ" style={{ width: size, height: size, fontSize: size * 0.78 }}
      className={cn('inline-flex items-center justify-center rounded-lg bg-primary text-primary-foreground', className)}>
      <Signature />
    </span>
  );
}

export default Wordmark;
