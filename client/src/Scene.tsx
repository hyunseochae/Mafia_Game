import type { Phase } from './types';
import './scene.css';

export type SceneKey = 'night' | 'day' | 'court' | 'execution' | null;

export function sceneFor(phase: Phase | undefined, winner: 'citizen' | 'mafia' | null): SceneKey {
  switch (phase) {
    case 'roles': case 'night': return 'night';
    case 'morning': case 'day': return 'day';
    case 'nominate': case 'defense': case 'final': return 'court';
    case 'execution': return 'execution';
    case 'over': return winner === 'citizen' ? 'day' : 'night';
    default: return null;
  }
}

// ── 결정적 난수 (렌더마다 같은 그림이 나오도록)
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const f1 = (n: number) => Math.round(n * 10) / 10;

interface Win { x: number; y: number; flick: boolean }
interface City { d: string; wins: Win[] }

function buildCity(seed: number, minH: number, maxH: number, winChance: number, minW = 46, maxW = 120): City {
  const r = rng(seed);
  let x = -30, d = '';
  const wins: Win[] = [];
  while (x < 1630) {
    const w = f1(minW + r() * (maxW - minW));
    const top = f1(900 - (minH + r() * (maxH - minH)));
    const k = r();
    d += `M${x} 900V${top}`;
    if (k < 0.16) d += `L${f1(x + w / 2)} ${f1(top - w * 0.38)}L${f1(x + w)} ${top}`;
    else if (k < 0.34) d += `H${f1(x + w * 0.2)}V${top - 20}H${f1(x + w * 0.8)}V${top}H${f1(x + w)}`;
    else if (k < 0.48) d += `H${f1(x + w * 0.47)}V${top - 52}H${f1(x + w * 0.53)}V${top}H${f1(x + w)}`;
    else if (k < 0.58) {
      const c = f1(x + w / 2);
      d += `H${c - 15}V${top - 12}H${c - 12}V${top - 36}L${c} ${top - 48}L${c + 12} ${top - 36}V${top - 12}H${c + 15}V${top}H${f1(x + w)}`;
    } else d += `H${f1(x + w)}`;
    d += 'V900Z';
    for (let wy = top + 18; wy < 880; wy += 24) {
      for (let wx = x + 10; wx < x + w - 14; wx += 18) {
        if (r() < winChance) wins.push({ x: f1(wx), y: f1(wy), flick: r() < 0.12 });
      }
    }
    x = f1(x + w + (r() < 0.25 ? 6 : 0));
  }
  return { d, wins };
}

function buildTown(seed: number) {
  const r = rng(seed);
  let x = -30, d = '';
  const trees: [number, number, number][] = [];
  const wins: [number, number][] = [];
  while (x < 1630) {
    if (r() < 0.24) {
      const n = 1 + Math.floor(r() * 2);
      for (let i = 0; i < n; i++) trees.push([f1(x + 22 + i * 30), f1(842 - r() * 22), f1(22 + r() * 14)]);
      x += 30 + n * 30;
      continue;
    }
    const w = f1(84 + r() * 76);
    const top = f1(900 - (48 + r() * 46));
    const peak = f1(top - w * (0.22 + r() * 0.2));
    const eave = 7;
    if (r() < 0.6) {
      const cx = f1(x + w * (r() < 0.5 ? 0.24 : 0.7));
      const ry = f1(peak + (top - peak) * (Math.abs(cx + 6 - (x + w / 2)) / (w / 2)));
      d += `M${cx} ${ry + 8}V${ry - 20}h13V${ry + 8}Z`;
    }
    d += `M${x} 900V${top}H${x - eave}L${f1(x + w / 2)} ${peak}L${f1(x + w + eave)} ${top}H${f1(x + w)}V900Z`;
    for (let wx = x + 14; wx < x + w - 22; wx += 30) if (r() < 0.55) wins.push([f1(wx), f1(top + 14)]);
    x = f1(x + w + 4 + r() * 16);
  }
  // 교회 첨탑
  d += 'M1004 900V706h-12l48-40 48 40h-12V900ZM1033 672V616l7-30 7 30v56Z';
  wins.push([1033, 724]);
  return { d, trees, wins };
}

