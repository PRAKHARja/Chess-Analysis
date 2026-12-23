import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  TrendingUp,
  TrendingDown,
  Target,
  AlertTriangle,
  Sparkles,
  Award,
  Loader2,
  RotateCcw,
  BookOpen,
  Crosshair,
  ShieldAlert,
  BarChart3,
} from 'lucide-react';
import ClassificationBadge from './ClassificationBadge';
import { CLASSIFICATION_META } from '../utils';
import { apiFetch } from '../api';

const DIST_ORDER = [
  'brilliant',
  'great',
  'best',
  'excellent',
  'good',
  'book',
  'inaccuracy',
  'mistake',
  'miss',
  'blunder',
];

function DeltaBadge({ value, unit = '', inverse = false }) {
  if (value == null || value === 0) return null;
  const good = inverse ? value < 0 : value > 0;
  const sign = value > 0 ? '+' : '';
  return (
    <span
      className={`inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
        good
          ? 'bg-[#81b64c]/20 text-[#a5de6b]'
          : 'bg-[#ca3431]/20 text-[#f5a8a6]'
      }`}
    >
      {good ? <TrendingUp size={10} /> : <TrendingDown size={10} />}
      {sign}
      {value}
      {unit}
    </span>
  );
}

function TrendChart({ trend = [], onOpenGame }) {
  if (!trend.length) {
    return (
      <div className="h-[180px] flex items-center justify-center text-xs text-[#8d8a84]">
        Review at least 1 game to see your accuracy trend.
      </div>
    );
  }
  const w = 680;
  const h = 190;
  const padL = 36;
  const padR = 16;
  const padT = 18;
  const padB = 28;
  const usableW = w - padL - padR;
  const usableH = h - padT - padB;

  const accs = trend.map((t) => Number(t.accuracy || 0));
  const minVal = Math.max(0, Math.floor((Math.min(...accs, 50) - 8) / 10) * 10);
  const maxVal = Math.min(100, Math.ceil((Math.max(...accs, 90) + 5) / 10) * 10);
  const span = Math.max(10, maxVal - minVal);

  const toX = (i) =>
    trend.length === 1 ? padL + usableW / 2 : padL + (i / (trend.length - 1)) * usableW;
  const toY = (val) => padT + ((maxVal - val) / span) * usableH;

  const linePath = trend
    .map((t, i) => `${i === 0 ? 'M' : 'L'} ${toX(i).toFixed(1)} ${toY(t.accuracy || 0).toFixed(1)}`)
    .join(' ');
  const areaPath =
    trend.length > 1
      ? `${linePath} L ${toX(trend.length - 1).toFixed(1)} ${padT + usableH} L ${toX(0).toFixed(1)} ${padT + usableH} Z`
      : '';

  const yTicks = [minVal, Math.round((minVal + maxVal) / 2), maxVal];

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-[190px] block select-none">
      {/* Horizontal gridlines */}
      {yTicks.map((tick) => (
        <g key={tick}>
          <line
            x1={padL}
            y1={toY(tick)}
            x2={w - padR}
            y2={toY(tick)}
            stroke="#3a3733"
            strokeDasharray="3 3"
          />
          <text
            x={padL - 8}
            y={toY(tick) + 3.5}
            textAnchor="end"
            fill="#8d8a84"
            fontSize="10"
            fontWeight="600"
          >
            {tick}%
          </text>
        </g>
      ))}
      {areaPath && (
        <path d={areaPath} fill="#81b64c" opacity="0.16" />
      )}
      {trend.length > 1 && (
        <path d={linePath} fill="none" stroke="#81b64c" strokeWidth="2.5" strokeLinejoin="round" />
      )}
      {trend.map((pt, i) => {
        const cx = toX(i);
        const cy = toY(pt.accuracy || 0);
        const dotColor =
          pt.outcome === 'win' ? '#81b64c' : pt.outcome === 'loss' ? '#e55c58' : '#b5b2ac';
        return (
          <g
            key={`${pt.gameId}-${i}`}
            className="cursor-pointer group"
            onClick={() => onOpenGame?.(pt.gameId)}
          >
            <circle cx={cx} cy={cy} r={10} fill="transparent" />
            <circle
              cx={cx}
              cy={cy}
              r={4.5}
              fill={dotColor}
              stroke="#21201d"
              strokeWidth="2"
            />
            <title>{`Game #${pt.index}: vs ${pt.opponent} (${pt.outcome.toUpperCase()}) · ${pt.accuracy}% · Elo ${pt.estElo}`}</title>
          </g>
        );
      })}
      <text x={padL} y={h - 6} fill="#7d7a74" fontSize="10">
        Older games
      </text>
      <text x={w - padR} y={h - 6} textAnchor="end" fill="#7d7a74" fontSize="10">
        Most recent
      </text>
    </svg>
  );
}

