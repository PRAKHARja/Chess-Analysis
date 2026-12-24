import React from 'react';
import {
  RotateCcw,
  Award,
  TrendingUp,
  BookOpen,
  Share2,
  Download,
  Clock,
  Trophy,
  Flag,
  WifiOff,
  Handshake,
} from 'lucide-react';
import ClassificationBadge from './ClassificationBadge';
import { formatSecondsShort, getGameTermination } from '../utils';

const REVIEW_ROWS = [
  { key: 'brilliant', label: 'Brilliant' },
  { key: 'great', label: 'Great' },
  { key: 'best', label: 'Best' },
  { key: 'excellent', label: 'Excellent' },
  { key: 'good', label: 'Good' },
  { key: 'book', label: 'Book' },
  { key: 'inaccuracy', label: 'Inaccuracy' },
  { key: 'mistake', label: 'Mistake' },
  { key: 'miss', label: 'Miss' },
  { key: 'blunder', label: 'Blunder' },
];

export default function GameReviewPanel({
  analysis,
  onJumpToClassification,
  onStartRetryAll,
  onShareGame,
  onDownloadPgn,
  mistakeCount = 0,
}) {
  if (!analysis) {
    return (
      <div className="p-6 text-center space-y-2">
        <Award size={32} className="mx-auto text-[#81b64c]/70" />
        <div className="font-display font-bold text-sm text-white">No Game Reviewed Yet</div>
        <p className="text-xs text-[#9b9892]">
          Import a game from Chess.com, Lichess, or paste a PGN to generate a full Game Review with accuracy, estimated Elo, and coach explanations.
        </p>
      </div>
    );
  }

  const { meta, summary, opening } = analysis;
  const w = summary.white;
  const b = summary.black;
  const termination = getGameTermination(analysis);

  const renderTermIcon = (reason) => {
    switch (reason) {
      case 'resignation':
        return <Flag size={15} className="text-[#f5aa53] shrink-0" />;
      case 'abandonment':
        return <WifiOff size={15} className="text-[#ee6b5b] shrink-0" />;
      case 'timeout':
        return <Clock size={15} className="text-[#f7c631] shrink-0" />;
      case 'agreement':
      case 'repetition':
      case 'insufficient':
      case 'stalemate':
      case 'fifty_move':
      case 'draw':
        return <Handshake size={15} className="text-[#b5b2ac] shrink-0" />;
      default:
        return <Trophy size={15} className="text-[#81b64c] shrink-0" />;
    }
  };

  const renderPhaseBar = (label, key) => {
    const wp = w.phases?.[key]?.accuracy;
    const bp = b.phases?.[key]?.accuracy;
    if (wp == null && bp == null) return null;
    return (
      <div key={key} className="space-y-1">
        <div className="flex items-center justify-between text-[11px]">
          <span className="font-bold text-[#e8e5dc] w-11">{wp != null ? `${wp}%` : '—'}</span>
          <span className="text-[#a7a49e] uppercase tracking-wider font-semibold text-[10px]">
            {label}
          </span>
          <span className="font-bold text-[#c9c6bf] w-11 text-right">
            {bp != null ? `${bp}%` : '—'}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          <div className="h-1.5 rounded-full bg-[#3a3733] overflow-hidden flex justify-end">
            <div
              className="h-full rounded-full bg-[#f0efe9] transition-all duration-500"
              style={{ width: `${wp ?? 0}%` }}
            />
          </div>
          <div className="h-1.5 rounded-full bg-[#3a3733] overflow-hidden">
            <div
              className="h-full rounded-full bg-[#81b64c] transition-all duration-500"
              style={{ width: `${bp ?? 0}%` }}
            />
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-3 animate-fade-in-up">
      {/* Game Result & Termination Banner (Resignation / Abandonment / Timeout / Checkmate / Draw) */}
      {termination && (
        <div
          className={`flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-lg border ${
            termination.winner === 'white'
              ? 'bg-[#2c2b27] border-[#e8e5dc]/35'
              : termination.winner === 'black'
              ? 'bg-[#1f1e1b] border-[#81b64c]/45'
              : 'bg-[#252421] border-[#4a4742]'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-full bg-[#36332e] border border-[#4a4742] flex items-center justify-center shrink-0">
              {renderTermIcon(termination.reason)}
            </div>
            <div className="min-w-0">
              <div className="font-display font-extrabold text-xs text-white truncate">
                {termination.summary}
              </div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[#9b9892]">
                {termination.label}
              </div>
            </div>
          </div>
          <span className="font-mono font-extrabold text-xs px-2 py-1 rounded bg-[#181715] border border-[#3d3a35] text-white shrink-0">
            {termination.result === '1/2-1/2' ? '½-½' : termination.result}
          </span>
        </div>
      )}

      {/* Opening Badge */}
      {opening?.name && (
        <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-[#21201d] border border-[#3d3a35]">
          <BookOpen size={14} className="text-[#d5a47d] shrink-0" />
          <div className="min-w-0">
            <div className="text-[11px] font-bold text-[#e8e6e3] truncate">
              {opening.eco ? `${opening.eco} · ` : ''}
              {opening.name}
            </div>
          </div>
        </div>
      )}

      {/* Accuracy Cards */}
      <div className="grid grid-cols-2 gap-2.5">
        <div className="rounded-lg bg-[#21201d] border border-[#3d3a35] p-3 text-center">
          <div className="flex items-center justify-center gap-1.5 mb-1">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#f0efe9] border border-black/30" />
            <span className="text-[11px] font-semibold text-[#c7c4be] truncate max-w-[110px]">
              {meta.white}
            </span>
          </div>
          <div className="font-display font-extrabold text-2xl text-white">
            {w.accuracy.toFixed(1)}
          </div>
          <div className="text-[10px] uppercase tracking-wider text-[#8d8a84] mt-0.5">
            Accuracy
          </div>
          <div className="mt-2 pt-2 border-t border-[#302e2b] flex items-center justify-center gap-1.5 text-[11px]">
            <TrendingUp size={12} className="text-[#81b64c]" />
            <span className="text-[#a7a49e]">Game Elo:</span>
            <span className="font-bold text-white">{w.estimatedElo}</span>
          </div>
        </div>

        <div className="rounded-lg bg-[#21201d] border border-[#3d3a35] p-3 text-center">
          <div className="flex items-center justify-center gap-1.5 mb-1">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#3d3a35] border border-[#6e6b65]" />
            <span className="text-[11px] font-semibold text-[#c7c4be] truncate max-w-[110px]">
              {meta.black}
            </span>
          </div>
          <div className="font-display font-extrabold text-2xl text-white">
            {b.accuracy.toFixed(1)}
          </div>
          <div className="text-[10px] uppercase tracking-wider text-[#8d8a84] mt-0.5">
            Accuracy
          </div>
          <div className="mt-2 pt-2 border-t border-[#302e2b] flex items-center justify-center gap-1.5 text-[11px]">
            <TrendingUp size={12} className="text-[#81b64c]" />
            <span className="text-[#a7a49e]">Game Elo:</span>
            <span className="font-bold text-white">{b.estimatedElo}</span>
          </div>
        </div>
      </div>

      {/* Retry Mistakes CTA */}
      {mistakeCount > 0 && (
        <button
          onClick={onStartRetryAll}
          className="cc-btn-primary w-full py-2.5 rounded-lg text-sm flex items-center justify-center gap-2"
        >
          <RotateCcw size={15} />
          Retry Mistakes ({mistakeCount})
        </button>
      )}

      {/* Classification Breakdown Table */}
      <div className="rounded-lg bg-[#21201d] border border-[#3d3a35] overflow-hidden">
        <div className="grid grid-cols-[1fr_auto_42px_42px] items-center px-3 py-1.5 bg-[#1b1a17] text-[10px] font-bold uppercase tracking-wider text-[#8d8a84]">
          <span>Move Type</span>
          <span className="w-7" />
          <span className="text-center">W</span>
          <span className="text-center">B</span>
        </div>
        <div className="divide-y divide-[#2d2b27]">
          {REVIEW_ROWS.map((row) => {
            const wc = w.counts?.[row.key] || 0;
            const bc = b.counts?.[row.key] || 0;
            return (
              <div
                key={row.key}
                className="grid grid-cols-[1fr_auto_42px_42px] items-center px-3 py-1.5 text-xs hover:bg-[#2a2825] transition-colors"
              >
                <span className="font-medium text-[#d9d6d0]">{row.label}</span>
                <span className="w-7 flex justify-center">
                  <ClassificationBadge type={row.key} size="xs" />
                </span>
                <button
                  disabled={wc === 0}
                  onClick={() => onJumpToClassification?.('white', row.key)}
                  className={`text-center font-bold rounded py-0.5 transition-colors ${
                    wc > 0
                      ? 'text-white hover:bg-[#3e3b35] cursor-pointer'
                      : 'text-[#5b5852] cursor-default'
                  }`}
                  title={wc > 0 ? `Jump to White's ${row.label} move` : undefined}
                >
                  {wc}
                </button>
                <button
                  disabled={bc === 0}
                  onClick={() => onJumpToClassification?.('black', row.key)}
                  className={`text-center font-bold rounded py-0.5 transition-colors ${
                    bc > 0
                      ? 'text-white hover:bg-[#3e3b35] cursor-pointer'
                      : 'text-[#5b5852] cursor-default'
                  }`}
                  title={bc > 0 ? `Jump to Black's ${row.label} move` : undefined}
                >
                  {bc}
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Phase Accuracy Breakdown */}
      <div className="rounded-lg bg-[#21201d] border border-[#3d3a35] p-3 space-y-2.5">
        <div className="text-[10px] font-bold uppercase tracking-wider text-[#8d8a84]">
          Game Phases
        </div>
        {renderPhaseBar('Opening', 'opening')}
        {renderPhaseBar('Middlegame', 'middlegame')}
        {renderPhaseBar('Endgame', 'endgame')}
        <div className="pt-1.5 flex items-center justify-between text-[10px] text-[#7d7a74] border-t border-[#2d2b27]">
          <span>Avg CPL: {w.avgCpLoss} (W) / {b.avgCpLoss} (B)</span>
          <span>Depth {meta.depth}</span>
        </div>
      </div>

      {/* Time Management Stats (when clock annotations exist) */}
      {(w.timeStats?.hasClock || b.timeStats?.hasClock) && (
        <div className="rounded-lg bg-[#21201d] border border-[#3d3a35] p-3 space-y-2">
          <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[#8d8a84]">
            <Clock size={12} className="text-[#f7c631]" />
            Time Management
          </div>
          <div className="grid grid-cols-2 gap-2 text-center text-[11px]">
            <div className="rounded bg-[#292723] p-2">
              <div className="text-[10px] text-[#9b9892]">White Avg/Move</div>
              <div className="font-bold text-white">{formatSecondsShort(w.timeStats?.avgTimeSec)}</div>
              <div className="text-[10px] text-[#f59c99]">
                {w.timeStats?.timeTroubleBlunders || 0} time trouble · {w.timeStats?.rushedBlunders || 0} rushed
              </div>
            </div>
            <div className="rounded bg-[#292723] p-2">
              <div className="text-[10px] text-[#9b9892]">Black Avg/Move</div>
              <div className="font-bold text-white">{formatSecondsShort(b.timeStats?.avgTimeSec)}</div>
              <div className="text-[10px] text-[#f59c99]">
                {b.timeStats?.timeTroubleBlunders || 0} time trouble · {b.timeStats?.rushedBlunders || 0} rushed
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Share & Export PGN */}
      <div className="grid grid-cols-2 gap-2">
        <button
          onClick={onShareGame}
          className="cc-btn-secondary py-2 px-3 rounded-lg text-xs flex items-center justify-center gap-1.5"
        >
          <Share2 size={13} className="text-[#81b64c]" />
          Share Link
        </button>
        <button
          onClick={onDownloadPgn}
          className="cc-btn-secondary py-2 px-3 rounded-lg text-xs flex items-center justify-center gap-1.5"
        >
          <Download size={13} />
          Export PGN
        </button>
      </div>
    </div>
  );
}