const STARS = (() => {
  const r = rng(11);
  return Array.from({ length: 150 }, () => ({
    x: f1(r() * 1600), y: f1(r() * r() * 620), s: f1(0.5 + r() * r() * 1.9), d: f1(r() * 6), t: f1(2.4 + r() * 4),
  }));
})();
const CITY_FAR = buildCity(5, 230, 430, 0.05, 60, 150);
const CITY_MID = buildCity(23, 150, 320, 0.13);
const CITY_NEAR = buildCity(71, 70, 210, 0.2, 60, 140);
const TOWN = buildTown(9);
const MOTES = (() => {
  const r = rng(3);
  return Array.from({ length: 26 }, () => ({
    x: f1(140 + r() * 1320), y: f1(240 + r() * 440), s: f1(1 + r() * 2.2), d: f1(r() * 9), t: f1(7 + r() * 8),
  }));
})();

function Cloud({ x, y, s, dur, delay, fill }: { x: number; y: number; s: number; dur: number; delay: number; fill: string }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <g className="sc-drift" style={{ animationDuration: `${dur}s`, animationDelay: `${delay}s` }}>
        <ellipse cx="0" cy="0" rx="210" ry="42" fill={fill} />
        <ellipse cx="-90" cy="-22" rx="110" ry="46" fill={fill} />
        <ellipse cx="60" cy="-34" rx="130" ry="56" fill={fill} />
        <ellipse cx="170" cy="-8" rx="100" ry="36" fill={fill} />
      </g>
    </g>
  );
}

function NightScene({ on }: { on: boolean }) {
  return (
    <svg className={`scene sc-night ${on ? 'on' : ''}`} viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id="n-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#010208" /><stop offset=".45" stopColor="#070b22" />
          <stop offset=".78" stopColor="#141a42" /><stop offset="1" stopColor="#2a2148" />
        </linearGradient>
        <radialGradient id="n-halo">
          <stop offset="0" stopColor="#cfd8ff" stopOpacity=".5" /><stop offset=".25" stopColor="#8fa0e8" stopOpacity=".22" />
          <stop offset="1" stopColor="#5a6ad0" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="n-moon" cx=".38" cy=".34" r=".75">
          <stop offset="0" stopColor="#fffdf0" /><stop offset=".55" stopColor="#e9e6cf" /><stop offset="1" stopColor="#a9a78f" />
        </radialGradient>
        <radialGradient id="n-cloud">
          <stop offset="0" stopColor="#1b2350" stopOpacity=".85" /><stop offset="1" stopColor="#0a0e28" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="n-fog" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#3a3f7a" stopOpacity="0" /><stop offset="1" stopColor="#3a3f7a" stopOpacity=".5" />
        </linearGradient>
        <linearGradient id="n-trail" x1="1" y1="1" x2="0" y2="0">
          <stop offset="0" stopColor="#fff" /><stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <radialGradient id="n-lamp">
          <stop offset="0" stopColor="#ffd98a" stopOpacity=".55" /><stop offset="1" stopColor="#ffb84a" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="1600" height="900" fill="url(#n-sky)" />
      {STARS.map((s, i) => (
        <circle key={i} className="sc-star" cx={s.x} cy={s.y} r={s.s} fill={i % 9 === 0 ? '#ffe9c4' : i % 7 === 0 ? '#bcd0ff' : '#fff'}
          style={{ animationDelay: `-${s.d}s`, animationDuration: `${s.t}s` }} />
      ))}
      <g transform="translate(360 90)"><g className="sc-shoot"><line x1="0" y1="0" x2="-130" y2="-46" stroke="url(#n-trail)" strokeWidth="2.2" strokeLinecap="round" /></g></g>
      <g className="sc-moon-pos">
        <g transform="translate(1210 200)">
          <circle className="sc-halo" r="300" fill="url(#n-halo)" />
          <g className="sc-bob">
            <circle r="82" fill="url(#n-moon)" />
            <g fill="#8d8b76" opacity=".28">
              <circle cx="-26" cy="-22" r="16" /><circle cx="24" cy="18" r="22" /><circle cx="32" cy="-36" r="9" />
              <circle cx="-34" cy="34" r="11" /><circle cx="-4" cy="50" r="6" /><circle cx="52" cy="-6" r="6" />
            </g>
          </g>
        </g>
      </g>
      <Cloud x={-500} y={230} s={1.5} dur={110} delay={-40} fill="url(#n-cloud)" />
      <Cloud x={-500} y={140} s={1.1} dur={150} delay={-100} fill="url(#n-cloud)" />
      <Cloud x={-500} y={360} s={1.9} dur={190} delay={-20} fill="url(#n-cloud)" />
      <path d={CITY_FAR.d} fill="#0f1438" />
      {CITY_FAR.wins.map((w, i) => <rect key={i} x={w.x} y={w.y} width="5" height="7" fill="#8d9fe0" opacity=".35" />)}
      <rect y="520" width="1600" height="380" fill="url(#n-fog)" opacity=".5" />
      <path d={CITY_MID.d} fill="#090c24" />
      {CITY_MID.wins.map((w, i) => (
        <rect key={i} className={w.flick ? 'sc-flick' : undefined} x={w.x} y={w.y} width="7" height="10" fill="#f0c46c" opacity=".7"
          style={w.flick ? { animationDelay: `-${(i % 11) * 0.7}s` } : undefined} />
      ))}
      <g className="sc-fogdrift"><ellipse cx="500" cy="800" rx="700" ry="70" fill="#4a4f8a" opacity=".16" /><ellipse cx="1500" cy="760" rx="600" ry="60" fill="#4a4f8a" opacity=".13" /></g>
      <path d={CITY_NEAR.d} fill="#03040b" />
      {CITY_NEAR.wins.map((w, i) => (
        <rect key={i} className={w.flick ? 'sc-flick' : undefined} x={w.x} y={w.y} width="9" height="13" rx="1" fill={i % 5 === 0 ? '#ffe2a0' : '#f2b955'} opacity=".85"
          style={w.flick ? { animationDelay: `-${(i % 13) * 0.9}s` } : undefined} />
      ))}
      {/* 가로등 */}
      {[210, 1390].map((x) => (
        <g key={x} transform={`translate(${x} 900)`}>
          <circle className="sc-lampglow" cy="-212" r="120" fill="url(#n-lamp)" />
          <path d="M-4 0V-200q0-20 22-20h8v6h-8q-14 0-14 14V0Z" fill="#010106" />
          <path d="M14-214h22l-5 12h-12Z" fill="#010106" /><ellipse cx="25" cy="-201" rx="7" ry="3.5" fill="#ffe6ad" />
        </g>
      ))}
      <rect y="640" width="1600" height="260" fill="url(#n-fog)" opacity=".55" />
    </svg>
  );
}

