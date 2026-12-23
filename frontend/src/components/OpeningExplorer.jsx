import React, { useEffect, useState } from 'react';
import { BookOpen, Loader2 } from 'lucide-react';
import { apiFetch } from '../api';

export default function OpeningExplorer({ fen, onPlayMove }) {
  const [source, setSource] = useState('masters');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!fen) return;
    let cancelled = false;
    setLoading(true);
    apiFetch(`/api/explorer?fen=${encodeURIComponent(fen)}&source=${source}`)
      .then((r) => r.json())
      .then((d) => {
        if (!cancelled) setData(d);
      })
      .catch(() => {
        if (!cancelled) setData({ moves: [], total: 0 });
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [fen, source]);

  return (
    <div className="rounded-lg bg-[#21201d] border border-[#3d3a35] overflow-hidden">
      <div className="flex items-center justify-between px-2.5 py-1.5 bg-[#1b1a17] border-b border-[#302e2b]">
        <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#d5a47d]">
          <BookOpen size={13} />
          Opening Explorer
          {loading && <Loader2 size={11} className="animate-spin text-[#81b64c]" />}
        </div>
        <div className="flex gap-1">
          {['masters', 'lichess'].map((s) => (
            <button
              key={s}
              onClick={() => setSource(s)}
              className={`px-2 py-0.5 rounded text-[10px] font-bold transition-colors ${
                source === s ? 'bg-[#81b64c] text-white' : 'bg-[#2e2c28] text-[#9b9892] hover:text-white'
              }`}
            >
              {s === 'masters' ? 'Masters' : 'Club'}
            </button>
          ))}
        </div>
      </div>

      {!data?.moves?.length ? (
        <div className="p-3 text-center text-[11px] text-[#8d8a84]">
          {loading ? 'Loading opening stats...' : 'Out of opening database — explore with the engine above!'}
        </div>
      ) : (
        <div className="divide-y divide-[#2d2b27]">
          {data.moves.map((m) => (
            <button
              key={m.uci}
              onClick={() => onPlayMove?.(m.uci)}
              className="w-full px-2.5 py-1.5 hover:bg-[#2d2b27] transition-colors flex items-center gap-2 text-left"
              title={`Play ${m.san} (${m.games.toLocaleString()} games)`}
            >
              <span className="w-11 font-mono font-bold text-xs text-white shrink-0">{m.san}</span>
              <span className="w-12 text-[10px] text-[#9b9892] shrink-0 text-right">
                {m.games >= 1000 ? `${(m.games / 1000).toFixed(1)}k` : m.games}
              </span>
              <div className="flex-1 h-2.5 rounded overflow-hidden flex bg-[#3a3733] text-[8px] font-bold">
                <div
                  className="bg-[#f0efe9] h-full"
                  style={{ width: `${m.whitePct}%` }}
                  title={`White ${m.whitePct}%`}
                />
                <div
                  className="bg-[#88857f] h-full"
                  style={{ width: `${m.drawPct}%` }}
                  title={`Draw ${m.drawPct}%`}
                />
                <div
                  className="bg-[#2c2a26] h-full"
                  style={{ width: `${m.blackPct}%` }}
                  title={`Black ${m.blackPct}%`}
                />
              </div>
              <span className="w-8 text-[10px] font-semibold text-[#c7c4be] text-right shrink-0">
                {Math.round(m.whitePct)}%
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
