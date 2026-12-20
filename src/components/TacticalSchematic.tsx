/**
 * Landing-page decorative tactical map. Not connected to the live game;
 * it echoes the reference sketch (blue/red/yellow blocks, stars, arrows, burst).
 */

const X0 = 32;
const Y0 = 28;
const CW = 75.5;
const CH = 33.5;
const COLS = 'ABCDEFGHIJK';
const ROWS = 7;

const cx = (c: number) => X0 + (c + 0.5) * CW;
const cy = (r: number) => Y0 + (r + 0.5) * CH;

function isFog(c: number, r: number): boolean {
  if (r <= 2) return c >= 6;
  if (r === 3) return c >= 7;
  if (r === 4) return c >= 6;
  if (r === 5) return c >= 7;
  return c >= 6;
}

const BLUE = [
  { c: 1, r: 3, t: '团' },
  { c: 2, r: 3, t: '师' },
  { c: 2, r: 4, t: '营' },
  { c: 3, r: 3, t: '营' },
  { c: 3, r: 4, t: '营' },
  { c: 2, r: 5, t: '排' },
];
const RED = [
  { c: 5, r: 1, t: '营' },
  { c: 6, r: 3, t: '营' },
  { c: 7, r: 4, t: '排' },
];
const UNKNOWN = [
  { c: 6, r: 2 },
  { c: 8, r: 3 },
];

function StarShape({ x, y, outer, inner, fill, stroke, className }: { x: number; y: number; outer: number; inner: number; fill: string; stroke?: string; className?: string }) {
  const points: string[] = [];
  for (let i = 0; i < 10; i += 1) {
    const radius = i % 2 === 0 ? outer : inner;
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    points.push(`${(x + Math.cos(angle) * radius).toFixed(2)},${(y + Math.sin(angle) * radius).toFixed(2)}`);
  }
  return <polygon points={points.join(' ')} fill={fill} stroke={stroke} strokeWidth={stroke ? 1 : 0} className={className} />;
}

