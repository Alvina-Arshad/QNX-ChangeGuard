/** ChangeGuard mark: a shield enclosing a small dependency graph. Colours come from the current theme. */
export function Logo({ className = "size-8" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <rect width="32" height="32" rx="8" fill="var(--cg-accent-mark)" />
      <path d="M16 5.2l8.6 3.3v6.6c0 5.4-3.6 9.3-8.6 11.3-5-2-8.6-5.9-8.6-11.3V8.5z" fill="none" stroke="#fff" strokeWidth="1.9" strokeLinejoin="round" />
      <path d="M12.4 13.2L16 19.4l3.6-6.2" fill="none" stroke="#fff" strokeOpacity="0.75" strokeWidth="1.5" strokeLinecap="round" />
      <circle cx="12.4" cy="13.2" r="1.9" fill="#fff" />
      <circle cx="19.6" cy="13.2" r="1.9" fill="#fff" />
      <circle cx="16" cy="19.4" r="2.1" fill="#fff" />
    </svg>
  );
}
