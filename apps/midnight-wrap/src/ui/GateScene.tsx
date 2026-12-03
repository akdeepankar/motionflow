/**
 * The animated picture behind the entrance. One layer holds the parlour picture and everything
 * that moves on it, and that layer covers the screen at the picture's own 16:9 shape, so a glow
 * set at a spot of the picture stays on that spot at any window size.
 *
 * What moves: a slow drift and zoom of the whole picture, flickering candle and pumpkin light,
 * the moon's glow breathing, mist sliding past the window and along the floor, bats crossing the
 * moon and a few embers rising. Everything is decoration and is hidden from screen readers.
 * With reduced motion turned on, the picture stands still.
 */

/** A light at a spot of the picture, in percent from its left and top. */
interface Glow {
  x: number;
  y: number;
  size: number;
  /** Seconds, so no two lights flicker in step. */
  delay: number;
  kind: "candle" | "pumpkin";
}

const GLOWS: readonly Glow[] = [
  { x: 7.1, y: 52, size: 9, delay: 0, kind: "candle" },
  { x: 11.6, y: 43, size: 11, delay: 0.7, kind: "candle" },
  { x: 36.9, y: 49, size: 9, delay: 1.3, kind: "candle" },
  { x: 43.4, y: 56, size: 8, delay: 0.4, kind: "candle" },
  { x: 4, y: 76, size: 12, delay: 0.9, kind: "pumpkin" },
  { x: 39.8, y: 68, size: 12, delay: 1.8, kind: "pumpkin" },
  { x: 45.6, y: 71, size: 12, delay: 0.2, kind: "pumpkin" },
];

/** Bats crossing the moon: start height in percent, size in px, seconds per crossing, delay. */
const BATS: readonly { y: number; size: number; duration: number; delay: number }[] = [
  { y: 18, size: 26, duration: 14, delay: 0 },
  { y: 28, size: 18, duration: 18, delay: 5 },
  { y: 12, size: 14, duration: 22, delay: 9 },
];

const EMBERS = [8, 14, 34, 41, 47] as const;

function Bat({ size }: { size: number }) {
  return (
    <svg viewBox="0 0 64 32" width={size} height={size / 2} className="gate-bat__body">
      <path
        className="gate-bat__wing gate-bat__wing--l"
        d="M32 14 C26 6 16 4 4 8 C10 10 12 14 10 18 C16 15 20 17 22 22 C25 18 29 17 32 18 Z"
      />
      <path
        className="gate-bat__wing gate-bat__wing--r"
        d="M32 14 C38 6 48 4 60 8 C54 10 52 14 54 18 C48 15 44 17 42 22 C39 18 35 17 32 18 Z"
      />
      <ellipse cx="32" cy="16" rx="3.2" ry="4.6" />
    </svg>
  );
}

export function GateScene() {
  return (
    <div className="gate-scene" aria-hidden="true">
      <div className="gate-scene__art">
        <div className="gate-scene__pan">
          <div className="gate-scene__picture" />
          <div className="gate-scene__moon" />
          <div className="gate-scene__window-mist" />
          {GLOWS.map((g, i) => (
            <span
              key={i}
              className={`gate-glow gate-glow--${g.kind}`}
              style={{ left: `${g.x}%`, top: `${g.y}%`, width: `${g.size}%`, animationDelay: `${-g.delay}s` }}
            />
          ))}
          {BATS.map((b, i) => (
            <span
              key={i}
              className="gate-bat"
              style={{ top: `${b.y}%`, animationDuration: `${b.duration}s`, animationDelay: `${b.delay}s` }}
            >
              <Bat size={b.size} />
            </span>
          ))}
          {EMBERS.map((x, i) => (
            <span key={i} className="gate-ember" style={{ left: `${x}%`, animationDelay: `${i * 1.7}s` }} />
          ))}
        </div>
      </div>
      <div className="gate-scene__floor-mist" />
      <div className="gate-scene__shade" />
    </div>
  );
}
