import { useMemo, useState } from 'react';
import { ShieldCheck, Download, Search, AlertCircle } from 'lucide-react';
import type { AppStateSnapshot, AuditVerifyResponse } from '../types';
import { api } from '../lib/api';
import { formatShortTime } from './Avatar';

interface AuditLogViewProps {
  state: AppStateSnapshot;
  onNotify: (tone: 'info' | 'error' | 'success', msg: string) => void;
}

export function AuditLogView({ state, onNotify }: AuditLogViewProps) {
  const [actorType, setActorType] = useState<'all' | 'human' | 'agent'>('all');
  const [search, setSearch] = useState('');
  const [targetFilter, setTargetFilter] = useState('all');
  const [verifyResult, setVerifyResult] = useState<AuditVerifyResponse | null>(null);
  const [verifying, setVerifying] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...state.auditLog]
      .reverse()
      .filter((entry) => {
        if (actorType !== 'all' && entry.actorType !== actorType) return false;
        if (targetFilter !== 'all' && entry.targetType !== targetFilter) return false;
        if (q) {
          const hay = `${entry.action} ${entry.summary} ${entry.actorId} ${entry.targetId} ${entry.entryHash}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
  }, [state.auditLog, actorType, targetFilter, search]);

  async function handleVerify() {
    setVerifying(true);
    try {
      const res = await api.verifyAudit();
      setVerifyResult(res);
      onNotify(
        res.valid ? 'success' : 'error',
        res.valid
          ? `Cryptographic integrity verified across all ${res.checkedCount} entries.`
          : `Chain integrity break detected at sequence #${res.brokenAtSeq}.`
      );
    } catch {
      onNotify('error', 'Failed to verify audit hash chain.');
    } finally {
      setVerifying(false);
    }
  }

  function downloadFile(content: string, filename: string, mime: string) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  function handleExportJson() {
    downloadFile(
      JSON.stringify(state.auditLog, null, 2),
      `sequent-audit-${state.activeProject.code}.json`,
      'application/json'
    );
  }

  function handleExportCsv() {
    const headers = ['seq', 'timestamp', 'actorId', 'actorType', 'action', 'targetType', 'targetId', 'summary', 'prevHash', 'entryHash'];
    const escape = (val: string | number) => `"${String(val).replace(/"/g, '""')}"`;
    const rows = state.auditLog.map((e) =>
      [e.seq, e.timestamp, e.actorId, e.actorType, e.action, e.targetType, e.targetId, e.summary, e.prevHash, e.entryHash]
        .map(escape)
        .join(',')
    );
    downloadFile([headers.join(','), ...rows].join('\n'), `sequent-audit-${state.activeProject.code}.csv`, 'text/csv');
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div className="space-y-1">
          <h2 className="text-xl font-semibold text-slate-900">
            Immutable Contribution Audit Log
          </h2>
          <p className="text-xs text-slate-600">
            Append-only SHA-256 hash-chained ledger attributing every human edit, RBAC lock guard, agent RAG query, and external publish action.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handleVerify}
            disabled={verifying}
            className="px-3.5 py-2 text-xs font-medium bg-slate-900 text-white hover:bg-slate-800 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            {verifying ? 'Verifying…' : 'Verify SHA-256 Chain'}
          </button>
          <button
            onClick={handleExportCsv}
            className="px-3 py-2 text-xs font-medium bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Download CSV
          </button>
          <button
            onClick={handleExportJson}
            className="px-3 py-2 text-xs font-medium bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            JSON
          </button>
        </div>
      </div>

      {verifyResult && (
        <div
          className={`p-4 rounded-xl border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
            verifyResult.valid
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <div className="flex items-start gap-2.5">
            {verifyResult.valid ? (
              <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-700" />
            )}
            <div className="space-y-0.5">
              <div className="font-semibold">
                {verifyResult.valid
                  ? `Integrity verified — ${verifyResult.checkedCount} sequential blocks valid`
                  : `Hash mismatch at sequence #${verifyResult.brokenAtSeq}`}
              </div>
              <div className="font-mono text-[11px] opacity-85 break-all">
                Head SHA-256: {verifyResult.headHash}
              </div>
            </div>
          </div>
          <span className="font-mono text-[11px] opacity-80 whitespace-nowrap">
            {formatShortTime(verifyResult.verifiedAt)}
          </span>
        </div>
      )}

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search action, actor, summary, or hash…"
            className="w-full pl-9 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
          />
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {(['all', 'human', 'agent'] as const).map((type) => (
            <button
              key={type}
              onClick={() => setActorType(type)}
              className={`px-3 py-1 text-xs font-medium rounded-md capitalize transition-colors ${
                actorType === type
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {type}
            </button>
          ))}
        </div>

        <select
          aria-label="Filter by target type"
          value={targetFilter}
          onChange={(e) => setTargetFilter(e.target.value)}
          className="px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-700"
        >
          <option value="all">All target surfaces</option>
          <option value="workspace">Workspaces</option>
          <option value="proof_node">Proof nodes</option>
          <option value="proof_edge">Proof edges</option>
          <option value="rag_query">RAG agent queries</option>
          <option value="publish_job">Publishing jobs</option>
          <option value="project_lock">Project lock</option>
          <option value="auth">Authentication</option>
          <option value="comms">Communications</option>
        </select>
      </div>

      {/* Audit Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600 font-medium">
              <th className="py-3 px-4 font-mono">Seq</th>
              <th className="py-3 px-3">Timestamp (UTC)</th>
              <th className="py-3 px-3">Actor</th>
              <th className="py-3 px-3">Action</th>
              <th className="py-3 px-3">Summary</th>
              <th className="py-3 px-4 font-mono text-right">Entry Hash</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-xs">
            {filtered.map((entry) => {
              const member = state.members.find((m) => m.id === entry.actorId);
              return (
                <tr key={entry.id} className="hover:bg-slate-50/70 transition-colors">
                  <td className="py-3 px-4 font-mono text-slate-500 tabular-nums whitespace-nowrap">
                    #{entry.seq}
                  </td>
                  <td className="py-3 px-3 font-mono text-slate-500 tabular-nums whitespace-nowrap">
                    {entry.timestamp.replace('T', ' ').slice(0, 19)}
                  </td>
                  <td className="py-3 px-3 whitespace-nowrap">
                    <span className="font-medium text-slate-900">
                      {entry.actorType === 'agent' ? 'RAG Agent' : (member?.shortName ?? entry.actorId)}
                    </span>
                    <span className="text-slate-400 ml-1.5">({entry.actorType})</span>
                  </td>
                  <td className="py-3 px-3 font-mono text-[11px] text-slate-700 whitespace-nowrap">
                    {entry.action}
                  </td>
                  <td className="py-3 px-3 text-slate-700 max-w-md leading-relaxed">
                    {entry.summary}
                  </td>
                  <td
                    className="py-3 px-4 font-mono text-[11px] text-slate-500 text-right whitespace-nowrap"
                    title={`prev: ${entry.prevHash}\nentry: ${entry.entryHash}`}
                  >
                    {entry.entryHash.slice(0, 12)}…
                  </td>
                </tr>
              );
            })}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={6} className="py-10 text-center text-slate-500">
                  No audit records match the active filters.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
