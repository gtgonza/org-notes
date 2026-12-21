import type { SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function Svg({ size = 18, children, ...props }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {children}
    </svg>
  );
}

export function IconPanel(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2.2" />
      <path d="M9 4.5v15" />
    </Svg>
  );
}

export function IconPlus(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M12 5v14M5 12h14" />
    </Svg>
  );
}

export function IconSearch(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="11" cy="11" r="6.2" />
      <path d="M16 16.5 20 20.5" />
    </Svg>
  );
}

export function IconCapture(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M5 7.5h9.5A2.5 2.5 0 0 1 17 10v8.5H7.5A2.5 2.5 0 0 1 5 16V7.5Z" />
      <path d="M8 4.5h9.5A2.5 2.5 0 0 1 20 7v8.5" />
    </Svg>
  );
}

export function IconTodos(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M9 7h11M9 12h11M9 17h11" />
      <path d="M4.5 7.2 5.6 8.3 7.6 6" />
      <path d="M4.5 12.2 5.6 13.3 7.6 11" />
      <path d="M4.8 17h2.4" />
    </Svg>
  );
}

export function IconSettings(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M4 7h16" />
      <path d="M4 12h16" />
      <path d="M4 17h16" />
      <circle cx="8.2" cy="7" r="1.85" fill="currentColor" stroke="none" />
      <circle cx="15.4" cy="12" r="1.85" fill="currentColor" stroke="none" />
      <circle cx="10.6" cy="17" r="1.85" fill="currentColor" stroke="none" />
    </Svg>
  );
}

export function IconSun(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="12" cy="12" r="3.4" />
      <path d="M12 3.5v1.8M12 18.7v1.8M4.6 4.6l1.3 1.3M18.1 18.1l1.3 1.3M3.5 12h1.8M18.7 12h1.8M4.6 19.4l1.3-1.3M18.1 5.9l1.3-1.3" />
    </Svg>
  );
}

export function IconMoon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M16.5 13.2A6.4 6.4 0 0 1 10.8 5 6.5 6.5 0 1 0 19 14.4a6.3 6.3 0 0 1-2.5-1.2Z" />
    </Svg>
  );
}

export function IconFolder(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M3.8 7.2A1.7 1.7 0 0 1 5.5 5.5h4l1.6 1.8h7.4A1.7 1.7 0 0 1 20.2 9v8.3a1.7 1.7 0 0 1-1.7 1.7H5.5a1.7 1.7 0 0 1-1.7-1.7V7.2Z" />
    </Svg>
  );
}

export function IconFolderPlus(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M3.8 7.2A1.7 1.7 0 0 1 5.5 5.5h4l1.6 1.8h7.4A1.7 1.7 0 0 1 20.2 9v8.3a1.7 1.7 0 0 1-1.7 1.7H5.5a1.7 1.7 0 0 1-1.7-1.7V7.2Z" />
      <path d="M12 11v5M9.5 13.5h5" />
    </Svg>
  );
}

export function IconChevron(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M8 10.2 12 14l4-3.8" />
    </Svg>
  );
}

export function IconMore(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="6.5" cy="12" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="17.5" cy="12" r="1.1" fill="currentColor" stroke="none" />
    </Svg>
  );
}

export function IconSync(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M20 12a8 8 0 0 1-13.5 5.8" />
      <path d="M4 12A8 8 0 0 1 17.5 6.2" />
      <path d="M17 3.8v3.6h-3.6" />
      <path d="M7 20.2v-3.6h3.6" />
    </Svg>
  );
}

export function IconMenu(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M5 7h14M5 12h14M5 17h14" />
    </Svg>
  );
}

export function IconClose(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M7 7l10 10M17 7 7 17" />
    </Svg>
  );
}

export function IconStar(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="m12 4.4 2.1 4.3 4.7.7-3.4 3.3.8 4.7L12 15.2 7.8 17.4l.8-4.7-3.4-3.3 4.7-.7L12 4.4Z" />
    </Svg>
  );
}

export function IconCopy(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="8.2" y="8.2" width="10.2" height="10.2" rx="1.8" />
      <path d="M6.2 15.2H5.8A1.8 1.8 0 0 1 4 13.4V5.8A1.8 1.8 0 0 1 5.8 4h7.6A1.8 1.8 0 0 1 15.2 5.8v.4" />
    </Svg>
  );
}

export function IconDownload(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M12 4.5v10.2" />
      <path d="m8.2 11.2 3.8 3.8 3.8-3.8" />
      <path d="M5 18.8h14" />
    </Svg>
  );
}

export function IconTrash(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M5.5 7.5h13" />
      <path d="M9.2 7.5V5.8A1.3 1.3 0 0 1 10.5 4.5h3a1.3 1.3 0 0 1 1.3 1.3v1.7" />
      <path d="M8 7.5v10.2A1.8 1.8 0 0 0 9.8 19.5h4.4A1.8 1.8 0 0 0 16 17.7V7.5" />
    </Svg>
  );
}

export function IconMove(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M4.5 7.2A1.7 1.7 0 0 1 6.2 5.5h3.4l1.5 1.7h6.7A1.7 1.7 0 0 1 19.5 9v8.2a1.7 1.7 0 0 1-1.7 1.7H6.2A1.7 1.7 0 0 1 4.5 17.2V7.2Z" />
      <path d="M10 13h5.2M13.2 10.8 15.4 13l-2.2 2.2" />
    </Svg>
  );
}

export function IconSpellcheck(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M5 16.5 9.2 6.5h1.7L15.1 16.5" />
      <path d="M6.6 13.2h6.9" />
      <path d="m15.4 14.6 1.7 1.7 3.4-3.8" />
    </Svg>
  );
}
