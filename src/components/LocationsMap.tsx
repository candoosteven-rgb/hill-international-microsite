"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import mapboxgl from "mapbox-gl";
import "mapbox-gl/dist/mapbox-gl.css";
import { devById, pageDataFor, priceLabelFor, statusMetaFor } from "@/lib/data";
import { autoFacts } from "@/lib/facts";
import { resolveImage, buildShots, SHOT_OBJECT_POSITION, SHOT_ZOOM } from "@/lib/image";
import { resolveLogo } from "@/lib/logo";
import { useLanguage } from "@/lib/i18n";
import { tc } from "@/lib/contentTranslations";

// Splits an already-(or not-yet-)translated locationLabel like "Brentford,
// West London · Zone 3" into its place and zone halves, so the strip card
// can show the zone on its own first line above the address. Every
// language's own translation of these labels keeps the same "·" (or, in
// Cantonese specifically, "・") between the two halves, so this works
// after tc() has already translated the whole string - no separate
// translation of the two halves is needed.
function splitLocationLabel(label: string): { place: string; zone: string | null } {
  const parts = label.split(/[·・]/);
  if (parts.length < 2) return { place: label.trim(), zone: null };
  return { place: parts[0].trim(), zone: parts.slice(1).join("").trim() };
}
import Icon from "@/components/Icon";
import { LOCATIONS, type LocationPin } from "@/data/LOCATIONS_MAP";

// Public Mapbox token, inlined at build time (see .github/workflows/deploy.yml
// -> the MAPBOX_TOKEN repo secret). Safe to ship client-side - public tokens
// are meant for this and are restricted by URL in the Mapbox dashboard, not
// by secrecy.
const MAPBOX_TOKEN = process.env.NEXT_PUBLIC_MAPBOX_TOKEN || "";
// Set once at module scope rather than inside the mount effect - it's a
// mapboxgl-global, not anything owned by this component instance.
if (MAPBOX_TOKEN) mapboxgl.accessToken = MAPBOX_TOKEN;

function factsFor(devId: string): { k: string; v: string }[] {
  const pd = pageDataFor(devId);
  const d = devById(devId);
  return pd?.facts?.length ? pd.facts : d ? autoFacts(d) : [];
}

function completionFor(devId: string): string | null {
  return factsFor(devId).find((f) => f.k === "f_completion")?.v || null;
}

function homesFor(devId: string): string | null {
  return factsFor(devId).find((f) => f.k === "f_types")?.v || null;
}

// The pin's shape - a circular logo badge that floats above the actual
// coordinate, with a short dashed connector down to a small dot marking the
// exact lat/lng - picked over the previous rounded-square-with-tail design
// since a badge whose outline never touches the ground reads calmer with
// many pins on screen, while the dot still pinpoints the coordinate
// precisely. Built from plain SVG primitives (circle/line/circle) rather
// than one fused path - unlike the old tail, which had to share an
// unbroken outline with the badge to avoid a seam, the connector is
// deliberately a separate, thinner element, so there's nothing to fuse.
const PIN_STROKE = 2; // matches the previous border-2
// Badge content-box size, inactive/active - bumped up from 60/80, then
// again from 76/100, so a development's logo (capped at 72% of this box)
// reads clearly at a glance instead of shrinking to a barely-legible mark.
const PIN_SIZE_DEFAULT = 92;
const PIN_SIZE_ACTIVE = 120;
// `box-shadow` follows an element's rectangular layout box, which for the
// svg is the full viewBox rectangle, not just the circle/connector/dot
// drawn inside it - that left a visible square shadow poking out past the
// circle's edge. `filter: drop-shadow(...)` instead follows the actual
// painted (non-transparent) pixels, so it hugs the badge, connector and dot
// individually. Stacking several of them with no offset approximates the
// halo glow a box-shadow spread can't give us here.
const PIN_SHADOW_IDLE = "drop-shadow(0 2px 8px rgba(15,32,39,0.3))";
// Emerald rather than the site's usual orange CTA accent - picked for the
// map's own active/selected state and its hover card's CTA specifically
// (not a sitewide change), so it doesn't compete with the orange "Price
// from"/CTA accents used elsewhere on the page's non-map chrome.
const PIN_ACTIVE_COLOR = "#00A88B";
const PIN_SHADOW_ACTIVE =
  "drop-shadow(0 6px 16px rgba(0,168,139,0.45)) drop-shadow(0 0 8px rgba(0,168,139,0.5)) drop-shadow(0 0 16px rgba(0,168,139,0.35))";
// Vertical gap between the badge circle's bottom edge and the dot's center,
// and the dot's own radius - both scale with the badge size so the active
// (bigger) pin's connector/dot grow proportionally instead of looking
// undersized next to the larger circle.
function pinGapFor(size: number): number {
  return Math.round(size * 0.5);
}
function pinDotRadiusFor(size: number): number {
  return Math.max(4, Math.round(size * 0.07));
}
function pinShapeSize(size: number): { width: number; height: number } {
  const gap = pinGapFor(size);
  const dotR = pinDotRadiusFor(size);
  return { width: size + PIN_STROKE, height: size + gap + dotR + PIN_STROKE };
}
// Mapbox's marker `offset` has to shift the whole element up so the dot's
// center - not the badge circle's, and not the element's own bounding-box
// center - lands on the pin's actual lat/lng. Derived algebraically from
// the badge/connector/dot geometry in applyPinShape below (and verified
// pixel-exact against the marker's actual rendered transform, the same way
// the previous tail-tip version was): shifting the whole element up by
// (size + gap - dotRadius) / 2 moves the dot's center from where
// anchor="center" would otherwise place the element's own middle onto the
// coordinate instead.
function pinTipOffset(size: number): number {
  const gap = pinGapFor(size);
  const dotR = pinDotRadiusFor(size);
  return (size + gap - dotR) / 2;
}

