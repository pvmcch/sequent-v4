import { useState } from 'react';
import { Lock, ArrowUpRight, ShieldAlert, Check } from 'lucide-react';
import type { AppStateSnapshot } from '../types';
import { api } from '../lib/api';
import { Avatar, formatShortTime, statusMeta } from './Avatar';

interface OverviewViewProps {
  state: AppStateSnapshot;
  onNavigate: (tab: string) => void;
  onOpenWorkspace: (memberId: string) => void;
  onFocusNode: (nodeId: string) => void;
  onNotify: (tone: 'info' | 'error' | 'success', msg: string) => void;
}

export function OverviewView({
  state,
  onNavigate,
  onOpenWorkspace,
  onFocusNode,
  onNotify,
}: OverviewViewProps) {
  const { activeProject, members, nodes, workspaces, auditLog, publishJobs, vectorDocs } = state;
  const [attemptTitle, setAttemptTitle] = useState('Parallel Zeta-Zeros Formalization');
  const [lockMessage, setLockMessage] = useState<string | null>(null);
  const [testingLock, setTestingLock] = useState(false);

  const verifiedCount = nodes.filter((n) => n.status === 'verified').length;
  const conjecturedCount = nodes.filter((n) => n.status === 'conjectured').length;
  const blockedCount = nodes.filter((n) => n.status === 'blocked').length;
  const pendingGates = publishJobs.filter((j) => j.status === 'pending_approval').length;
  const recentAudit = [...auditLog].reverse().slice(0, 6);

  async function handleTestSingleProjectLock(e: React.FormEvent) {
    e.preventDefault();
    setTestingLock(true);
    setLockMessage(null);
    try {
      await api.attemptCreateProject(attemptTitle);
      onNotify('info', 'Request unexpectedly succeeded.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Blocked by single-project lock.';
      setLockMessage(msg);
      onNotify('error', 'Server rejected parallel project creation (HTTP 409).');
    } finally {
      setTestingLock(false);
    }
  }

  return (
    <div className="space-y-10 max-w-[1220px]">
      {/* Active Locked Project Header */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch pb-8 border-b border-slate-200">
        <div className="lg:col-span-8 flex flex-col justify-between space-y-5">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500 font-medium">
              <span className="font-mono text-slate-700">{activeProject.code}</span>
              <span aria-hidden="true">·</span>
              <span className="text-slate-800 inline-flex items-center gap-1">
                <Lock className="w-3.5 h-3.5 text-blue-700" />
                Single-project lock active
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">{activeProject.leanVersion}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">Mathlib {activeProject.mathlibCommit.slice(0, 7)}</span>
            </div>
            <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-slate-900 leading-[1.14]">
              {activeProject.title}
            </h1>
            <p className="text-[15px] leading-relaxed text-slate-600 max-w-2xl">
              {activeProject.problemStatement}
            </p>
          </div>

          <div className="pt-2 flex flex-col sm:flex-row sm:items-center gap-4 border-t border-slate-100">
            <div className="text-xs text-slate-500">Target bound</div>
            <div className="font-mono text-[13px] text-slate-900 bg-slate-100 px-3 py-1.5 rounded-md">
              {activeProject.targetBound}
            </div>
          </div>
        </div>

        {/* Single-Project Lock Verification Panel */}
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between space-y-4">
          <div className="space-y-2">
            <h2 className="text-base font-semibold text-slate-900">
              Platform Lock Guard
            </h2>
            <p className="text-xs leading-relaxed text-slate-600">
              Only one mathematical proof project may be active platform-wide. Attempts to open a second project return HTTP 409 and write an immutable audit entry.
            </p>
            <div className="text-xs text-slate-500 space-y-1 pt-2 font-mono">
              <div>Repo: {activeProject.githubRepo}</div>
              <div>OSF: {activeProject.osfNodeId}</div>
              <div>Zenodo: {activeProject.zenodoConceptDoi}</div>
            </div>
          </div>

          <form onSubmit={handleTestSingleProjectLock} className="space-y-2.5 pt-2 border-t border-slate-100">
            <label htmlFor="lock-attempt-input" className="sr-only">
              Attempted second project title
            </label>
            <input
              id="lock-attempt-input"
              type="text"
              value={attemptTitle}
              onChange={(e) => setAttemptTitle(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
              placeholder="Second project title..."
            />
            <button
              type="submit"
              disabled={testingLock}
              className="w-full px-4 py-2 text-xs font-medium text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 flex items-center justify-center gap-1.5"
            >
              <ShieldAlert className="w-3.5 h-3.5 text-rose-700" />
              {testingLock ? 'Checking lock…' : 'Test second-project lock'}
            </button>
            {lockMessage && (
              <p className="text-xs text-rose-700 leading-snug">
                409 Conflict — {lockMessage}
              </p>
            )}
          </form>
        </div>
      </section>

      {/* 4-Column Full-Width KPI Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-6 pb-8 border-b border-slate-200">
        <div className="space-y-1">
          <div className="text-xs text-slate-500">Proof Nodes</div>
          <div className="text-3xl font-mono font-semibold text-slate-900 tabular-nums">
            {verifiedCount}
            <span className="text-base font-normal text-slate-400"> / {nodes.length}</span>
          </div>
          <div className="text-xs text-slate-600">
            <span className="text-emerald-700">✓ {verifiedCount} verified</span>
            <span className="mx-1.5 text-slate-300">·</span>
            <span className="text-amber-700">◇ {conjecturedCount} active</span>
            <span className="mx-1.5 text-slate-300">·</span>
            <span className="text-rose-700">✕ {blockedCount} blocked</span>
          </div>
        </div>

        <div className="space-y-1">
          <div className="text-xs text-slate-500">Indexed RAG Corpus</div>
          <div className="text-3xl font-mono font-semibold text-slate-900 tabular-nums">
            {vectorDocs.length}
          </div>
          <div className="text-xs text-slate-600">
            Mathlib · arXiv · zbMATH · MathSciNet
          </div>
        </div>

        <div className="space-y-1">
          <div className="text-xs text-slate-500">Immutable Audit Entries</div>
          <div className="text-3xl font-mono font-semibold text-slate-900 tabular-nums">
            {auditLog.length}
          </div>
          <div className="text-xs text-emerald-700 inline-flex items-center gap-1">
            <Check className="w-3.5 h-3.5" />
            SHA-256 hash-chained
          </div>
        </div>

        <div className="space-y-1">
          <div className="text-xs text-slate-500">Release Approval Gates</div>
          <div className="text-3xl font-mono font-semibold text-slate-900 tabular-nums">
            {pendingGates}
          </div>
          <div className="text-xs text-slate-600">
            {pendingGates > 0 ? 'Awaiting PI human sign-off' : 'All external queues clear'}
          </div>
        </div>
      </section>

      {/* Two-Column Core Overview: Team Workspaces & Active Proof Subgoals */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-10">
        {/* Registered Mathematicians & Active Staging */}
        <div className="lg:col-span-7 space-y-4">
          <div className="flex items-baseline justify-between">
            <h2 className="text-xl font-semibold text-slate-900">
              Mathematician Workspaces
            </h2>
            <button
              onClick={() => onNavigate('workspace')}
              className="text-xs font-medium text-blue-700 hover:underline whitespace-nowrap shrink-0"
            >
              Open drafting view
            </button>
          </div>

          <div className="divide-y divide-slate-200 border-t border-b border-slate-200">
            {members.map((member) => {
              const ws = workspaces[member.id];
              const isOnline = state.presenceIds.includes(member.id);
              return (
                <button
                  key={member.id}
                  onClick={() => onOpenWorkspace(member.id)}
                  className="w-full py-4 flex items-start gap-4 text-left hover:bg-slate-50 transition-colors px-2 -mx-2 rounded-lg"
                >
                  <Avatar src={member.avatarUrl} name={member.name} size="md" />
                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-slate-900">
                          {member.name}
                        </span>
                        <span className="text-xs text-slate-500">
                          {member.roleLabel}
                        </span>
                        {isOnline && (
                          <span className="text-[11px] text-emerald-700 font-medium">
                            Connected
                          </span>
                        )}
                      </div>
                      <span className="text-xs font-mono text-slate-500 tabular-nums">
                        {formatShortTime(ws?.lastUpdatedAt || '')}
                      </span>
                    </div>
                    <div className="text-xs text-slate-600 truncate">
                      {ws?.stagedTitle}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 font-mono">
                      <span>{ws?.activeBranch}</span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={
                          ws?.stagedStatus === 'merged'
                            ? 'text-emerald-700'
                            : ws?.stagedStatus === 'staged'
                              ? 'text-amber-700'
                              : 'text-slate-500'
                        }
                      >
                        {ws?.stagedStatus}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>ORCID {member.orcid}</span>
                    </div>
                  </div>
                  <ArrowUpRight className="w-4 h-4 text-slate-400 shrink-0 mt-1" />
                </button>
              );
            })}
          </div>
        </div>

        {/* Critical Path Subgoals */}
        <div className="lg:col-span-5 space-y-4">
          <div className="flex items-baseline justify-between">
            <h2 className="text-xl font-semibold text-slate-900">
              Active Proof Nodes
            </h2>
            <button
              onClick={() => onNavigate('mindmap')}
              className="text-xs font-medium text-blue-700 hover:underline whitespace-nowrap shrink-0"
            >
              Inspect mind map
            </button>
          </div>

          <div className="divide-y divide-slate-200 border-t border-b border-slate-200">
            {nodes.slice(0, 7).map((node) => {
              const owner = members.find((m) => m.id === node.ownerId);
              const meta = statusMeta(node.status);
              return (
                <button
                  key={node.id}
                  onClick={() => onFocusNode(node.id)}
                  className="w-full py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-50 transition-colors px-2 -mx-2 rounded-lg"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-mono text-slate-500">{node.code}</span>
                      <span className="text-sm font-medium text-slate-900 truncate">
                        {node.label}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {owner?.shortName ?? 'Team'}
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      {node.type.replace('_', ' ')}
                    </div>
                  </div>
                  <span className={`text-xs font-medium whitespace-nowrap shrink-0 ${meta.textClass}`}>
                    {meta.glyph} {meta.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Recent Immutable Audit Stream */}
      <section className="space-y-4">
        <div className="flex items-baseline justify-between">
          <h2 className="text-xl font-semibold text-slate-900">
            Recent Contribution Log
          </h2>
          <button
            onClick={() => onNavigate('audit')}
            className="text-xs font-medium text-blue-700 hover:underline whitespace-nowrap shrink-0"
          >
            Verify full hash chain
          </button>
        </div>

        <div className="overflow-x-auto border-t border-b border-slate-200">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-xs text-slate-500 font-medium">
                <th className="py-2.5 pr-4 font-mono">Seq</th>
                <th className="py-2.5 pr-4">Actor</th>
                <th className="py-2.5 pr-4">Summary</th>
                <th className="py-2.5 pr-4 font-mono">Hash</th>
                <th className="py-2.5 text-right font-mono">Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {recentAudit.map((entry) => {
                const actor = members.find((m) => m.id === entry.actorId);
                return (
                  <tr key={entry.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-2.5 pr-4 font-mono text-slate-500 tabular-nums whitespace-nowrap">
                      #{entry.seq}
                    </td>
                    <td className="py-2.5 pr-4 whitespace-nowrap text-slate-800 font-medium">
                      {entry.actorType === 'agent' ? 'RAG Agent' : (actor?.shortName ?? entry.actorId)}
                    </td>
                    <td className="py-2.5 pr-4 text-slate-600 max-w-md truncate">
                      {entry.summary}
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-slate-400 whitespace-nowrap">
                      {entry.entryHash.slice(0, 10)}…
                    </td>
                    <td className="py-2.5 text-right font-mono text-slate-500 tabular-nums whitespace-nowrap">
                      {formatShortTime(entry.timestamp)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
