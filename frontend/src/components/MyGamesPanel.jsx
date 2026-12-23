import React, { useEffect, useState } from 'react';
import {
  Link2,
  RefreshCw,
  Settings,
  Search,
  Loader2,
  CheckCircle2,
  Clock,
  Sparkles,
  ExternalLink,
} from 'lucide-react';
import { formatTimeControl } from '../utils';

function timeAgo(isoStr) {
  if (!isoStr) return 'Never';
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(isoStr).getTime()) / 1000));
  if (diffSec < 15) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const m = Math.floor(diffSec / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

export default function MyGamesPanel({
  account,
  games = [],
  loading = false,
  syncing = false,
  batchStatus = null,
  onOpenConnect,
  onSyncNow,
  onAnalyzeGame,
  onBatchReview,
  onOpenAnalyzedGame,
  onMarkAllSeen,
}) {
  const [timeFilter, setTimeFilter] = useState('all');
  const [outcomeFilter, setOutcomeFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [, setTick] = useState(0);

  // Refresh "time ago" label smoothly
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 15000);
    return () => clearInterval(id);
  }, []);

  if (!account?.connected) {
    return (
      <div className="rounded-xl bg-[#21201d] border border-[#3d3a35] p-5 text-center space-y-3 animate-fade-in-up">
        <div className="w-12 h-12 mx-auto rounded-full bg-[#81b64c]/20 border border-[#81b64c]/40 flex items-center justify-center">
          <Link2 size={22} className="text-[#81b64c]" />
        </div>
        <div>
          <h3 className="font-display font-bold text-base text-white">
            Connect Your Chess.com Account
          </h3>
          <p className="text-xs text-[#a7a49e] mt-1 leading-relaxed">
            Link your username once and every game you finish on Chess.com will appear here automatically — ready for one-click (or automatic) Stockfish 19 Game Review.
          </p>
        </div>
        <button
          onClick={onOpenConnect}
          className="cc-btn-primary w-full py-2.5 rounded-lg text-sm flex items-center justify-center gap-2"
        >
          <Link2 size={15} />
          Connect Chess.com
        </button>
        <p className="text-[10px] text-[#7d7a74]">
          Public games only · No password or login required
        </p>
      </div>
    );
  }

  const profile = account.profile || {};
  const stats = account.stats || {};
  const q = query.trim().toLowerCase();

  const filtered = games.filter((g) => {
    if (timeFilter === 'reviewed') {
      if (!g.analyzed_game_id) return false;
    } else if (timeFilter !== 'all' && (g.time_class || '').toLowerCase() !== timeFilter) {
      return false;
    }
    if (outcomeFilter !== 'all' && g.user_outcome !== outcomeFilter) return false;
    if (q) {
      const hay = `${g.white} ${g.black} ${g.opening || ''} ${g.analyzed_opening || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return (
    <div className="space-y-2.5 animate-fade-in-up">
      {/* Connected Profile Card */}
      <div className="rounded-lg bg-[#21201d] border border-[#3d3a35] p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            {profile.avatar ? (
              <img
                src={profile.avatar}
                alt={account.username}
                className="w-9 h-9 rounded-md object-cover border border-[#45423d] shrink-0"
              />
            ) : (
              <div className="w-9 h-9 rounded-md bg-[#81b64c]/25 border border-[#81b64c]/50 flex items-center justify-center text-sm font-extrabold text-[#9dd463] shrink-0">
                {(account.username || '?')[0].toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                {profile.title && (
                  <span className="text-[9px] font-extrabold px-1 py-0.5 rounded bg-[#ca3431] text-white">
                    {profile.title}
                  </span>
                )}
                <a
                  href={profile.url || `https://www.chess.com/member/${account.username}`}
                  target="_blank"
                  rel="noreferrer"
                  className="font-display font-bold text-sm text-white hover:text-[#9dd463] truncate flex items-center gap-1"
                >
                  {account.username}
                  <ExternalLink size={10} className="opacity-60 shrink-0" />
                </a>
              </div>
              <div className="flex items-center gap-1.5 text-[10px] text-[#9b9892] mt-0.5">
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    account.settings?.autoSync ? 'bg-[#81b64c] animate-pulse' : 'bg-[#6e6b65]'
                  }`}
                />
                <span>
                  {syncing
                    ? 'Syncing...'
                    : account.settings?.autoSync
                    ? `Live · ${timeAgo(account.lastSyncedAt)}`
                    : `Paused · ${timeAgo(account.lastSyncedAt)}`}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              onClick={onSyncNow}
              disabled={syncing}
              title="Check for new games now"
              className="p-1.5 rounded-md bg-[#2f2d29] hover:bg-[#3d3a35] text-[#e8e6e3] transition-colors disabled:opacity-60"
            >
              <RefreshCw size={14} className={syncing ? 'animate-spin text-[#81b64c]' : ''} />
            </button>
            <button
              onClick={onOpenConnect}
              title="Account & auto-sync settings"
              className="p-1.5 rounded-md bg-[#2f2d29] hover:bg-[#3d3a35] text-[#c7c4be] hover:text-white transition-colors"
            >
              <Settings size={14} />
            </button>
          </div>
        </div>

        {/* Live Ratings Strip */}
        {(stats.rapid || stats.blitz || stats.bullet) && (
          <div className="grid grid-cols-3 gap-1.5 pt-1 border-t border-[#302e2b]">
            {[
              { key: 'rapid', label: 'Rapid', color: '#81b64c' },
              { key: 'blitz', label: 'Blitz', color: '#f7c631' },
              { key: 'bullet', label: 'Bullet', color: '#e58f2a' },
            ].map((item) => {
              const s = stats[item.key];
              return (
                <div
                  key={item.key}
                  className="rounded bg-[#292723] px-2 py-1 text-center"
                >
                  <div className="text-[9px] uppercase tracking-wider font-bold" style={{ color: item.color }}>
                    {item.label}
                  </div>
                  <div className="text-xs font-extrabold text-white">
                    {s?.rating || '—'}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Auto-analyzing live indicator */}
        {(account.autoAnalyzing || batchStatus?.active) && (
          <div className="flex items-center gap-2 px-2 py-1.5 rounded bg-[#81b64c]/15 border border-[#81b64c]/40 text-[11px] text-[#c9e6a8]">
            <Loader2 size={12} className="animate-spin text-[#81b64c] shrink-0" />
            <span className="truncate">
              {batchStatus?.active
                ? `Batch reviewing ${batchStatus.current}/${batchStatus.total}...`
                : <>Auto-reviewing: <strong>{account.currentAutoGame}</strong></>}
            </span>
          </div>
        )}

        {/* Quick Batch Review Unreviewed Games */}
        {!batchStatus?.active && games.some((g) => !g.analyzed_game_id) && (
          <button
            onClick={() => {
              const queue = games.filter((g) => !g.analyzed_game_id).slice(0, 5);
              onBatchReview?.(queue);
            }}
            className="w-full py-1.5 px-2.5 rounded-md bg-[#2d2b27] hover:bg-[#3a3732] border border-[#45423d] text-[11px] font-bold text-[#b5e484] flex items-center justify-center gap-1.5 transition-colors"
          >
            <Sparkles size={12} />
            Review Recent ({Math.min(5, games.filter((g) => !g.analyzed_game_id).length)} games)
          </button>
        )}

        {account.lastError && (
          <div className="text-[10px] text-[#f5b4b2] bg-[#ca3431]/15 border border-[#ca3431]/30 rounded px-2 py-1">
            {account.lastError}
          </div>
        )}
      </div>

      {/* Filters */}
      <div className="space-y-1.5">
        <div className="flex flex-wrap gap-1">
          {[
            { id: 'all', label: 'All' },
            { id: 'rapid', label: 'Rapid' },
            { id: 'blitz', label: 'Blitz' },
            { id: 'bullet', label: 'Bullet' },
            { id: 'reviewed', label: 'Reviewed' },
          ].map((f) => (
            <button
              key={f.id}
              onClick={() => setTimeFilter(f.id)}
              className={`px-2 py-1 rounded text-[10px] font-bold transition-colors ${
                timeFilter === f.id
                  ? 'bg-[#81b64c] text-white'
                  : 'bg-[#21201d] text-[#a7a49e] hover:text-white border border-[#3d3a35]'
              }`}
            >
              {f.label}
            </button>
          ))}
          <div className="flex gap-1 ml-auto">
            {[
              { id: 'win', label: 'W', cls: 'text-[#9dd463]' },
              { id: 'loss', label: 'L', cls: 'text-[#ee6b5b]' },
              { id: 'draw', label: 'D', cls: 'text-[#c7c4be]' },
            ].map((o) => (
              <button
                key={o.id}
                onClick={() => setOutcomeFilter((prev) => (prev === o.id ? 'all' : o.id))}
                className={`w-6 h-6 rounded text-[10px] font-extrabold border transition-colors ${
                  outcomeFilter === o.id
                    ? 'bg-[#3d3a35] border-[#81b64c] text-white'
                    : `bg-[#21201d] border-[#3d3a35] ${o.cls} hover:bg-[#2f2d29]`
                }`}
              >
                {o.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex gap-1.5 items-center">
          <div className="relative flex-1">
            <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#8d8a84]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter opponent or opening..."
              className="w-full pl-7 pr-2.5 py-1.5 rounded-md bg-[#21201d] border border-[#3d3a35] text-xs text-white placeholder-[#78756f] focus:outline-none focus:border-[#81b64c]"
            />
          </div>
          {account.newCount > 0 && (
            <button
              onClick={onMarkAllSeen}
              className="text-[10px] font-semibold text-[#9dd463] hover:underline shrink-0 px-1"
            >
              Mark read
            </button>
          )}
        </div>
      </div>

      {/* Games Feed */}
      {loading && games.length === 0 ? (
        <div className="py-10 flex justify-center">
          <Loader2 size={20} className="animate-spin text-[#81b64c]" />
        </div>
      ) : filtered.length === 0 ? (
        <div className="py-8 text-center text-xs text-[#8d8a84] bg-[#21201d] rounded-lg border border-[#3d3a35]">
          No games match this filter yet.
        </div>
      ) : (
        <div className="space-y-1.5">
          {filtered.map((g) => {
            const isWin = g.user_outcome === 'win';
            const isLoss = g.user_outcome === 'loss';
            const oppName = g.user_color === 'white' ? g.black : g.white;
            const oppElo = g.user_color === 'white' ? g.black_elo : g.white_elo;
            const myElo = g.user_color === 'white' ? g.white_elo : g.black_elo;
            const isReviewed = Boolean(g.analyzed_game_id);
            const openingText = g.analyzed_opening || g.opening || '';

            return (
              <div
                key={g.game_id}
                className={`rounded-lg p-2.5 border transition-colors ${
                  g.is_new
                    ? 'bg-[#282b23] border-[#81b64c]/60'
                    : 'bg-[#21201d] border-[#3d3a35] hover:bg-[#2a2824]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-white">
                      <span
                        className={`w-4 h-4 rounded-[3px] shrink-0 flex items-center justify-center text-[9px] font-extrabold ${
                          isWin
                            ? 'bg-[#81b64c] text-white'
                            : isLoss
                            ? 'bg-[#ca3431] text-white'
                            : 'bg-[#5c5954] text-white'
                        }`}
                      >
                        {isWin ? 'W' : isLoss ? 'L' : 'D'}
                      </span>
                      <span
                        className={`w-2.5 h-2.5 rounded-[2px] border shrink-0 ${
                          g.user_color === 'white'
                            ? 'bg-[#f0efe9] border-black/40'
                            : 'bg-[#21201d] border-[#888]'
                        }`}
                        title={`You played ${g.user_color}`}
                      />
                      <span className="truncate">vs {oppName}</span>
                      {oppElo && <span className="text-[10px] font-normal text-[#9b9892]">({oppElo})</span>}
                      {g.is_new === 1 && (
                        <span className="text-[8px] font-extrabold uppercase px-1 py-0.5 rounded bg-[#81b64c] text-white shrink-0">
                          New
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 text-[10px] text-[#9b9892] mt-1 pl-[22px]">
                      <span className="capitalize font-medium text-[#c7c4be]">{g.time_class}</span>
                      {g.time_control && <span>{formatTimeControl(g.time_control)}</span>}
                      {myElo && <span>· {myElo}</span>}
                      {g.date && (
                        <span className="flex items-center gap-0.5">
                          · <Clock size={9} /> {g.date}
                        </span>
                      )}
                    </div>
                    {openingText && (
                      <div className="text-[10px] text-[#8d8a84] truncate mt-0.5 pl-[22px]">
                        {openingText}
                      </div>
                    )}
                  </div>

                  <div className="shrink-0 flex flex-col items-end gap-1">
                    {isReviewed ? (
                      <button
                        onClick={() => onOpenAnalyzedGame(g)}
                        className="px-2.5 py-1.5 rounded-md bg-[#81b64c]/20 border border-[#81b64c]/50 hover:bg-[#81b64c]/35 text-[#b5e484] text-[11px] font-bold flex items-center gap-1 transition-colors"
                        title="Open saved Game Review instantly"
                      >
                        <CheckCircle2 size={12} />
                        {g.userAccuracy != null ? `${Number(g.userAccuracy).toFixed(1)}%` : 'Open'}
                      </button>
                    ) : (
                      <button
                        onClick={() => onAnalyzeGame(g)}
                        className="cc-btn-primary px-2.5 py-1.5 rounded-md text-[11px] flex items-center gap-1"
                      >
                        <Sparkles size={11} />
                        Review
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
