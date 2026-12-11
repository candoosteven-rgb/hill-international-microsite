#!/usr/bin/env node
// Pulls current plot availability/pricing from each development's live
// hill.co.uk page (mapped in src/data/HILL_SOURCE_URLS.json) and merges it
// into that development's `plots` array in src/data/PAGE_DATA_FULL.json.
//
// This has never been run against the real hill.co.uk markup - the
// sandbox this was written in has hill.co.uk blocked at the network
// level, so the parsing strategies below are a best-effort guess at how a
// Drupal property-listing page is likely to be structured, not something
// verified against the real page. Run without --write first and read the
// report before trusting a --write run.
//
// Usage:
//   node scripts/sync-availability.mjs            # dry run, prints a report
//   node scripts/sync-availability.mjs --write     # applies changes to disk

import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import * as cheerio from "cheerio";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SOURCES_PATH = path.join(ROOT, "src/data/HILL_SOURCE_URLS.json");
const PAGE_DATA_PATH = path.join(ROOT, "src/data/PAGE_DATA_FULL.json");

// PAGE_DATA_FULL.json uses a mix of formatting conventions (some tuple
// arrays like "hours" are kept on one line by whatever originally
// generated the file, which plain JSON.stringify(data, null, 2) does not
// reproduce). Rewriting the whole file would therefore turn every commit
// from this script into a huge, unrelated-looking diff. Instead, only the
// exact "plots": [...] slice for each changed development is located in
// the raw text and replaced in place, byte-for-byte identical everywhere
// else.
function findMatchingBracket(text, openIndex) {
  const open = text[openIndex];
  const close = open === "[" ? "]" : "}";
  let depth = 0;
  let inString = false;
  let escape = false;
  for (let i = openIndex; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escape) escape = false;
      else if (ch === "\\") escape = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === open) depth++;
    else if (ch === close) {
      depth--;
      if (depth === 0) return i;
    }
  }
  throw new Error(`no matching "${close}" found`);
}

