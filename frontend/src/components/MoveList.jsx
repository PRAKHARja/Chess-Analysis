import React, { useEffect, useRef } from 'react';
import { Flag, WifiOff, Clock, Trophy, Handshake } from 'lucide-react';
import ClassificationBadge from './ClassificationBadge';

export default function MoveList({ moves = [], currentPly = 0, termination = null, onSelectPly }) {
  const activeRef = useRef(null);

  useEffect(() => {
    if (activeRef.current) {
      activeRef.current.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [currentPly]);

  if (!moves.length) {
    return (
      <div className="p-6 text-center text-xs text-[#8d8a84]">
        No moves loaded yet. Import a game from Chess.com, Lichess, or paste a PGN.
      </div>
    );
  }

  const rows = [];
  for (let i = 0; i < moves.length; i += 2) {
    rows.push({
      moveNumber: moves[i].moveNumber,
      white: moves[i],
      black: moves[i + 1] || null,
    });
  }

  const renderMoveCell = (mv) => {
    if (!mv) return <div className="flex-1" />;
    const isActive = mv.ply === currentPly;
    const showBadge = mv.classification && !['good'].includes(mv.classification);

    return (
      <button
        key={mv.ply}
        ref={isActive ? activeRef : null}
        onClick={() => onSelectPly(mv.ply)}
        className={`flex-1 flex items-center justify-between gap-1.5 px-2 py-1 rounded text-[13px] transition-colors text-left ${
          isActive
            ? 'bg-[#48453f] text-white font-bold ring-1 ring-[#81b64c]/60'
            : 'text-[#d9d6d0] hover:bg-[#33302c]'
        }`}
      >
        <span className="flex items-center gap-1.5 min-w-0">
          {showBadge ? (
            <ClassificationBadge type={mv.classification} size="xs" />
          ) : (
            <span className="w-4 h-4 shrink-0" />
          )}
          <span className="truncate font-medium">{mv.san}</span>
        </span>
        <span className="text-[10px] font-mono text-[#8d8a84] shrink-0">
          {mv.evalAfter?.display?.replace('+', '+')}
        </span>
      </button>
    );
  };

  return (
    <div className="divide-y divide-[#2d2b27]">
      {rows.map((row, idx) => (
        <div
          key={row.moveNumber}
          className={`flex items-center gap-1 px-2 py-0.5 ${
            idx % 2 === 0 ? 'bg-[#262421]' : 'bg-[#21201d]'
          }`}
        >
          <span className="w-7 text-[11px] font-semibold text-[#7d7a74] select-none shrink-0 text-right pr-1.5">
            {row.moveNumber}.
          </span>
          {renderMoveCell(row.white)}
          {renderMoveCell(row.black)}
        </div>
      ))}
      {termination && (
        <div className="px-3 py-2.5 bg-[#1b1a17] flex items-center justify-center gap-2 text-center">
          {termination.reason === 'resignation' ? (
            <Flag size={13} className="text-[#f5aa53] shrink-0" />
          ) : termination.reason === 'abandonment' ? (
            <WifiOff size={13} className="text-[#ee6b5b] shrink-0" />
          ) : termination.reason === 'timeout' ? (
            <Clock size={13} className="text-[#f7c631] shrink-0" />
          ) : termination.winner ? (
            <Trophy size={13} className="text-[#81b64c] shrink-0" />
          ) : (
            <Handshake size={13} className="text-[#b5b2ac] shrink-0" />
          )}
          <span className="font-mono font-extrabold text-xs text-white">
            {termination.result === '1/2-1/2' ? '½-½' : termination.result}
          </span>
          <span className="text-[11px] font-semibold text-[#b9b5ac] truncate">
            {termination.summary}
          </span>
        </div>
      )}
    </div>
  );
}
