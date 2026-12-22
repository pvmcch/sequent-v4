import { useState } from 'react';
import { Send, Pin, Link2 } from 'lucide-react';
import type { AppStateSnapshot, ChatMessage } from '../types';
import { api } from '../lib/api';
import { Avatar, formatShortTime } from './Avatar';

interface CommsViewProps {
  state: AppStateSnapshot;
  wsConnected: boolean;
  onJumpToNode: (nodeId: string) => void;
  onNotify: (tone: 'info' | 'error' | 'success', msg: string) => void;
}

export function CommsView({ state, wsConnected, onJumpToNode, onNotify }: CommsViewProps) {
  const [channel, setChannel] = useState<ChatMessage['channel']>('general');
  const [body, setBody] = useState('');
  const [linkedNodeId, setLinkedNodeId] = useState('');
  const [sending, setSending] = useState(false);

  const channelMessages = state.messages.filter((m) => m.channel === channel);
  const pinnedMessages = channelMessages.filter((m) => m.pinned);

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!body.trim()) return;
    setSending(true);
    try {
      await api.sendMessage(channel, body.trim(), linkedNodeId || undefined);
      setBody('');
      setLinkedNodeId('');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to send message.');
    } finally {
      setSending(false);
    }
  }

  async function handleTogglePin(id: string) {
    try {
      await api.togglePinMessage(id);
    } catch {
      onNotify('error', 'Failed to update pin state.');
    }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Channels + Live Presence */}
      <aside className="lg:col-span-3 space-y-6">
        <div className="space-y-2">
          <div className="text-xs font-medium text-slate-500 px-2">Discussion Channels</div>
          <nav className="space-y-1">
            {(
              [
                { id: 'general', label: 'General Strategy', count: state.messages.filter((m) => m.channel === 'general').length },
                { id: 'formalization', label: 'Lean Formalization', count: state.messages.filter((m) => m.channel === 'formalization').length },
                { id: 'literature', label: 'Literature & RAG', count: state.messages.filter((m) => m.channel === 'literature').length },
              ] as const
            ).map((ch) => (
              <button
                key={ch.id}
                onClick={() => setChannel(ch.id)}
                className={`w-full px-3 py-2 text-left text-xs font-medium rounded-lg flex items-center justify-between transition-colors ${
                  channel === ch.id
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                <span>{ch.label}</span>
                <span className={`font-mono tabular-nums ${channel === ch.id ? 'text-slate-300' : 'text-slate-400'}`}>
                  {ch.count}
                </span>
              </button>
            ))}
          </nav>
        </div>

        <div className="space-y-3 pt-4 border-t border-slate-200">
          <div className="flex items-center justify-between text-xs px-2">
            <span className="font-medium text-slate-500">Live Presence</span>
            <span className={wsConnected ? 'text-emerald-700 font-medium' : 'text-slate-400'}>
              {wsConnected ? 'Socket live' : 'Reconnecting'}
            </span>
          </div>
          <div className="space-y-2 px-2">
            {state.members.map((m) => {
              const isOnline = state.presenceIds.includes(m.id);
              return (
                <div key={m.id} className="flex items-center gap-2.5">
                  <Avatar src={m.avatarUrl} name={m.name} size="xs" />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-medium text-slate-800 truncate">{m.shortName}</div>
                    <div className="text-[11px] text-slate-500">
                      {isOnline ? 'Active in session' : 'Offline'}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </aside>

      {/* Main Message Stream */}
      <section className="lg:col-span-9 bg-white border border-slate-200 rounded-xl flex flex-col min-h-[560px]">
        <header className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              {channel === 'general'
                ? 'General Strategy'
                : channel === 'formalization'
                  ? 'Lean Formalization'
                  : 'Literature & RAG'}
            </h2>
            <p className="text-xs text-slate-500">
              Messages broadcast over WebSocket and append attribution records to the project audit chain.
            </p>
          </div>
          <span className="text-xs text-slate-500 font-mono tabular-nums">
            {pinnedMessages.length} pinned
          </span>
        </header>

        {pinnedMessages.length > 0 && (
          <div className="px-5 py-2.5 bg-slate-50 border-b border-slate-200 space-y-1">
            {pinnedMessages.map((pm) => {
              const author = state.members.find((m) => m.id === pm.authorId);
              return (
                <div key={`pin-${pm.id}`} className="text-xs text-slate-700 flex items-start gap-2">
                  <Pin className="w-3.5 h-3.5 text-blue-700 shrink-0 mt-0.5" />
                  <span className="font-medium shrink-0">{author?.shortName}:</span>
                  <span className="truncate">{pm.body}</span>
                </div>
              );
            })}
          </div>
        )}

        <div className="flex-1 p-5 space-y-5 overflow-y-auto max-h-[420px]">
          {channelMessages.length === 0 ? (
            <p className="text-xs text-slate-500 py-10 text-center">
              No messages in this channel yet. Post a note below to coordinate with the team.
            </p>
          ) : (
            channelMessages.map((msg) => {
              const author = state.members.find((m) => m.id === msg.authorId);
              const linkedNode = msg.linkedNodeId
                ? state.nodes.find((n) => n.id === msg.linkedNodeId)
                : undefined;
              return (
                <article key={msg.id} className="flex items-start gap-3 group">
                  <Avatar
                    src={author?.avatarUrl ?? ''}
                    name={author?.name ?? msg.authorId}
                    size="sm"
                  />
                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-semibold text-slate-900">
                          {author?.name ?? msg.authorId}
                        </span>
                        <span className="text-slate-400">{author?.roleLabel}</span>
                        <span className="text-slate-400 font-mono tabular-nums">
                          {formatShortTime(msg.timestamp)}
                        </span>
                      </div>
                      <button
                        onClick={() => handleTogglePin(msg.id)}
                        className={`text-[11px] inline-flex items-center gap-1 transition-opacity ${
                          msg.pinned
                            ? 'text-blue-700 font-medium'
                            : 'text-slate-400 opacity-0 group-hover:opacity-100 hover:text-slate-700'
                        }`}
                      >
                        <Pin className="w-3 h-3" />
                        {msg.pinned ? 'Pinned' : 'Pin'}
                      </button>
                    </div>
                    <p className="text-sm text-slate-700 leading-relaxed">{msg.body}</p>
                    {linkedNode && (
                      <button
                        onClick={() => onJumpToNode(linkedNode.id)}
                        className="inline-flex items-center gap-1.5 text-xs font-mono text-blue-700 hover:underline pt-0.5"
                      >
                        <Link2 className="w-3 h-3" />
                        {linkedNode.code}: {linkedNode.label}
                      </button>
                    )}
                  </div>
                </article>
              );
            })
          )}
        </div>

        <form onSubmit={handleSend} className="p-4 border-t border-slate-200 space-y-2.5 bg-slate-50/50 rounded-b-xl">
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Link proof node"
              value={linkedNodeId}
              onChange={(e) => setLinkedNodeId(e.target.value)}
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-700"
            >
              <option value="">Optional: link proof node</option>
              {state.nodes.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.code} — {n.label}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Share a lemma observation, tactic tip, or citation check…"
              className="flex-1 px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
            <button
              type="submit"
              disabled={sending || !body.trim()}
              className="px-4 py-2.5 text-xs font-medium bg-blue-700 text-white hover:bg-blue-800 rounded-lg inline-flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
              Post Note
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
