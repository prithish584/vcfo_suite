import { cn } from '@/lib/utils';

/** Official lockup, black mark — light UI (`html` without `.dark`). */
export const SBC_LOCKUP_LIGHT_SRC = '/sbc-logo-light.png';
const SBC_LOCKUP_LIGHT_SIZE = { width: 971, height: 288 } as const;
/** Official lockup, white mark — dark UI (`html.dark`). */
export const SBC_LOCKUP_DARK_SRC = '/sbc-logo-dark.png';
const SBC_LOCKUP_DARK_SIZE = { width: 1020, height: 301 } as const;
const SBC_MARK_SRC = '/sbc-logo-mark.png';
const SBC_MARK_SIZE = { width: 118, height: 140 } as const;
export const SBC_LOGO_LABEL = 'SBC — Local connect. Global outlook.';

export function sbcLockupSrc(theme: 'light' | 'dark'): string {
  return theme === 'dark' ? SBC_LOCKUP_DARK_SRC : SBC_LOCKUP_LIGHT_SRC;
}

type SbcLogoProps = {
  variant?: 'mark' | 'full' | 'wordmark' | 'navbar' | 'lockup';
  /** Wordmark tone when variant is full (SVG product mark) */
  tone?: 'light' | 'dark';
  /**
   * Official PNG lockup (`variant="lockup"`): which surface it sits on.
   * `auto` follows `html.dark`. Use `dark` on always-dark heroes (blue panels).
   */
  surface?: 'auto' | 'light' | 'dark';
  /** Hide mark from assistive tech when adjacent wordmark is visible */
  decorative?: boolean;
  className?: string;
  markClassName?: string;
  /** Icon size in px (mark / SVG full / PNG wordmark / lockup height) */
  size?: number;
};

/** The VCFO Suite mark (bars, wing and tick), cut from the logo files in `public/client-portal/`. */
export const VCFO_MARK_SRC = '/client-portal/vcfo-mark.webp';
/** The same mark with a white wing, for dark surfaces. */
export const VCFO_MARK_ON_DARK_SRC = '/client-portal/vcfo-mark-on-dark.webp';

/** The VCFO Suite mark; the copy with a white wing shows when `html.dark` is set. */
function SbcLogoMark({
  size = 32,
  className,
  decorative = true,
}: {
  size?: number;
  className?: string;
  decorative?: boolean;
}) {
  const img = (src: string, cls: string) => (
    // eslint-disable-next-line @next/next/no-img-element -- a small static brand mark
    <img src={src} alt="" width={size} height={size} className={cls} style={{ width: size, height: size }} decoding="async" draggable={false} />
  );
  return (
    <span
      className={cn('inline-flex shrink-0', className)}
      role={decorative ? undefined : 'img'}
      aria-hidden={decorative ? true : undefined}
      aria-label={decorative ? undefined : 'VCFO Suite'}
    >
      {img(VCFO_MARK_SRC, 'block object-contain dark:hidden')}
      {img(VCFO_MARK_ON_DARK_SRC, 'hidden object-contain dark:block')}
    </span>
  );
}

function SbcOfficialImg({
  compact,
  className,
  decorative,
  heightPx,
  theme = 'light',
}: {
  compact?: boolean;
  className?: string;
  decorative?: boolean;
  heightPx: number;
  theme?: 'light' | 'dark';
}) {
  const lockup =
    theme === 'dark'
      ? { src: SBC_LOCKUP_DARK_SRC, ...SBC_LOCKUP_DARK_SIZE }
      : { src: SBC_LOCKUP_LIGHT_SRC, ...SBC_LOCKUP_LIGHT_SIZE };
  const asset = compact ? { src: SBC_MARK_SRC, ...SBC_MARK_SIZE } : lockup;
  return (
    <img
      src={asset.src}
      alt={decorative ? '' : SBC_LOGO_LABEL}
      width={asset.width}
      height={asset.height}
      className={cn('w-auto select-none', className)}
      style={{ height: heightPx }}
      decoding="async"
      draggable={false}
    />
  );
}

function SbcThemeLockup({
  surface = 'auto',
  decorative,
  heightPx,
  className,
}: {
  surface?: 'auto' | 'light' | 'dark';
  decorative: boolean;
  heightPx: number;
  className?: string;
}) {
  const light = (
    <SbcOfficialImg
      theme="light"
      decorative
      heightPx={heightPx}
      className={surface === 'auto' ? 'dark:hidden' : undefined}
    />
  );
  const dark = (
    <SbcOfficialImg
      theme="dark"
      decorative
      heightPx={heightPx}
      className={surface === 'auto' ? 'hidden dark:block' : undefined}
    />
  );
  const inner = surface === 'light' ? light : surface === 'dark' ? dark : (
    <>
      {light}
      {dark}
    </>
  );

  return (
    <span
      className={cn('inline-flex shrink-0 items-center', className)}
      role={decorative ? undefined : 'img'}
      aria-hidden={decorative ? true : undefined}
      aria-label={decorative ? undefined : SBC_LOGO_LABEL}
    >
      {inner}
    </span>
  );
}

export function SbcLogo({
  variant = 'mark',
  tone = 'dark',
  surface = 'auto',
  decorative = true,
  className,
  markClassName,
  size = 32,
}: SbcLogoProps) {
  if (variant === 'lockup') {
    return (
      <SbcThemeLockup
        surface={surface}
        decorative={decorative}
        heightPx={Math.max(18, size)}
        className={className}
      />
    );
  }

  if (variant === 'navbar') {
    const imgH = 28;
    return (
      <span className={cn('inline-flex h-9 shrink-0 items-center', className)}>
        <span className="relative h-7 w-[26px] overflow-hidden sm:hidden">
          <SbcOfficialImg
            decorative={decorative}
            heightPx={imgH}
            theme="light"
            className="absolute left-0 top-1/2 max-w-none -translate-y-1/2 dark:hidden"
          />
          <SbcOfficialImg
            decorative={decorative}
            heightPx={imgH}
            theme="dark"
            className="absolute left-0 top-1/2 hidden max-w-none -translate-y-1/2 dark:block"
          />
        </span>
        <SbcOfficialImg
          decorative={decorative}
          heightPx={imgH}
          theme="light"
          className="hidden sm:block dark:hidden"
        />
        <SbcOfficialImg
          decorative={decorative}
          heightPx={imgH}
          theme="dark"
          className="hidden dark:sm:block"
        />
      </span>
    );
  }

  if (variant === 'wordmark') {
    const heightPx = Math.max(18, size);
    return (
      <SbcOfficialImg
        decorative={decorative}
        heightPx={heightPx}
        className={cn('shrink-0', className)}
      />
    );
  }

  if (variant === 'mark') {
    return (
      <SbcLogoMark size={size} className={className} decorative={decorative} />
    );
  }

  const markSize = Math.round(size * 0.625);

  return (
    <div className={cn('flex items-center gap-2.5', className)} role="img" aria-label="VCFO Suite">
      <SbcLogoMark size={markSize} className={markClassName} decorative />
      <span
        className={cn(
          'font-medium tracking-tight leading-none',
          tone === 'light' ? 'text-white' : 'text-ink',
        )}
        style={{ fontSize: Math.max(13, Math.round(size * 0.44)) }}
      >
        VCFO Suite
      </span>
    </div>
  );
}