export function TacticalSchematic() {
  return (
    <div className="schematic" aria-hidden="true">
      <div className="schematic__head">
        <div className="schematic__title">
          <span className="live-dot" />
          <span>战场态势</span>
          <span className="schematic__en">LIVE TACTICAL FEED</span>
        </div>
        <div className="schematic__legend">
          <span><i className="lg-dot lg-dot--blue" />我方</span>
          <span><i className="lg-dot lg-dot--red" />接触</span>
          <span><i className="lg-dot lg-dot--amber" />未确认</span>
        </div>
      </div>
      <div className="schematic__canvas">
        <svg viewBox="0 0 880 280" preserveAspectRatio="xMidYMid meet" role="presentation">
          <defs>
            <pattern id="fogHatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <line x1="0" y1="0" x2="0" y2="7" stroke="#6bdceb" strokeWidth="1" opacity=".16" />
            </pattern>
            <marker id="arrowInk" viewBox="0 0 10 10" refX="8.4" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M0 0L10 5L0 10L2.4 5z" fill="#0f262d" />
            </marker>
            <marker id="arrowRed" viewBox="0 0 10 10" refX="8.4" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M0 0L10 5L0 10L2.4 5z" fill="#d84532" />
            </marker>
            <marker id="arrowAmber" viewBox="0 0 10 10" refX="8.4" refY="5" markerWidth="6.4" markerHeight="6.4" orient="auto-start-reverse">
              <path d="M0 0L10 5L0 10L2.4 5z" fill="#e9b33c" />
            </marker>
            <filter id="softGlow" x="-50%" y="-50%" width="200%" height="200%">
              <feGaussianBlur stdDeviation="3.5" result="b" />
              <feMerge>
                <feMergeNode in="b" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {/* base map */}
          <rect x={X0} y={Y0} width={CW * 11} height={CH * 7} fill="#f7f2e5" />
          <rect x={X0} y={Y0} width={CW * 11} height={CH * 7} fill="none" stroke="#0f262d" strokeWidth="1.4" />

          {/* fog cells */}
          {Array.from({ length: ROWS }).map((_, r) =>
            Array.from({ length: 11 }).map((_, c) =>
              isFog(c, r) ? (
                <g key={`fog-${c}-${r}`}>
                  <rect x={X0 + c * CW} y={Y0 + r * CH} width={CW} height={CH} fill="#0f2b33" />
                  <rect x={X0 + c * CW} y={Y0 + r * CH} width={CW} height={CH} fill="url(#fogHatch)" />
                </g>
              ) : null,
            ),
          )}

          {/* grid */}
          {Array.from({ length: 12 }).map((_, i) => {
            const x = X0 + i * CW;
            const onFog = i > 0 && i < 11 && isFog(i, 3);
            return (
              <line
                key={`v-${i}`}
                x1={x}
                y1={Y0}
                x2={x}
                y2={Y0 + CH * 7}
                stroke={onFog ? '#6bdceb' : '#0f262d'}
                strokeWidth=".7"
                opacity={onFog ? 0.16 : 0.16}
              />
            );
          })}
          {Array.from({ length: 8 }).map((_, i) => {
            const y = Y0 + i * CH;
            return <line key={`h-${i}`} x1={X0} y1={y} x2={X0 + CW * 11} y2={y} stroke="#0f262d" strokeWidth=".7" opacity=".16" />;
          })}

          {/* coordinate rulers */}
          {Array.from({ length: 11 }).map((_, c) => (
            <text
              key={`col-${c}`}
              x={cx(c)}
              y={Y0 - 8}
              textAnchor="middle"
              fontSize="9.5"
              fontFamily="Bahnschrift, sans-serif"
              fontWeight="600"
              fill="#0f262d"
              opacity=".72"
            >
              {COLS[c]}
            </text>
          ))}
          {Array.from({ length: 7 }).map((_, r) => (
            <text
              key={`row-${r}`}
              x={X0 - 14}
              y={cy(r) + 3.4}
              textAnchor="middle"
              fontSize="9.5"
              fontFamily="Bahnschrift, sans-serif"
              fontWeight="600"
              fill="#0f262d"
              opacity=".72"
            >
              {r + 1}
            </text>
          ))}

          {/* arrows */}
          <path
            className="schematic-arrow schematic-arrow--ink"
            d={`M ${cx(3) + 13} ${cy(3)} C ${cx(3) + 50} ${cy(3) - 10}, ${cx(5) - 56} ${cy(3) - 6}, ${cx(5) - 15} ${cy(3)}`}
            fill="none"
            stroke="#0f262d"
            strokeWidth="2.1"
            markerEnd="url(#arrowInk)"
          />
          <path
            className="schematic-arrow schematic-arrow--ink"
            d={`M ${cx(3) + 12} ${cy(4) + 2} C ${cx(4) + 34} ${cy(4) + 12}, ${cx(5) + 30} ${cy(4) - 10}, ${cx(6) - 15} ${cy(3) + 9}`}
            fill="none"
            stroke="#0f262d"
            strokeWidth="2.1"
            markerEnd="url(#arrowInk)"
          />
          <path
            className="schematic-arrow schematic-arrow--red"
            d={`M ${cx(7) - 14} ${cy(4) - 1} C ${cx(6) + 26} ${cy(4) - 2}, ${cx(6) + 14} ${cy(3) + 12}, ${cx(5) + 17} ${cy(3) + 6}`}
            fill="none"
            stroke="#d84532"
            strokeWidth="2.4"
            markerEnd="url(#arrowRed)"
          />
          <path
            className="schematic-arrow schematic-arrow--amber"
            d={`M ${cx(6) - 4} ${cy(2) + 13} L ${cx(5) + 19} ${cy(3) - 9}`}
            fill="none"
            stroke="#e9b33c"
            strokeWidth="1.9"
            strokeDasharray="5 4"
            markerEnd="url(#arrowAmber)"
          />

          {/* stars (bases) */}
          <g filter="url(#softGlow)">
            <StarShape x={cx(1)} y={cy(5)} outer={16} inner={6.8} fill="#1779c8" stroke="#0a1f27" />
            <StarShape x={cx(9)} y={cy(0)} outer={15} inner={6.4} fill="#d84532" stroke="#0a1f27" />
          </g>

          {/* blue units */}
          {BLUE.map((u) => (
            <g key={`b-${u.c}-${u.r}`}>
              <rect x={cx(u.c) - 11.5} y={cy(u.r) - 11.5} width={23} height={23} rx="2.5" fill="#1779c8" stroke="#071b22" strokeWidth="1.3" />
              <text x={cx(u.c)} y={cy(u.r) + 4} textAnchor="middle" fontSize="12" fontWeight="700" fill="#f8f4e9" fontFamily="'Noto Sans SC', sans-serif">
                {u.t}
              </text>
            </g>
          ))}

          {/* red units */}
          {RED.map((u) => (
            <g key={`r-${u.c}-${u.r}`}>
              <rect x={cx(u.c) - 11.5} y={cy(u.r) - 11.5} width={23} height={23} rx="2.5" fill="#d84532" stroke="#071b22" strokeWidth="1.3" />
              <text x={cx(u.c)} y={cy(u.r) + 4} textAnchor="middle" fontSize="12" fontWeight="700" fill="#fff8ee" fontFamily="'Noto Sans SC', sans-serif">
                {u.t}
              </text>
            </g>
          ))}

          {/* unknown contacts */}
          {UNKNOWN.map((u, i) => (
            <g key={`u-${u.c}-${u.r}`} className="schematic-contact">
              <rect
                x={cx(u.c) - 10.5}
                y={cy(u.r) - 10.5}
                width={21}
                height={21}
                rx="2.5"
                fill="#e9b33c"
                stroke="#071b22"
                strokeWidth="1.2"
                strokeDasharray={i === 0 ? '0' : '3 2'}
              />
              <text x={cx(u.c)} y={cy(u.r) + 3.8} textAnchor="middle" fontSize="11" fontWeight="700" fill="#0f262d" fontFamily="Bahnschrift, sans-serif">
                ?
              </text>
            </g>
          ))}

          {/* explosion at F4 */}
          <g className="schematic-burst" transform={`translate(${cx(5)}, ${cy(3)})`}>
            <circle r="19" fill="#e9b33c" opacity=".16" />
            <path
              d="M0 -17L4.2 -6.6L14.8 -8.7L7.3 -1.6L16 4.9L5.4 5.4L4.1 16.4L-1.6 7.1L-11.6 12.2L-6.7 2.6L-16.8 -2.6L-5.9 -5.4L-4.9 -16.3L1.7 -7.3Z"
              fill="#e9b33c"
              stroke="#0f262d"
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
            <path d="M0 -8L1.9 -2.8L7 -1.9L3 1.7L3.9 6.9L0 3.8L-3.9 6.9L-3 1.7L-7 -1.9L-1.9 -2.8Z" fill="#d84532" />
            <circle r="2.2" fill="#f8f4e9" />
          </g>

          {/* in-map annotation */}
          <g transform={`translate(${X0 + 10}, ${Y0 + CH * 7 - 22})`}>
            <rect width="154" height="17" rx="2" fill="#0f262d" opacity=".9" />
            <text x="8" y="11.8" fontSize="8.6" fontWeight="600" letterSpacing="1.2" fill="#f4eedf" fontFamily="'Noto Sans SC', sans-serif">
              北线战区 · 第 1 日 05:00
            </text>
          </g>
        </svg>
        <div className="schematic__scan" aria-hidden="true" />
        <div className="schematic__stamp">
          演习想定
          <span>EXERCISE</span>
        </div>
      </div>
    </div>
  );
}
