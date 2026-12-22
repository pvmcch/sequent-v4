import { useEffect, useState } from 'react';
import { GitBranch, Save, Send, BookOpen, CheckCircle2, AlertTriangle, Search } from 'lucide-react';
import type { AppStateSnapshot, RagQueryResponse } from '../types';
import { api } from '../lib/api';
import { Avatar, formatShortTime } from './Avatar';

interface WorkspaceViewProps {
  state: AppStateSnapshot;
  selectedMemberId: string;
  onSelectMember: (memberId: string) => void;
  onWorkspaceUpdated: () => void;
  onNotify: (tone: 'info' | 'error' | 'success', msg: string) => void;
  onInspectVectorRef: (query: string) => void;
}

export function WorkspaceView({
  state,
  selectedMemberId,
  onSelectMember,
  onWorkspaceUpdated,
  onNotify,
  onInspectVectorRef,
}: WorkspaceViewProps) {
  const currentUser = state.members.find((m) => m.id === state.currentMemberId) ?? state.members[0];
  const viewedMember = state.members.find((m) => m.id === selectedMemberId) ?? state.members[0];
  const workspace = state.workspaces[viewedMember.id];

  const [draftNotes, setDraftNotes] = useState(workspace?.draftNotes ?? '');
  const [leanCode, setLeanCode] = useState(workspace?.leanCode ?? '');
  const [stagedTitle, setStagedTitle] = useState(workspace?.stagedTitle ?? '');
  const [tacticAfter, setTacticAfter] = useState(workspace?.tacticAfter ?? '');
  const [saving, setSaving] = useState(false);

  // RAG cognitive partner state
  const [ragQuery, setRagQuery] = useState(
    'How can we reduce the L2-flattening step to Mathlib spectrum lemmas without full non-abelian BSG?'
  );
  const [ragMode, setRagMode] = useState<'premise_lookup' | 'cross_domain_analogy' | 'gap_critique'>('premise_lookup');
  const [ragLoading, setRagLoading] = useState(false);
  const [ragResult, setRagResult] = useState<RagQueryResponse | null>(null);
  const [ragError, setRagError] = useState<string | null>(null);

  useEffect(() => {
    if (!workspace) return;
    setDraftNotes(workspace.draftNotes);
    setLeanCode(workspace.leanCode);
    setStagedTitle(workspace.stagedTitle);
    setTacticAfter(workspace.tacticAfter);
  }, [workspace?.memberId, workspace?.lastUpdatedAt]);

  const canEdit =
    currentUser.permissions.editOwnWorkspace &&
    (currentUser.id === viewedMember.id || currentUser.role === 'pi');
  const canMerge = currentUser.permissions.mergeToMainGoal && canEdit;

  async function handleSave(statusOverride?: 'draft' | 'staged' | 'merged') {
    if (!canEdit) {
      onNotify('error', `RBAC denied: ${currentUser.roleLabel} cannot edit ${viewedMember.shortName}'s workspace.`);
      return;
    }
    setSaving(true);
    try {
      const targetStatus = statusOverride ?? workspace.stagedStatus;
      await api.saveWorkspace(viewedMember.id, {
        draftNotes,
        leanCode,
        stagedTitle,
        tacticAfter,
        stagedStatus: targetStatus,
        lastSavedSummary:
          statusOverride === 'staged'
            ? `Staged contribution "${stagedTitle}" from ${workspace.activeBranch}.`
            : statusOverride === 'merged'
              ? `Merged "${stagedTitle}" into main proof goal.`
              : `Saved draft in ${workspace.filePath}.`,
      });
      onWorkspaceUpdated();
      onNotify(
        'success',
        statusOverride === 'staged'
          ? 'Contribution staged and logged to immutable audit trail.'
          : statusOverride === 'merged'
            ? 'Merged to shared proof goal and logged.'
            : 'Workspace saved.'
      );
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to save workspace.');
    } finally {
      setSaving(false);
    }
  }

  async function handleAskRag(e: React.FormEvent) {
    e.preventDefault();
    if (!ragQuery.trim()) return;
    setRagLoading(true);
    setRagError(null);
    try {
      const result = await api.queryRag(ragQuery.trim(), ragMode, 5);
      setRagResult(result);
      onNotify('success', 'RAG agent completed grounded retrieval and logged the assisted step.');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'RAG synthesis failed.';
      setRagError(message);
      onNotify('error', message);
    } finally {
      setRagLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Workspace Selector Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-slate-200">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
          {state.members.map((m) => {
            const active = m.id === viewedMember.id;
            return (
              <button
                key={m.id}
                onClick={() => onSelectMember(m.id)}
                className={`flex items-center gap-2 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Avatar src={m.avatarUrl} name={m.name} size="xs" />
                <span>{m.shortName}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
          <span className="font-mono inline-flex items-center gap-1.5">
            <GitBranch className="w-3.5 h-3.5 text-slate-400" />
            {workspace?.activeBranch}
          </span>
          <span aria-hidden="true">·</span>
          <span>
            {canEdit ? 'Write access enabled' : `Read-only (${currentUser.roleLabel})`}
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">
            Updated {formatShortTime(workspace?.lastUpdatedAt || '')}
          </span>
        </div>
      </div>

      {/* Main Split: Drafting / Lean 4 Formalization (Left 7) + RAG Cognitive Partner (Right 5) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-8 items-start">
        <div className="xl:col-span-7 space-y-6">
          {/* Staging Metadata */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-4">
              <label htmlFor="staged-title" className="text-xs font-medium text-slate-600">
                Current Active Contribution
              </label>
              <span
                className={`text-xs font-medium ${
                  workspace?.stagedStatus === 'merged'
                    ? 'text-emerald-700'
                    : workspace?.stagedStatus === 'staged'
                      ? 'text-amber-700'
                      : 'text-slate-500'
                }`}
              >
                Status: {workspace?.stagedStatus}
              </span>
            </div>
            <input
              id="staged-title"
              type="text"
              value={stagedTitle}
              onChange={(e) => setStagedTitle(e.target.value)}
              disabled={!canEdit}
              className="w-full px-3.5 py-2.5 text-sm font-medium bg-white border border-slate-200 rounded-lg text-slate-900 disabled:bg-slate-50 disabled:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
          </div>

          {/* Lean 4 Formalization Pane */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span className="font-mono text-slate-700 font-medium">{workspace?.filePath}</span>
              <span className="font-mono">Lean {state.activeProject.leanVersion}</span>
            </div>
            <textarea
              aria-label="Lean 4 formalization source"
              value={leanCode}
              onChange={(e) => setLeanCode(e.target.value)}
              disabled={!canEdit}
              rows={13}
              spellCheck={false}
              className="w-full p-4 font-mono text-[12.5px] leading-relaxed bg-slate-950 text-slate-100 rounded-xl border border-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/40 disabled:opacity-75 resize-y"
            />
          </div>

          {/* Tactic-State Diff Inspector */}
          <div className="space-y-2">
            <div className="text-xs font-medium text-slate-600">
              Tactic-State Diff (Before vs. Current Goal State)
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-1.5">
                <div className="text-[11px] font-medium text-slate-500">Prior Goal State</div>
                <pre className="font-mono text-[11.5px] leading-relaxed text-slate-600 whitespace-pre-wrap break-words">
                  {workspace?.tacticBefore}
                </pre>
              </div>
              <div className="bg-white border border-slate-200 rounded-lg p-3.5 space-y-1.5">
                <div className="text-[11px] font-medium text-slate-700">Current Staged State</div>
                <textarea
                  aria-label="Current staged tactic state"
                  value={tacticAfter}
                  onChange={(e) => setTacticAfter(e.target.value)}
                  disabled={!canEdit}
                  rows={5}
                  className="w-full font-mono text-[11.5px] leading-relaxed text-slate-900 bg-transparent border-0 p-0 focus:outline-none resize-none disabled:text-slate-600"
                />
              </div>
            </div>
          </div>

          {/* Mathematical Scratchpad */}
          <div className="space-y-2">
            <label htmlFor="draft-notes" className="text-xs font-medium text-slate-600">
              Research Notes & Manual Proof Strategy
            </label>
            <textarea
              id="draft-notes"
              value={draftNotes}
              onChange={(e) => setDraftNotes(e.target.value)}
              disabled={!canEdit}
              rows={4}
              className="w-full p-3.5 text-sm leading-relaxed bg-white border border-slate-200 rounded-lg text-slate-800 disabled:bg-slate-50 disabled:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
          </div>

          {/* Action Bar */}
          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              onClick={() => handleSave()}
              disabled={!canEdit || saving}
              className="px-4 py-2 text-xs font-medium bg-white border border-slate-300 text-slate-900 hover:bg-slate-50 rounded-lg transition-colors inline-flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Save className="w-3.5 h-3.5" />
              Save Draft
            </button>
            <button
              onClick={() => handleSave('staged')}
              disabled={!canEdit || saving}
              className="px-4 py-2 text-xs font-medium bg-blue-700 text-white hover:bg-blue-800 rounded-lg transition-colors inline-flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
              Stage for Team Review
            </button>
            <button
              onClick={() => handleSave('merged')}
              disabled={!canMerge || saving}
              title={
                canMerge
                  ? 'Merge staged contribution into the shared proof goal'
                  : 'Requires PI or Senior Formalizer role'
              }
              className="px-4 py-2 text-xs font-medium bg-slate-900 text-white hover:bg-slate-800 rounded-lg transition-colors inline-flex items-center gap-1.5 disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              Merge to Main Goal
            </button>
          </div>
        </div>

        {/* Agentic RAG Cognitive Partner Sidebar */}
        <aside className="xl:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-5">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-blue-700" />
              <h2 className="text-lg font-semibold text-slate-900">
                RAG Knowledge Partner
              </h2>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Retrieves Mathlib modules, arXiv preprints, zbMATH, and MathSciNet citations via vector similarity, then synthesizes analogies and manual checks.
            </p>
          </div>

          <form onSubmit={handleAskRag} className="space-y-3">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  { id: 'premise_lookup', label: 'Premise Lookup' },
                  { id: 'cross_domain_analogy', label: 'Analogies' },
                  { id: 'gap_critique', label: 'Gap Critique' },
                ] as const
              ).map((tab) => (
                <button
                  type="button"
                  key={tab.id}
                  onClick={() => setRagMode(tab.id)}
                  className={`flex-1 py-1.5 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    ragMode === tab.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <textarea
              aria-label="RAG mathematical query"
              value={ragQuery}
              onChange={(e) => setRagQuery(e.target.value)}
              rows={3}
              placeholder="Ask about Mathlib lemmas, prior art, or structural analogies..."
              className="w-full p-3 text-xs leading-relaxed bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />

            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={ragLoading}
                className="flex-1 px-4 py-2 text-xs font-medium bg-blue-700 text-white hover:bg-blue-800 rounded-lg transition-colors inline-flex items-center justify-center gap-1.5 disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <Search className="w-3.5 h-3.5" />
                {ragLoading ? 'Retrieving & synthesizing…' : 'Query Vector Index & Agent'}
              </button>
              <button
                type="button"
                onClick={() => onInspectVectorRef(ragQuery)}
                className="px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                View in Vector Space
              </button>
            </div>
          </form>

          {ragError && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800 leading-relaxed">
              {ragError}
            </div>
          )}

          {ragResult && (
            <div className="space-y-4 pt-3 border-t border-slate-200">
              {ragResult.gapWarning && (
                <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-800 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{ragResult.gapWarning}</span>
                </div>
              )}

              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-slate-900">Synthesis</div>
                <p className="text-xs leading-relaxed text-slate-700">{ragResult.synthesis}</p>
              </div>

              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-slate-900">
                  Cross-Domain Analogies
                </div>
                <ul className="space-y-1.5 text-xs text-slate-700 leading-relaxed list-disc pl-4">
                  {ragResult.crossDomainAnalogies.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>

              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-slate-900">
                  Manual Verification Checks
                </div>
                <ul className="space-y-1.5 text-xs text-slate-700 leading-relaxed list-disc pl-4">
                  {ragResult.suggestedNextChecks.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>

              <div className="space-y-2 pt-2 border-t border-slate-100">
                <div className="text-xs font-semibold text-slate-900">
                  Retrieved Sources ({ragResult.retrieved.length})
                </div>
                <div className="divide-y divide-slate-100">
                  {ragResult.retrieved.map((r) => (
                    <div key={r.doc.id} className="py-2 space-y-0.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-mono text-blue-700 truncate">{r.doc.refId}</span>
                        <span className="font-mono text-slate-500 tabular-nums shrink-0">
                          cos {r.similarity.toFixed(3)}
                        </span>
                      </div>
                      <div className="text-xs font-medium text-slate-800">{r.doc.title}</div>
                      <div className="text-[11px] text-slate-500">
                        {r.doc.source} · {r.doc.authors} ({r.doc.year})
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {!ragResult && !ragError && (
            <div className="pt-3 border-t border-slate-100 text-xs text-slate-500 leading-relaxed">
              Every agent-assisted query is logged with its cosine similarity scores and requesting mathematician to the immutable SHA-256 audit chain.
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