// Resizes the pin's svg/circle/connector/dot to a new badge size
// (PIN_SIZE_DEFAULT inactive, PIN_SIZE_ACTIVE active) and/or recolors its
// stroke - split out since both the initial build and the active-state
// effect need to do this.
function applyPinShape(
  svgEl: SVGSVGElement,
  circleEl: SVGCircleElement,
  lineEl: SVGLineElement,
  dotEl: SVGCircleElement,
  size: number,
  color: string
) {
  const gap = pinGapFor(size);
  const dotR = pinDotRadiusFor(size);
  const { width, height } = pinShapeSize(size);
  svgEl.setAttribute("width", String(width));
  svgEl.setAttribute("height", String(height));
  svgEl.setAttribute("viewBox", `0 0 ${width} ${height}`);

  const pad = PIN_STROKE / 2;
  const cx = pad + size / 2;
  const cy = pad + size / 2;
  const bottom = pad + size;
  const dotCy = bottom + gap;

  circleEl.setAttribute("cx", String(cx));
  circleEl.setAttribute("cy", String(cy));
  circleEl.setAttribute("r", String(size / 2));
  circleEl.style.stroke = color;

  lineEl.setAttribute("x1", String(cx));
  lineEl.setAttribute("y1", String(bottom));
  lineEl.setAttribute("x2", String(cx));
  lineEl.setAttribute("y2", String(dotCy - dotR));
  lineEl.style.stroke = color;

  dotEl.setAttribute("cx", String(cx));
  dotEl.setAttribute("cy", String(dotCy));
  dotEl.setAttribute("r", String(dotR));
  dotEl.style.stroke = color;
}

// Builds one map pin as a plain DOM element for Mapbox's native Marker API,
// not a React-rendered/positioned one. Mapbox repositions this element
// itself on every camera move/zoom directly, continuously and without any
// React round-trip - the previous approach (recomputing every pin's
// position via map.project() on each "move" event and pushing it through
// React state) has reportedly left pins visibly desynced from the map (and
// their logos reportedly off-center within the badge) on at least one
// browser in ways this sandbox's Chromium couldn't reproduce or confirm a
// fix for - letting Mapbox own positioning entirely removes that whole
// class of bug rather than patching another guessed-at symptom of it.
function buildPinMarkerElement(opts: {
  ariaLabel: string;
  logo: string | null;
  initial: string;
  forceWhiteLogo: boolean;
  onClick: () => void;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
}): {
  el: HTMLButtonElement;
  svgEl: SVGSVGElement;
  circleEl: SVGCircleElement;
  lineEl: SVGLineElement;
  dotEl: SVGCircleElement;
  contentEl: HTMLSpanElement;
  popupAnchorEl: HTMLDivElement;
} {
  // The outer element is the one Mapbox owns and positions via its own
  // transform - app code must never set a transform/rotation on this
  // element itself (a known, already-hit bug: doing so overwrites Mapbox's
  // own positioning transform and the marker jumps to the wrong spot).
  // Left unsized (no fixed width/height, padding/border/margin reset since
  // it's a <button>) so it shrink-wraps exactly around the svg shape below
  // - which keeps it correctly sized as it resizes between the
  // active/inactive states with no extra bookkeeping here, and keeps
  // Mapbox's own anchor="center" calculation (based on this element's
  // bounding box) matching pinTipOffset()'s assumptions.
  const el = document.createElement("button");
  el.type = "button";
  el.setAttribute("aria-label", opts.ariaLabel);
  el.className = "relative inline-flex items-center justify-center border-0 bg-transparent p-0 m-0 leading-none";

  const svgNS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(svgNS, "svg");
  svg.setAttribute("class", "block");
  svg.style.overflow = "visible";
  svg.style.filter = PIN_SHADOW_IDLE;
  svg.style.transition = "filter 300ms cubic-bezier(0.2,0.7,0.2,1)";
  el.appendChild(svg);

  const circle = document.createElementNS(svgNS, "circle");
  circle.style.fill = "#16313D";
  circle.style.strokeWidth = String(PIN_STROKE);
  circle.style.transition = "stroke 300ms cubic-bezier(0.2,0.7,0.2,1)";
  svg.appendChild(circle);

  // The connector is deliberately disconnected from the badge (a short
  // dashed line, not a solid stem) - the point is a calm, "floating" badge
  // with just a precise marker for the coordinate below it, not another
  // solid shape fused to the circle.
  const line = document.createElementNS(svgNS, "line");
  line.style.strokeWidth = "2";
  line.style.strokeLinecap = "round";
  line.setAttribute("stroke-dasharray", "1 6");
  line.style.transition = "stroke 300ms cubic-bezier(0.2,0.7,0.2,1)";
  svg.appendChild(line);

  const dot = document.createElementNS(svgNS, "circle");
  dot.style.fill = "#16313D";
  dot.style.strokeWidth = String(PIN_STROKE);
  dot.style.transition = "stroke 300ms cubic-bezier(0.2,0.7,0.2,1)";
  svg.appendChild(dot);

  applyPinShape(svg, circle, line, dot, PIN_SIZE_DEFAULT, "#2E86D8");

  // The logo/initial sits in its own absolutely-positioned, circle-clipped
  // layer directly over the badge circle - the svg below only needs to
  // provide the outline, connector and dot, which already show through
  // anywhere the logo (object-contain) doesn't cover.
  const content = document.createElement("span");
  // Tailwind's class scanner needs the literal "h-[92px] w-[92px]" string
  // in source - it can't resolve a class built from an interpolated
  // PIN_SIZE_DEFAULT, so this has to be written out and kept in sync with
  // that constant by hand rather than templated from it.
  content.className =
    "absolute flex items-center justify-center overflow-hidden rounded-full transition-all duration-300 ease-[cubic-bezier(0.2,0.7,0.2,1)] h-[92px] w-[92px]";
  content.style.left = `${PIN_STROKE / 2}px`;
  content.style.top = `${PIN_STROKE / 2}px`;
  el.appendChild(content);

  if (opts.logo) {
    const img = document.createElement("img");
    img.src = opts.logo;
    img.alt = "";
    img.className = "max-h-[72%] max-w-[72%] object-contain";
    if (opts.forceWhiteLogo) img.style.filter = "brightness(0) invert(1)";
    content.appendChild(img);
  } else {
    const initialEl = document.createElement("span");
    initialEl.className = "text-[38px] font-bold text-white/85";
    initialEl.textContent = opts.initial;
    content.appendChild(initialEl);
  }

  // Where the hover PreviewCard portals in (see LocationsMap) - a plain
  // child of the marker's own element, so Mapbox carries it along with the
  // marker automatically with no position syncing of our own needed. The
  // vertical translate is set imperatively (not via a Tailwind class) so
  // LocationsMap's hover-position effect can flip it below the pin near
  // the top edge of the viewport without fighting a class-driven transform.
  // Anchored to this element's own top (the badge circle's top edge)
  // rather than some fraction of a fixed outer box, so it stays correct
  // regardless of the shape's current size.
  const popupAnchor = document.createElement("div");
  popupAnchor.className = "absolute left-1/2 top-0";
  popupAnchor.style.transform = "translate(-50%, -100%)";
  el.appendChild(popupAnchor);

  el.addEventListener("click", (e) => {
    e.stopPropagation();
    opts.onClick();
  });
  el.addEventListener("mouseenter", opts.onMouseEnter);
  el.addEventListener("mouseleave", opts.onMouseLeave);

  return { el, svgEl: svg, circleEl: circle, lineEl: line, dotEl: dot, contentEl: content, popupAnchorEl: popupAnchor };
}

