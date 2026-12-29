export const GLOBAL_COUNTRY_CODE = "GLOBAL";

export interface CountryOption {
  code: string;
  name: string;
  normalizedName: string;
  isGlobal?: boolean;
}

const ISO_COUNTRY_CODES = [
  "AD", "AE", "AF", "AG", "AL", "AM", "AO", "AR", "AT", "AU", "AZ",
  "BA", "BB", "BD", "BE", "BF", "BG", "BH", "BI", "BJ", "BO", "BR", "BS", "BT", "BW", "BY", "BZ",
  "CA", "CD", "CF", "CG", "CH", "CI", "CL", "CM", "CN", "CO", "CR", "CU", "CV", "CY", "CZ",
  "DE", "DJ", "DK", "DM", "DO", "DZ",
  "EC", "EE", "EG", "ER", "ES", "ET",
  "FI", "FJ", "FM", "FR",
  "GA", "GB", "GD", "GE", "GH", "GM", "GN", "GQ", "GR", "GT", "GW", "GY",
  "HK", "HN", "HR", "HT", "HU",
  "ID", "IE", "IL", "IN", "IQ", "IR", "IS", "IT",
  "JM", "JO", "JP",
  "KE", "KG", "KH", "KI", "KM", "KN", "KP", "KR", "KW", "KZ",
  "LA", "LB", "LC", "LI", "LK", "LR", "LS", "LT", "LU", "LV", "LY",
  "MA", "MC", "MD", "ME", "MG", "MH", "MK", "ML", "MM", "MN", "MO", "MR", "MT", "MU", "MV", "MW", "MX", "MY", "MZ",
  "NA", "NE", "NG", "NI", "NL", "NO", "NP", "NR", "NZ",
  "OM",
  "PA", "PE", "PG", "PH", "PK", "PL", "PR", "PS", "PT", "PW", "PY",
  "QA",
  "RO", "RS", "RU", "RW",
  "SA", "SB", "SC", "SD", "SE", "SG", "SI", "SK", "SL", "SM", "SN", "SO", "SR", "SS", "ST", "SV", "SY", "SZ",
  "TD", "TG", "TH", "TJ", "TL", "TM", "TN", "TO", "TR", "TT", "TV", "TW", "TZ",
  "UA", "UG", "US", "UY", "UZ",
  "VA", "VC", "VE", "VN", "VU",
  "WS",
  "YE",
  "ZA", "ZM", "ZW",
] as const;

const ISO_SET = new Set<string>(ISO_COUNTRY_CODES);

function stripAccents(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function getRegionName(code: string): string {
  try {
    const display = new Intl.DisplayNames(["pt-BR"], { type: "region" });
    return display.of(code) ?? code;
  } catch {
    return code;
  }
}

export const GLOBAL_COUNTRY_OPTION: CountryOption = {
  code: GLOBAL_COUNTRY_CODE,
  name: "Internacional / Global",
  normalizedName: stripAccents("Internacional Global Mundo"),
  isGlobal: true,
};

let cachedCountries: CountryOption[] | null = null;

export function getCountryOptions(): CountryOption[] {
  if (cachedCountries) return cachedCountries;

  const list = ISO_COUNTRY_CODES.map((code) => {
    const name = getRegionName(code);
    return {
      code,
      name,
      normalizedName: stripAccents(name),
    };
  }).sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));

  cachedCountries = [GLOBAL_COUNTRY_OPTION, ...list];
  return cachedCountries;
}

export function normalizeCountryCode(
  raw?: string | null
): string | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null) return null;

  const upper = raw.trim().toUpperCase();
  if (upper === "") return null;
  if (upper === GLOBAL_COUNTRY_CODE) return GLOBAL_COUNTRY_CODE;
  if (ISO_SET.has(upper)) return upper;

  return undefined;
}

export function isValidCountryInput(raw?: string | null): boolean {
  if (raw === undefined || raw === null || raw.trim() === "") return true;
  return normalizeCountryCode(raw) !== undefined;
}

export function getCountryInfo(code?: string | null): CountryOption | null {
  if (!code) return null;
  const upper = code.trim().toUpperCase();
  if (!upper) return null;
  if (upper === GLOBAL_COUNTRY_CODE) return GLOBAL_COUNTRY_OPTION;
  if (!ISO_SET.has(upper)) return null;

  const name = getRegionName(upper);
  return {
    code: upper,
    name,
    normalizedName: stripAccents(name),
  };
}

export function searchCountries(query: string, limit = 8): CountryOption[] {
  const q = stripAccents(query);
  const all = getCountryOptions();
  if (!q) {
    const featured = ["GLOBAL", "BR", "PT", "AR", "US", "ES", "MX", "CL"];
    return featured
      .map((code) => all.find((c) => c.code === code))
      .filter((c): c is CountryOption => Boolean(c));
  }

  return all
    .filter(
      (c) =>
        c.normalizedName.includes(q) ||
        c.code.toLowerCase().includes(q)
    )
    .sort((a, b) => {
      const aStarts =
        a.normalizedName.startsWith(q) || a.code.toLowerCase() === q ? 0 : 1;
      const bStarts =
        b.normalizedName.startsWith(q) || b.code.toLowerCase() === q ? 0 : 1;
      if (aStarts !== bStarts) return aStarts - bStarts;
      return a.name.localeCompare(b.name, "pt-BR");
    })
    .slice(0, limit);
}