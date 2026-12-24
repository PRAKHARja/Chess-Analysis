import React, { useEffect, useRef } from 'react';
import { X, Trophy, Flag, WifiOff, Clock, Handshake, RotateCcw, Award } from 'lucide-react';

export default function GameOverModal({
  open,
  termination,
  analysis,
  mistakeCount = 0,
  onClose,
  onOpenSummary,
  onRetryMistakes,
}) {
  const mouseDownOnBackdropRef = useRef(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open || !termination || !analysis) return null;

  const meta = analysis.meta || {};
  const wSum = analysis.summary?.white || {};
  const bSum = analysis.summary?.black || {};
  const isDraw = termination.result === '1/2-1/2';
  const resultDisp = isDraw ? '½ – ½' : termination.result.replace('-', ' – ');

  const reasonSub = (() => {
    switch (termination.reason) {
      case 'resignation':
        return 'by resignation';
      case 'abandonment':
        return 'game abandoned';
      case 'timeout':
        return 'on time';
      case 'checkmate':
        return 'by checkmate';
      case 'stalemate':
        return 'by stalemate';
      case 'repetition':
        return 'by threefold repetition';
      case 'insufficient':
        return termination.label.toLowerCase();
      case 'fifty_move':
        return 'by 50-move rule';
      case 'agreement':
        return 'by agreement';
      default:
        return termination.label || '';
    }
  })();

  const renderHeroIcon = () => {
    switch (termination.reason) {
      case 'resignation':
        return <Flag size={30} className="text-[#f5aa53]" />;
      case 'abandonment':
        return <WifiOff size={30} className="text-[#ee6b5b]" />;
      case 'timeout':
        return <Clock size={30} className="text-[#f7c631]" />;
      case 'stalemate':
      case 'repetition':
      case 'insufficient':
      case 'fifty_move':
      case 'agreement':
      case 'draw':
        return <Handshake size={30} className="text-[#c7c4be]" />;
      default:
        return <Trophy size={30} className="text-[#9dd463]" />;
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px] flex items-center justify-center p-4"
      onMouseDown={(e) => {
        mouseDownOnBackdropRef.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (mouseDownOnBackdropRef.current && e.target === e.currentTarget) onClose?.();
        mouseDownOnBackdropRef.current = false;
      }}
    >
      <div
        className="w-full max-w-sm rounded-2xl bg-[#262421] border border-[#45423d] shadow-2xl overflow-hidden animate-fade-in-up"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Accent Header */}
        <div className="relative bg-gradient-to-b from-[#34312b] to-[#262421] px-5 pt-6 pb-4 text-center">
          <button
            onClick={onClose}
            className="absolute top-3 right-3 p-1.5 rounded-lg text-[#a7a49e] hover:text-white hover:bg-[#3e3b35] transition-colors"
            title="Close and continue analysis"
          >
            <X size={18} />
          </button>

          <div className="w-16 h-16 mx-auto rounded-full bg-[#21201d] border-2 border-[#4a4742] shadow-lg flex items-center justify-center mb-3">
            {renderHeroIcon()}
          </div>

          <h2 className="font-display font-extrabold text-xl text-white leading-tight">
            {isDraw
              ? 'Game Drawn'
              : `${termination.winnerName || (termination.winner === 'white' ? 'White' : 'Black')} Won!`}
          </h2>
          <p className="text-xs font-semibold uppercase tracking-wider text-[#f7c631] mt-1">
            {reasonSub}
          </p>
          <div className="inline-block mt-2 px-3 py-1 rounded-full bg-[#1a1917] border border-[#3d3a35] font-mono font-extrabold text-sm text-white">
            {resultDisp}
          </div>
        </div>

        {/* White vs Black Accuracy Strip */}
        <div className="px-5 pb-4">
          <div className="grid grid-cols-2 gap-2.5 rounded-xl bg-[#21201d] border border-[#34312d] p-3">
            <div className="text-center">
              <div className="flex items-center justify-center gap-1.5 text-[11px] font-semibold text-[#c7c4be]">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#f0efe9] border border-black/30" />
                <span className="truncate max-w-[100px]">{meta.white || 'White'}</span>
              </div>
              <div className="font-display font-extrabold text-xl text-white mt-0.5">
                {wSum.accuracy != null ? `${Number(wSum.accuracy).toFixed(1)}%` : '—'}
              </div>
              <div className="text-[10px] text-[#8d8a84]">
                Elo {wSum.estimatedElo || '—'}
              </div>
            </div>

            <div className="text-center border-l border-[#34312d]">
              <div className="flex items-center justify-center gap-1.5 text-[11px] font-semibold text-[#c7c4be]">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#3d3a35] border border-[#6e6b65]" />
                <span className="truncate max-w-[100px]">{meta.black || 'Black'}</span>
              </div>
              <div className="font-display font-extrabold text-xl text-white mt-0.5">
                {bSum.accuracy != null ? `${Number(bSum.accuracy).toFixed(1)}%` : '—'}
              </div>
              <div className="text-[10px] text-[#8d8a84]">
                Elo {bSum.estimatedElo || '—'}
              </div>
            </div>
          </div>

          {/* Actions */}
          <div className="mt-4 space-y-2">
            <button
              onClick={onClose}
              className="cc-btn-primary w-full py-2.5 rounded-lg text-sm"
            >
              Continue Analysis
            </button>
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => {
                  onOpenSummary?.();
                  onClose?.();
                }}
                className="cc-btn-secondary py-2 rounded-lg text-xs flex items-center justify-center gap-1.5"
              >
                <Award size={13} className="text-[#81b64c]" />
                Game Review
              </button>
              <button
                disabled={mistakeCount === 0}
                onClick={() => {
                  onClose?.();
                  onRetryMistakes?.();
                }}
                className="cc-btn-secondary py-2 rounded-lg text-xs flex items-center justify-center gap-1.5 disabled:opacity-45"
              >
                <RotateCcw size={13} className="text-[#f5aa53]" />
                Retry ({mistakeCount})
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
