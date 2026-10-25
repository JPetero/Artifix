import type { StudioArt as Variant } from "@/lib/studios/registry"
import { cn } from "@/lib/utils"

/**
 * Our own SVG art for the studios (decision 13.32): the fallback while the
 * studio has no showcase media (decision 13.34). Decorative: hidden from
 * assistive tech.
 * `uid` keeps gradient ids unique when one variant renders twice on a page.
 */
export function StudioArt({
  variant,
  uid,
  className,
}: {
  variant: Variant
  uid: string
  className?: string
}) {
  const id = (name: string) => `studio-${variant}-${uid}-${name}`
  const paint = (name: string) => `url(#${id(name)})`
  return (
    <svg
      viewBox="0 0 320 200"
      aria-hidden
      focusable="false"
      preserveAspectRatio="xMidYMid slice"
      className={cn("block size-full", className)}
    >
      <defs>
        <linearGradient id={id("bg")} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={BG[variant][0]} />
          <stop offset="1" stopColor={BG[variant][1]} />
        </linearGradient>
        <radialGradient id={id("glow")} cx="0.7" cy="0.3" r="0.7">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.22" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="320" height="200" fill={paint("bg")} />
      <rect width="320" height="200" fill={paint("glow")} />
      {variant === "director" ? <Director /> : null}
      {variant === "ads" ? <Ads /> : null}
      {variant === "persona" ? <Persona /> : null}
      {variant === "roll" ? <Roll /> : null}
      {variant === "recast" ? <Recast /> : null}
    </svg>
  )
}

const BG: Record<Variant, [string, string]> = {
  director: ["#3a2410", "#0d0a08"],
  ads: ["#4a1036", "#120812"],
  persona: ["#24124a", "#0a0814"],
  roll: ["#0e3a3a", "#071212"],
  recast: ["#103048", "#0a0c14"],
}

const LINE = { fill: "none", stroke: "#ffffff", strokeOpacity: 0.8 }

function Director() {
  return (
    <g>
      {/* Viewfinder frame with corner marks. */}
      <rect
        x="44"
        y="36"
        width="232"
        height="128"
        rx="6"
        {...LINE}
        strokeOpacity={0.25}
      />
      <path
        d="M44 60V36h24M252 36h24v24M276 140v24h-24M68 164H44v-24"
        {...LINE}
        strokeWidth="3"
      />
      {/* Aperture. */}
      <circle cx="160" cy="100" r="38" {...LINE} strokeWidth="2" />
      {[0, 60, 120, 180, 240, 300].map((angle) => (
        <path
          key={angle}
          d="M160 62 L176 92"
          {...LINE}
          strokeWidth="2"
          transform={`rotate(${angle} 160 100)`}
        />
      ))}
      <circle cx="160" cy="100" r="12" fill="#ffb24d" fillOpacity="0.85" />
      <circle cx="66" cy="54" r="5" fill="#ff4d4d" />
      <rect
        x="230"
        y="146"
        width="34"
        height="6"
        rx="3"
        fill="#ffffff"
        fillOpacity="0.35"
      />
    </g>
  )
}

function Ads() {
  const card = (x: number, y: number, r: number, accent: string) => (
    <g transform={`rotate(${r} ${x + 52} ${y + 66})`}>
      <rect
        x={x}
        y={y}
        width="104"
        height="132"
        rx="10"
        fill="#ffffff"
        fillOpacity="0.1"
        stroke="#ffffff"
        strokeOpacity="0.35"
      />
      <rect
        x={x + 12}
        y={y + 12}
        width="80"
        height="62"
        rx="6"
        fill={accent}
        fillOpacity="0.8"
      />
      <rect
        x={x + 12}
        y={y + 86}
        width="64"
        height="8"
        rx="4"
        fill="#ffffff"
        fillOpacity="0.8"
      />
      <rect
        x={x + 12}
        y={y + 100}
        width="44"
        height="6"
        rx="3"
        fill="#ffffff"
        fillOpacity="0.4"
      />
      <rect
        x={x + 12}
        y={y + 114}
        width="34"
        height="10"
        rx="5"
        fill="#ffffff"
      />
    </g>
  )
  return (
    <g>
      {card(56, 40, -10, "#ff7a45")}
      {card(108, 34, 0, "#ff3d8b")}
      {card(160, 40, 10, "#ffc24d")}
    </g>
  )
}

