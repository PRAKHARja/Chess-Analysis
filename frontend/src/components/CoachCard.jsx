import React, { useEffect, useState } from 'react';
import { Lightbulb, RotateCcw, Sparkles, ArrowRight, Eye, EyeOff, Clock, Loader2, Flag, WifiOff, Trophy } from 'lucide-react';
import ClassificationBadge from './ClassificationBadge';
import { apiFetch } from '../api';
import { formatSecondsShort } from '../utils';

export default function CoachCard({
  moveData = null,
  opening = null,
  termination = null,
  isLastMove = false,
  isAnalyzing = false,
  customCoach = null,
  retryState = null,
  showBestArrow = true,
  onToggleBestArrow,
  onRetryMove,
  onShowHint,
  onNextMistake,
  onPreviewLine,
  onPreviewPvMove,
  onApplyBestMove,
}) {
  const [aiText, setAiText] = useState(null);
  const [aiLoading, setAiLoading] = useState(false);

  useEffect(() => {
    setAiText(null);
  }, [moveData?.ply, customCoach?.san]);
  // Retry mode overlay card
  if (retryState?.active) {
    const { status, moveSan, bestMoveSan, message, hintActive, index, total } = retryState;
    const handleEnhanceCoach = async () => {
    if (!activeMove) return;
    setAiLoading(true);
    try {
      const r = await apiFetch('/api/coach/enhance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fen: activeMove.fenBefore || '',
          playedSan: playedSan || '',
          bestSan: bestSan || null,
          classification: cls || 'good',
          evalBefore: activeMove.evalBefore?.display || '0.00',
          evalAfter: activeMove.evalAfter?.display || '0.00',
          whyBest: coach.whyBest || '',
          reasons: coach.reasons || [],
        }),
      });
      const d = await r.json();
      if (d?.enhanced && d.text) {
        setAiText(`${d.text}`);
      } else {
        setAiText('Set GEMINI_API_KEY or OPENAI_API_KEY on the server to enable conversational AI coaching.');
      }
    } catch {
      setAiText('Could not reach AI coach enhancer.');
    } finally {
      setAiLoading(false);
    }
  };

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
    const handleEnhanceCoach = async () => {
    if (!activeMove) return;
    setAiLoading(true);
    try {
      const r = await apiFetch('/api/coach/enhance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fen: activeMove.fenBefore || '',
          playedSan: playedSan || '',
          bestSan: bestSan || null,
          classification: cls || 'good',
          evalBefore: activeMove.evalBefore?.display || '0.00',
          evalAfter: activeMove.evalAfter?.display || '0.00',
          whyBest: coach.whyBest || '',
          reasons: coach.reasons || [],
        }),
      });
      const d = await r.json();
      if (d?.enhanced && d.text) {
        setAiText(`${d.text}`);
      } else {
        setAiText('Set GEMINI_API_KEY or OPENAI_API_KEY on the server to enable conversational AI coaching.');
      }
    } catch {
      setAiText('Could not reach AI coach enhancer.');
    } finally {
      setAiLoading(false);
    }
  };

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

  const handleEnhanceCoach = async () => {
    if (!activeMove) return;
    setAiLoading(true);
    try {
      const r = await apiFetch('/api/coach/enhance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fen: activeMove.fenBefore || '',
          playedSan: playedSan || '',
          bestSan: bestSan || null,
          classification: cls || 'good',
          evalBefore: activeMove.evalBefore?.display || '0.00',
          evalAfter: activeMove.evalAfter?.display || '0.00',
          whyBest: coach.whyBest || '',
          reasons: coach.reasons || [],
        }),
      });
      const d = await r.json();
      if (d?.enhanced && d.text) {
        setAiText(`${d.text}`);
      } else {
        setAiText('Set GEMINI_API_KEY or OPENAI_API_KEY on the server to enable conversational AI coaching.');
      }
    } catch {
      setAiText('Could not reach AI coach enhancer.');
    } finally {
      setAiLoading(false);
    }
  };

  const isBrilliant = cls === 'brilliant';

  return (
    <div
      className={`rounded-lg bg-[#21201d] border border-[#3d3a35] p-3.5 animate-fade-in-up ${
        isBrilliant ? 'brilliant-card-glow bg-gradient-to-br from-[#162928] to-[#21201d]' : ''
      }`}
    >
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
            <div className="flex items-start gap-1.5 text-[11px]">
              <span className="text-[#81b64c] font-bold shrink-0">Best line:</span>
              <div className="flex flex-wrap gap-x-1 gap-y-0.5 font-mono">
                {coach.bestLineSan.map((san, mi) => (
                  <button
                    key={mi}
                    onClick={() => onPreviewPvMove?.(activeMove.fenBefore, coach.bestLineSan.slice(0, mi + 1), `Best line: ${coach.bestLineSan.slice(0, mi + 1).join(' ')}`)}
                    className="text-[#dcd9d2] hover:text-[#9dd463] hover:underline transition-colors"
                    title="Click to preview this move on the board"
                  >
                    {san}
                  </button>
                ))}
              </div>
            </div>
          )}
          {coach.refutationSan?.length > 0 && (
            <div className="flex items-start gap-1.5 text-[11px]">
              <span className="text-[#ee6b5b] font-bold shrink-0">Punishment:</span>
              <div className="flex flex-wrap gap-x-1 gap-y-0.5 font-mono">
                {coach.refutationSan.map((san, mi) => (
                  <button
                    key={mi}
                    onClick={() => onPreviewPvMove?.(activeMove.fenAfter, coach.refutationSan.slice(0, mi + 1), `Punishment: ${coach.refutationSan.slice(0, mi + 1).join(' ')}`)}
                    className="text-[#d4a5a0] hover:text-[#ff8f85] hover:underline transition-colors"
                    title="Click to preview opponent's punishment on the board"
                  >
                    {san}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {aiText && (
        <div className="mt-2.5 rounded-md bg-[#5c8bb0]/15 border border-[#5c8bb0]/40 px-3 py-2 text-xs text-[#d6e8f6] leading-relaxed">
          {aiText}
        </div>
      )}

      {isLastMove && termination && (
        <div className="mt-2.5 rounded-md bg-[#2a2824] border border-[#4a4742] px-3 py-2 flex items-center gap-2 text-xs font-bold text-white">
          {termination.reason === 'resignation' ? (
            <Flag size={13} className="text-[#f5aa53] shrink-0" />
          ) : termination.reason === 'abandonment' ? (
            <WifiOff size={13} className="text-[#ee6b5b] shrink-0" />
          ) : termination.reason === 'timeout' ? (
            <Clock size={13} className="text-[#f7c631] shrink-0" />
          ) : (
            <Trophy size={13} className="text-[#81b64c] shrink-0" />
          )}
          <span className="truncate">{termination.summary}</span>
          <span className="ml-auto font-mono text-[11px] text-[#9dd463] shrink-0">
            {termination.result === '1/2-1/2' ? '½-½' : termination.result}
          </span>
        </div>
      )}

      {/* Action buttons */}
      <div className="flex flex-wrap items-center gap-2 mt-3">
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
        <button
          onClick={handleEnhanceCoach}
          disabled={aiLoading}
          className="cc-btn-secondary px-2.5 py-1.5 rounded-md text-xs flex items-center gap-1"
          title="Ask AI coach for conversational explanation (optional server API key)"
        >
          {aiLoading ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} className="text-[#f7c631]" />}
          AI
        </button>
        {activeMove.timeSpentSec != null && (
          <span className="inline-flex items-center gap-1 text-[10px] text-[#9b9892] font-mono">
            <Clock size={10} />
            {formatSecondsShort(activeMove.timeSpentSec)}
          </span>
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
