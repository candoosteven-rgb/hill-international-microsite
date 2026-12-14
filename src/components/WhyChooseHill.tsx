import { resolveImage } from "@/lib/image";

// English-only, like the rest of this unlisted page's chrome ("Map
// unavailable", "Scroll up") - this is a plain marketing recap, not
// development data, so it doesn't go through the tc()/t() dictionaries.
const STATS: { num: string; label: string }[] = [
  { num: "32,000", label: "Homes in our development pipeline" },
  { num: "£1.16bn", label: "Revenue 2025–2026" },
  { num: "500+", label: "Awards won" },
  { num: "Top 10", label: "UK housebuilder" },
  { num: "3 Time", label: "What House? Housebuilder of the Year" },
  { num: "5 Star", label: "Housebuilder for the 9th consecutive year" },
  { num: "4.9 Stars", label: "On Trustpilot" },
];

const CORNERS = [
  "left-5 top-5 border-l border-t",
  "right-5 top-5 border-r border-t",
  "left-5 bottom-5 border-l border-b",
  "right-5 bottom-5 border-r border-b",
];

export default function WhyChooseHill() {
  return (
    <div className="mx-auto w-full px-4 pb-10 md:px-8" style={{ maxWidth: 1440 }}>
      <div
        className="relative mx-auto max-w-[860px] overflow-hidden rounded-[18px] px-6 py-12 text-center sm:px-16"
        style={{ background: "#16313D" }}
      >
        {CORNERS.map((pos) => (
          <div key={pos} className={`absolute h-5 w-5 ${pos}`} style={{ borderColor: "rgba(201,138,107,0.5)" }} />
        ))}

        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={resolveImage("uploads/hill-logo-transparent.png", "Hill International")}
          alt="Hill International"
          loading="lazy"
          className="mx-auto h-9 w-auto"
        />
        <div className="mt-2.5 text-[11.5px] font-medium tracking-[0.2em] text-[#6FA8D6]">CREATED FOR LIVING</div>

        <p className="mx-auto mt-9 max-w-[580px] text-[14.5px] leading-relaxed text-white/75">
          The Hill Group is a Top 10 UK housebuilder* and one of the leading developers in London, the Home
          Counties, and the South of England.
        </p>
        <p className="mx-auto mt-4 max-w-[580px] text-[14.5px] leading-relaxed text-white/75">
          The company is renowned for its partnership ethos, specialising in the building of distinctive new
          places and communities where people aspire to live, work, and socialise.
        </p>

        <div className="mx-auto mt-10 flex items-center justify-center gap-4">
          <span className="h-px w-10" style={{ background: "rgba(201,138,107,0.5)" }} />
          <h3 className="text-[15px] font-bold uppercase tracking-[0.15em] text-[#C98A6B]">Why choose Hill?</h3>
          <span className="h-px w-10" style={{ background: "rgba(201,138,107,0.5)" }} />
        </div>

        <div className="mx-auto mt-10 grid max-w-[520px] grid-cols-2 gap-x-10 gap-y-7">
          {STATS.map((s, i) => (
            <div key={s.num} className={i === STATS.length - 1 ? "col-span-2" : ""}>
              <div className="text-[26px] font-bold tracking-tight text-[#C98A6B]">{s.num}</div>
              <div className="mx-auto mt-1.5 max-w-[190px] text-[11.5px] uppercase leading-snug tracking-wide text-white/60">
                {s.label}
              </div>
            </div>
          ))}
        </div>

        <div className="mx-auto mt-11 h-px w-full max-w-[420px]" style={{ background: "rgba(255,255,255,0.15)" }} />

        <div className="mx-auto mt-9 flex flex-wrap items-center justify-center gap-x-10 gap-y-6">
          {(
            [
              ["uploads/whathouse-award-white.png", "WhatHouse? Awards", "h-16"],
              ["uploads/hbf-award-white.png", "Home Builders Federation 5-star rating", "h-16"],
              ["uploads/trustpilot-white.png", "Trustpilot 4.9 rating", "h-10"],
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
        </div>
      </div>
    </div>
  );
}
