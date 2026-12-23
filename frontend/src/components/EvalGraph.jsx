import React, { useMemo } from 'react';
import { evalToBarPercent } from '../utils';

export default function EvalGraph({
  startEval,
  moves = [],
  currentPly = 0,
  phaseStarts = {},
  onSelectPly,
  height = 86,
}) {
  const width = 420;
  const padX = 4;
  const padY = 6;
  const usableH = height - padY * 2;
  const usableW = width - padX * 2;

  const points = useMemo(() => {
    const arr = [{ ply: 0, pct: evalToBarPercent(startEval), evalDisp: startEval?.display || '0.00', cls: null, san: 'Start', colorHex: null }];
    moves.forEach((m) => {
      arr.push({
        ply: m.ply,
        pct: evalToBarPercent(m.evalAfter),
        evalDisp: m.evalAfter?.display || '0.00',
        cls: m.classification,
        san: `${m.moveNumber}${m.color === 'white' ? '.' : '...'} ${m.san}`,
        colorHex: m.colorHex,
      });
    });
    return arr;
  }, [startEval, moves]);

  if (!moves.length) {
    return (
      <div className="h-[72px] rounded-md bg-[#21201d] border border-[#3d3a35] flex items-center justify-center text-xs text-[#7c7974]">
        Evaluation graph will appear after game review
      </div>
    );
  }

  const maxPly = Math.max(1, points.length - 1);
  const toX = (ply) => padX + (ply / maxPly) * usableW;
  const toY = (pct) => padY + ((100 - pct) / 100) * usableH;
  const midY = padY + usableH / 2;

  const linePath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(p.ply).toFixed(1)} ${toY(p.pct).toFixed(1)}`)
    .join(' ');

  const whiteArea = `${linePath} L ${toX(maxPly).toFixed(1)} ${height - padY} L ${toX(0).toFixed(1)} ${height - padY} Z`;

  const currentPt = points[Math.min(currentPly, points.length - 1)] || points[0];

  const handleClick = (e) => {
    if (!onSelectPly) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ply = Math.round(relX * maxPly);
    onSelectPly(ply);
  };

  const keyDots = points.filter((p) =>
    ['brilliant', 'great', 'blunder', 'mistake', 'miss'].includes(p.cls)
  );

  return (
    <div className="rounded-md bg-[#1f1e1b] border border-[#3d3a35] p-1.5 select-none">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-[78px] cursor-pointer block rounded-sm overflow-hidden"
        onClick={handleClick}
        preserveAspectRatio="none"
      >
        {/* Black background */}
        <rect x={0} y={0} width={width} height={height} fill="#363430" />
        {/* White advantage fill */}
        <path d={whiteArea} fill="#e8e5dc" opacity="0.92" />
        {/* Phase divider lines */}
        {phaseStarts?.middlegame && (
          <line
            x1={toX(phaseStarts.middlegame)}
            y1={0}
            x2={toX(phaseStarts.middlegame)}
            y2={height}
            stroke="#81b64c"
            strokeDasharray="3 3"
            strokeWidth="1"
            opacity="0.45"
          />
        )}
        {phaseStarts?.endgame && (
          <line
            x1={toX(phaseStarts.endgame)}
            y1={0}
            x2={toX(phaseStarts.endgame)}
            y2={height}
            stroke="#5c8bb0"
            strokeDasharray="3 3"
            strokeWidth="1"
            opacity="0.5"
          />
        )}
        {/* Equal baseline */}
        <line x1={padX} y1={midY} x2={width - padX} y2={midY} stroke="#7c7974" strokeWidth="1" opacity="0.65" />
        {/* Main line */}
        <path d={linePath} fill="none" stroke="#b9b5ac" strokeWidth="1.2" opacity="0.8" />
        {/* Key move markers */}
        {keyDots.map((p) => (
          <circle
            key={p.ply}
            cx={toX(p.ply)}
            cy={toY(p.pct)}
            r={3.2}
            fill={p.colorHex || '#e58f2a'}
            stroke="#1f1e1b"
            strokeWidth="1"
          >
            <title>{`${p.san} (${p.evalDisp})`}</title>
          </circle>
        ))}
        {/* Active ply indicator */}
        <line
          x1={toX(currentPt.ply)}
          y1={0}
          x2={toX(currentPt.ply)}
          y2={height}
          stroke="#81b64c"
          strokeWidth="2"
        />
        <circle
          cx={toX(currentPt.ply)}
          cy={toY(currentPt.pct)}
          r={4}
          fill="#81b64c"
          stroke="#ffffff"
          strokeWidth="1.5"
        />
      </svg>
      <div className="flex items-center justify-between px-1 pt-1 text-[10px] text-[#9b9892]">
        <span className="flex items-center gap-1.5">
          <span>Opening</span>
          {phaseStarts?.middlegame && <span className="text-[#81b64c]">• Middle</span>}
          {phaseStarts?.endgame && <span className="text-[#5c8bb0]">• End</span>}
        </span>
        <span className="font-semibold text-[#d9d6d0]">
          {currentPt.san} · {currentPt.evalDisp}
        </span>
      </div>
    </div>
  );
}