function replacePlotsInRawJson(rawText, devId, newPlots) {
  const devKeyMatch = new RegExp(`"${devId}"\\s*:\\s*\\{`).exec(rawText);
  if (!devKeyMatch) throw new Error(`devId "${devId}" not found in raw JSON text`);
  const devObjStart = devKeyMatch.index + devKeyMatch[0].length - 1;
  const devObjEnd = findMatchingBracket(rawText, devObjStart);

  const plotsKeyRelative = /"plots"\s*:\s*\[/.exec(rawText.slice(devObjStart, devObjEnd + 1));
  if (!plotsKeyRelative) throw new Error(`"plots" key not found for devId "${devId}"`);
  const plotsArrayStart = devObjStart + plotsKeyRelative.index + plotsKeyRelative[0].length - 1;
  const plotsArrayEnd = findMatchingBracket(rawText, plotsArrayStart);

  const lineStart = rawText.lastIndexOf("\n", plotsArrayStart) + 1;
  const lineIndent = rawText.slice(lineStart, plotsArrayStart).match(/^\s*/)[0];

  const rendered = JSON.stringify(newPlots, null, 2)
    .split("\n")
    .map((line, i) => (i === 0 ? line : lineIndent + line))
    .join("\n");

  return rawText.slice(0, plotsArrayStart) + rendered + rawText.slice(plotsArrayEnd + 1);
}

const WRITE = process.argv.includes("--write");

// Refuse to apply a scrape that lost more than half the plots we already
// know about for a development - almost always means the parser missed
// the real markup, not that half the plots sold at once.
const MIN_KEEP_RATIO = 0.5;

function parseMoney(text) {
  const m = text.replace(/,/g, "").match(/£\s*(\d+(?:\.\d+)?)/);
  return m ? Math.round(parseFloat(m[1])) : null;
}

function parseBeds(text) {
  const m = text.match(/(\d+)\s*bed/i);
  if (m) return parseInt(m[1], 10);
  if (/studio/i.test(text)) return 0;
  return null;
}

function parseSize(text) {
  const m = text.match(/([\d,]+)\s*sq\s*\.?\s*ft/i);
  return m ? parseInt(m[1].replace(/,/g, ""), 10) : null;
}

function guessAvailability(text) {
  if (/\bsold\b/i.test(text)) return false;
  if (/\breserved\b/i.test(text)) return false;
  if (/\bavailable\b/i.test(text)) return true;
  return null; // unknown - caller decides the default
}

// Some price-list pages mix a marketing incentive banner ("£10,000
// furniture pack available", "Stamp Duty Paid up to £29,998*", "5% Deposit
// Contribution...", "5% Deposit Paid up to £37,499*") into the same
// table/cards/window.plots list as the real plot rows. Those
// still contain a parseable price, so they'd otherwise scrape in as a fake
// "plot" with no beds/size - caught this live after it reached production
// (a furniture-pack banner showing up as a studio-priced listing). None of
// these phrases should appear in a genuine plot's own row text.
function isIncentiveRow(text) {
  return /stamp duty|deposit (contribution|paid)|paid up to|furniture pack|incentive/i.test(text);
}

// The plot-name column on these pages combines a photo thumbnail with the
// plot name in one <td>. The thumbnail has no alt text of its own, so all
// that's left in .text() is a responsive "mobile label" duplicating the
// column header ("Image") followed by a wall of blank lines where the
// picture would visually sit, then the real name. Strip that off.
function cleanPlotName(text) {
  return text.replace(/^Image\s+/i, "").trim();
}

// Tries a couple of common listing-page shapes, in order, and returns as
// soon as one yields results:
//
//   1. A table where each row is one plot.
//   2. Repeated "card" elements (list items / divs whose class name hints
//      at plots/units/cards) that each contain a price.
//
// If a development's plot data is actually rendered client-side by a
// third-party widget (common in housebuilder sites - e.g. an embedded
// iframe from a plot-search vendor), NEITHER strategy will see it, because
// this script only reads the raw HTML response, not JS-rendered output.
// If every development reports strategy "none", that's the most likely
// explanation - the fix is switching the fetch below for a headless
// browser (Playwright is a natural fit) that waits for the widget to
// render before reading the DOM.
// Knights Park's site (and possibly other sites on the same Eddington-family
// WordPress platform) seeds its plot-finder widget from a plain inline
// `window.plots = [...]` assignment, present in the raw server-rendered
// HTML - found by capturing the page's own network requests in a real
// browser and noticing the widget's own "/wp-json/properties/v1/all/" API
// call actually returns null; the real data was sitting in a <script> tag
// the whole time. This is far richer than the generic table/card
// strategies below: it carries real floor numbers and building/phase
// names (e.g. "Athena"/"Fusion"), which this script previously treated as
// unreadable from any source and always carried over from prior data.
function extractWindowPlotsVar(html) {
  const marker = "window.plots";
  const idx = html.indexOf(marker);
  if (idx === -1) return null;
  const eq = html.indexOf("=", idx);
  const open = html.indexOf("[", eq);
  if (eq === -1 || open === -1 || open - eq > 10) return null;
  let close;
  try {
    close = findMatchingBracket(html, open);
  } catch {
    return null;
  }
  let raw;
  try {
    raw = JSON.parse(html.slice(open, close + 1));
  } catch {
    return null;
  }
  if (!Array.isArray(raw) || !raw.length) return null;

  const plots = raw
    .map((p) => {
      const price = typeof p.price === "string" ? parseInt(p.price, 10) : p.price;
      const floor = (p.property_floor ?? "").toString().trim();
      const avail = typeof p.availability_machine_name === "string" ? /available/i.test(p.availability_machine_name) : true;
      return {
        plot: String(p.title || "").trim(),
        building: p.phase_name || undefined,
        floor: floor || undefined,
        beds: p.bedrooms != null ? parseInt(p.bedrooms, 10) : undefined,
        baths: p.bathrooms != null ? parseInt(p.bathrooms, 10) : undefined,
        price: Number.isFinite(price) ? price : null,
        avail,
      };
    })
    .filter((p) => p.plot && p.price !== null && !isIncentiveRow(p.plot));

  return plots.length ? plots : null;
}

function extractPlotsFromHtml(html) {
  const windowPlots = extractWindowPlotsVar(html);
  if (windowPlots) return { plots: windowPlots, strategy: "window.plots-json" };

  const $ = cheerio.load(html);
  const plots = [];

  $("table").each((_, table) => {
    $(table)
      .find("tr")
      .each((_, tr) => {
        const cells = $(tr)
          .find("td")
          .toArray()
          .map((td) => $(td).text().trim());
        if (!cells.length) return;
        const rowText = cells.join(" ");
        const price = parseMoney(rowText);
        if (price === null) return; // not a plot row
        if (isIncentiveRow(rowText)) return; // a promo banner row, not a plot
        plots.push({
          plot: cleanPlotName(cells[0] || ""),
          beds: parseBeds(rowText),
          size: parseSize(rowText),
          price,
          avail: guessAvailability(rowText) ?? true,
        });
      });
  });
  if (plots.length) return { plots, strategy: "table" };

  // cheerio's plain .text() concatenates every descendant text node with no
  // separator, so adjacent block-level fragments run together with no
  // space ("Number 37" + "Apartment" -> "Number 37Apartment"). Inserting a
  // space around every descendant element before reading .text() keeps
  // fragments apart without altering which text is present.
  function textWithSpaces(el) {
    const clone = $(el).clone();
    clone.find("*").each((_, child) => {
      $(child).before(" ").after(" ");
    });
    return clone.text().replace(/\s+/g, " ").trim();
  }

  for (const sel of [
    "article",
    "[class*='plot']",
    "[class*='unit']",
    "[class*='card']",
    "[class*='property']",
    "[class*='listing']",
    "[class*='home-item']",
    "[class*='house-type']",
  ]) {
    const matches = $(sel).toArray();
    // A wrapper card and its own inner sub-elements (price badge, mobile
    // duplicate, etc.) can each independently match a broad selector like
    // [class*='card']. Keep only the outermost match per nesting chain, or
    // the same physical listing is counted once per matching descendant.
    const outermost = matches.filter((el) => !matches.some((other) => other !== el && $.contains(other, el)));

    let sampleRawHtml = null;
    outermost.forEach((el) => {
      const text = textWithSpaces(el);
      const price = parseMoney(text);
      if (price === null) return;
      if (isIncentiveRow(text)) return; // a promo banner card, not a plot
      if (sampleRawHtml === null) sampleRawHtml = $.html(el).slice(0, 600);
      const heading = $(el)
        .find("h1,h2,h3,h4,h5,strong,[class*='name'],[class*='title']")
        .first()
        .text()
        .trim();
      plots.push({
        plot: heading || text.slice(0, 60),
        beds: parseBeds(text),
        size: parseSize(text),
        price,
        avail: guessAvailability(text) ?? true,
      });
    });
    if (plots.length) return { plots, strategy: `cards:${sel}`, sampleRawHtml };
  }

  return { plots: [], strategy: "none" };
}

// When neither parsing strategy finds anything, guessing a third strategy
// blind (again) isn't useful - this instead reports concrete signals from
// the actual response so the real fix (different URL, headless-browser
// render, a third-party widget's own API) can be picked with evidence
// instead of another guess.
function diagnosePage(html) {
  const $ = cheerio.load(html);
  const bodyText = $("body").text().replace(/\s+/g, " ").trim();
  const iframeSrcs = $("iframe")
    .map((_, el) => $(el).attr("src"))
    .get()
    .filter(Boolean);
  const scriptSrcs = $("script[src]")
    .map((_, el) => $(el).attr("src"))
    .get()
    .filter((src) => /widget|plot|embed|search|rightmove|onthemarket|nplan|vendor/i.test(src));
  const frameworkMarkers = ["__NEXT_DATA__", "data-reactroot", "ng-version", "__NUXT__", "window.__INITIAL_STATE__"].filter(
    (marker) => html.includes(marker)
  );

  // Ground truth check: does price text exist anywhere in the raw markup at
  // all? If not, no selector will ever find it and the fix is a different
  // URL/data source, not a better selector.
  const poundIndexes = [];
  let idx = html.indexOf("£");
  while (idx !== -1 && poundIndexes.length < 5) {
    poundIndexes.push(idx);
    idx = html.indexOf("£", idx + 1);
  }
  const poundContexts = poundIndexes.map((i) => html.slice(Math.max(0, i - 80), i + 80).replace(/\s+/g, " "));
  const poundOccurrences = (html.match(/£/g) || []).length;

  return {
    title: $("title").text().trim(),
    bodyTextLength: bodyText.length,
    bodyTextSample: bodyText.slice(0, 200),
    iframeSrcs,
    thirdPartyScriptSrcs: scriptSrcs,
    frameworkMarkers,
    poundOccurrences,
    poundContexts,
  };
}

// Merges scraped plots onto the existing array, keyed by plot name, so a
// field this script can't reliably read (building/floor/baths) keeps its
// last known value instead of being blanked out.
function mergePlots(existingPlots, scraped) {
  if (!scraped.length) {
    return { plots: existingPlots, changed: false, note: "no plots found by any strategy - skipped" };
  }
  if (existingPlots.length && scraped.length < existingPlots.length * MIN_KEEP_RATIO) {
    return {
      plots: existingPlots,
      changed: false,
      note: `scrape returned ${scraped.length} plots vs ${existingPlots.length} on file (below ${
        MIN_KEEP_RATIO * 100
      }% sanity threshold) - skipped to avoid overwriting good data`,
    };
  }

  const byName = new Map(existingPlots.map((p) => [p.plot, p]));
  const merged = scraped.map((p) => {
    const prior = byName.get(p.plot);
    return {
      plot: p.plot,
      // building/floor/baths were long treated as unreadable from any
      // source and always carried over - that's still the right default,
      // but a strategy that actually reads them (e.g. extractWindowPlotsVar)
      // sets them on the scraped object itself, and a real reading should
      // win over a stale "-" from before this script could see it at all.
      building: p.building ?? prior?.building ?? "-",
      floor: p.floor ?? prior?.floor ?? "-",
      beds: p.beds ?? prior?.beds ?? 0,
      baths: p.baths ?? prior?.baths ?? 1,
      size: p.size ?? prior?.size ?? 0,
      price: p.price,
      avail: p.avail,
    };
  });

  // Sort by plot name before comparing/writing - the source page's own row
  // order isn't stable between scrapes (same plots, shuffled position),
  // which otherwise reads as a false "changed" on every such reshuffle and
  // triggers a needless commit + deploy.
  const sortByName = (list) => [...list].sort((a, b) => a.plot.localeCompare(b.plot));
  const sortedMerged = sortByName(merged);
  const changed = JSON.stringify(sortedMerged) !== JSON.stringify(sortByName(existingPlots));
  return { plots: sortedMerged, changed, note: changed ? `updated (${merged.length} plots)` : "no change" };
}

async function main() {
  const { developments: sources } = JSON.parse(await readFile(SOURCES_PATH, "utf8"));
  const rawText = await readFile(PAGE_DATA_PATH, "utf8");
  const pageData = JSON.parse(rawText);

  const report = [];
  const pendingWrites = []; // [{ devId, plots }] - applied to rawText after the loop

  for (const [devId, { name, url }] of Object.entries(sources)) {
    if (!url) {
      report.push({ devId, name, status: "skipped", note: "no url configured in HILL_SOURCE_URLS.json" });
      continue;
    }
    if (!pageData[devId]) {
      report.push({ devId, name, status: "error", note: "devId not found in PAGE_DATA_FULL.json" });
      continue;
    }

    try {
      const res = await fetch(url, {
        headers: { "User-Agent": "Mozilla/5.0 (compatible; HillAvailabilitySync/1.0)" },
      });
      if (!res.ok) {
        report.push({ devId, name, status: "error", note: `HTTP ${res.status}` });
        continue;
      }
      const html = await res.text();
      const { plots: scraped, strategy, sampleRawHtml } = extractPlotsFromHtml(html);
      const existing = pageData[devId].plots || [];
      const { plots, changed, note } = mergePlots(existing, scraped);

      report.push({
        devId,
        name,
        status: changed ? "updated" : "unchanged",
        note: `${note} (strategy: ${strategy})`,
        diagnostics: strategy === "none" ? diagnosePage(html) : null,
        sampleRawHtml: strategy?.startsWith("cards:") ? sampleRawHtml : null,
        rawScraped: strategy?.startsWith("cards:") ? scraped : null,
      });

      if (changed) pendingWrites.push({ devId, plots });
    } catch (err) {
      report.push({ devId, name, status: "error", note: String(err?.message || err) });
    }
  }

  console.log("\nAvailability sync report:");
  for (const r of report) {
    console.log(`  [${r.status}] ${r.name} (${r.devId}) - ${r.note}`);
    if (r.diagnostics) {
      console.log(`    title: ${JSON.stringify(r.diagnostics.title)}`);
      console.log(`    body text length: ${r.diagnostics.bodyTextLength}`);
      console.log(`    body text sample: ${JSON.stringify(r.diagnostics.bodyTextSample)}`);
      console.log(`    iframe srcs: ${JSON.stringify(r.diagnostics.iframeSrcs)}`);
      console.log(`    third-party widget script srcs: ${JSON.stringify(r.diagnostics.thirdPartyScriptSrcs)}`);
      console.log(`    JS framework markers found: ${JSON.stringify(r.diagnostics.frameworkMarkers)}`);
      console.log(`    £ occurrences in raw HTML: ${r.diagnostics.poundOccurrences}`);
      for (const ctx of r.diagnostics.poundContexts) console.log(`      ...${ctx}...`);
    }
    if (r.sampleRawHtml) {
      console.log(`    sample matched card HTML: ${JSON.stringify(r.sampleRawHtml)}`);
    }
    if (r.rawScraped) {
      console.log(`    raw scraped plots: ${JSON.stringify(r.rawScraped)}`);
    }
  }

  if (pendingWrites.length && WRITE) {
    let nextText = rawText;
    for (const { devId, plots } of pendingWrites) {
      nextText = replacePlotsInRawJson(nextText, devId, plots);
    }
    // Round-trip through JSON.parse as a sanity check before touching disk -
    // a malformed splice should fail loudly here, not produce a broken file.
    JSON.parse(nextText);
    await writeFile(PAGE_DATA_PATH, nextText, "utf8");
    console.log("\nWrote changes to src/data/PAGE_DATA_FULL.json");
  } else if (pendingWrites.length) {
    console.log("\nChanges found but --write not passed - dry run only, nothing written.");
  } else {
    console.log("\nNo changes.");
  }

  if (report.some((r) => r.status === "error")) process.exitCode = 1;
}

main();
