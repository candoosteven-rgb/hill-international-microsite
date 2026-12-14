import { devPrices, gbp } from "@/lib/data";
import type { Development } from "@/lib/types";

// Per-development extras that don't derive from core data (matches the design
// source's hand-curated AUTO_FACTS table).
const AUTO_FACTS: Record<string, { k: string; v: string }[]> = {
  "hollymead-square": [
    { k: "f_availability", v: "Over 60% sold" },
    { k: "f_warranty", v: "10 yr NHBC" },
  ],
  "kew-bridge-rise": [{ k: "f_warranty", v: "10 yr NHBC" }],
  "lampton-parkside": [
    { k: "f_tenure", v: "999" },
    { k: "f_warranty", v: "10 yr NHBC" },
    { k: "f_parking", v: "53 spaces" },
  ],
  "cambium-square": [
    { k: "f_launch", v: "26th Sept" },
    { k: "f_homes", v: "154 Private Freehold Houses" },
  ],
  "fitzwilliam-gate": [
    { k: "f_homes", v: "42 Private Freehold Houses" },
    { k: "f_completion", v: "Spring 2027" },
  ],
  "southville-collection": [
    { k: "f_parking", v: "Available" },
    { k: "f_ev", v: "Available" },
  ],
};

// A bare 0 stands in for "Studio" - formatBedSize() below turns it back into
// that word, since a studio has no bedroom count of its own to report but
// still needs to show up in this list (dropping it silently, as this used
// to, makes e.g. "Studios & 2 bedroom apartments" read as just "2").
function bedsFromTagline(tagline?: string | null): number[] {
  // Only treat digits in the tagline as bedroom counts if it actually
  // mentions beds - otherwise an unrelated number (e.g. "15.7-acre" site
  // size) gets misread as a bedroom count.
  if (!tagline || !/bed/i.test(tagline)) return [1, 2];
  const digits = Array.from(new Set((tagline.match(/\d+/g) || []).map(Number)))
    .filter((n) => n > 0 && n < 8)
    .sort((a, b) => a - b);
  const found = /studio/i.test(tagline) ? [0, ...digits] : digits;
  return found.length ? found : [1, 2];
}

function formatBedSize(n: number): string {
  return n === 0 ? "Studio" : String(n);
}

function bedsRangeFromTagline(tagline?: string | null): string | null {
  const m = (tagline || "").match(/(\d+)\s*-\s*(\d+)\s*bedroom/i);
  return m ? `${m[1]} to ${m[2]}` : null;
}

function joinList(arr: (string | number)[]): string {
  if (arr.length <= 1) return String(arr[0]);
  return arr.slice(0, -1).join(", ") + " & " + arr[arr.length - 1];
}

// Fallback "At a glance" facts for developments without hand-authored ones,
// derived from the same data already shown elsewhere (price, EPC, zone, beds).
export function autoFacts(d: Development): { k: string; v: string }[] {
  const facts: { k: string; v: string }[] = [];
  const bedsRange = bedsRangeFromTagline(d.tagline);
  if (bedsRange) {
    facts.push({ k: "f_types", v: bedsRange });
  } else {
    const beds = bedsFromTagline(d.tagline);
    facts.push({ k: "f_types", v: joinList(beds.map(formatBedSize)) });
  }
  const price = devPrices[d.id];
  if (price) facts.push({ k: "f_price", v: gbp(price[0]) });
  if (d.zone) facts.push({ k: "f_zone", v: `Zone ${d.zone}` });
  return facts.concat(AUTO_FACTS[d.id] || []);
}
