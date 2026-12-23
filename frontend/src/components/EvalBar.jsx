import React from 'react';
import { evalToBarPercent, formatEvalShort } from '../utils';

export default function EvalBar({ score, flipped = false }) {
  const whitePct = evalToBarPercent(score);
  const label = formatEvalShort(score);
  const whiteAhead =
    score?.type === 'mate'
      ? score.mate > 0 || (score.mate === 0 && score.cp > 0)
      : Number(score?.cp || 0) >= 0;

  // White portion is at bottom when not flipped, top when flipped
  const whiteStyle = flipped
    ? { top: 0, height: `${whitePct}%` }
    : { bottom: 0, height: `${whitePct}%` };

  const labelAtBottom = flipped ? !whiteAhead : whiteAhead;

  return (
    <div
      className="relative w-5 sm:w-7 h-full rounded-[4px] overflow-hidden bg-[#262421] border border-[#1a1917] select-none shrink-0"
      title={`Evaluation: ${score?.display ?? '0.00'}`}
    >
      <div
        className="absolute left-0 right-0 bg-[#f0efe9] transition-all duration-300 ease-out"
        style={whiteStyle}
      />
      {/* Midline tick */}
      <div className="absolute left-0 right-0 top-1/2 h-[1px] bg-black/20 pointer-events-none" />
      <div
        className={`absolute left-0 right-0 flex justify-center px-0.5 text-[10px] font-bold tracking-tight transition-colors ${
          labelAtBottom ? 'bottom-1' : 'top-1'
        } ${whiteAhead ? 'text-[#262421]' : 'text-[#f0efe9]'}`}
      >
        {label}
      </div>
    </div>
  );
}