function Persona() {
  return (
    <g>
      <circle
        cx="118"
        cy="100"
        r="62"
        fill="#ffffff"
        fillOpacity="0.06"
        stroke="#ffffff"
        strokeOpacity="0.3"
      />
      <circle cx="118" cy="84" r="22" fill="#b79bff" fillOpacity="0.9" />
      <path
        d="M78 146c6-26 22-38 40-38s34 12 40 38"
        fill="#b79bff"
        fillOpacity="0.9"
      />
      {[0, 1, 2].map((row) => (
        <g key={row}>
          <rect
            x="204"
            y={44 + row * 40}
            width="32"
            height="32"
            rx="6"
            fill="#ffffff"
            fillOpacity="0.12"
          />
          <rect
            x="242"
            y={44 + row * 40}
            width="32"
            height="32"
            rx="6"
            fill="#ffffff"
            fillOpacity={row === 1 ? 0.3 : 0.12}
          />
          <circle
            cx="220"
            cy={56 + row * 40}
            r="6"
            fill="#b79bff"
            fillOpacity="0.8"
          />
          <circle
            cx="258"
            cy={56 + row * 40}
            r="6"
            fill="#b79bff"
            fillOpacity="0.8"
          />
        </g>
      ))}
    </g>
  )
}

function Roll() {
  const photo = (x: number, y: number, r: number, sky: string) => (
    <g transform={`rotate(${r} ${x + 46} ${y + 56})`}>
      <rect x={x} y={y} width="92" height="112" rx="4" fill="#f4f1ea" />
      <rect x={x + 8} y={y + 8} width="76" height="76" fill={sky} />
      <circle cx={x + 46} cy={y + 52} r="12" fill="#1c2a2a" fillOpacity="0.8" />
      <path
        d={`M${x + 26} ${y + 84}c4-14 12-20 20-20s16 6 20 20`}
        fill="#1c2a2a"
        fillOpacity="0.8"
      />
    </g>
  )
  return (
    <g>
      {photo(70, 48, -14, "#5fd1c1")}
      {photo(114, 40, -2, "#f7b267")}
      {photo(158, 46, 11, "#8fb8ff")}
    </g>
  )
}

function Recast() {
  const frame = (x: number, fill: string) => (
    <g>
      <rect
        x={x}
        y="62"
        width="84"
        height="76"
        rx="4"
        fill={fill}
        fillOpacity="0.85"
      />
      <circle cx={x + 42} cy="92" r="11" fill="#0a0c14" fillOpacity="0.75" />
      <path
        d={`M${x + 24} 138c4-16 10-22 18-22s14 6 18 22`}
        fill="#0a0c14"
        fillOpacity="0.75"
      />
    </g>
  )
  return (
    <g>
      <rect
        x="28"
        y="48"
        width="264"
        height="104"
        rx="8"
        fill="#000000"
        fillOpacity="0.45"
      />
      {Array.from({ length: 12 }, (_, n) => (
        <g key={n}>
          <rect
            x={36 + n * 22}
            y="52"
            width="12"
            height="6"
            rx="1.5"
            fill="#ffffff"
            fillOpacity="0.5"
          />
          <rect
            x={36 + n * 22}
            y="142"
            width="12"
            height="6"
            rx="1.5"
            fill="#ffffff"
            fillOpacity="0.5"
          />
        </g>
      ))}
      {frame(48, "#5aa9ff")}
      {frame(188, "#ff9d4d")}
      <path
        d="M144 88h30m-8-8 8 8-8 8M174 112h-30m8-8-8 8 8 8"
        {...LINE}
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </g>
  )
}
