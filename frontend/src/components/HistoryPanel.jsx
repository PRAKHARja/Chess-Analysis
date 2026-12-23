import React, { useEffect, useState } from 'react';
import { History, Search, Trash2, Loader2 } from 'lucide-react';
import { apiFetch } from '../api';

export default function HistoryPanel({ onSelectGame, activeGameId, refreshKey }) {
  const [games, setGames] = useState([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);

  const loadHistory = async (searchVal = '') => {
    setLoading(true);
    try {
      const url = searchVal
        ? `/api/history?search=${encodeURIComponent(searchVal)}`
        : '/api/history';
      const resp = await apiFetch(url);
      const data = await resp.json();
      setGames(data.games || []);
    } catch {
      setGames([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadHistory(query);
  }, [refreshKey]);

  const handleSearch = (e) => {
    e.preventDefault();
    loadHistory(query);
  };

  const handleDelete = async (e, id) => {
    e.stopPropagation();
    await apiFetch(`/api/history/${id}`, { method: 'DELETE' });
    setGames((prev) => prev.filter((g) => g.id !== id));
  };

  return (
    <div className="space-y-2.5">
      <form onSubmit={handleSearch} className="relative">
        <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#8d8a84]" />
        <input
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            loadHistory(e.target.value);
          }}
          placeholder="Search players or openings..."
          className="w-full pl-8 pr-3 py-1.5 rounded-md bg-[#21201d] border border-[#3d3a35] text-xs text-white placeholder-[#78756f] focus:outline-none focus:border-[#81b64c]"
        />
      </form>

      {loading ? (
        <div className="py-8 flex justify-center">
          <Loader2 size={18} className="animate-spin text-[#81b64c]" />
        </div>
      ) : games.length === 0 ? (
        <div className="py-8 text-center text-xs text-[#8d8a84]">
          <History size={24} className="mx-auto mb-2 opacity-50" />
          No analyzed games saved yet.
        </div>
      ) : (
        <div className="space-y-1.5">
          {games.map((g) => {
            const isActive = g.id === activeGameId;
            return (
              <div
                key={g.id}
                onClick={() => onSelectGame(g.id)}
                className={`group rounded-lg p-2.5 border cursor-pointer transition-colors ${
                  isActive
                    ? 'bg-[#36332e] border-[#81b64c]/70'
                    : 'bg-[#21201d] border-[#3d3a35] hover:bg-[#2c2a26]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-white truncate">
                      {g.white} <span className="text-[#8d8a84]">vs</span> {g.black}
                    </div>
                    <div className="text-[10px] text-[#9b9892] mt-0.5 truncate">
                      {g.opening_name || 'Game'} · {g.result} · d{g.depth}
                    </div>
                  </div>
                  <button
                    onClick={(e) => handleDelete(e, g.id)}
                    className="p-1 rounded text-[#6e6b65] hover:text-[#ee6b5b] hover:bg-[#3d3a35] opacity-0 group-hover:opacity-100 transition-opacity"
                    title="Delete saved analysis"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
                <div className="flex items-center gap-2 mt-1.5 text-[10px] font-bold">
                  <span className="px-1.5 py-0.5 rounded bg-[#f0efe9] text-[#21201d]">
                    W {g.white_accuracy != null ? `${Number(g.white_accuracy).toFixed(1)}%` : '—'}
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-[#3d3a35] text-[#f0efe9]">
                    B {g.black_accuracy != null ? `${Number(g.black_accuracy).toFixed(1)}%` : '—'}
                  </span>
                  {g.date && <span className="ml-auto text-[#7d7a74] font-normal">{g.date}</span>}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
