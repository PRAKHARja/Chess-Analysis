import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Sun,
  Calendar,
  Loader2,
  TrendingUp,
  TrendingDown,
  AlertTriangle,
  Sparkles,
  CheckCircle2,
  RotateCcw,
  Clock,
  Target,
  FileText,
} from 'lucide-react';
import ClassificationBadge from './ClassificationBadge';
import { apiFetch } from '../api';

export default function DailyReportView({
  onBack,
  onOpenGame,
  onJumpToRetryMove,
}) {
  const [listData, setListData] = useState({
    reports: [],
    yesterday: '',
    scheduleInstalled: false,
    scheduleTime: '08:00',
    running: false,
  });
  const [selectedDate, setSelectedDate] = useState(null);
  const [report, setReport] = useState(null);
  const [pickDate, setPickDate] = useState('');
  const [loading, setLoading] = useState(true);
  const [runningNow, setRunningNow] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const loadList = async (autoSelect = true) => {
    setLoading(true);
    try {
      const r = await apiFetch('/api/daily-reports');
      const d = await r.json();
      setListData(d);
      if (!pickDate && d.yesterday) setPickDate(d.yesterday);
      if (autoSelect && d.reports?.length && !selectedDate) {
        setSelectedDate(d.reports[0].report_date);
      }
    } finally {
      setLoading(false);
    }
  };

  const loadReport = async (dateStr) => {
    if (!dateStr) return;
    try {
      const r = await apiFetch(`/api/daily-reports/${encodeURIComponent(dateStr)}`);
      if (!r.ok) {
        setReport(null);
        return;
      }
      const d = await r.json();
      setReport(d);
    } catch {
      setReport(null);
    }
  };

  useEffect(() => {
    loadList(true);
  }, []);

  useEffect(() => {
    if (selectedDate) loadReport(selectedDate);
  }, [selectedDate]);

  const handleRunReport = async (dateOverride = null) => {
    const target = dateOverride || pickDate || listData.yesterday;
    setRunningNow(true);
    setErrorMsg('');
    setStatusMsg(`Syncing & analyzing games for ${target}...`);
    try {
      const r = await apiFetch('/api/daily-reports/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date: target }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.detail || 'Failed to generate report.');
      setReport(d);
      setSelectedDate(d.reportDate);
      setStatusMsg(`Morning report ready for ${d.reportDate}!`);
      loadList(false);
    } catch (e) {
      setErrorMsg(e.message || 'Could not generate report.');
      setStatusMsg('');
    } finally {
      setRunningNow(false);
    }
  };

  const handleInstallSchedule = async () => {
    setInstalling(true);
    setErrorMsg('');
    try {
      const r = await apiFetch('/api/daily-reports/install-schedule', { method: 'POST' });
      const d = await r.json();
      if (!r.ok) throw new Error(d.detail || 'Could not schedule 8:00 AM task.');
      setListData((prev) => ({ ...prev, scheduleInstalled: true }));
      setStatusMsg('Scheduled Windows Task: runs every morning at 8:00 AM!');
    } catch (e) {
      setErrorMsg(e.message || 'Schedule setup failed.');
    } finally {
      setInstalling(false);
    }
  };

  const s = report?.summary || {};
  const deltas = report?.deltas || {};

  return (
    <div className="flex-1 max-w-[1280px] w-full mx-auto p-3 sm:p-5 space-y-4 animate-fade-in-up">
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
              <Sun size={18} className="text-[#f7c631]" />
              Daily 8:00 AM Morning Report
            </h1>
            <p className="text-xs text-[#9b9892]">
              Automatic summary of yesterday&apos;s games, mistakes, improvements, and today&apos;s focus plan
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Schedule status pill / button */}
          {listData.scheduleInstalled ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#81b64c]/20 border border-[#81b64c]/40 text-[#a5de6b] text-xs font-bold">
              <CheckCircle2 size={13} />
              8:00 AM Scheduled
            </span>
          ) : (
            <button
              onClick={handleInstallSchedule}
              disabled={installing}
              className="cc-btn-secondary px-3 py-1.5 rounded-md text-xs flex items-center gap-1.5"
              title="Register daily 8:00 AM Windows Task Scheduler job"
            >
              {installing ? <Loader2 size={13} className="animate-spin" /> : <Clock size={13} className="text-[#f7c631]" />}
              Enable 8 AM Auto-Run
            </button>
          )}

          {/* Date picker + Run button */}
          <input
            type="date"
            value={pickDate}
            onChange={(e) => setPickDate(e.target.value)}
            className="bg-[#21201d] border border-[#45423d] rounded-md px-2 py-1.5 text-xs font-semibold text-white focus:outline-none focus:border-[#81b64c]"
          />
          <button
            onClick={() => handleRunReport(pickDate)}
            disabled={runningNow}
            className="cc-btn-primary px-3 py-1.5 rounded-md text-xs flex items-center gap-1.5"
          >
            {runningNow ? <Loader2 size={13} className="animate-spin" /> : <Calendar size={13} />}
            {runningNow ? 'Analyzing...' : 'Run Report'}
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="px-4 py-2 rounded-lg bg-[#81b64c]/15 border border-[#81b64c]/40 text-xs text-[#c9e6a8] flex items-center gap-2">
          {runningNow ? <Loader2 size={13} className="animate-spin" /> : <CheckCircle2 size={13} />}
          <span>{statusMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div className="px-4 py-2 rounded-lg bg-[#ca3431]/15 border border-[#ca3431]/40 text-xs text-[#f5b4b2]">
          {errorMsg}
        </div>
      )}

      {/* Main Split: Dates Sidebar + Report Content */}
      <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-4 items-start">
        {/* Past Reports List */}
        <aside className="rounded-xl bg-[#262421] border border-[#3d3a35] p-3 space-y-2">
          <div className="flex items-center justify-between px-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#9b9892]">
              Saved Morning Reports
            </span>
            <span className="text-[10px] text-[#7d7a74]">{listData.reports?.length || 0}</span>
          </div>

          {loading ? (
            <div className="py-8 flex justify-center">
              <Loader2 size={18} className="animate-spin text-[#81b64c]" />
            </div>
          ) : !listData.reports?.length ? (
            <div className="py-6 text-center text-xs text-[#8d8a84]">
              No daily reports yet. Click <strong>Run Report</strong> above to generate yesterday&apos;s morning review right now!
            </div>
          ) : (
            <div className="space-y-1.5 max-h-[540px] overflow-y-auto pr-1">
              {listData.reports.map((rep) => {
                const active = rep.report_date === selectedDate;
                return (
                  <button
                    key={rep.report_date}
                    onClick={() => setSelectedDate(rep.report_date)}
                    className={`w-full text-left rounded-lg p-2.5 border transition-colors ${
                      active
                        ? 'bg-[#35322d] border-[#81b64c]/70'
                        : 'bg-[#21201d] border-[#34312d] hover:bg-[#2c2a26]'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs font-bold text-white">
                      <span>{rep.report_date}</span>
                      {rep.accuracy != null && (
                        <span className="text-[#9dd463]">{Number(rep.accuracy).toFixed(1)}%</span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 text-[10px] text-[#9b9892] mt-1">
                      <span>{rep.games_count} game{rep.games_count === 1 ? '' : 's'}</span>
                      {rep.games_count > 0 && (
                        <span>
                          {rep.wins}W/{rep.draws}D/{rep.losses}L
                        </span>
                      )}
                      {rep.blunders > 0 && (
                        <span className="ml-auto text-[#f59c99] font-semibold">
                          {rep.blunders}??
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </aside>

        {/* Active Report Detail */}
        <section className="space-y-4">
          {!report ? (
            <div className="rounded-xl bg-[#262421] border border-[#3d3a35] p-10 text-center space-y-3">
              <Sun size={36} className="mx-auto text-[#f7c631]/70" />
              <div className="font-display font-bold text-base text-white">
                Generate Your Morning Digest
              </div>
              <p className="text-xs text-[#a7a49e] max-w-md mx-auto">
                Every morning at <strong>8:00 AM</strong>, ChessReview syncs your Chess.com account, runs Stockfish 19 on the previous day&apos;s games, and summarizes your mistakes, improvements, and today&apos;s focus plan.
              </p>
              <button
                onClick={() => handleRunReport(listData.yesterday)}
                disabled={runningNow}
                className="cc-btn-primary px-5 py-2.5 rounded-lg text-sm"
              >
                Run Yesterday&apos;s Report Now
              </button>
            </div>
          ) : (
            <>
              {/* Report Header */}
              <div className="rounded-xl bg-[#262421] border border-[#3d3a35] p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[#f7c631]">
                    Morning Digest · {report.reportDate}
                  </div>
                  <h2 className="font-display font-extrabold text-xl text-white mt-0.5">
                    {s.games === 0
                      ? 'Rest Day — No Games Played'
                      : `${s.games} Game${s.games > 1 ? 's' : ''} Reviewed (${s.wins}W / ${s.draws}D / ${s.losses}L)`}
                  </h2>
                  <p className="text-[11px] text-[#9b9892] mt-0.5">
                    Generated {report.generatedAt}
                    {report.username ? ` · ${report.username}` : ''}
                    {report.newlyAnalyzed > 0 ? ` · Auto-reviewed ${report.newlyAnalyzed} new game(s)` : ''}
                  </p>
                </div>
                {report.markdownPath && (
                  <div className="flex items-center gap-1.5 text-[10px] text-[#9b9892] bg-[#21201d] px-2.5 py-1.5 rounded border border-[#34312d]">
                    <FileText size={12} />
                    Saved to <span className="font-mono text-[#d9d6d0]">reports/daily-{report.reportDate}.md</span>
                  </div>
                )}
              </div>

              {s.games > 0 && (
                <>
                  {/* KPI Cards */}
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    <div className="rounded-xl bg-[#262421] border border-[#3d3a35] p-3.5">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-[#9b9892]">
                        Accuracy
                      </div>
                      <div className="font-display font-extrabold text-2xl text-white mt-1 flex items-center gap-2">
                        {s.accuracy}%
                        {deltas.accuracy != null && deltas.accuracy !== 0 && (
                          <span
                            className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                              deltas.accuracy > 0
                                ? 'bg-[#81b64c]/20 text-[#a5de6b]'
                                : 'bg-[#ca3431]/20 text-[#f59c99]'
                            }`}
                          >
                            {deltas.accuracy > 0 ? '+' : ''}
                            {deltas.accuracy}%
                          </span>
                        )}
                      </div>
                      {report.baseline?.accuracy != null && (
                        <div className="text-[10px] text-[#8d8a84] mt-1">
                          Prior avg: {report.baseline.accuracy}%
                        </div>
                      )}
                    </div>

                    <div className="rounded-xl bg-[#262421] border border-[#3d3a35] p-3.5">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-[#9b9892]">
                        Est. Elo
                      </div>
                      <div className="font-display font-extrabold text-2xl text-white mt-1">
                        {s.estElo || '—'}
                      </div>
                      <div className="text-[10px] text-[#8d8a84] mt-1">
                        ACPL: {s.acpl ?? '—'} cp
                      </div>
                    </div>

                    <div className="rounded-xl bg-[#262421] border border-[#3d3a35] p-3.5">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-[#9b9892]">
                        Blunders / Mistakes
                      </div>
                      <div className="font-display font-extrabold text-2xl text-[#f59c99] mt-1">
                        {s.blunders} <span className="text-base text-[#f5aa53]">/ {s.mistakes}</span>
                      </div>
                      <div className="text-[10px] text-[#8d8a84] mt-1">
                        Misses: {s.misses} · Inacc: {s.inaccuracies}
                      </div>
                    </div>

                    <div className="rounded-xl bg-[#262421] border border-[#3d3a35] p-3.5">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-[#9b9892]">
                        Highlights
                      </div>
                      <div className="flex items-center gap-3 mt-1.5">
                        <span className="flex items-center gap-1 text-lg font-extrabold text-white">
                          <ClassificationBadge type="brilliant" size="xs" /> {s.brilliants}
                        </span>
                        <span className="flex items-center gap-1 text-lg font-extrabold text-white">
                          <ClassificationBadge type="great" size="xs" /> {s.greats}
                        </span>
                      </div>
                      <div className="text-[10px] text-[#8d8a84] mt-1">
                        {s.winRate}% score
                      </div>
                    </div>
                  </div>

                  {/* Improvements + Today's Focus */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="rounded-xl bg-[#262421] border border-[#81b64c]/40 p-4 space-y-2.5">
                      <div className="flex items-center gap-2 text-sm font-display font-bold text-white">
                        <TrendingUp size={16} className="text-[#9dd463]" />
                        Improvements vs Previous Games
                      </div>
                      {report.improvements?.length ? (
                        <ul className="space-y-1.5">
                          {report.improvements.map((txt, i) => (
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
                        <div className="text-xs text-[#9b9892]">
                          Play more days to build a baseline comparison!
                        </div>
                      )}
                      {report.watchOuts?.length > 0 && (
                        <div className="pt-2 space-y-1">
                          {report.watchOuts.map((w, i) => (
                            <div key={i} className="text-xs text-[#f5b4b2] flex items-center gap-1.5">
                              <TrendingDown size={12} className="shrink-0" />
                              {w}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="rounded-xl bg-[#262421] border border-[#f7c631]/35 p-4 space-y-2.5">
                      <div className="flex items-center gap-2 text-sm font-display font-bold text-white">
                        <Target size={16} className="text-[#f7c631]" />
                        Today&apos;s Focus Plan
                      </div>
                      <ul className="space-y-1.5">
                        {(report.todayFocus || []).map((tip, i) => (
                          <li
                            key={i}
                            className="text-xs text-[#e8e6e3] bg-[#21201d] border border-[#34312d] rounded-md px-3 py-2 leading-relaxed"
                          >
                            {tip}
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>

                  {/* Mistakes & Missed Moves */}
                  {report.mistakesList?.length > 0 && (
                    <div className="rounded-xl bg-[#262421] border border-[#3d3a35] p-4 space-y-3">
                      <div className="flex items-center gap-2 text-sm font-display font-bold text-white">
                        <AlertTriangle size={16} className="text-[#ee6b5b]" />
                        Mistakes & Missed Moves from {report.reportDate}
                      </div>
                      <div className="space-y-2">
                        {report.mistakesList.slice(0, 10).map((m, i) => (
                          <div
                            key={`${m.gameId}-${m.ply}-${i}`}
                            className="rounded-lg bg-[#21201d] border border-[#34312d] p-3 flex items-start justify-between gap-3"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-white">
                                <ClassificationBadge type={m.classification} size="xs" />
                                <span>
                                  vs {m.opponent} · {m.moveNumber}
                                  {m.color === 'white' ? '.' : '...'}{' '}
                                  <span className="font-mono text-[#f59c99]">{m.playedSan}</span> → best{' '}
                                  <span className="font-mono text-[#9dd463]">{m.bestSan}</span>
                                </span>
                                <span className="text-[10px] font-bold text-[#ee6b5b]">
                                  -{m.winLoss}%
                                </span>
                              </div>
                              <p className="text-[11px] text-[#b9b5ac] mt-1 leading-relaxed">
                                {m.whyBest}
                              </p>
                            </div>
                            <button
                              onClick={() => onJumpToRetryMove?.(m.gameId, m.ply)}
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

                  {/* Games Included */}
                  <div className="rounded-xl bg-[#262421] border border-[#3d3a35] p-4 space-y-2.5">
                    <div className="text-sm font-display font-bold text-white">
                      Games from {report.reportDate}
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                      {(report.games || []).map((g) => (
                        <button
                          key={g.gameId}
                          onClick={() => onOpenGame?.(g.gameId)}
                          className="text-left rounded-lg bg-[#21201d] border border-[#34312d] hover:border-[#81b64c]/60 px-3 py-2.5 transition-colors flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-white truncate">
                              <span
                                className={`inline-block w-2 h-2 rounded-full mr-1.5 ${
                                  g.outcome === 'win'
                                    ? 'bg-[#81b64c]'
                                    : g.outcome === 'loss'
                                    ? 'bg-[#ca3431]'
                                    : 'bg-[#9b9892]'
                                }`}
                              />
                              vs {g.opponent} ({g.result})
                            </div>
                            <div className="text-[10px] text-[#8d8a84] truncate mt-0.5">
                              {g.opening} · {g.blunders}?? {g.mistakes}?
                            </div>
                          </div>
                          <span className="text-xs font-extrabold text-[#9dd463] shrink-0">
                            {g.accuracy}%
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