function DayScene({ on, morning }: { on: boolean; morning: boolean }) {
  return (
    <svg className={`scene sc-day ${on ? 'on' : ''} ${morning ? 'morning' : 'noon'}`} viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id="d-dawn" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1f2f5e" /><stop offset=".35" stopColor="#6a5a8e" /><stop offset=".6" stopColor="#e88a5a" />
          <stop offset=".78" stopColor="#ffc46e" /><stop offset="1" stopColor="#ffe6a8" />
        </linearGradient>
        <linearGradient id="d-noon" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#2f6fba" /><stop offset=".5" stopColor="#7fb8e6" /><stop offset=".8" stopColor="#cfe6f2" /><stop offset="1" stopColor="#f6ecc8" />
        </linearGradient>
        <radialGradient id="d-glow">
          <stop offset="0" stopColor="#fff6c8" stopOpacity=".95" /><stop offset=".22" stopColor="#ffd87a" stopOpacity=".55" />
          <stop offset="1" stopColor="#ffb04a" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="d-sun"><stop offset="0" stopColor="#fffef0" /><stop offset=".7" stopColor="#ffe58a" /><stop offset="1" stopColor="#ffc84a" /></radialGradient>
        <radialGradient id="d-cloud"><stop offset="0" stopColor="#fff" stopOpacity=".6" /><stop offset=".55" stopColor="#fff" stopOpacity=".28" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></radialGradient>
        <linearGradient id="d-haze" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffb870" stopOpacity="0" /><stop offset="1" stopColor="#ffb870" stopOpacity=".75" />
        </linearGradient>
        <linearGradient id="d-town" x1="0" y1="0" x2="0" y2="1" gradientUnits="userSpaceOnUse"><stop offset=".72" stopColor="#3a3346" /><stop offset=".86" stopColor="#221f2e" /><stop offset="1" stopColor="#14131c" /></linearGradient>
        <linearGradient id="d-ground" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#0c0b12" stopOpacity="0" /><stop offset="1" stopColor="#0c0b12" stopOpacity=".7" /></linearGradient>
        <linearGradient id="d-hill1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#8b8fb8" /><stop offset="1" stopColor="#6a6f9c" /></linearGradient>
        <linearGradient id="d-hill2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#5c6a72" /><stop offset="1" stopColor="#3f4c55" /></linearGradient>
      </defs>
      <rect width="1600" height="900" fill="url(#d-dawn)" />
      <rect className="sc-noonsky" width="1600" height="900" fill="url(#d-noon)" />
      <g transform="translate(800 250)">
        <g className="sc-sun">
          <circle r="420" fill="url(#d-glow)" />
          <g className="sc-rays">
            {Array.from({ length: 14 }, (_, i) => (
              <path key={i} d="M-16 -110L0 -520L16 -110Z" fill="#fff3c0" opacity={i % 2 ? 0.1 : 0.17} transform={`rotate(${(360 / 14) * i})`} />
            ))}
          </g>
          <circle r="74" fill="url(#d-sun)" />
        </g>
      </g>
      <Cloud x={-500} y={190} s={1.3} dur={150} delay={-20} fill="url(#d-cloud)" />
      <Cloud x={-500} y={330} s={0.9} dur={190} delay={-120} fill="url(#d-cloud)" />
      <Cloud x={-500} y={120} s={0.7} dur={230} delay={-60} fill="url(#d-cloud)" />
      <Cloud x={-500} y={260} s={1.1} dur={170} delay={-150} fill="url(#d-cloud)" />
      <g className="sc-birds" fill="none" stroke="#2a2a40" strokeWidth="2.4" strokeLinecap="round">
        {[[0, 0, 1], [36, 22, 0.8], [-30, 30, 0.7], [70, -10, 0.6]].map(([x, y, s], i) => (
          <g key={i} transform={`translate(${x} ${y}) scale(${s})`}><path className="sc-flap" style={{ animationDelay: `-${i * 0.17}s` }} d="M-14 0q7-10 14 0q7-10 14 0" /></g>
        ))}
      </g>
      <path d="M0 690Q180 590 400 660T820 640T1240 625T1600 660V900H0Z" fill="url(#d-hill1)" opacity=".85" />
      <rect className="sc-haze" y="520" width="1600" height="260" fill="url(#d-haze)" />
      <path d="M0 770Q260 680 540 745T1060 725T1600 740V900H0Z" fill="url(#d-hill2)" />
      {TOWN.trees.map(([x, y, r], i) => (
        <g key={i} fill="#1f2a2a"><rect x={x - 2.5} y={y} width="5" height={900 - y} /><circle cx={x} cy={y - r * 0.4} r={r} /><circle cx={x - r * 0.6} cy={y + 2} r={r * 0.7} /><circle cx={x + r * 0.6} cy={y + 2} r={r * 0.7} /></g>
      ))}
      <path d={TOWN.d} fill="url(#d-town)" />
      <g className="sc-rim">{TOWN.wins.map(([x, y], i) => <rect key={i} x={x} y={y} width="13" height="16" rx="1.5" fill="#ffd27a" opacity=".85" />)}</g>
      <rect y="800" width="1600" height="100" fill="url(#d-ground)" />
    </svg>
  );
}

