export function MouseIcon({ size = 18 }: { size?: number }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
    >
      <rect
        x="6"
        y="2.5"
        width="12"
        height="19"
        rx="6"
        stroke="currentColor"
        strokeWidth="1.7"
      />
      <path d="M12 3v7" stroke="currentColor" strokeWidth="1.7" />
      <path d="M9 5.2h3" stroke="currentColor" strokeWidth="1.7" />
      <path d="M8.8 15.3h6.4" stroke="currentColor" strokeWidth="1.7" />
    </svg>
  );
}
