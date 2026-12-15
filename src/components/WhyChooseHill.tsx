"use client";

import { useEffect, useRef, useState } from "react";
import Reveal from "@/components/Reveal";
import { resolveImage } from "@/lib/image";

// English-only, like the rest of this unlisted page's chrome ("Map
// unavailable", "Scroll up") - this is a plain marketing recap, not
// development data, so it doesn't go through the tc()/t() dictionaries.
// Content mirrors the homepage's own About section (and the live
// hill-intl.com "Foundations you can lean on" block it's drawn from) -
// same real stats and founder quote - just re-titled "Why choose Hill?",
// set on a light background instead of that section's black one, and
// with a fuller founding synopsis (facts from hill.co.uk/corporate/about-hill).
// A second row of pipeline/scale stats follows the four real ones.
const STATS: { end: number; decimals?: number; prefix?: string; suffix?: string; label: string }[] = [
  { end: 2, suffix: "nd", label: "Largest privately owned house builder in the UK" },
  { end: 3, suffix: "×", label: "WhatHouse? Housebuilder of the Year" },
  { end: 500, suffix: "+", label: "Industry awards for quality and service" },
  { end: 1, prefix: "#", label: "Rated the UK's #1 house builder on Trustpilot" },
  { end: 32000, label: "Homes in our development pipeline" },
  { end: 1.16, decimals: 2, prefix: "£", suffix: "bn", label: "Revenue 2025–2026" },
  { end: 500, suffix: "+", label: "Awards won" },
  { end: 10, prefix: "Top ", label: "UK housebuilder" },
];

// Same count-up-on-scroll-into-view pattern as Trust.tsx's own stats row
// (1.1s, cubic ease-out), jumping straight to the final values for anyone
// who prefers reduced motion.
function useCountUp() {
  const ref = useRef<HTMLDivElement>(null);
  const [prog, setProg] = useState(() =>
    typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? 1 : 0
  );

  useEffect(() => {
    const el = ref.current;
    if (!el || prog === 1) return;

    const start = () => {
      const t0 = performance.now();
      const dur = 1100;
      const tick = (now: number) => {
        const p = Math.min(1, (now - t0) / dur);
        setProg(1 - Math.pow(1 - p, 3));
        if (p < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    };

    if (!("IntersectionObserver" in window)) {
      start();
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            io.disconnect();
            start();
          }
        });
      },
      { threshold: 0.4 }
    );
    io.observe(el);
    return () => io.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return { ref, prog };
}

export default function WhyChooseHill() {
  const { ref: statsRef, prog } = useCountUp();

  return (
    <div className="mx-auto w-full px-4 pb-20 pt-4 md:px-8" style={{ maxWidth: 1440 }}>
      <div
        className="mx-auto max-w-[1040px] rounded-[18px] px-6 py-12 text-center sm:px-16 md:py-16"
        style={{ background: "#F7F5F2" }}
      >
        <Reveal>
          <span className="hi-eyebrow mb-3.5 block text-[#C98A6B]">Created for living</span>
          <h2
            className="mx-auto font-bold text-[#16313D]"
            style={{ fontSize: "clamp(30px,3.6vw,46px)", lineHeight: 1.05, letterSpacing: "-0.035em" }}
          >
            Why choose Hill?
          </h2>
          <p className="mx-auto mt-4 max-w-[600px] text-[16px] leading-relaxed text-[#5C6B71]">
            Andy Hill OBE founded The Hill Group in 1999, bringing 20 years of industry experience to a business
            built on one simple idea: put people and quality first. More than 26 years on, Hill has grown into the
            UK&apos;s second largest privately owned housebuilder, building award-winning new homes and sustainable
            communities across London, the Home Counties and the South of England.
          </p>
          <p className="mx-auto mt-4 max-w-[600px] text-[16px] leading-relaxed text-[#5C6B71]">
            Still family-run today, with sons Greg and Tom now alongside him on the executive board, Hill remains
            led by people who know what it takes to deliver at scale &ndash; and care about doing it right.
          </p>
          <p className="mx-auto mt-4 max-w-[600px] text-[16px] leading-relaxed text-[#5C6B71]">
            Today, Hill&apos;s development pipeline exceeds 32,000 homes, backed by a contracting pipeline above
            &pound;4.8bn. The business remains focused on zero-carbon-ready homes, creating local social value, and
            modular homelessness initiatives such as Foundation 200 and SoloHaus.
          </p>
        </Reveal>

        <Reveal
          delay={1}
          className="mx-auto mt-10 flex max-w-[620px] flex-col items-center gap-6 text-center sm:flex-row sm:text-left"
        >
          <div className="h-[104px] w-[104px] flex-none overflow-hidden rounded-full">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={resolveImage("uploads/andy-hill-obe-portrait.webp", "Andy Hill OBE")}
              alt="Andy Hill OBE, founder and Group Chief Executive"
              loading="lazy"
              className="h-full w-full object-cover"
            />
          </div>
          <div>
            <p className="text-[18px] font-semibold leading-snug tracking-tight text-[#16313D]">
              &ldquo;It&apos;s my name above the door, and that&apos;s why quality is so important to me. It&apos;s
              as simple as that.&rdquo;
            </p>
            <p className="mt-3 text-[13.5px] text-[#C98A6B]">Andy Hill OBE, founder and Group Chief Executive</p>
          </div>
        </Reveal>

        <Reveal delay={1} className="mx-auto mt-9">
          <div className="h-[220px] overflow-hidden rounded-[18px] md:h-[300px]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={resolveImage("uploads/number-92-dining-kitchen.jpg.webp", "Hill International")}
              alt="Hill International development"
              loading="lazy"
              className="h-full w-full object-cover"
            />
          </div>
        </Reveal>

        <Reveal delay={2} className="mx-auto mt-10">
          <div ref={statsRef} className="grid grid-cols-2 gap-x-8 gap-y-8 sm:grid-cols-4">
            {STATS.map((s) => {
              const n = s.end * prog;
              const value =
                (s.prefix ?? "") +
                (s.decimals ? n.toFixed(s.decimals) : Math.round(n).toLocaleString("en-GB")) +
                (s.suffix ?? "");
              return (
                <div key={s.label}>
                  <div
                    className="font-bold tracking-tight text-[#16313D]"
                    style={{ fontSize: "clamp(26px,3vw,34px)", fontVariantNumeric: "tabular-nums" }}
                  >
                    {value}
                  </div>
                  <div className="mx-auto mt-2 max-w-[190px] text-[12.5px] leading-snug text-[#8A969B]">
                    {s.label}
                  </div>
                </div>
              );
            })}
          </div>
        </Reveal>

        <div className="mx-auto mt-11 h-px w-full max-w-[640px]" style={{ background: "#E3DED5" }} />

        <Reveal delay={2} className="mx-auto mt-9 flex flex-wrap items-center justify-center gap-x-10 gap-y-6">
          {(
            [
              ["uploads/whathouse-award.png", "WhatHouse? Awards", "h-16"],
              ["uploads/hbf-award.png", "Home Builders Federation 5-star rating", "h-16"],
              ["uploads/trustpilot-49.png", "Trustpilot 4.9 rating", "h-10"],
            ] as const
          ).map(([src, alt, size]) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={src}
              src={resolveImage(src, alt)}
              alt={alt}
              loading="lazy"
              className={`${size} w-auto object-contain`}
            />
          ))}
        </Reveal>
      </div>
    </div>
  );
}
