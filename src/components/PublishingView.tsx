import { useState } from 'react';
import { GitPullRequest, FileText, CheckCircle2, XCircle, RefreshCw } from 'lucide-react';
import type { AppStateSnapshot, PublishJob } from '../types';
import { api } from '../lib/api';
import { formatShortTime } from './Avatar';

interface PublishingViewProps {
  state: AppStateSnapshot;
  onNotify: (tone: 'info' | 'error' | 'success', msg: string) => void;
}

export function PublishingView({ state, onNotify }: PublishingViewProps) {
  const currentUser = state.members.find((m) => m.id === state.currentMemberId) ?? state.members[0];
  const [targetPlatform, setTargetPlatform] = useState<
    'GitHub Release' | 'OSF Preprint' | 'Zenodo Deposit' | 'Figshare Staging'
  >('OSF Preprint');
  const [tag, setTag] = useState('v0.4.2-draft');
  const [approvalNote, setApprovalNote] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [selectedJobId, setSelectedJobId] = useState<string>(state.publishJobs[0]?.id ?? '');

  const snapshotJobs = state.publishJobs.filter((j) => j.pipeline === 'session_snapshot');
  const summaryJobs = state.publishJobs.filter((j) => j.pipeline === 'status_summary');
  const selectedJob: PublishJob | undefined =
    state.publishJobs.find((j) => j.id === selectedJobId) ?? state.publishJobs[0];

  async function handleSnapshot() {
    setBusyId('snapshot');
    try {
      const res = await api.triggerSnapshot();
      setSelectedJobId(res.job.id);
      onNotify('success', `Queued GitHub snapshot PR on ${res.job.branchOrTag} (dry-run staging).`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to trigger snapshot.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleDraftSummary(e: React.FormEvent) {
    e.preventDefault();
    setBusyId('summary');
    try {
      const res = await api.draftSummary(targetPlatform, tag.trim() || 'v0.4.2-draft');
      setSelectedJobId(res.job.id);
      onNotify('success', `Generated ${targetPlatform} summary and opened PI approval gate.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Summary generation failed.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleApprove(job: PublishJob) {
    setBusyId(job.id);
    try {
      await api.approvePublish(job.id, approvalNote.trim());
      setApprovalNote('');
      onNotify('success', `Approved and published ${job.targetPlatform} (${job.branchOrTag}).`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Approval denied.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleReject(job: PublishJob) {
    setBusyId(job.id);
    try {
      await api.rejectPublish(job.id, approvalNote.trim() || 'Held pending further Lean checks.');
      setApprovalNote('');
      onNotify('info', `Held back ${job.targetPlatform} release.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Action denied.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleRetry(job: PublishJob) {
    setBusyId(job.id);
    try {
      await api.retryPublish(job.id);
      onNotify('success', `Retry succeeded for ${job.branchOrTag}.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Retry failed.');
    } finally {
      setBusyId(null);
    }
  }

  function statusLabel(status: PublishJob['status']) {
    switch (status) {
      case 'published':
        return { text: '✓ Published (staging)', cls: 'text-emerald-700' };
      case 'pending_approval':
        return { text: '◇ Awaiting PI approval', cls: 'text-amber-700' };
      case 'approved':
        return { text: '✓ Approved', cls: 'text-emerald-700' };
      case 'rejected':
        return { text: '✕ Held back', cls: 'text-rose-700' };
      case 'rate_limited_retry':
        return { text: '↻ Rate-limited (429)', cls: 'text-amber-700' };
    }
  }

  return (
    <div className="space-y-8">
      {/* Honest Staging Adapter Notice */}
      <div className="pb-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-xl font-semibold text-slate-900">
            Automated External Publishing Pipelines
          </h2>
          <p className="text-xs text-slate-600 max-w-3xl">
            Two distinct pipelines push work session snapshots to GitHub branches/PRs and milestone status summaries to GitHub Releases, OSF, Zenodo, and Figshare. External commits run against dry-run staging adapters until production tokens are attached via environment secrets.
          </p>
        </div>
        <div className="text-xs font-mono text-slate-500 shrink-0">
          {state.activeProject.githubRepo}
        </div>
      </div>

      {/* Pipeline Controls Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between space-y-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-slate-900 font-semibold text-base">
              <GitPullRequest className="w-4 h-4 text-blue-700" />
              <span>Pipeline 1 · Work Session Snapshots</span>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Commits formal Lean 4 proof files, tactic-state diffs, and contributor hash anchors onto a dedicated branch and pull request (`formal/session/&lt;member&gt;-&lt;date&gt;`).
            </p>
          </div>
          <div className="flex items-center justify-between pt-2 border-t border-slate-100">
            <span className="text-xs text-slate-500">Auto-PR · No public release gate</span>
            <button
              onClick={handleSnapshot}
              disabled={!currentUser.permissions.triggerSessionSnapshot || busyId === 'snapshot'}
              className="px-4 py-2 text-xs font-medium bg-slate-900 text-white hover:bg-slate-800 rounded-lg disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              {busyId === 'snapshot' ? 'Pushing snapshot…' : 'Trigger Session Snapshot'}
            </button>
          </div>
        </div>

        <form
          onSubmit={handleDraftSummary}
          className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between space-y-4"
        >
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-slate-900 font-semibold text-base">
              <FileText className="w-4 h-4 text-blue-700" />
              <span>Pipeline 2 · Milestone Status Summaries</span>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Generates a human-readable summary of verified theorems, open conjectures, and archived dead ends, queued behind a mandatory PI approval gate before external deposit.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
            <select
              aria-label="Target open-science platform"
              value={targetPlatform}
              onChange={(e) =>
                setTargetPlatform(
                  e.target.value as 'GitHub Release' | 'OSF Preprint' | 'Zenodo Deposit' | 'Figshare Staging'
                )
              }
              className="px-2.5 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800"
            >
              <option value="OSF Preprint">OSF Preprint</option>
              <option value="Zenodo Deposit">Zenodo Deposit</option>
              <option value="GitHub Release">GitHub Release</option>
              <option value="Figshare Staging">Figshare Staging</option>
            </select>
            <input
              type="text"
              value={tag}
              onChange={(e) => setTag(e.target.value)}
              aria-label="Release version tag"
              className="w-32 px-2.5 py-2 font-mono text-xs bg-slate-50 border border-slate-200 rounded-lg"
            />
            <button
              type="submit"
              disabled={!currentUser.permissions.triggerSessionSnapshot || busyId === 'summary'}
              className="ml-auto px-4 py-2 text-xs font-medium bg-blue-700 text-white hover:bg-blue-800 rounded-lg disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              {busyId === 'summary' ? 'Drafting…' : 'Draft & Queue Release'}
            </button>
          </div>
        </form>
      </div>

      {/* Queue + Payload Inspector Split */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-7 space-y-6">
          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">
              Status Summary Approval Queue ({summaryJobs.length})
            </h3>
            <div className="divide-y divide-slate-200 border-t border-b border-slate-200">
              {summaryJobs.map((job) => {
                const st = statusLabel(job.status);
                const selected = selectedJob?.id === job.id;
                return (
                  <button
                    key={job.id}
                    onClick={() => setSelectedJobId(job.id)}
                    className={`w-full py-3.5 px-3 -mx-1 rounded-lg text-left transition-colors flex items-start justify-between gap-4 ${
                      selected ? 'bg-slate-100/90' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-sm font-medium text-slate-900 truncate">{job.title}</div>
                      <div className="text-xs text-slate-500 font-mono">
                        {job.targetPlatform} · {job.branchOrTag} · {formatShortTime(job.updatedAt)}
                      </div>
                    </div>
                    <span className={`text-xs font-medium whitespace-nowrap shrink-0 ${st.cls}`}>
                      {st.text}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">
              Work Session Snapshot History ({snapshotJobs.length})
            </h3>
            <div className="divide-y divide-slate-200 border-t border-b border-slate-200">
              {snapshotJobs.map((job) => {
                const st = statusLabel(job.status);
                const selected = selectedJob?.id === job.id;
                return (
                  <button
                    key={job.id}
                    onClick={() => setSelectedJobId(job.id)}
                    className={`w-full py-3.5 px-3 -mx-1 rounded-lg text-left transition-colors flex items-start justify-between gap-4 ${
                      selected ? 'bg-slate-100/90' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-sm font-medium text-slate-900 truncate">{job.title}</div>
                      <div className="text-xs text-slate-500 font-mono">
                        {job.branchOrTag} · +{job.diffStats.additions} / -{job.diffStats.deletions}
                      </div>
                    </div>
                    <span className={`text-xs font-medium whitespace-nowrap shrink-0 ${st.cls}`}>
                      {st.text}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Selected Job Payload & Human Approval Gate */}
        <aside className="xl:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          {selectedJob ? (
            <>
              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono text-slate-500">{selectedJob.id}</span>
                  <span className={statusLabel(selectedJob.status).cls + ' font-medium'}>
                    {statusLabel(selectedJob.status).text}
                  </span>
                </div>
                <h3 className="text-base font-semibold text-slate-900 leading-snug">
                  {selectedJob.title}
                </h3>
                <div className="text-xs text-slate-500">
                  {selectedJob.targetPlatform} · {selectedJob.diffStats.filesChanged} files (+{selectedJob.diffStats.additions} / -{selectedJob.diffStats.deletions})
                </div>
              </div>

              <pre className="p-3.5 rounded-lg bg-slate-950 text-slate-100 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-words max-h-72 overflow-y-auto">
                {selectedJob.payloadPreview}
              </pre>

              <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-3">
                {selectedJob.rateLimitNote}
              </div>

              {selectedJob.status === 'pending_approval' && (
                <div className="space-y-2.5 pt-2 border-t border-slate-100">
                  <label className="block text-xs font-medium text-slate-700">
                    PI Approval Gate Decision
                  </label>
                  <input
                    type="text"
                    value={approvalNote}
                    onChange={(e) => setApprovalNote(e.target.value)}
                    placeholder="Optional sign-off or revision note…"
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => handleApprove(selectedJob)}
                      disabled={!currentUser.permissions.approvePublicRelease || busyId === selectedJob.id}
                      className="flex-1 px-3 py-2 text-xs font-medium bg-emerald-700 text-white hover:bg-emerald-800 rounded-lg inline-flex items-center justify-center gap-1.5 disabled:opacity-40 whitespace-nowrap shrink-0"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Approve & Release
                    </button>
                    <button
                      onClick={() => handleReject(selectedJob)}
                      disabled={!currentUser.permissions.approvePublicRelease || busyId === selectedJob.id}
                      className="px-3 py-2 text-xs font-medium bg-white border border-rose-200 text-rose-700 hover:bg-rose-50 rounded-lg inline-flex items-center justify-center gap-1.5 disabled:opacity-40 whitespace-nowrap shrink-0"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      Hold Back
                    </button>
                  </div>
                  {!currentUser.permissions.approvePublicRelease && (
                    <p className="text-[11px] text-amber-700">
                      Switch session to Principal Investigator (Dr. Elena Rostova) to authorize public release.
                    </p>
                  )}
                </div>
              )}

              {selectedJob.status === 'rate_limited_retry' && (
                <button
                  onClick={() => handleRetry(selectedJob)}
                  disabled={!currentUser.permissions.triggerSessionSnapshot || busyId === selectedJob.id}
                  className="w-full px-4 py-2 text-xs font-medium bg-blue-700 text-white hover:bg-blue-800 rounded-lg inline-flex items-center justify-center gap-1.5 disabled:opacity-40"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Retry with Exponential Backoff
                </button>
              )}

              {selectedJob.approvalNote && (
                <div className="text-xs text-slate-600 pt-2 border-t border-slate-100">
                  <span className="font-medium text-slate-800">Gate note: </span>
                  {selectedJob.approvalNote}
                </div>
              )}
            </>
          ) : (
            <p className="text-xs text-slate-500">Select a publishing job to inspect its payload.</p>
          )}
        </aside>
      </div>
    </div>
  );
}
