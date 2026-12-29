"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  getCountryInfo,
  GLOBAL_COUNTRY_CODE,
  searchCountries,
  type CountryOption,
} from "@/lib/countries";
import { GlobeIcon } from "./CountryBadge";

interface CountrySelectProps {
  value: string;
  onChange: (code: string) => void;
  label?: string;
  labelVariant?: "default" | "uppercase";
  placeholder?: string;
  accent?: "emerald" | "amber";
}

export function CountrySelect({
  value,
  onChange,
  label = "País / Nacionalidade",
  labelVariant = "default",
  placeholder = "Buscar país ou Global...",
  accent = "emerald",
}: CountrySelectProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const selectedInfo = useMemo(() => getCountryInfo(value), [value]);

  const [query, setQuery] = useState(selectedInfo?.name ?? "");
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setQuery(selectedInfo?.name ?? "");
  }, [selectedInfo?.name]);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
        setQuery(selectedInfo?.name ?? "");
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [selectedInfo?.name]);

  const suggestions = useMemo(() => searchCountries(query, 8), [query]);

  function handleSelect(option: CountryOption | null) {
    if (!option) {
      onChange("");
      setQuery("");
    } else {
      onChange(option.code);
      setQuery(option.name);
    }
    setOpen(false);
  }

  const focusClass =
    accent === "amber" ? "focus:border-amber-400" : "focus:border-emerald-500";

  const labelClass =
    labelVariant === "uppercase"
      ? "block text-xs font-semibold uppercase tracking-wider text-zinc-400"
      : "block text-xs font-medium text-zinc-400";

  return (
    <div ref={containerRef} className="relative w-full">
      {label && (
        <label className={labelClass}>
          {label}{" "}
          <span className="font-normal normal-case tracking-normal text-zinc-500">
            (opcional)
          </span>
        </label>
      )}

      <div
        className={`relative flex items-center ${
          labelVariant === "uppercase" ? "mt-1.5" : "mt-1"
        }`}
      >
        {selectedInfo && (
          <span className="pointer-events-none absolute left-2.5 flex items-center">
            {selectedInfo.isGlobal ? (
              <GlobeIcon className="h-4 w-4 text-sky-300" />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={`https://flagcdn.com/w40/${selectedInfo.code.toLowerCase()}.png`}
                alt={selectedInfo.name}
                width={18}
                height={13}
                className="h-3.5 w-[18px] rounded-[2px] object-cover"
              />
            )}
          </span>
        )}

        <input
          type="text"
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
            if (e.target.value.trim() === "") {
              onChange("");
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setOpen(false);
              setQuery(selectedInfo?.name ?? "");
            }
          }}
          placeholder={placeholder}
          className={`w-full rounded-lg border border-zinc-700 bg-zinc-950 py-2 pr-8 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none ${focusClass} ${
            selectedInfo ? "pl-9" : "pl-3"
          }`}
        />

        {(value || query) && (
          <button
            type="button"
            onClick={() => handleSelect(null)}
            aria-label="Limpar país"
            className="absolute right-2 rounded px-1 py-0.5 text-xs text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
          >
            ✕
          </button>
        )}
      </div>

      {open && (
        <div className="absolute left-0 z-40 mt-1 max-h-64 w-full min-w-[240px] overflow-y-auto overflow-x-hidden rounded-xl border border-zinc-700 bg-zinc-950 p-1.5 shadow-2xl [color-scheme:dark]">
          <button
            type="button"
            onClick={() => handleSelect(null)}
            className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition hover:bg-zinc-800/80 ${
              !value ? "bg-zinc-900 text-emerald-300" : "text-zinc-400"
            }`}
          >
            <span className="truncate">Nenhum (deixar vazio)</span>
            {!value && (
              <span className="shrink-0 text-[10px]">Selecionado</span>
            )}
          </button>

          <div className="my-1 border-t border-zinc-800" />

          {suggestions.length === 0 ? (
            <p className="px-2.5 py-2 text-xs text-zinc-500">
              Nenhum país encontrado.
            </p>
          ) : (
            suggestions.map((opt) => {
              const active = value.toUpperCase() === opt.code;
              return (
                <button
                  key={opt.code}
                  type="button"
                  onClick={() => handleSelect(opt)}
                  className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs transition hover:bg-zinc-800/80 ${
                    active
                      ? "bg-zinc-900 font-semibold text-zinc-100"
                      : "text-zinc-200"
                  }`}
                >
                  {opt.code === GLOBAL_COUNTRY_CODE ? (
                    <GlobeIcon className="h-4 w-4 shrink-0 text-sky-300" />
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={`https://flagcdn.com/w40/${opt.code.toLowerCase()}.png`}
                      alt={opt.name}
                      width={18}
                      height={13}
                      className="h-3.5 w-[18px] shrink-0 rounded-[2px] object-cover"
                    />
                  )}
                  <span className="flex-1 truncate">{opt.name}</span>
                  <span className="shrink-0 font-mono text-[10px] text-zinc-500">
                    {opt.isGlobal ? "GLOBAL" : opt.code}
                  </span>
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}