export default function DashboardView({
  onBack,
  onOpenGame,
  onJumpToRetryMove,
  onOpenImport,
  refreshKey = 0,
}) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [player, setPlayer] = useState('auto');
  const [limit, setLimit] = useState('all');

  useEffect(() => {
    setLoading(true);
    const params = new URLSearchParams();
    params.set('player', player);
    if (limit !== 'all') params.set('limit', limit);
    apiFetch(`/api/dashboard?${params.toString()}`)
      .then((r) => r.json())
      .then((d) => setData(d))
      .catch(() => setData(null))
      .finally(() => setLoading(false));
  }, [player, limit, refreshKey]);

  if (loading && !data) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center py-24 gap-3">
        <Loader2 size={28} className="animate-spin text-[#81b64c]" />
        <div className="text-sm text-[#a7a49e]">Crunching stats across all reviewed games...</div>
      </div>
    );
  }

  const gamesAnalyzed = data?.gamesAnalyzed || 0;
  const overall = data?.overall || {};
  const imp = data?.improvements || {};
  const deltas = imp.deltas || {};
  const mp = data?.missedPatterns || {};
  const maxClassCount = Math.max(
    1,
    ...DIST_ORDER.map((k) => Number(data?.classifications?.[k] || 0))
  );

  return (
    <div className="flex-1 max-w-[1280px] w-full mx-auto p-3 sm:p-5 space-y-4 animate-fade-in-up">
      {/* Header Bar */}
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
              <BarChart3 size={18} className="text-[#81b64c]" />
              Performance & Coach Dashboard
            </h1>
            <p className="text-xs text-[#9b9892]">
              {data?.player === '__all__'
                ? 'Combined stats across all reviewed sides'
                : `Personal stats for ${data?.player}`}
              {` · ${gamesAnalyzed} game${gamesAnalyzed === 1 ? '' : 's'} analyzed`}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={player}
            onChange={(e) => setPlayer(e.target.value)}
            className="bg-[#21201d] border border-[#45423d] rounded-md px-2.5 py-1.5 text-xs font-semibold text-white focus:outline-none focus:border-[#81b64c]"
          >
            <option value="auto">
              Auto {data?.connectedUsername ? `(${data.connectedUsername})` : '(All)'}
            </option>
            <option value="__all__">All Players Combined</option>
            {(data?.availablePlayers || []).map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>

          <select
            value={limit}
            onChange={(e) => setLimit(e.target.value)}
            className="bg-[#21201d] border border-[#45423d] rounded-md px-2.5 py-1.5 text-xs font-semibold text-white focus:outline-none focus:border-[#81b64c]"
          >
            <option value="all">All Time</option>
            <option value="10">Last 10 Games</option>
            <option value="25">Last 25 Games</option>
            <option value="50">Last 50 Games</option>
          </select>
        </div>
      </div>

      {/* Empty State */}
      {gamesAnalyzed === 0 ? (
        <div className="rounded-xl bg-[#262421] border border-[#3d3a35] p-12 text-center space-y-3">
          <Award size={38} className="mx-auto text-[#81b64c]/70" />
          <div className="font-display font-bold text-lg text-white">No Reviewed Games Yet</div>
          <p className="text-sm text-[#a7a49e] max-w-md mx-auto">
            Review your games from Chess.com, Lichess, or PGN to unlock combined stats, improvement trends, personalized coaching, and recurring missed moves.
          </p>
          <button
            onClick={onOpenImport}
            className="cc-btn-primary px-5 py-2.5 rounded-lg text-sm"
          >
            Import & Review a Game
          </button>
        </div>
      ) : (
        <>
          {/* KPI Row */}
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            <div className="rounded-xl bg-[#262421] border border-[#3d3a35] p-3.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#9b9892]">
                Games / Record
              </div>
              <div className="font-display font-extrabold text-2xl text-white mt-1">
                {gamesAnalyzed}
              </div>
              <div className="flex items-center gap-1.5 mt-1.5 text-[11px] font-bold">
                <span className="text-[#9dd463]">{overall.wins}W</span>
                <span className="text-[#b5b2ac]">{overall.draws}D</span>
                <span className="text-[#ee6b5b]">{overall.losses}L</span>
                <span className="ml-auto text-[#a7a49e] font-normal">{overall.winRate}%</span>
              </div>
            </div>

            <div className="rounded-xl bg-[#262421] border border-[#3d3a35] p-3.5">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#9b9892]">
                  Avg Accuracy
                </span>
                {imp.available && <DeltaBadge value={deltas.accuracy} unit="%" />}
              </div>
              <div className="font-display font-extrabold text-2xl text-white mt-1">
                {overall.accuracy}%
              </div>
              <div className="text-[11px] text-[#9b9892] mt-1.5">
                ACPL: <span className="text-[#e8e6e3] font-semibold">{overall.acpl} cp</span>
              </div>
            </div>

            <div className="rounded-xl bg-[#262421] border border-[#3d3a35] p-3.5">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#9b9892]">
                  Est. Game Elo
                </span>
                {imp.available && <DeltaBadge value={deltas.estElo} />}
              </div>
              <div className="font-display font-extrabold text-2xl text-white mt-1">
                {overall.estElo || '—'}
              </div>
              <div className="text-[11px] text-[#9b9892] mt-1.5">
                Best:{' '}
                {overall.bestAccuracyGame ? (
                  <button
                    onClick={() => onOpenGame?.(overall.bestAccuracyGame.gameId)}
                    className="text-[#9dd463] font-semibold hover:underline"
                  >
                    {overall.bestAccuracy}%
                  </button>
                ) : (
                  `${overall.bestAccuracy}%`
                )}
              </div>
            </div>

            <div className="rounded-xl bg-[#262421] border border-[#3d3a35] p-3.5">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#9b9892]">
                  Blunders / Game
                </span>
                {imp.available && <DeltaBadge value={deltas.blundersPerGame} inverse />}
              </div>
              <div className="font-display font-extrabold text-2xl text-[#f59c99] mt-1">
                {overall.blundersPerGame}
              </div>
              <div className="text-[11px] text-[#9b9892] mt-1.5">
                Total: <span className="text-white font-semibold">{overall.totalBlunders}</span> · Misses: {overall.totalMisses}
              </div>
            </div>

            <div className="rounded-xl bg-[#262421] border border-[#3d3a35] p-3.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#9b9892]">
                Highlights
              </div>
              <div className="flex items-center gap-3 mt-1.5">
                <div className="flex items-center gap-1.5">
                  <ClassificationBadge type="brilliant" size="sm" />
                  <span className="font-display font-extrabold text-xl text-white">
                    {overall.totalBrilliants}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <ClassificationBadge type="great" size="sm" />
                  <span className="font-display font-extrabold text-xl text-white">
                    {overall.totalGreats}
                  </span>
                </div>
              </div>
              <div className="text-[11px] text-[#9b9892] mt-1.5">
                Across {overall.totalMoves} moves
              </div>
            </div>
          </div>

          {/* Where You Improved vs Where You Should Improve */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Improvements vs Past */}
            <div className="rounded-xl bg-[#262421] border border-[#81b64c]/40 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded-lg bg-[#81b64c]/20 flex items-center justify-center">
                    <TrendingUp size={16} className="text-[#9dd463]" />
                  </div>
                  <div>
                    <h2 className="font-display font-bold text-sm text-white">
                      Where You Have Improved
                    </h2>
                    <p className="text-[11px] text-[#9b9892]">
                      {imp.available
                        ? `Recent ${imp.recentGames} game${imp.recentGames > 1 ? 's' : ''} vs earlier ${imp.olderGames}`
                        : 'Review 2+ games to track progress over time'}
                    </p>
                  </div>
                </div>
              </div>

              {imp.available ? (
                <>
                  {/* Comparison Pills */}
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { label: 'Opening', key: 'opening' },
                      { label: 'Middle', key: 'middlegame' },
                      { label: 'Endgame', key: 'endgame' },
                    ].map((ph) => {
                      const d = deltas.phases?.[ph.key];
                      const rVal = imp.recent?.phases?.[ph.key];
                      const oVal = imp.older?.phases?.[ph.key];
                      return (
                        <div key={ph.key} className="rounded-lg bg-[#21201d] border border-[#34312d] p-2.5 text-center">
                          <div className="text-[10px] uppercase tracking-wider font-bold text-[#8d8a84]">
                            {ph.label}
                          </div>
                          <div className="font-display font-bold text-base text-white mt-0.5">
                            {rVal != null ? `${rVal}%` : '—'}
                          </div>
                          <div className="mt-1 flex items-center justify-center gap-1 text-[10px] text-[#8d8a84]">
                            {oVal != null ? `${oVal}% →` : ''}
                            <DeltaBadge value={d} unit="%" />
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {imp.winsList?.length > 0 ? (
                    <ul className="space-y-1.5">
                      {imp.winsList.map((txt, i) => (
                        <li
                          key={i}
                          className="flex items-start gap-2 text-xs text-[#d6edc0] bg-[#81b64c]/10 border border-[#81b64c]/25 rounded-md px-3 py-2"
                        >
                          <Sparkles size={13} className="shrink-0 text-[#9dd463] mt-0.5" />
                          <span>{txt}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <div className="text-xs text-[#a7a49e] bg-[#21201d] rounded-md px-3 py-2 border border-[#34312d]">
                      Your play has been steady — focus on the suggestions on the right to push your accuracy up!
                    </div>
                  )}

                  {imp.regressions?.length > 0 && (
                    <div className="space-y-1 pt-1">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-[#ee6b5b]">
                        Watch Out (Recent Dips)
                      </div>
                      {imp.regressions.map((txt, i) => (
                        <div key={i} className="text-xs text-[#f5b4b2] flex items-center gap-2">
                          <TrendingDown size={12} className="shrink-0" />
                          <span>{txt}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <div className="p-4 rounded-lg bg-[#21201d] border border-[#34312d] text-xs text-[#a7a49e]">
                  Analyze one more game to unlock your Earlier vs Recent improvement deltas across accuracy, Elo, blunders, and game phases!
                </div>
              )}
            </div>

            {/* Actionable Coach Suggestions */}
            <div className="rounded-xl bg-[#262421] border border-[#3d3a35] p-4 space-y-3">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-[#f7c631]/20 flex items-center justify-center">
                  <Target size={16} className="text-[#f7c631]" />
                </div>
                <div>
                  <h2 className="font-display font-bold text-sm text-white">
                    Where You Should Improve
                  </h2>
                  <p className="text-[11px] text-[#9b9892]">
                    Personalized priorities based on your actual mistakes
                  </p>
                </div>
              </div>

              <div className="space-y-2 max-h-[290px] overflow-y-auto pr-1">
                {(data?.suggestions || []).map((sug, idx) => (
                  <div
                    key={idx}
                    className="rounded-lg bg-[#21201d] border border-[#34312d] p-3 hover:border-[#524e47] transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`text-[9px] font-extrabold uppercase px-1.5 py-0.5 rounded shrink-0 ${
                            sug.priority === 'high'
                              ? 'bg-[#ca3431]/25 text-[#f59c99] border border-[#ca3431]/40'
                              : 'bg-[#f7c631]/20 text-[#fae07a] border border-[#f7c631]/40'
                          }`}
                        >
                          {sug.priority === 'high' ? 'High' : 'Focus'}
                        </span>
                        <span className="text-xs font-bold text-white truncate">{sug.title}</span>
                      </div>
                      <span className="text-[10px] font-semibold text-[#9b9892] shrink-0">
                        {sug.metric}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#c7c4be] leading-relaxed">{sug.advice}</p>
                    {sug.sampleGameId && (
                      <button
                        onClick={() => onOpenGame?.(sug.sampleGameId)}
                        className="mt-1.5 text-[11px] font-bold text-[#9dd463] hover:underline"
                      >
                        Review sample game →
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Trend Chart */}
          <div className="rounded-xl bg-[#262421] border border-[#3d3a35] p-4">
            <div className="flex items-center justify-between mb-2">
              <h2 className="font-display font-bold text-sm text-white">
                Accuracy Over Time
              </h2>
              <div className="flex items-center gap-3 text-[10px] text-[#9b9892]">
                <span className="flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-[#81b64c]" /> Win
                </span>
                <span className="flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-[#b5b2ac]" /> Draw
                </span>
                <span className="flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-[#e55c58]" /> Loss
                </span>
              </div>
            </div>
            <TrendChart trend={data?.trend || []} onOpenGame={onOpenGame} />
          </div>

          {/* MOVES YOU USUALLY MISS (Signature Feature!) */}
          <div className="rounded-xl bg-[#262421] border border-[#e58f2a]/40 p-4 space-y-4">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-[#e58f2a]/20 flex items-center justify-center">
                <Crosshair size={18} className="text-[#f5aa53]" />
              </div>
              <div>
                <h2 className="font-display font-bold text-base text-white">
                  Moves & Tactics You Usually Miss
                </h2>
                <p className="text-xs text-[#9b9892]">
                  Exact candidate moves, move types, and pieces you miss or hang most often — click any example to retry it on the board!
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              {/* Missed Move Categories */}
              <div className="rounded-lg bg-[#21201d] border border-[#34312d] p-3 space-y-2.5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#f5aa53]">
                  Most Missed Move Types
                </div>
                {mp.categories?.length ? (
                  <div className="space-y-2">
                    {mp.categories.slice(0, 6).map((c) => {
                      const maxC = mp.categories[0].count || 1;
                      return (
                        <div key={c.category} className="space-y-0.5">
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-[#e8e6e3] font-medium truncate">{c.category}</span>
                            <span className="text-[#f5aa53] font-bold shrink-0 ml-2">
                              {c.count}× <span className="text-[10px] text-[#8d8a84] font-normal">(-{c.avgWinLoss}%)</span>
                            </span>
                          </div>
                          <div className="h-1.5 rounded-full bg-[#36332f] overflow-hidden">
                            <div
                              className="h-full rounded-full bg-[#e58f2a]"
                              style={{ width: `${(c.count / maxC) * 100}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="text-xs text-[#8d8a84]">No missed move patterns yet!</div>
                )}
              </div>

              {/* Tactical Blind Spots & Hanging Pieces */}
              <div className="rounded-lg bg-[#21201d] border border-[#34312d] p-3 space-y-3">
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#9dd463] mb-2">
                    Tactical Motifs Missed
                  </div>
                  {mp.motifs?.length ? (
                    <div className="flex flex-wrap gap-1.5">
                      {mp.motifs.map((m) => (
                        <span
                          key={m.motif}
                          className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-[#2e2c28] border border-[#45423d] text-[#e8e6e3]"
                        >
                          {m.motif} <strong className="text-[#f7c631] ml-1">{m.count}×</strong>
                        </span>
                      ))}
                    </div>
                  ) : (
                    <div className="text-xs text-[#8d8a84]">No recurring tactical misses yet.</div>
                  )}
                </div>

                <div className="pt-2.5 border-t border-[#302e2b]">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#f59c99] mb-2">
                    <ShieldAlert size={12} />
                    Pieces Hung Most Often
                  </div>
                  {mp.hangingPieces?.length ? (
                    <div className="flex flex-wrap gap-1.5">
                      {mp.hangingPieces.map((h) => (
                        <span
                          key={h.piece}
                          className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-[#ca3431]/15 border border-[#ca3431]/40 text-[#f5b4b2]"
                        >
                          {h.piece} <strong className="text-white ml-1">{h.count}×</strong>
                        </span>
                      ))}
                    </div>
                  ) : (
                    <div className="text-xs text-[#8d8a84]">Zero hanging pieces recorded!</div>
                  )}
                </div>
              </div>

              {/* Repeated Exact Missed Best Moves */}
              <div className="rounded-lg bg-[#21201d] border border-[#34312d] p-3 space-y-2">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#e8e6e3]">
                  Most Frequently Missed Moves
                </div>
                {mp.topMoves?.length ? (
                  <div className="space-y-1.5 max-h-[210px] overflow-y-auto pr-1">
                    {mp.topMoves.slice(0, 8).map((tm) => (
                      <div
                        key={tm.san}
                        className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-[#2a2824] hover:bg-[#33302b] transition-colors"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-xs">
                            <span className="font-mono font-extrabold text-[#9dd463]">
                              {tm.san}
                            </span>
                            <span className="text-[10px] text-[#9b9892]">
                              missed {tm.count}× · -{tm.avgWinLoss}%
                            </span>
                          </div>
                          <div className="text-[10px] text-[#8d8a84] truncate">
                            instead of {tm.example.playedSan} vs {tm.example.opponent}
                          </div>
                        </div>
                        <button
                          onClick={() =>
                            onJumpToRetryMove?.(tm.example.gameId, tm.example.ply)
                          }
                          className="cc-btn-secondary px-2 py-1 rounded text-[10px] flex items-center gap-1 shrink-0"
                          title="Open this position in Retry Mode"
                        >
                          <RotateCcw size={10} />
                          Retry
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-xs text-[#8d8a84]">No missed moves logged yet.</div>
                )}
              </div>
            </div>

            {/* Biggest Missed Moments to Practice */}
            {mp.worstExamples?.length > 0 && (
              <div className="space-y-2">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#c7c4be] flex items-center gap-1.5">
                  <AlertTriangle size={12} className="text-[#ee6b5b]" />
                  Your Biggest Missed Opportunities (Practice Drills)
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {mp.worstExamples.slice(0, 4).map((ex, i) => (
                    <div
                      key={`${ex.gameId}-${ex.ply}-${i}`}
                      className="rounded-lg bg-[#21201d] border border-[#34312d] p-3 flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 text-xs font-bold text-white">
                          <ClassificationBadge type={ex.classification} size="xs" />
                          <span>
                            {ex.moveNumber}
                            {ex.color === 'white' ? '.' : '...'} played{' '}
                            <span className="text-[#f59c99] font-mono">{ex.playedSan}</span> → best{' '}
                            <span className="text-[#9dd463] font-mono">{ex.bestSan}</span>
                          </span>
                          <span className="ml-auto text-[10px] font-bold text-[#ee6b5b]">
                            -{ex.winLoss}%
                          </span>
                        </div>
                        <div className="text-[11px] text-[#b9b5ac] mt-1 line-clamp-2">
                          {ex.whyBest}
                        </div>
                        <div className="text-[10px] text-[#7d7a74] mt-1">
                          vs {ex.opponent} · {ex.phase} · {ex.date}
                        </div>
                      </div>
                      <button
                        onClick={() => onJumpToRetryMove?.(ex.gameId, ex.ply)}
                        className="cc-btn-primary px-2.5 py-1.5 rounded-md text-[11px] flex items-center gap-1 shrink-0"
                      >
                        <RotateCcw size={11} />
                        Retry
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Bottom Row: Classifications + White/Black + Openings */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {/* Classification Distribution */}
            <div className="rounded-xl bg-[#262421] border border-[#3d3a35] p-4 space-y-2.5">
              <h2 className="font-display font-bold text-sm text-white">
                Move Quality Breakdown
              </h2>
              <div className="space-y-2">
                {DIST_ORDER.map((key) => {
                  const cnt = Number(data?.classifications?.[key] || 0);
                  const meta = CLASSIFICATION_META[key];
                  return (
                    <div key={key} className="grid grid-cols-[90px_1fr_36px] items-center gap-2 text-xs">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <ClassificationBadge type={key} size="xs" />
                        <span className="text-[#d9d6d0] truncate">{meta.label}</span>
                      </div>
                      <div className="h-2 rounded-full bg-[#36332f] overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-500"
                          style={{
                            width: `${(cnt / maxClassCount) * 100}%`,
                            backgroundColor: meta.color,
                          }}
                        />
                      </div>
                      <span className="text-right font-bold text-white">{cnt}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* White vs Black & Phases */}
            <div className="rounded-xl bg-[#262421] border border-[#3d3a35] p-4 space-y-4">
              <div>
                <h2 className="font-display font-bold text-sm text-white mb-2.5">
                  White vs Black
                </h2>
                <div className="grid grid-cols-2 gap-2.5">
                  {[
                    { key: 'white', label: 'As White', bg: 'bg-[#f0efe9] text-[#21201d]' },
                    { key: 'black', label: 'As Black', bg: 'bg-[#3d3a35] text-[#f0efe9]' },
                  ].map((c) => {
                    const stats = data?.byColor?.[c.key] || {};
                    return (
                      <div
                        key={c.key}
                        className="rounded-lg bg-[#21201d] border border-[#34312d] p-3 space-y-1 text-center"
                      >
                        <span className={`inline-block text-[10px] font-bold px-2 py-0.5 rounded ${c.bg}`}>
                          {c.label}
                        </span>
                        <div className="font-display font-extrabold text-xl text-white pt-1">
                          {stats.games ? `${stats.accuracy}%` : '—'}
                        </div>
                        <div className="text-[10px] text-[#9b9892]">
                          {stats.games || 0} games · {stats.winRate || 0}% score
                        </div>
                        <div className="text-[10px] text-[#f59c99]">
                          {stats.blundersPerGame || 0} blunders/g
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="pt-2 border-t border-[#34312d] space-y-2">
                <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#9b9892]">
                  Accuracy by Phase
                </h3>
                {[
                  { key: 'opening', label: 'Opening', color: '#d5a47d' },
                  { key: 'middlegame', label: 'Middlegame', color: '#81b64c' },
                  { key: 'endgame', label: 'Endgame', color: '#5c8bb0' },
                ].map((ph) => {
                  const val = overall.phases?.[ph.key];
                  return (
                    <div key={ph.key} className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="text-[#d9d6d0]">{ph.label}</span>
                        <span className="font-bold text-white">{val != null ? `${val}%` : '—'}</span>
                      </div>
                      <div className="h-2 rounded-full bg-[#36332f] overflow-hidden">
                        <div
                          className="h-full rounded-full"
                          style={{ width: `${val || 0}%`, backgroundColor: ph.color }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Openings Performance */}
            <div className="rounded-xl bg-[#262421] border border-[#3d3a35] p-4 space-y-3">
              <div className="flex items-center gap-2">
                <BookOpen size={15} className="text-[#d5a47d]" />
                <h2 className="font-display font-bold text-sm text-white">
                  Opening Performance
                </h2>
              </div>
              {data?.openings?.all?.length ? (
                <div className="space-y-1.5 max-h-[270px] overflow-y-auto pr-1">
                  {data.openings.all.map((op) => (
                    <button
                      key={op.name}
                      onClick={() => onOpenGame?.(op.sampleGameId)}
                      className="w-full text-left rounded-lg bg-[#21201d] border border-[#34312d] hover:border-[#81b64c]/60 px-3 py-2 transition-colors"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-white truncate">{op.name}</span>
                        <span
                          className={`font-bold shrink-0 ${
                            op.accuracy >= 85
                              ? 'text-[#9dd463]'
                              : op.accuracy >= 70
                              ? 'text-[#f7c631]'
                              : 'text-[#f59c99]'
                          }`}
                        >
                          {op.accuracy}%
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[10px] text-[#9b9892] mt-0.5">
                        <span>
                          {op.games} game{op.games > 1 ? 's' : ''} · {op.winRate}% score
                        </span>
                        <span>{op.blundersPerGame} blunders/g</span>
                      </div>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="text-xs text-[#8d8a84]">No opening stats yet.</div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
