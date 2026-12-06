export function LogoMark({ dark = false, size = 30 }: { dark?: boolean; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
      <path d="M17 42V18a8 8 0 0 1 16 0v1" stroke={dark ? '#F4F0E6' : '#1F4D3A'} strokeWidth="5" strokeLinecap="round" />
      <circle cx="33" cy="29" r="4" fill={dark ? '#D9F24A' : '#1F4D3A'} />
    </svg>
  );
}

export function LogoText({ dark = false, size = 30 }: { dark?: boolean; size?: number }) {
  return (
    <>
      <LogoMark dark={dark} size={size} />
      Choʻpon <b>AI</b>
    </>
  );
}
