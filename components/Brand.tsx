import Link from "next/link";

export default function Brand({ href = "/" }: { href?: string }) {
  return (
    <Link href={href} className="brand" aria-label="hi-team — на главную">
      <svg
        viewBox="0 0 34 32"
        width="32"
        height="30"
        fill="none"
        aria-hidden="true"
      >
        <path
          d="M2 25V8h9v17H2Zm11 0V3h9v22h-9Zm11 0V12h9v13h-9Z"
          fill="currentColor"
        />
        <path d="M2 29h31" stroke="currentColor" strokeWidth="2" />
      </svg>
      <span>hi-team</span>
    </Link>
  );
}

export function ArrowIcon({ down = false }: { down?: boolean }) {
  return (
    <svg
      aria-hidden="true"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      style={down ? { transform: "rotate(90deg)" } : undefined}
    >
      <path d="M4 12h15m-6-6 6 6-6 6" />
    </svg>
  );
}
