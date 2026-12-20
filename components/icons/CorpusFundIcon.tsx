import type { SVGProps } from "react";

export type CorpusFundIconProps = SVGProps<SVGSVGElement> & {
  size?: number | string;
  strokeWidth?: number | string;
};

/** Two-stack coin cylinder icon representing the Corpus Fund reserve. */
export function CorpusFundIcon({
  size = 18,
  strokeWidth = 1.9,
  ...props
}: CorpusFundIconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      <ellipse cx="15" cy="6" rx="5" ry="2.2" />
      <path d="M10 6v4c0 1.2 2.2 2.2 5 2.2s5-1 5-2.2V6" />
      <path d="M10 10v4c0 1.2 2.2 2.2 5 2.2s5-1 5-2.2v-4" />
      <ellipse cx="9" cy="11.5" rx="5" ry="2.2" />
      <path d="M4 11.5V15c0 1.2 2.2 2.2 5 2.2s5-1 5-2.2v-3.5" />
      <path d="M4 15v3.5c0 1.2 2.2 2.2 5 2.2s5-1 5-2.2V15" />
    </svg>
  );
}
