"use client";

import { getCountryInfo } from "@/lib/countries";

interface CountryBadgeProps {
  countryCode?: string | null;
  showLabel?: boolean;
  className?: string;
}

export function GlobeIcon({ className = "h-3.5 w-3.5" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9.5" />
      <path d="M2.5 12h19" />
      <path d="M12 2.5a14 14 0 0 1 0 19" />
      <path d="M12 2.5a14 14 0 0 0 0 19" />
    </svg>
  );
}

export function CountryBadge({
  countryCode,
  showLabel = false,
  className = "",
}: CountryBadgeProps) {
  const info = getCountryInfo(countryCode);
  if (!info) return null;

  return (
    <span
      title={info.name}
      className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-1.5 py-0.5 align-middle leading-none ${
        info.isGlobal
          ? "border-sky-500/40 bg-sky-500/15 text-sky-300"
          : "border-zinc-700/80 bg-zinc-900/90 text-zinc-200"
      } ${className}`}
    >
      {info.isGlobal ? (
        <GlobeIcon className="h-3.5 w-3.5 text-sky-300" />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={`https://flagcdn.com/w40/${info.code.toLowerCase()}.png`}
          alt={info.name}
          width={16}
          height={12}
          loading="lazy"
          className="h-3 w-4 rounded-[2px] object-cover"
        />
      )}
      {showLabel && (
        <span className="text-[11px] font-medium">
          {info.isGlobal ? "Internacional" : info.name}
        </span>
      )}
    </span>
  );
}