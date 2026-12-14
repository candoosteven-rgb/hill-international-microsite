"use client";

import { useEffect, useRef, useState } from "react";
import Reveal from "@/components/Reveal";
import { resolveImage } from "@/lib/image";

// English-only, like the rest of this unlisted page's chrome ("Map
// unavailable", "Scroll up") - this is a plain marketing recap, not
// development data, so it doesn't go through the tc()/t() dictionaries.
const STATS: { end: number; decimals?: number; prefix?: string; suffix?: string; label: string }[] = [
  { end: 32000, label: "Homes in our development pipeline" },
  { end: 1.16, decimals: 2, prefix: "£", suffix: "bn", label: "Revenue 2025–2026" },
  { end: 500, suffix: "+", label: "Awards won" },
  { end: 10, prefix: "Top ", label: "UK housebuilder" },
  { end: 3, suffix: " Time", label: "What House? Housebuilder of the Year" },
  { end: 5, suffix: " Star", label: "Housebuilder for the 9th consecutive year" },
  { end: 4.9, decimals: 1, suffix: " Stars", label: "On Trustpilot" },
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
      <div className="mx-auto max-w-[1100px] rounded-[18px] px-6 py-12 sm:px-12 md:py-16" style={{ background: "#F7F5F2" }}>
        <Reveal className="max-w-[640px]">
          <span className="hi-eyebrow mb-5 block text-[#C98A6B]">Created for living</span>
          <h2
            className="font-bold text-[#16313D]"
            style={{ fontSize: "clamp(30px,3.6vw,46px)", lineHeight: 1.04, letterSpacing: "-0.035em" }}
          >
            Why choose Hill?
          </h2>
          <p className="mt-5 text-[16px] leading-relaxed text-[#5C6B71]">
            The Hill Group is a Top 10 UK housebuilder* and one of the leading developers in London, the Home
            Counties, and the South of England. The company is renowned for its partnership ethos, specialising in
            the building of distinctive new places and communities where people aspire to live, work, and
            socialise.
          </p>
        </Reveal>

        <Reveal delay={1}>
          <div
            ref={statsRef}
            className="mt-11 grid grid-cols-2 gap-x-8 gap-y-8 border-t border-[#E3DED5] pt-10 sm:grid-cols-4"
          >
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
                    style={{ fontSize: "clamp(22px,2.6vw,30px)", fontVariantNumeric: "tabular-nums" }}
                  >
                    {value}
                  </div>
                  <div className="mt-2 text-[13px] uppercase leading-snug tracking-wide text-[#8A969B]">
                    {s.label}
                  </div>
                </div>
              );
            })}
          </div>
        </Reveal>

        <div className="mx-auto mt-11 h-px w-full" style={{ background: "#E3DED5" }} />

        <Reveal delay={2} className="mt-9 flex flex-wrap items-center gap-x-10 gap-y-6">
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
