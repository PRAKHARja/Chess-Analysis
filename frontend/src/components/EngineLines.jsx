import React from 'react';
import { Cpu, ShieldAlert, Loader2, Sparkles } from 'lucide-react';
import { formatEvalShort } from '../utils';

export default function EngineLines({
  lines = [],
  depth = 16,
  onChangeDepth,
  showThreat = false,
  onToggleThreat,
  threat = null,
  loading = false,
  isOffLine = false,
  engineName = 'Stockfish 19',
  onHoverLine,
  onClickMove,
  onExplainCurrentMove,
  canExplainCustom = false,
  explainingCustom = false,
}) {
  return (
    <div className="space-y-2.5">
      {/* Header bar */}
      <div className="flex items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-[#d9d6d0]">
          <Cpu size={14} className="text-[#81b64c]" />
          <span className="truncate max-w-[155px]">{engineName}</span>
          {loading && <Loader2 size={12} className="animate-spin text-[#81b64c]" />}
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={onToggleThreat}
            title="Show opponent's best reply if it were their turn"
            className={`flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold border transition-colors ${
              showThreat
                ? 'bg-[#ca3431]/20 border-[#ca3431]/60 text-[#f5b4b2]'
                : 'bg-[#21201d] border-[#3d3a35] text-[#a7a49e] hover:text-white'
            }`}
          >
            <ShieldAlert size={12} />
            Threat
          </button>
          <select
            value={depth}
            onChange={(e) => onChangeDepth?.(Number(e.target.value))}
            className="bg-[#21201d] border border-[#3d3a35] rounded px-1.5 py-1 text-[11px] font-semibold text-[#e8e6e3] focus:outline-none focus:border-[#81b64c]"
            title="Live engine search depth"
          >
            {[12, 14, 16, 18, 20, 22].map((d) => (
              <option key={d} value={d}>
                d{d}
              </option>
            ))}
          </select>
        </div>
      </div>

      {isOffLine && (
        <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md bg-[#5c8bb0]/15 border border-[#5c8bb0]/45 text-[11px] text-[#b8d8f0]">
          <span>Exploring a side variation (live analysis active)</span>
          {canExplainCustom && (
            <button
              onClick={onExplainCurrentMove}
              disabled={explainingCustom}
              className="flex items-center gap-1 px-2 py-0.5 rounded bg-[#5c8bb0]/35 hover:bg-[#5c8bb0]/55 text-white font-semibold transition-colors disabled:opacity-60"
            >
              {explainingCustom ? (
                <Loader2 size={11} className="animate-spin" />
              ) : (
                <Sparkles size={11} />
              )}
              Explain
            </button>
          )}
        </div>
      )}

      {/* Multi-PV Lines */}
      <div className="rounded-lg overflow-hidden border border-[#3d3a35] bg-[#21201d] divide-y divide-[#302e2b]">
        {lines.length === 0 ? (
          <div className="p-4 text-center text-xs text-[#8d8a84]">
            {loading ? 'Calculating best lines...' : 'Make a move or load a game to inspect engine lines.'}
          </div>
        ) : (
          lines.map((line, idx) => {
            const whiteFavored =
              line.score?.type === 'mate'
                ? line.score.mate > 0 || (line.score.mate === 0 && line.score.cp > 0)
                : Number(line.score?.cp || 0) >= 0;

            return (
              <div
                key={idx}
                onMouseEnter={() => onHoverLine?.(line)}
                onMouseLeave={() => onHoverLine?.(null)}
                className="flex items-start gap-2.5 px-2.5 py-2 hover:bg-[#2d2b27] transition-colors"
              >
                <span
                  className={`shrink-0 w-12 text-center py-0.5 rounded text-[11px] font-bold font-mono ${
                    whiteFavored
                      ? 'bg-[#e8e5dc] text-[#21201d]'
                      : 'bg-[#3d3a35] text-[#f0efe9]'
                  }`}
                >
                  {formatEvalShort(line.score)}
                </span>
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap gap-x-1.5 gap-y-0.5 text-[12px] font-mono">
                    {(line.pvSan || []).slice(0, 7).map((san, mi) => (
                      <button
                        key={mi}
                        onClick={() => mi === 0 && onClickMove?.(line.pvUci?.[0])}
                        className={`transition-colors ${
                          mi === 0
                            ? 'font-bold text-white hover:text-[#9dd463] cursor-pointer'
                            : 'text-[#b9b5ac] cursor-default'
                        }`}
                        title={mi === 0 ? `Play ${san} on board` : undefined}
                      >
                        {san}
                      </button>
                    ))}
                  </div>
                  <div className="text-[10px] text-[#78756f] mt-0.5">
                    depth {line.depth}
                    {line.nodes ? ` · ${(line.nodes / 1000).toFixed(0)}k nodes` : ''}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Threat Readout */}
      {showThreat && threat && (
        <div className="rounded-md bg-[#ca3431]/15 border border-[#ca3431]/40 px-3 py-2 text-xs text-[#f5b4b2] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <ShieldAlert size={14} className="shrink-0 text-[#ee6b5b]" />
            <span className="truncate">
              Opponent threatens <strong>{threat.moveSan}</strong>
              {threat.pvSan?.length > 1 ? ` (${threat.pvSan.slice(0, 4).join(' ')})` : ''}
            </span>
          </div>
          <span className="font-mono font-bold text-[11px] shrink-0">
            {formatEvalShort(threat.score)}
          </span>
        </div>
      )}
    </div>
  );
}