function Gavel() {
  // 원점 = 손잡이 끝(회전축). 0deg = 내려친 자세.
  return (
    <g className="sc-gavel">
      <rect x="-262" y="-9" width="270" height="18" rx="9" fill="url(#c-handle)" />
      <rect x="-40" y="-11" width="52" height="22" rx="11" fill="#3a1f0d" />
      <rect x="-300" y="-78" width="80" height="156" rx="12" fill="url(#c-head)" />
      <rect x="-304" y="-78" width="88" height="22" rx="8" fill="#4a2810" /><rect x="-304" y="56" width="88" height="22" rx="8" fill="#4a2810" />
      <rect x="-302" y="-12" width="84" height="24" fill="url(#c-gold)" />
      <rect x="-292" y="-70" width="10" height="140" rx="5" fill="#fff" opacity=".12" />
    </g>
  );
}

function CourtScene({ on, mode }: { on: boolean; mode: string }) {
  return (
    <svg className={`scene sc-court ${on ? 'on' : ''} ${mode}`} viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id="c-wall" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#1d0f07" /><stop offset=".5" stopColor="#3b2212" /><stop offset="1" stopColor="#1a0d06" /></linearGradient>
        <linearGradient id="c-panel" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#4a2c16" /><stop offset="1" stopColor="#2c180b" /></linearGradient>
        <linearGradient id="c-col" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#1c0f07" /><stop offset=".35" stopColor="#7a5230" /><stop offset=".55" stopColor="#5a3a1e" /><stop offset="1" stopColor="#150b05" /></linearGradient>
        <linearGradient id="c-glass" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff2c4" /><stop offset="1" stopColor="#d99a4c" /></linearGradient>
        <linearGradient id="c-shaft" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ffe2a0" stopOpacity=".34" /><stop offset="1" stopColor="#ffe2a0" stopOpacity="0" /></linearGradient>
        <linearGradient id="c-desk" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#5a3418" /><stop offset="1" stopColor="#1f1008" /></linearGradient>
        <linearGradient id="c-top" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#9a6434" /><stop offset="1" stopColor="#5e3819" /></linearGradient>
        <linearGradient id="c-gold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#f3d98a" /><stop offset=".5" stopColor="#c9a04c" /><stop offset="1" stopColor="#8a6a2a" /></linearGradient>
        <linearGradient id="c-head" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#8a5428" /><stop offset=".4" stopColor="#b77a3e" /><stop offset="1" stopColor="#5a3214" /></linearGradient>
        <linearGradient id="c-handle" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#b77a3e" /><stop offset="1" stopColor="#5a3214" /></linearGradient>
        <radialGradient id="c-emblem"><stop offset="0" stopColor="#3a2412" /><stop offset="1" stopColor="#1a0e06" /></radialGradient>
        <linearGradient id="c-spot" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff3c8" stopOpacity=".5" /><stop offset="1" stopColor="#fff3c8" stopOpacity=".06" /></linearGradient>
        <radialGradient id="c-pool"><stop offset="0" stopColor="#fff0c0" stopOpacity=".55" /><stop offset="1" stopColor="#fff0c0" stopOpacity="0" /></radialGradient>
        <radialGradient id="c-vig"><stop offset=".45" stopColor="#000" stopOpacity="0" /><stop offset="1" stopColor="#000" stopOpacity=".8" /></radialGradient>
      </defs>
      <g className="sc-shake">
        <rect width="1600" height="900" fill="url(#c-wall)" />
        {/* 벽 패널 */}
        {Array.from({ length: 8 }, (_, i) => (
          <g key={i} transform={`translate(${i * 200} 0)`}>
            <rect x="16" y="150" width="168" height="430" fill="url(#c-panel)" stroke="#150b05" strokeWidth="3" />
            <rect x="34" y="170" width="132" height="390" fill="none" stroke="#6a4424" strokeWidth="2" opacity=".55" />
          </g>
        ))}
        <rect y="78" width="1600" height="14" fill="#7a5230" /><rect y="92" width="1600" height="30" fill="#3d2412" /><rect y="122" width="1600" height="6" fill="#150b05" />
        {/* 아치 창문 */}
        {[130, 1310].map((x) => (
          <g key={x}>
            <path d={`M${x - 14} 566V250a94 94 0 0 1 188 0V566Z`} fill="#1a0e06" />
            <path d={`M${x} 556V250a80 80 0 0 1 160 0V556Z`} fill="url(#c-glass)" opacity=".9" />
            <g stroke="#2a160a" strokeWidth="6"><line x1={x + 80} y1="170" x2={x + 80} y2="556" /><line x1={x} y1="330" x2={x + 160} y2="330" /><line x1={x} y1="446" x2={x + 160} y2="446" /><line x1={x} y1="250" x2={x + 160} y2="250" /></g>
          </g>
        ))}
        {/* 기둥 */}
        {[400, 1140].map((x) => (
          <g key={x}>
            <rect x={x} y="150" width="60" height="460" fill="url(#c-col)" />
            {[12, 24, 36, 48].map((o) => <line key={o} x1={x + o} y1="160" x2={x + o} y2="600" stroke="#000" strokeOpacity=".22" strokeWidth="2" />)}
            <rect x={x - 12} y="128" width="84" height="26" rx="3" fill="#7a5230" /><rect x={x - 6} y="150" width="72" height="10" fill="#4a2c16" />
            <rect x={x - 12} y="592" width="84" height="26" rx="3" fill="#5a3a1e" />
          </g>
        ))}
        {/* 정의의 저울 문장 */}
        <g transform="translate(800 330)">
          <circle r="150" fill="url(#c-gold)" /><circle r="138" fill="url(#c-emblem)" /><circle r="124" fill="none" stroke="url(#c-gold)" strokeWidth="2.5" strokeDasharray="3 9" />
          <g className="sc-emblemglow">
            <g stroke="#d9b45c" strokeWidth="6" strokeLinecap="round" fill="none">
              <line x1="0" y1="-84" x2="0" y2="78" /><line x1="-44" y1="80" x2="44" y2="80" />
              <g className="sc-beam">
                <line x1="-80" y1="-58" x2="80" y2="-58" />
                <path d="M-80-58l-24 62M-80-58l24 62M80-58l-24 62M80-58l24 62" strokeWidth="3" />
                <path d="M-108 4h56a28 18 0 0 1-56 0ZM52 4h56a28 18 0 0 1-56 0Z" fill="url(#c-gold)" stroke="none" />
              </g>
            </g>
            <circle cy="-86" r="10" fill="url(#c-gold)" />
          </g>
        </g>
        {/* 빛줄기 + 먼지 */}
        <g className="sc-shafts">
          <path d="M130 250L290 250L760 900L330 900Z" fill="url(#c-shaft)" />
          <path d="M1470 250L1310 250L840 900L1270 900Z" fill="url(#c-shaft)" />
        </g>
        {MOTES.map((m, i) => <circle key={i} className="sc-mote" cx={m.x} cy={m.y} r={m.s} fill="#ffe9b8" style={{ animationDelay: `-${m.d}s`, animationDuration: `${m.t}s` }} />)}
        {/* 판사석 */}
        <rect x="0" y="640" width="1600" height="260" fill="url(#c-desk)" />
        {Array.from({ length: 6 }, (_, i) => (
          <g key={i}><rect x={40 + i * 258} y="678" width="230" height="200" fill="#2c180b" stroke="#150b05" strokeWidth="3" /><rect x={58 + i * 258} y="696" width="194" height="164" fill="none" stroke="#6a4424" strokeWidth="2" opacity=".5" /></g>
        ))}
        <rect x="0" y="606" width="1600" height="36" fill="url(#c-top)" /><rect x="0" y="606" width="1600" height="4" fill="#d9a865" opacity=".5" /><rect x="0" y="642" width="1600" height="8" fill="#000" opacity=".45" />
        {/* 피고석 스포트라이트 */}
        <g className="sc-spot"><path d="M740 -20H860L1050 640H550Z" fill="url(#c-spot)" /><ellipse cx="800" cy="632" rx="270" ry="34" fill="url(#c-pool)" /></g>
        {/* 판사봉 */}
        <g className="sc-gavel-pos">
          <ellipse cx="420" cy="612" rx="110" ry="14" fill="#000" opacity=".4" />
          <rect x="336" y="584" width="168" height="26" rx="8" fill="#4a2810" /><rect x="344" y="576" width="152" height="14" rx="7" fill="url(#c-top)" />
          <g transform="translate(420 578)"><circle className="sc-ring" r="46" fill="none" stroke="#ffe9b0" strokeWidth="5" /><circle className="sc-ring r2" r="46" fill="none" stroke="#ffe9b0" strokeWidth="3" /></g>
          <g transform="translate(160 498) scale(-1 1)"><Gavel /></g>
        </g>
      </g>
      <rect className="sc-red" width="1600" height="900" fill="#b0000f" />
      <rect width="1600" height="900" fill="url(#c-vig)" />
    </svg>
  );
}

export default function Scene({ k, phase }: { k: SceneKey; phase?: Phase }) {
  const courtMode = k === 'execution' ? 'exec' : phase === 'final' ? 'final' : phase === 'defense' ? 'defense' : '';
  return (
    <div className="scene-root" aria-hidden>
      <NightScene on={k === 'night'} />
      <DayScene on={k === 'day'} morning={phase === 'morning'} />
      <CourtScene on={k === 'court' || k === 'execution'} mode={courtMode} />
      <div className="scene-shade" />
    </div>
  );
}
