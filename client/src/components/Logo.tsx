// Study Buddy's owl logo (Eyad's design), drawn as a vector so it stays sharp at any size.
type Props = { size?: number; color?: string; ink?: string; className?: string; title?: string };

/** The owl reading a book. `color` = the owl and book, `ink` = eyes and book lines (the background). */
export function OwlMark({ size = 32, color = "var(--color-accent)", ink = "var(--color-surface)", className, title }: Props) {
  return (
    <svg
      viewBox="0 0 100 100"
      width={size}
      height={size}
      className={className}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      {/* ears */}
      <path d="M19 33 L23 8 L42 20 Z" fill={color} />
      <path d="M81 33 L77 8 L58 20 Z" fill={color} />
      {/* head */}
      <path d="M17 40 C17 22 30 15 50 15 C70 15 83 22 83 40 V64 H17 Z" fill={color} />
      {/* eyes, looking down at the book */}
      <circle cx="36" cy="44" r="11" fill={ink} />
      <circle cx="64" cy="44" r="11" fill={ink} />
      <circle cx="34" cy="47" r="5" fill={color} />
      <circle cx="62" cy="47" r="5" fill={color} />
      {/* open book */}
      <path d="M6 61 C22 58 36 60 48 66 V96 C36 90 22 89 6 91 Z" fill={color} stroke={ink} strokeWidth="2.5" />
      <path d="M94 61 C78 58 64 60 52 66 V96 C64 90 78 89 94 91 Z" fill={color} stroke={ink} strokeWidth="2.5" />
      {/* text lines */}
      <g stroke={ink} strokeWidth="4" strokeLinecap="round">
        <line x1="13" y1="71" x2="40" y2="72" />
        <line x1="13" y1="79" x2="40" y2="80" />
        <line x1="13" y1="87" x2="31" y2="87" />
        <line x1="60" y1="72" x2="87" y2="71" />
        <line x1="60" y1="80" x2="87" y2="79" />
        <line x1="69" y1="87" x2="87" y2="87" />
      </g>
    </svg>
  );
}

/** Owl + "Study Buddy" in the logo's serif. */
export function Wordmark({ size = 28 }: { size?: number }) {
  return (
    <span className="flex items-center gap-2.5">
      <OwlMark size={size * 1.25} />
      <span className="font-display font-bold leading-none tracking-tight text-ink" style={{ fontSize: size }}>
        Study Buddy
      </span>
    </span>
  );
}
