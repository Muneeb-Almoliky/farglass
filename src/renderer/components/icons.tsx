// Stroke-based icon set: 24 viewBox, currentColor, round caps. Used instead of
// emoji, which render colored and misaligned on Windows.

import type { ReactNode, SVGProps } from "react";

interface IconProps extends SVGProps<SVGSVGElement> {
  size?: number;
}

function Icon({ size = 16, children, ...rest }: IconProps & { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...rest}
    >
      {children}
    </svg>
  );
}

export const MenuIcon = (p: IconProps) => (
  <Icon {...p}><path d="M4 7h16M4 12h16M4 17h16" /></Icon>
);

export const PowerIcon = (p: IconProps) => (
  <Icon {...p}><path d="M12 3v8" /><path d="M17.2 6.8a7.5 7.5 0 1 1-10.4 0" /></Icon>
);

export const VolumeDownIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M11 5 6.5 9H3v6h3.5L11 19z" />
    <path d="M15 9.5a3.6 3.6 0 0 1 0 5" />
  </Icon>
);

export const VolumeUpIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M11 5 6.5 9H3v6h3.5L11 19z" />
    <path d="M15 9.5a3.6 3.6 0 0 1 0 5" />
    <path d="M17.5 7.5a7 7 0 0 1 0 9" />
  </Icon>
);

export const MutedIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M11 5 6.5 9H3v6h3.5L11 19z" />
    <path d="m15.5 9.5 5 5M20.5 9.5l-5 5" />
  </Icon>
);

export const BackIcon = (p: IconProps) => (
  <Icon {...p}><path d="M15 5 7.5 12 15 19z" /></Icon>
);

export const HomeIcon = (p: IconProps) => (
  <Icon {...p}><circle cx="12" cy="12" r="6.5" /></Icon>
);

export const RecentsIcon = (p: IconProps) => (
  <Icon {...p}><rect x="5.5" y="5.5" width="13" height="13" rx="2" /></Icon>
);

export const BellIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M6.5 9.5a5.5 5.5 0 0 1 11 0c0 5 2 6.5 2 6.5h-15s2-1.5 2-6.5" />
    <path d="M10.5 19.5a1.7 1.7 0 0 0 3 0" />
  </Icon>
);

// Also used, unchanged, as the refresh icon.
export const RotateIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M20 12a8 8 0 1 1-2.3-5.6L20 8.5" />
    <path d="M20 4v4.5h-4.5" />
  </Icon>
);

export { RotateIcon as RefreshIcon };

export const MoonIcon = (p: IconProps) => (
  <Icon {...p}><path d="M12.5 4a7 7 0 1 0 7.5 7.5A5.7 5.7 0 0 1 12.5 4z" /></Icon>
);

export const SunIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 3v1.5M12 19.5V21M3 12h1.5M19.5 12H21M5.6 5.6l1.1 1.1M17.3 17.3l1.1 1.1M5.6 18.4l1.1-1.1M17.3 6.7l1.1-1.1" />
  </Icon>
);

export const StopIcon = (p: IconProps) => (
  <Icon {...p}><rect x="7" y="7" width="10" height="10" rx="1.5" fill="currentColor" stroke="none" /></Icon>
);

export const ArrowRightIcon = (p: IconProps) => (
  <Icon {...p}><path d="M5 12h13M13 7l5 5-5 5" /></Icon>
);

export const PhoneIcon = (p: IconProps) => (
  <Icon {...p}><rect x="7" y="2.5" width="10" height="19" rx="2.5" /><path d="M11 18h2" /></Icon>
);
