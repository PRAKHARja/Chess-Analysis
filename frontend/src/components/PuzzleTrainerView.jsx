import React, { useEffect, useState } from 'react';
import { Chess } from 'chess.js';
import {
  ArrowLeft,
  Puzzle,
  Lightbulb,
  Eye,
  ArrowRight,
  Loader2,
  Flame,
  CheckCircle2,
  XCircle,
  RefreshCw,
} from 'lucide-react';
import ChessBoard from './ChessBoard';
import ClassificationBadge from './ClassificationBadge';
import { apiFetch } from '../api';
import { playRetryFeedback } from '../sound';
import { uciToFromTo } from '../utils';

export default function PuzzleTrainerView({ onBack, onOpenGame }) {
  const [puzzles, setPuzzles] = useState([]);
  const [stats, setStats] = useState({ total: 0, due: 0, solved: 0, attempts: 0, accuracy: 0 });
  const [idx, setIdx] = useState(0);
  const [dueOnly, setDueOnly] = useState(true);
  const [loading, setLoading] = useState(true);
  const [streak, setStreak] = useState(0);
  const [status, setStatus] = useState('prompt'); // prompt | correct | wrong | revealed
  const [feedback, setFeedback] = useState('');
  const [hintActive, setHintActive] = useState(false);
  const [displayFen, setDisplayFen] = useState(null);
  const [lastMove, setLastMove] = useState(null);

  const loadPuzzles = async (onlyDue = dueOnly) => {
    setLoading(true);
    try {
      const r = await apiFetch(`/api/puzzles?dueOnly=${onlyDue ? 'true' : 'false'}&limit=40`);
      const d = await r.json();
      setPuzzles(d.puzzles || []);
      setStats(d.stats || { total: 0, due: 0, solved: 0, attempts: 0, accuracy: 0 });
      setIdx(0);
      setStatus('prompt');
      setHintActive(false);
      setFeedback('');
      setDisplayFen(d.puzzles?.[0]?.fen || null);
      setLastMove(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPuzzles(dueOnly);
  }, [dueOnly]);

  const current = puzzles[idx] || null;

  useEffect(() => {
    if (current) {
      setDisplayFen(current.fen);
      setStatus('prompt');
      setHintActive(false);
      setFeedback('');
      setLastMove(null);
    }
  }, [idx, current?.id]);

  const handleMove = async (from, to, promotion) => {
    if (!current || status === 'correct' || status === 'revealed') return false;
    const chess = new Chess(current.fen);
    let moved;
    try {
      moved = chess.move({ from, to, promotion: promotion || 'q' });
    } catch {
      return false;
    }
    if (!moved) return false;
    const uci = `${moved.from}${moved.to}${moved.promotion || ''}`;
    const isCorrect = uci === current.best_uci || moved.san === current.best_san;

    // Record spaced-repetition result only on first try of this puzzle view
    const firstTry = status === 'prompt';
    if (isCorrect) {
      playRetryFeedback(true);
      setDisplayFen(chess.fen());
      setLastMove({ from, to });
      setStatus('correct');
      if (firstTry) setStreak((s) => s + 1);
      if (firstTry) {
        const r = await apiFetch(`/api/puzzles/${current.id}/attempt`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ success: true }),
        });
        const d = await r.json();
        if (d.stats) setStats(d.stats);
        setFeedback(`Solved! Next review in ${d.nextIntervalDays || 1} day(s). ${current.why_best || ''}`);
      } else {
        setFeedback(`Correct! ${current.best_san} was the move. ${current.why_best || ''}`);
      }
      return true;
    } else {
      playRetryFeedback(false);
      setStatus('wrong');
      setStreak(0);
      if (firstTry) {
        const r = await apiFetch(`/api/puzzles/${current.id}/attempt`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ success: false }),
        });
        const d = await r.json();
        if (d.stats) setStats(d.stats);
      }
      setFeedback(`${moved.san} isn't the best move here. Try again or tap Show Hint!`);
      return false;
    }
  };

  const handleReveal = async () => {
    if (!current) return;
    const chess = new Chess(current.fen);
    const parsed = uciToFromTo(current.best_uci);
    if (parsed) {
      try {
        const mv = chess.move(parsed);
        if (mv) {
          setDisplayFen(chess.fen());
          setLastMove({ from: mv.from, to: mv.to });
        }
      } catch {
        // ignore
      }
    }
    setStatus('revealed');
    setStreak(0);
    setFeedback(`Best move was ${current.best_san}. ${current.why_best || ''}`);
  };

  const handleBackfill = async () => {
    setLoading(true);
    await apiFetch('/api/puzzles/backfill', { method: 'POST' });
    await loadPuzzles(dueOnly);
  };

  const hintSquare = hintActive && current?.best_uci ? current.best_uci.slice(0, 2) : null;
  const bestArrow =
    (status === 'correct' || status === 'revealed') && current?.best_uci
      ? [{ ...uciToFromTo(current.best_uci), color: '#81b64c', opacity: 0.9 }]
      : [];

  return (
    <div className="flex-1 max-w-[1160px] w-full mx-auto p-3 sm:p-5 space-y-4 animate-fade-in-up">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-[#262421] border border-[#3d3a35] rounded-xl px-4 py-3">
        <div className="flex items-center gap-3">
          <button
            onClick={onBack}
            className="cc-btn-secondary px-3 py-1.5 rounded-md text-xs flex items-center gap-1.5"
          >
            <ArrowLeft size={14} />
            Board
          </button>
          <div>
            <h1 className="font-display font-extrabold text-lg text-white flex items-center gap-2">
              <Puzzle size={18} className="text-[#81b64c]" />
              Personal Mistake Puzzles
            </h1>
            <p className="text-xs text-[#9b9892]">
              Spaced-repetition drills built automatically from your own blunders & misses
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-[#f7c631]/15 border border-[#f7c631]/40 text-[#fae07a] text-xs font-bold">
            <Flame size={13} /> {streak} streak
          </span>
          <span className="px-2.5 py-1.5 rounded-md bg-[#21201d] border border-[#3d3a35] text-xs font-semibold text-[#e8e6e3]">
            Due: <strong className="text-[#9dd463]">{stats.due}</strong> / {stats.total} · {stats.accuracy}% acc
          </span>
          <button
            onClick={() => setDueOnly((v) => !v)}
            className="cc-btn-secondary px-2.5 py-1.5 rounded-md text-xs"
          >
            {dueOnly ? 'Show All' : 'Due Only'}
          </button>
          <button
            onClick={handleBackfill}
            className="cc-btn-secondary p-2 rounded-md"
            title="Scan reviewed games for new puzzles"
          >
            <RefreshCw size={14} />
          </button>
        </div>
      </div>

      {loading ? (
        <div className="py-20 flex justify-center">
          <Loader2 size={26} className="animate-spin text-[#81b64c]" />
        </div>
      ) : !current ? (
        <div className="rounded-xl bg-[#262421] border border-[#3d3a35] p-12 text-center space-y-3">
          <Puzzle size={36} className="mx-auto text-[#81b64c]/70" />
          <div className="font-display font-bold text-base text-white">
            {dueOnly && stats.total > 0 ? 'All caught up for today!' : 'No Personal Puzzles Yet'}
          </div>
          <p className="text-xs text-[#a7a49e] max-w-md mx-auto">
            {dueOnly && stats.total > 0
              ? 'You finished every due puzzle. Switch to "Show All" to keep practicing or review more games!'
              : 'Review your games first — every mistake, miss, and blunder automatically turns into a spaced-repetition puzzle.'}
          </p>
          {dueOnly && stats.total > 0 && (
            <button onClick={() => setDueOnly(false)} className="cc-btn-primary px-4 py-2 rounded-lg text-xs">
              Practice All Puzzles ({stats.total})
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,520px)_1fr] gap-5 items-start">
          <div className="w-full max-w-[min(100%,calc(100vh-210px),520px)] mx-auto">
            <ChessBoard
              fen={displayFen || current.fen}
              flipped={current.color === 'black'}
              lastMove={lastMove}
              hintSquare={hintSquare}
              engineArrows={bestArrow}
              interactive={status !== 'correct' && status !== 'revealed'}
              onMove={handleMove}
            />
          </div>

          <div className="rounded-xl bg-[#262421] border border-[#3d3a35] p-4 space-y-3.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ClassificationBadge type={current.classification || 'blunder'} size="md" />
                <div>
                  <div className="font-display font-bold text-sm text-white">
                    Puzzle {idx + 1} / {puzzles.length} · {current.color === 'white' ? 'White' : 'Black'} to move
                  </div>
                  <div className="text-[11px] text-[#9b9892]">
                    vs {current.opponent} {current.opening ? `· ${current.opening}` : ''}
                  </div>
                </div>
              </div>
              <span className="text-xs font-bold text-[#ee6b5b]">-{current.win_loss}%</span>
            </div>

            <div className="rounded-lg bg-[#21201d] border border-[#34312d] p-3 text-xs text-[#d9d6d0]">
              In the game, you played{' '}
              <span className="font-mono font-bold text-[#f59c99]">{current.played_san}</span>.
              Find the much stronger move!
            </div>

            {current.tags?.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {current.tags.map((t) => (
                  <span
                    key={t}
                    className="text-[10px] font-semibold uppercase px-2 py-0.5 rounded-full bg-[#2e2c28] border border-[#45423d] text-[#c7c4be]"
                  >
                    {t}
                  </span>
                ))}
              </div>
            )}

            {feedback && (
              <div
                className={`rounded-lg p-3 text-xs leading-relaxed border flex items-start gap-2 ${
                  status === 'correct'
                    ? 'bg-[#81b64c]/15 border-[#81b64c]/40 text-[#c9e6a8]'
                    : status === 'wrong'
                    ? 'bg-[#ca3431]/15 border-[#ca3431]/40 text-[#f5b4b2]'
                    : 'bg-[#2e2c28] border-[#45423d] text-[#e8e6e3]'
                }`}
              >
                {status === 'correct' ? (
                  <CheckCircle2 size={15} className="shrink-0 mt-0.5 text-[#9dd463]" />
                ) : status === 'wrong' ? (
                  <XCircle size={15} className="shrink-0 mt-0.5 text-[#ee6b5b]" />
                ) : null}
                <span>{feedback}</span>
              </div>
            )}

            <div className="flex flex-wrap gap-2 pt-1">
              {status !== 'correct' && status !== 'revealed' && (
                <>
                  <button
                    onClick={() => setHintActive(true)}
                    className="cc-btn-secondary px-3 py-2 rounded-lg text-xs flex items-center gap-1.5"
                  >
                    <Lightbulb size={13} className="text-[#f7c631]" />
                    {hintActive ? 'Hint Active' : 'Show Hint'}
                  </button>
                  <button
                    onClick={handleReveal}
                    className="cc-btn-secondary px-3 py-2 rounded-lg text-xs flex items-center gap-1.5"
                  >
                    <Eye size={13} />
                    Reveal
                  </button>
                </>
              )}
              <button
                onClick={() => onOpenGame?.(current.game_id)}
                className="cc-btn-secondary px-3 py-2 rounded-lg text-xs"
              >
                Open Game
              </button>
              <button
                onClick={() => setIdx((i) => (i + 1) % puzzles.length)}
                className="cc-btn-primary px-4 py-2 rounded-lg text-xs flex items-center gap-1.5 ml-auto"
              >
                Next Puzzle
                <ArrowRight size={13} />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
