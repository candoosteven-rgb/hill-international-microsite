import REGIONS from "@/data/REGIONS.json";
import DEV_PRICES from "@/data/DEV_PRICES.json";
import EPC_COLORS from "@/data/EPC_COLORS.json";
import DEV_DATA_RAW from "@/data/DEV_DATA.json";
import TEAM from "@/data/TEAM.json";
import LANGS from "@/data/LANGS.json";
import T from "@/data/T.json";
import DP from "@/data/DP.json";
import EMAIL_T from "@/data/EMAIL_T.json";
import BUDGETS from "@/data/BUDGETS.json";
import BUDGET_LABELS from "@/data/BUDGET_LABELS.json";
import DISCLAIMER from "@/data/DISCLAIMER.json";
import PAGE_DATA_FULL from "@/data/PAGE_DATA_FULL.json";
import type { Development, Lang, LangCode, PageData, TeamMember } from "@/lib/types";

export const regions: string[] = REGIONS;
export const devPrices: Record<string, number[]> = DEV_PRICES;
export const epcColors: Record<string, { bg: string; border: string; fg: string; soft: string }> = EPC_COLORS;
export const devData: Development[] = DEV_DATA_RAW as Development[];
export const team: TeamMember[] = TEAM;
export const langs: Lang[] = LANGS as Lang[];
export const translations = T as Record<LangCode, Record<string, string>>;
export const devPageCopy = DP as Record<LangCode, Record<string, string>>;
export const emailTranslations = EMAIL_T as Record<LangCode, Record<string, string>>;
export const budgets: string[] = BUDGETS;
export const budgetLabels: Record<string, string> = BUDGET_LABELS;
export const disclaimer: { h: string; body: string }[] = DISCLAIMER;
export const pageData = PAGE_DATA_FULL as unknown as Record<string, PageData>;

export const EPC_A = new Set([
  "city-reach",
  "marleigh-park",
  "cambium-square",
  "hartmere",
  "knights-park",
  "north-gate-park",
  "dagenham-green",
  "little-chalfont-park",
  "canalside-quarter",
  "hollymead-square",
]);

export function epcOf(d: Development): string | null {
  return d.epc || (EPC_A.has(d.id) ? "A" : null);
}

export function epcColorsOf(letter: string | null) {
  return epcColors[(letter || "").toUpperCase()] || epcColors.A;
}

export function gbp(n: number): string {
  return "£" + n.toLocaleString("en-GB");
}

export function devById(id: string): Development | undefined {
  return devData.find((d) => d.id === id);
}

type Translate = (key: string, vars?: Record<string, string | number>) => string;

export const LAUNCHING_SOON = new Set(["barnet", "little-chalfont-park"]);

// Recently launched: full live listing (colour photos, real price, normal
// CTAs) but still flagged with a "Just Launched" badge instead of blending
// into the plain "Live" pill.
export const JUST_LAUNCHED = new Set(["cambium-square", "fitzwilliam-gate", "southville-collection", "barnet", "little-chalfont-park"]);

export function priceLabelFor(d: Development, t: Translate): string {
  // Prefer the live min/max across currently-available plots (kept fresh by
  // the hill.co.uk availability sync) over DEV_PRICES.json's static range,
  // which is hand-set once and goes stale as plots sell or new ones list -
  // confirmed badly out of date for several developments (e.g. North Gate
  // Park's static £1,050,000 top end no longer matches any real available
  // plot once its house-type listings sold out). Only developments with no
  // plots on file at all (not yet synced, or genuinely pre-price-list) fall
  // back to the static figure.
  const livePrices = (pageDataFor(d.id)?.plots || [])
    .filter((plot): plot is typeof plot & { price: number } => Boolean(plot.avail && plot.price))
    .map((plot) => plot.price);
  const p = livePrices.length ? [Math.min(...livePrices), Math.max(...livePrices)] : devPrices[d.id];
  if (!p || !p.length) {
    return LAUNCHING_SOON.has(d.id) ? "About to launch" : d.status === "live" ? t("price_on_request") : t("status_coming");
  }
  return p.length > 1 && p[0] !== p[1] ? `${gbp(p[0])} – ${gbp(p[1])}` : `${t("price_from")} ${gbp(p[0])}`;
}

export function statusMetaFor(d: Development, t: Translate) {
  const base =
    d.status === "live"
      ? { label: t("status_live"), dot: "#2E86D8", bg: "#2E86D8", color: "#fff", isComing: false, isLive: true }
      : { label: t("status_coming"), dot: "#C98A6B", bg: "rgba(201,138,107,0.2)", color: "#8a5636", isComing: true, isLive: false };
  if (LAUNCHING_SOON.has(d.id)) {
    return { ...base, label: "About to launch", bg: "#C1560F", color: "#fff" };
  }
  if (JUST_LAUNCHED.has(d.id)) {
    return { ...base, label: "Just Launched", bg: "#C1560F", color: "#fff" };
  }
  return base;
}

export function pageDataFor(id: string): PageData | undefined {
  return pageData[id];
}
