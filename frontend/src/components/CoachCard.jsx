import React from 'react';
import { Lightbulb, RotateCcw, Sparkles, ArrowRight, Eye, EyeOff } from 'lucide-react';
import ClassificationBadge from './ClassificationBadge';

export default function CoachCard({
  moveData = null,
  opening = null,
  isAnalyzing = false,
  customCoach = null,
  retryState = null,
  showBestArrow = true,
  onToggleBestArrow,
  onRetryMove,
  onShowHint,
  onNextMistake,
  onPreviewLine,
  onApplyBestMove,
}) {
  // Retry mode overlay card
  if (retryState?.active) {
    const { status, moveSan, bestMoveSan, message, hintActive, index, total } = retryState;
    return (
      <div className="rounded-lg bg-[#21201d] border border-[#81b64c]/50 p-3.5 animate-fade-in-up">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-[#81b64c]/20 text-[#81b64c]">
              <RotateCcw size={15} />
            </span>
            <div>
              <div className="text-xs uppercase tracking-wider font-bold text-[#81b64c]">
                Retry Mistake {index + 1} / {total}
              </div>
              <div className="text-sm font-semibold text-white">
                Find a better move than <span className="text-[#ee6b5b]">{moveSan}</span>
              </div>
            </div>
          </div>
        </div>

        <p
          className={`text-xs leading-relaxed mb-3 rounded-md px-2.5 py-2 border ${
            status === 'correct'
              ? 'bg-[#81b64c]/15 border-[#81b64c]/40 text-[#c9e6a8]'
              : status === 'wrong'
              ? 'bg-[#ca3431]/15 border-[#ca3431]/40 text-[#f5b4b2]'
              : 'bg-[#2a2825] border-[#3d3a35] text-[#c7c4be]'
          }`}
        >
          {message}
        </p>

        <div className="flex flex-wrap gap-2">
          {status !== 'correct' && (
            <>
              <button
                onClick={onShowHint}
                className="cc-btn-secondary px-3 py-1.5 rounded-md text-xs flex items-center gap-1.5"
              >
                <Lightbulb size={13} className="text-[#f7c631]" />
                {hintActive ? 'Hint shown' : 'Show Hint'}
              </button>
              <button
                onClick={() => onApplyBestMove?.()}
                className="cc-btn-secondary px-3 py-1.5 rounded-md text-xs flex items-center gap-1.5"
              >
                <Eye size={13} />
                Reveal ({bestMoveSan})
              </button>
            </>
          )}
          <button
            onClick={onNextMistake}
            className="cc-btn-primary px-3 py-1.5 rounded-md text-xs flex items-center gap-1.5 ml-auto"
          >
            {status === 'correct' ? 'Next Mistake' : 'Skip'}
            <ArrowRight size={13} />
          </button>
        </div>
      </div>
    );
  }

  // Custom self-analysis move explanation
  const activeMove = customCoach || moveData;

  if (!activeMove) {
    return (
      <div className="rounded-lg bg-[#21201d] border border-[#3d3a35] p-3.5">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-[#81b64c]/20 border border-[#81b64c]/40 flex items-center justify-center shrink-0">
            <Sparkles size={18} className="text-[#81b64c]" />
          </div>
          <div>
            <div className="font-display font-bold text-sm text-white">
              {opening?.name && opening.name !== 'Starting Position'
                ? opening.name
                : 'Ready to Review'}
            </div>
            <div className="text-xs text-[#a7a49e] mt-0.5">
              {isAnalyzing
                ? 'Stockfish 19 is analyzing every move...'
                : 'Step through moves or import a game to see detailed explanations and why each best move works.'}
            </div>
          </div>
        </div>
      </div>
    );
  }

  const coach = activeMove.coach || {};
  const cls = activeMove.classification || (customCoach ? customCoach.classification?.classification : 'good');
  const clsColor = activeMove.colorHex || '#81b64c';
  const canRetry = ['inaccuracy', 'mistake', 'miss', 'blunder'].includes(cls) && !customCoach;
  const bestSan = activeMove.bestMoveSan;
  const playedSan = activeMove.san;
  const showWhyDiff = coach.whyBest;

  return (
    <div className="rounded-lg bg-[#21201d] border border-[#3d3a35] p-3.5 animate-fade-in-up">
      {/* Header row with badge & eval */}
      <div className="flex items-start gap-3">
        <div className="relative shrink-0 mt-0.5">
          <ClassificationBadge type={cls} size="lg" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <div className="font-display font-bold text-[15px] text-white leading-snug truncate">
              {coach.headline || `${playedSan}`}
            </div>
            {activeMove.evalAfter && (
              <span
                className="shrink-0 text-[11px] font-bold px-2 py-0.5 rounded bg-[#302e2b] border border-[#45423d] text-[#e8e6e3]"
                title="Position evaluation after move"
              >
                {activeMove.evalAfter.display}
              </span>
            )}
          </div>
          <p className="text-xs text-[#c7c4be] mt-1 leading-relaxed">
            {coach.summary}
          </p>
        </div>
      </div>

      {/* Tactical / positional tags */}
      {coach.tags?.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mt-2.5">
          {coach.tags.map((tag) => (
            <span
              key={tag}
              style={{ borderColor: `${clsColor}55`, color: '#e8e6e3' }}
              className="text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-full bg-[#2e2c28] border"
            >
              {tag}
            </span>
          ))}
          {customCoach && (
            <span className="text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-full bg-[#5c8bb0]/25 border border-[#5c8bb0]/60 text-[#b8d8f0]">
              Exploration Move
            </span>
          )}
        </div>
      )}

      {/* WHY BEST / BETTER MOVE — Dedicated reasoning box */}
      {showWhyDiff && (
        <div className="mt-3 rounded-md bg-[#292723] border-l-[3px] border-[#81b64c] px-3 py-2">
          <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#9dd463] mb-1">
            <Lightbulb size={12} />
            {bestSan && bestSan !== playedSan
              ? `Why ${bestSan} is better`
              : `Why ${playedSan} is best`}
          </div>
          <p className="text-xs text-[#dfdcd6] leading-relaxed">{coach.whyBest}</p>
        </div>
      )}

      {/* Detailed bullet reasons */}
      {coach.reasons?.length > 0 && (
        <ul className="mt-2.5 space-y-1 text-xs text-[#b9b5ac]">
          {coach.reasons.map((r, idx) => (
            <li key={idx} className="flex items-start gap-2 leading-relaxed">
              <span
                className="w-1.5 h-1.5 rounded-full mt-1.5 shrink-0"
                style={{ backgroundColor: clsColor }}
              />
              <span>{r}</span>
            </li>
          ))}
        </ul>
      )}

      {/* Best continuation / Refutation clickable mini-lines */}
      {(coach.bestLineSan?.length > 0 || coach.refutationSan?.length > 0) && (
        <div className="mt-2.5 pt-2.5 border-t border-[#34312d] space-y-1.5">
          {coach.bestLineSan?.length > 0 && bestSan && bestSan !== playedSan && (
            <div className="flex items-center gap-1.5 text-[11px]">
              <span className="text-[#81b64c] font-bold shrink-0">Best line:</span>
              <button
                onClick={() => onPreviewLine?.('best')}
                className="text-left font-mono text-[#dcd9d2] hover:text-[#9dd463] transition-colors truncate"
                title="Click to see best move arrow"
              >
                {coach.bestLineSan.join(' ')}
              </button>
            </div>
          )}
          {coach.refutationSan?.length > 0 && (
            <div className="flex items-center gap-1.5 text-[11px]">
              <span className="text-[#ee6b5b] font-bold shrink-0">Punishment:</span>
              <span className="font-mono text-[#d4a5a0] truncate">
                {coach.refutationSan.join(' ')}
              </span>
            </div>
          )}
        </div>
      )}

      {/* Action buttons */}
      <div className="flex flex-wrap gap-2 mt-3">
        {canRetry && (
          <button
            onClick={onRetryMove}
            className="cc-btn-primary px-3 py-1.5 rounded-md text-xs flex items-center gap-1.5"
          >
            <RotateCcw size={13} />
            Retry
          </button>
        )}
        {bestSan && bestSan !== playedSan && !customCoach && (
          <button
            onClick={onToggleBestArrow}
            className="cc-btn-secondary px-2.5 py-1.5 rounded-md text-xs flex items-center gap-1.5"
          >
            {showBestArrow ? <EyeOff size={13} /> : <Eye size={13} />}
            {showBestArrow ? 'Hide Best' : 'Show Best'}
          </button>
        )}
        {activeMove.winLoss > 0.4 && (
          <span className="ml-auto self-center text-[10px] text-[#8d8a84]">
            Win% {activeMove.winBefore}% → {activeMove.winAfter}%
          </span>
        )}
      </div>
    </div>
  );
}