// Hover (mouse) shows this instantly; a tap/click on touch shows it too and
// keeps it open regardless of subsequent pointer movement - neither input
// depends on the other.
function PreviewCard({
  pin,
  onOpen,
  cardRef,
}: {
  pin: LocationPin;
  onOpen: (id: string) => void;
  cardRef?: RefObject<HTMLDivElement | null>;
}) {
  const { t, lang } = useLanguage();
  const d = devById(pin.id);
  if (!d) return null;

  const status = statusMetaFor(d, t);
  const price = priceLabelFor(d, t);
  const completion = completionFor(d.id);
  const hero = resolveImage(buildShots(d)[0], d.name);

  return (
    <div
      ref={cardRef}
      // text-left overrides the browser's default <button> UA style
      // (text-align: center), which otherwise cascades down into this
      // card since it's portaled as a DOM descendant of the pin's own
      // <button> marker element - the actual bug behind "some tiles are
      // centered, some are left" (DevModal/DevStripCard aren't inside a
      // button, so they were never affected).
      className="hi-float w-[280px] origin-bottom overflow-hidden rounded-[16px] bg-white text-left shadow-[0_12px_32px_rgba(15,32,39,0.28)]"
      onClick={(e) => e.stopPropagation()}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={hero}
        alt={d.name}
        className="h-[130px] w-full object-cover"
        style={{ objectPosition: SHOT_OBJECT_POSITION[hero] || "center", ...SHOT_ZOOM[hero] }}
      />
      <div className="p-4">
        <div className="mb-1 flex flex-wrap items-center gap-2">
          <div className="text-[15px] font-bold tracking-tight text-[#1F3A47]">{d.name}</div>
          <span
            className="inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold"
            style={{ background: status.bg, color: status.color }}
          >
            {status.label}
          </span>
        </div>
        {/* Zone (where the label has one) leads, with the underground icon,
            the same way DevStripCard shows it below - it's the more useful
            at-a-glance fact for a Londoner scanning the map than the full
            address text, which was also reading too small/flat at 12px. */}
        {(() => {
          const label = d.locationLabel ? tc(d.locationLabel, lang) : d.region;
          const { place, zone } = splitLocationLabel(label);
          return (
            <div className="mb-3 leading-snug">
              {zone && (
                <div className="mb-0.5 flex items-center gap-1 text-[12.5px] font-bold text-[#1F3A47]">
                  <Icon name="underground" className="h-3 w-3 flex-none" strokeWidth={2.4} />
                  {zone}
                </div>
              )}
              <div className="text-[12.5px] text-[#8B979C]">{place}</div>
            </div>
          );
        })()}

        {/* grid-cols-2 only when there's a completion date to show beside
            the price - otherwise a lone grid item still only gets the
            left half-width column, which squeezes a full price range
            ("£x – £y") onto two lines for no reason. */}
        <div className={`grid gap-x-3 gap-y-2 ${completion ? "grid-cols-2" : "grid-cols-1"}`}>
          <div>
            {/* priceLabelFor() already returns a full, self-describing
                string for a real price ("From £x", "£x – £y") but also for
                the no-price-yet cases ("Price on request", "Coming soon",
                "About to launch") - a fixed "Price from" label above it
                read wrong for those. gbp() always prefixes "£" regardless
                of locale, so that's a reliable way to show the label only
                when there's an actual number under it. */}
            {price.includes("£") && (
              <div className="text-[10px] font-semibold uppercase tracking-wide text-[#8B979C]">Price from</div>
            )}
            <div className="text-[13px] font-bold text-[#1F3A47]">{price}</div>
          </div>
          {completion && (
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wide text-[#8B979C]">Completion</div>
              <div className="text-[13px] font-bold text-[#1F3A47]">{completion}</div>
            </div>
          )}
        </div>
      </div>

      {/* A full-bleed, solid-color footer bar - not just colored text inside
          the same white body - so the card's one action is unmistakable at
          a glance instead of reading as another line of copy under the
          price. The card's own overflow-hidden+rounded-[16px] clips this
          bar's bottom corners to match, so it doesn't need its own
          radius/overflow handling. */}
      {pin.external ? (
        <button
          type="button"
          onClick={() => onOpen(pin.id)}
          className="flex w-full items-center justify-center gap-2 py-3 text-[13.5px] font-bold text-white"
          style={{ background: PIN_ACTIVE_COLOR }}
        >
          Open development
          <Icon name="arrowRight" className="h-3.5 w-3.5" />
        </button>
      ) : (
        <Link
          href={pin.href}
          className="flex w-full items-center justify-center gap-2 py-3 text-[13.5px] font-bold text-white"
          style={{ background: PIN_ACTIVE_COLOR }}
        >
          Open development
          <Icon name="arrowRight" className="h-3.5 w-3.5" />
        </Link>
      )}
    </div>
  );
}

// Tap/click on a pin or list row opens this - a centered popover fixed over
// the whole viewport (never anchored to the pin, so it can never land
// off-screen or "below the fold" regardless of where on the map that pin
// sits or how short the map is on a small screen), styled and animated
// exactly like the main site's CompareModal/DevCard (hi-fade backdrop,
// hi-pop card, hero + overlaid pills, rust price).
function DevModal({ pin, onClose, onOpen }: { pin: LocationPin; onClose: () => void; onOpen: (id: string) => void }) {
  const { t, dp, lang } = useLanguage();
  const d = devById(pin.id);
  if (!d) return null;

  const status = statusMetaFor(d, t);
  const price = priceLabelFor(d, t);
  const completion = completionFor(d.id);
  const homes = homesFor(d.id);
  const hero = resolveImage(buildShots(d)[0], d.name);

  const openDevelopment = () => {
    if (pin.external) onOpen(pin.id);
    onClose();
  };

  return (
    <div
      className="hi-fade fixed inset-0 z-[150] flex items-center justify-center p-4 md:p-6"
      style={{ background: "rgba(15,25,30,0.72)", backdropFilter: "blur(6px)" }}
      onClick={onClose}
    >
      <div
        className="hi-pop relative max-h-[88vh] w-full max-w-[380px] overflow-y-auto rounded-[18px] bg-white shadow-[0_24px_60px_rgba(15,32,39,0.4)]"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute right-3.5 top-3.5 z-[2] flex h-9 w-9 items-center justify-center rounded-full bg-white/90 text-[#1F3A47] shadow-[0_2px_8px_rgba(15,32,39,0.25)]"
        >
          <Icon name="close" className="h-4 w-4" />
        </button>

        <div className="relative h-[180px] w-full overflow-hidden">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={hero}
            alt={d.name}
            className="h-full w-full object-cover"
            style={{ objectPosition: SHOT_OBJECT_POSITION[hero] || "center", ...SHOT_ZOOM[hero] }}
          />
          <div className="absolute inset-x-3.5 top-3.5 flex items-start gap-2">
            <span className="inline-flex min-w-0 items-start gap-1.5 rounded-full bg-[rgba(31,58,71,0.85)] px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-white">
              <Icon name="pin" className="mt-0.5 h-2.5 w-2.5 flex-none" />
              <span>{d.locationLabel ? tc(d.locationLabel, lang) : d.region}</span>
            </span>
            <span
              className="inline-flex flex-none items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-[11px] font-bold"
              style={{ background: status.bg, color: status.color }}
            >
              {status.isLive && <span className="hi-pulse h-1.5 w-1.5 flex-none rounded-full bg-[#7CFFB2]" />}
              {status.label}
            </span>
          </div>
        </div>

        <div className="p-5">
          <h3 className="mb-1.5 text-[19px] font-bold leading-tight tracking-tight text-[#1F3A47]">{d.name}</h3>
          <bdi className="mb-4 block text-[16px] font-bold tracking-tight text-[#C1560F]">{price}</bdi>

          <div className="grid grid-cols-2 gap-x-3 gap-y-3 border-t border-[#E3E9EC] pt-4">
            {homes && (
              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wide text-[#8B979C]">{dp("f_types")}</div>
                <div className="text-[13.5px] font-semibold text-[#1F3A47]">{tc(homes, lang)}</div>
              </div>
            )}
            {completion && (
              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wide text-[#8B979C]">
                  {dp("f_completion")}
                </div>
                <div className="text-[13.5px] font-semibold text-[#1F3A47]">{tc(completion, lang)}</div>
              </div>
            )}
          </div>

          <div className="mt-5 -mx-5 -mb-5 flex items-center justify-between gap-3 rounded-b-[18px] border-t border-[#BCCDD7] bg-[#D2DFE6] px-5 py-4">
            {pin.external ? (
              <button
                type="button"
                onClick={openDevelopment}
                className="inline-flex items-center gap-2 text-[14px] font-semibold text-[#28567A]"
              >
                Open development <Icon name="arrowRight" className="h-3.5 w-3.5" />
              </button>
            ) : (
              <Link href={pin.href} className="inline-flex items-center gap-2 text-[14px] font-semibold text-[#28567A]">
                Open development <Icon name="arrowRight" className="h-3.5 w-3.5" />
              </Link>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// A single branded card in the bottom "all developments" strip - logo on a
// dark tile (falling back to a styled name if the development has no logo
// asset yet), name and location below. Selecting a card does exactly what
// selecting its pin or list row does, via the same `select` handler.
function DevStripCard({
  pin,
  active,
  onSelect,
  onHover,
}: {
  pin: LocationPin;
  active: boolean;
  onSelect: () => void;
  onHover: React.Dispatch<React.SetStateAction<string | null>>;
}) {
  const { t, lang } = useLanguage();
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [heroBroken, setHeroBroken] = useState(false);
  // The image tag is already in the static HTML, so the browser can start
  // (and fail) loading it before React hydrates and attaches `onError` -
  // catches that race on mount, same as a normal post-hydration failure.
  useEffect(() => {
    if (imgRef.current?.complete && imgRef.current.naturalWidth === 0) setHeroBroken(true);
  }, []);

  const d = devById(pin.id);
  if (!d) return null;
  const logo = resolveLogo(d.logo, d.name);
  const price = priceLabelFor(d, t);
  const hero = resolveImage(buildShots(d)[0], d.name);

  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onSelect}
      onMouseEnter={() => onHover(pin.id)}
      onMouseLeave={() => onHover((cur) => (cur === pin.id ? null : cur))}
      className="group relative h-[216px] w-[192px] flex-none snap-start overflow-hidden rounded-[16px] text-left transition-transform duration-300 ease-[cubic-bezier(0.2,0.7,0.2,1)] hover:-translate-y-1.5 hover:scale-[1.015]"
      style={{
        boxShadow: active ? "0 10px 26px rgba(193,86,15,0.4)" : "0 6px 18px rgba(15,32,39,0.22)",
        outline: active ? "2.5px solid #C1560F" : "2.5px solid transparent",
        outlineOffset: "-2.5px",
      }}
    >
      {heroBroken ? (
        <div
          className="absolute inset-0"
          style={{ background: "linear-gradient(158deg,#27454F 0%,#162C35 62%,#101F26 100%)" }}
        />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          ref={imgRef}
          src={hero}
          alt=""
          onError={() => setHeroBroken(true)}
          // A couple of source photos need a static base zoom on top of the
          // normal hover scale to crop out excess sky/field (see .hi-zoom-tight
          // in globals.css for why this is a plain class, not Tailwind's
          // scale-[] utility) - it composes fine with the hover scale below.
          className={`absolute inset-0 h-full w-full object-cover transition-transform duration-500 group-hover:scale-110 ${
            hero in SHOT_ZOOM ? "hi-zoom-tight" : ""
          }`}
          style={{ objectPosition: SHOT_OBJECT_POSITION[hero] || "center" }}
        />
      )}
      {/* A diagonal scrim anchored top-left guarantees contrast for the logo
          against any photo (bright sky, pale render, whatever), rather than
          leaving it to sit directly on unpredictable image content - with a
          faint sheen along its edge for a touch of polish. */}
      <div
        className="absolute inset-0"
        style={{
          background: "linear-gradient(135deg, rgba(15,32,39,0.4) 0%, rgba(15,32,39,0.22) 28%, rgba(15,32,39,0.06) 42%, transparent 58%)",
        }}
      />
      <div
        className="absolute inset-0"
        style={{ background: "linear-gradient(120deg, transparent 42%, rgba(255,255,255,0.16) 50%, transparent 60%)" }}
      />
      {/* Painted last (on top of the sheen above) so the bottom name/
          location/price text always sits on solid dark, never crossed by
          the diagonal highlight. */}
      <div
        className="absolute inset-0"
        style={{
          background:
            "linear-gradient(180deg, transparent 0%, rgba(15,32,39,0.12) 38%, rgba(15,32,39,0.58) 60%, rgba(15,32,39,0.8) 80%, rgba(15,32,39,0.88) 100%)",
        }}
      />

      {logo && (
        // Fixed height (not a max-height cap) so every logo reads at the
        // same visual size regardless of shape - a square/badge mark
        // (Lampton Parkside, Kew Bridge Rise) and a wide wordmark
        // (Canalside Quarter) previously landed at very different heights
        // because capping width first let a wordmark's own, much shorter,
        // natural height stand. object-contain still shrinks a logo that's
        // wide enough to hit max-w at this height (Canalside's ~4:1 mark
        // is - the card isn't wide enough to hold it at full height), so
        // that one still ends up a bit shorter with more side padding, but
        // everything else now shares one consistent height.
        <div className="absolute inset-x-3.5 top-3.5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={logo}
            alt=""
            className="h-[64px] max-w-[160px] object-contain object-left"
            style={PIN_LOGO_NEEDS_WHITE.has(pin.id) ? { filter: "brightness(0) invert(1)" } : undefined}
          />
        </div>
      )}

      <div className="absolute inset-x-3.5 bottom-3.5">
        {/* No dev name here - the logo above already carries it. The zone
            (where the label has one) gets its own line above the address,
            with the underground icon, instead of trailing the address on
            one truncated/wrapped line. */}
        {(() => {
          const label = d.locationLabel ? tc(d.locationLabel, lang) : d.region;
          const { place, zone } = splitLocationLabel(label);
          return (
            <div className="mb-1.5 text-[11px] leading-snug text-white/65">
              {zone && (
                <div className="mb-0.5 flex items-center gap-1 font-semibold text-white/80">
                  <Icon name="underground" className="h-3 w-3 flex-none" strokeWidth={2.4} />
                  {zone}
                </div>
              )}
              <div>{place}</div>
            </div>
          );
        })()}
        <div className="truncate text-[12.5px] font-bold text-[#C98A6B]">{price}</div>
      </div>
    </button>
  );
}

// Only live developments are shown on this page - computed once at module
// scope since it doesn't depend on component state.
const LIVE_LOCATIONS = LOCATIONS.filter((p) => devById(p.id)?.status === "live");

// These developments' logo files are dark navy wordmarks, unlike everyone
// else's (already white/light) - unreadable against this page's dark pin
// fill and strip-tile scrim without forcing them white.
const PIN_LOGO_NEEDS_WHITE = new Set(["fitzwilliam-gate", "city-reach", "little-chalfont-park", "barnet", "dagenham-green"]);

// Quick region jump buttons under the strip - only the regions with enough
// of a live cluster on this map to make "zoom to it" worthwhile (unlike the
// full region list on the main page's filter, which also covers the
// one-or-two-development regions).
const REGION_QUICK_FILTERS = ["London", "Cambridge", "Oxford", "Bristol"];

export default function LocationsMap() {
  const { t } = useLanguage();
  const [selected, setSelected] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [openDev, setOpenDev] = useState<string | null>(null);
  const stripRef = useRef<HTMLDivElement | null>(null);
  const scrollStrip = (dir: 1 | -1) => stripRef.current?.scrollBy({ left: dir * 360, behavior: "smooth" });

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<mapboxgl.Map | null>(null);
  const markersRef = useRef<
    Record<
      string,
      {
        marker: mapboxgl.Marker;
        svgEl: SVGSVGElement;
        circleEl: SVGCircleElement;
        lineEl: SVGLineElement;
        dotEl: SVGCircleElement;
        contentEl: HTMLSpanElement;
        popupAnchorEl: HTMLDivElement;
      }
    >
  >({});
  // Flips true once markers exist, purely so the hover-preview portal below
  // (which reads markersRef, a ref - not itself a trigger for re-rendering)
  // has a reason to re-render and pick them up.
  const [markersReady, setMarkersReady] = useState(false);
  // React flags reading a ref's value during render as unsafe, so this
  // mirrors the hovered pin's own popup-anchor DOM node (read from
  // markersRef) into state from an effect instead of reading markersRef
  // directly in the JSX below.
  const [hoverAnchorEl, setHoverAnchorEl] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    setHoverAnchorEl(hovered ? (markersRef.current[hovered]?.popupAnchorEl ?? null) : null);
  }, [hovered, markersReady]);
  // Near a map edge, the hover PreviewCard's default position (centered
  // above the pin) can push it off-screen - clipped by the browser
  // viewport, not just the map. Rather than pan the map on every hover
  // (distracting, and the map's framing is otherwise deliberate), this
  // measures the card after it mounts and nudges it back into view:
  // flipping it below the pin when there's no room above, and shifting it
  // horizontally when it would overhang the left/right edge. Applied as
  // direct DOM mutations via refs (the same pattern the active-pin effect
  // below uses on the pin shape) rather than React state, since these are
  // purely cosmetic nudges to elements outside hovered/the ids this
  // re-renders on.
  const previewCardRef = useRef<HTMLDivElement | null>(null);
  const previewWrapRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!hovered) return;
    let cancelled = false;
    let raf = 0;
    Object.entries(markersRef.current).forEach(([id, { popupAnchorEl }]) => {
      if (id !== hovered) return;
      const anchorEl = popupAnchorEl;
      const card = previewCardRef.current;
      const wrap = previewWrapRef.current;
      if (!card || !wrap) return;
      // Reset to the default "above, centered" position first so a
      // flipped/shifted previous card doesn't flash in the wrong spot for
      // a frame while this one is being measured.
      anchorEl.style.transform = "translate(-50%, -100%)";
      wrap.style.transform = "";
      card.classList.remove("origin-top");
      card.classList.add("origin-bottom");
      raf = requestAnimationFrame(() => {
        if (cancelled) return;
        const rect = card.getBoundingClientRect();
        const margin = 12;
        const flipBelow = rect.top < margin;
        let shiftX = 0;
        if (rect.right > window.innerWidth - margin) shiftX -= rect.right - (window.innerWidth - margin);
        if (rect.left + shiftX < margin) shiftX += margin - (rect.left + shiftX);
        anchorEl.style.transform = flipBelow ? "translate(-50%, 28px)" : "translate(-50%, -100%)";
        wrap.style.transform = shiftX ? `translateX(${shiftX}px)` : "";
        if (flipBelow) {
          card.classList.remove("origin-bottom");
          card.classList.add("origin-top");
        }
      });
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
    };
    // hoverAnchorEl (not just hovered) is a dependency because the portal
    // this measures only mounts once it's set - one render after hovered
    // changes - so previewCardRef/previewWrapRef aren't populated yet on
    // the render where hovered itself changes.
  }, [hovered, hoverAnchorEl]);
  // Surfaced directly on the page (not just the console) so a non-technical
  // visitor - or whoever is debugging a deploy - can see exactly why the
  // basemap didn't render without needing DevTools.
  const [mapError, setMapError] = useState<string | null>(null);

  // Hover gives mouse users an instant at-pin glance; a tap/click opens the
  // full centered popover (DevModal) independently of hover, so touch users
  // (who never fire hover) still get the same result from a tap.
  const active = hovered ?? selected;
  const openPin = LIVE_LOCATIONS.find((p) => p.id === openDev) || null;
  const openDevData = openPin ? devById(openPin.id) : null;
  const selectedPin = LIVE_LOCATIONS.find((p) => p.id === selected) || null;

  // Selecting a pin (from the map, the strip, or the modal) also dives the
  // camera toward it - the whole point of a real map over the old
  // illustrated one is that a dense cluster can be zoomed into instead of
  // just visually overlapping.
  const select = (id: string) => {
    setSelected((cur) => (cur === id ? cur : id));
    const pin = LIVE_LOCATIONS.find((p) => p.id === id);
    const map = mapRef.current;
    if (pin && map) map.flyTo({ center: [pin.lng, pin.lat], zoom: Math.max(map.getZoom(), 12), duration: 700 });
  };

  // Jumping to a region deselects any single pin (its camera move would
  // otherwise fight this one) and fits the camera to every live pin in that
  // region - a single flyTo for a one-development region, the same
  // bounds-fit approach as the map's own initial framing otherwise.
  const [regionZoom, setRegionZoom] = useState<string>("all");
  const zoomToRegion = (region: string) => {
    setRegionZoom(region);
    setSelected(null);
    const map = mapRef.current;
    const container = mapContainerRef.current;
    if (!map || !container) return;
    const pins =
      region === "all" ? LIVE_LOCATIONS : LIVE_LOCATIONS.filter((p) => devById(p.id)?.region === region);
    if (!pins.length) return;
    if (pins.length === 1) {
      map.flyTo({ center: [pins[0].lng, pins[0].lat], zoom: 12, duration: 700 });
      return;
    }
    const bounds = new mapboxgl.LngLatBounds();
    pins.forEach((p) => bounds.extend([p.lng, p.lat]));
    const { width, height } = container.getBoundingClientRect();
    const padding = Math.max(8, Math.min(64, width / 4, height / 4));
    map.fitBounds(bounds, { padding, maxZoom: 12, duration: 700 });
  };

  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current || !MAPBOX_TOKEN) return;
    const map = new mapboxgl.Map({
      container: mapContainerRef.current,
      style: "mapbox://styles/mapbox/streets-v12",
      center: [-0.9, 51.9],
      zoom: 6.2,
    });
    map.addControl(new mapboxgl.NavigationControl({ showCompass: false }), "top-right");
    // Once the map has rendered successfully at least once, a later error
    // (e.g. one stray tile request failing on a pan/zoom - normal, usually
    // transient, and non-fatal on a live map) shouldn't park a permanent red
    // banner over an otherwise-working map. Only surface it visibly before
    // that first successful render, when it likely means the map never came
    // up at all - always still logged to the console either way.
    let hasLoadedOnce = false;
    map.on("load", () => {
      hasLoadedOnce = true;
    });
    map.on("error", (e) => {
      const msg = e?.error?.message || String(e?.error || e);
      if (!hasLoadedOnce) setMapError(msg);
      console.error("[Mapbox error]", e?.error || e);
    });

    // Pins are Mapbox's own native markers (plain DOM elements it
    // repositions itself on every camera move/zoom, continuously and
    // directly) rather than React-rendered elements kept in sync by
    // recomputing map.project() on every "move" event through React state -
    // that approach has reportedly left pins visibly desynced from the map
    // on at least one browser, in ways this sandbox's Chromium couldn't
    // reproduce to debug further. Letting Mapbox own positioning entirely,
    // the same way it owns its own attribution/zoom controls, removes that
    // whole class of bug rather than patching another guessed-at symptom.
    LIVE_LOCATIONS.forEach((pin) => {
      const d = devById(pin.id);
      if (!d) return;
      const status = statusMetaFor(d, t);
      const { el, svgEl, circleEl, lineEl, dotEl, contentEl, popupAnchorEl } = buildPinMarkerElement({
        ariaLabel: d.name,
        logo: resolveLogo(d.logo, d.name),
        initial: d.name.charAt(0),
        forceWhiteLogo: PIN_LOGO_NEEDS_WHITE.has(pin.id),
        onClick: () => select(pin.id),
        onMouseEnter: () => setHovered(pin.id),
        onMouseLeave: () => setHovered((cur) => (cur === pin.id ? null : cur)),
      });
      applyPinShape(svgEl, circleEl, lineEl, dotEl, PIN_SIZE_DEFAULT, status.dot);
      const marker = new mapboxgl.Marker({ element: el, anchor: "center", offset: [0, -pinTipOffset(PIN_SIZE_DEFAULT)] })
        .setLngLat([pin.lng, pin.lat])
        .addTo(map);
      markersRef.current[pin.id] = { marker, svgEl, circleEl, lineEl, dotEl, contentEl, popupAnchorEl };
    });
    setMarkersReady(true);

    // fitBounds needs the container's real, laid-out size - calling it right
    // after construction can catch the container still at 0 height (CSS
    // aspect-ratio not yet resolved), where any padding is "impossible" and
    // Mapbox logs a warning and leaves its camera transform broken, which
    // silently blocks all further tile rendering. So this only runs once the
    // container reports a real size (checked eagerly, then retried from the
    // resize observer below if it wasn't ready yet), with padding capped to
    // what that size can actually fit.
    let didFitBounds = false;
    const fitInitialBounds = () => {
      if (didFitBounds || !LIVE_LOCATIONS.length || !mapContainerRef.current) return;
      const { width, height } = mapContainerRef.current.getBoundingClientRect();
      if (width < 40 || height < 40) return;
      didFitBounds = true;
      const bounds = new mapboxgl.LngLatBounds();
      LIVE_LOCATIONS.forEach((p) => bounds.extend([p.lng, p.lat]));
      const padding = Math.max(8, Math.min(64, width / 4, height / 4));
      map.fitBounds(bounds, { padding, maxZoom: 11, duration: 0 });
    };
    fitInitialBounds();

    const resizeObserver = new ResizeObserver(() => {
      map.resize();
      fitInitialBounds();
    });
    resizeObserver.observe(mapContainerRef.current);

    mapRef.current = map;
    return () => {
      resizeObserver.disconnect();
      Object.values(markersRef.current).forEach(({ marker }) => marker.remove());
      markersRef.current = {};
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Reflects which pin is active (hovered/selected) on the marker badges
  // already built above - their own color/size/stacking, never the
  // Mapbox-owned outer marker element's position/transform.
  useEffect(() => {
    Object.entries(markersRef.current).forEach(([id, { marker, svgEl, circleEl, lineEl, dotEl, contentEl }]) => {
      const isActive = active === id;
      const size = isActive ? PIN_SIZE_ACTIVE : PIN_SIZE_DEFAULT;
      const d = devById(id);
      const color = isActive ? PIN_ACTIVE_COLOR : d ? statusMetaFor(d, t).dot : "#2E86D8";
      svgEl.style.filter = isActive ? PIN_SHADOW_ACTIVE : PIN_SHADOW_IDLE;
      applyPinShape(svgEl, circleEl, lineEl, dotEl, size, color);
      // Literal "h-[120px] w-[120px]"/"h-[92px] w-[92px]" strings (kept in
      // sync with PIN_SIZE_ACTIVE/PIN_SIZE_DEFAULT by hand) so Tailwind's
      // static class scanner can see them - it can't resolve a class name
      // built from an interpolated variable.
      contentEl.className = `absolute flex items-center justify-center overflow-hidden rounded-full transition-all duration-300 ease-[cubic-bezier(0.2,0.7,0.2,1)] ${
        isActive ? "h-[120px] w-[120px]" : "h-[92px] w-[92px]"
      }`;
      marker.setOffset([0, -pinTipOffset(size)]);
      marker.getElement().style.zIndex = isActive ? "50" : "0";
    });
  }, [active, t]);

  return (
    <div className="mx-auto w-full px-4 pb-5 pt-4 md:px-8 md:pb-6 md:pt-5" style={{ maxWidth: 1440 }}>
      {/* All-developments strip - doubles as the list of developments,
          since a sidebar list duplicating it added nothing the map doesn't
          already show. Kept visually unchanged (card size, logo fitting -
          both tuned carefully per logo) and only tightened the whitespace
          around it, so the strip and map fit together without scrolling on
          a typical viewport instead of needing the map scrolled into view
          separately. */}
      <div className="relative mb-5">
        <button
          type="button"
          aria-label="Scroll left"
          onClick={() => scrollStrip(-1)}
          className="absolute -left-5 z-10 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full text-white shadow-[0_8px_20px_rgba(15,32,39,0.4)] transition-transform hover:scale-110"
          style={{ top: 108, background: "#16313D" }}
        >
          <Icon name="chevronLeft" className="h-5 w-5" />
        </button>
        <button
          type="button"
          aria-label="Scroll right"
          onClick={() => scrollStrip(1)}
          className="absolute -right-5 z-10 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full text-white shadow-[0_8px_20px_rgba(15,32,39,0.4)] transition-transform hover:scale-110"
          style={{ top: 108, background: "#16313D" }}
        >
          <Icon name="chevronRight" className="h-5 w-5" />
        </button>
        <div ref={stripRef} className="hi-scroller flex snap-x snap-mandatory gap-4 overflow-x-auto pb-2">
          {LIVE_LOCATIONS.map((pin) => (
            <DevStripCard
              key={pin.id}
              pin={pin}
              active={active === pin.id}
              onSelect={() => select(pin.id)}
              onHover={setHovered}
            />
          ))}
        </div>
      </div>

      {/* Same pill look as the main page's region filter - jumping here
          drives the map below rather than filtering the strip, since every
          development is already shown above regardless of region. */}
      <div className="mb-5 flex flex-wrap gap-2">
        {["all", ...REGION_QUICK_FILTERS].map((r) => {
          const activeR = regionZoom === r;
          return (
            <button
              key={r}
              type="button"
              onClick={() => zoomToRegion(r)}
              className="hi-pill rounded-full px-5 py-2.5 text-sm font-semibold"
              style={{
                border: `1px solid ${activeR ? "#16313D" : "#D7DEE2"}`,
                background: activeR ? "#16313D" : "#fff",
                color: activeR ? "#fff" : "#28567A",
              }}
            >
              {r === "all" ? t("filter_all") : r}
            </button>
          );
        })}
      </div>

      {/* Classic padding-bottom-percentage aspect ratio (sized off this
          element's own width, not the newer `aspect-ratio` property -
          either works for this box itself). Shortened from 53.07% so the
          strip above and this map together fit inside a typical viewport
          without needing to scroll past the strip to see the whole map. */}
      <div className="relative w-full" style={{ paddingBottom: "38%", minHeight: 320 }}>
        <div
          ref={mapContainerRef}
          className="overflow-hidden rounded-[22px] border border-[#E3E9EC] bg-[#F0ECE6]"
          // Mapbox GL adds its own `mapboxgl-map` class to this exact element
          // once it mounts, and that class's own stylesheet sets
          // `position: relative` - overriding Tailwind's `absolute` utility
          // class (a plain CSS cascade/specificity fight, same-specificity
          // selectors, Mapbox's loads later) and silently making `inset-0`
          // inert, which collapsed this div to its 2px border-only height
          // with no visible background/border (confirmed live via measured
          // getBoundingClientRect: 1376x2). An inline style always wins
          // over any class, so set position/inset here instead.
          style={{ position: "absolute", inset: 0 }}
        />

        {!MAPBOX_TOKEN && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 rounded-[22px] border border-[#E3E9EC] bg-[#F5F5F7] p-8 text-center">
            <div className="text-[14px] font-semibold text-[#1F3A47]">Map unavailable</div>
            <div className="max-w-[320px] text-[13px] text-[#6E7B80]">
              Set the NEXT_PUBLIC_MAPBOX_TOKEN build secret to enable the live map.
            </div>
          </div>
        )}

        {mapError && (
          <div className="pointer-events-none absolute inset-x-3 top-3 z-[60] rounded-[10px] border border-[#E8A0A0] bg-[#FDECEC] px-3.5 py-2.5 text-[12.5px] font-medium text-[#8A2E2E] shadow-[0_6px_16px_rgba(0,0,0,0.15)]">
            Map error: {mapError}
          </div>
        )}

        {/* The hover PreviewCard portals into a DOM node that's a child of
            the hovered pin's own Mapbox marker element (built in the mount
            effect above), so it's carried along by Mapbox's own marker
            positioning automatically - no separate position syncing of our
            own needed, the same reasoning as the pins themselves. */}
        {hovered &&
          selected !== hovered &&
          hoverAnchorEl &&
          createPortal(
            <div ref={previewWrapRef} style={{ perspective: 800 }}>
              <PreviewCard
                pin={LIVE_LOCATIONS.find((p) => p.id === hovered)!}
                onOpen={setOpenDev}
                cardRef={previewCardRef}
              />
            </div>,
            hoverAnchorEl
          )}

        {selectedPin && <DevModal pin={selectedPin} onClose={() => setSelected(null)} onOpen={setOpenDev} />}
      </div>

      {/* Hill shell for external vendor experiences - keeps the buyer on
          hill-intl.com (persistent back bar) instead of handing the
          presentation over to another host's address bar/navigation. */}
      {openPin && openDevData && (
        <div className="fixed inset-0 z-[200] flex flex-col bg-white">
          <div
            className="flex flex-none items-center gap-4 px-5 py-4 shadow-[0_4px_16px_rgba(0,0,0,0.15)]"
            style={{ background: "rgba(18,34,45,0.96)", backdropFilter: "blur(14px)" }}
          >
            <button
              type="button"
              onClick={() => setOpenDev(null)}
              className="hi-pill inline-flex flex-none items-center gap-2 rounded-full border border-white/25 bg-white/8 px-4 py-2 text-[13.5px] font-semibold text-white"
            >
              <Icon name="arrowRight" className="h-3.5 w-3.5 rotate-180" />
              Back to all locations
            </button>
            <span className="truncate text-[15px] font-bold text-white">{openDevData.name}</span>
          </div>
          <iframe src={openPin.href} title={openDevData.name} className="w-full flex-1 border-none" />
        </div>
      )}
    </div>
  );
}
