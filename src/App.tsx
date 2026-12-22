import { useCallback, useEffect, useRef, useState } from 'react';
import {
  LayoutDashboard,
  FileCode2,
  GitFork,
  Orbit,
  MessageSquare,
  History,
  UploadCloud,
  BookMarked,
  Menu,
  X,
} from 'lucide-react';
import type {
  AppStateSnapshot,
  AuditEntry,
  ChatMessage,
  ProofEdge,
  ProofNode,
  PublishJob,
  WorkspaceSnapshot,
} from './types';
import { api } from './lib/api';
import { Avatar } from './components/Avatar';
import { ResearchPanel } from './components/ResearchPanel';
import type { Approach } from './types';
import { FrontierPanel } from './components/FrontierPanel';
import { OverviewView } from './components/OverviewView';
import { WorkspaceView } from './components/WorkspaceView';
import { MindMapView } from './components/MindMapView';
import { VectorSpaceView } from './components/VectorSpaceView';
import { CommsView } from './components/CommsView';
import { AuditLogView } from './components/AuditLogView';
import { PublishingView } from './components/PublishingView';
import { BlueprintView } from './components/BlueprintView';

type TabId =
  | 'overview'
  | 'workspace'
  | 'mindmap'
  | 'vectors'
  | 'comms'
  | 'audit'
  | 'publishing'
  | 'blueprint';

const NAV_ITEMS: Array<{ id: TabId; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'workspace', label: 'Workspace', icon: FileCode2 },
  { id: 'mindmap', label: 'Mind Map', icon: GitFork },
  { id: 'vectors', label: 'Vector Space', icon: Orbit },
  { id: 'comms', label: 'Communications', icon: MessageSquare },
  { id: 'audit', label: 'Audit Log', icon: History },
  { id: 'publishing', label: 'Publishing', icon: UploadCloud },
  { id: 'blueprint', label: 'Blueprint', icon: BookMarked },
];

export default function App() {
  const [state, setState] = useState<AppStateSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<TabId>('overview');
  const [workspaceMemberId, setWorkspaceMemberId] = useState<string>('elena');
  const [selectedNodeId, setSelectedNodeId] = useState<string>('node-goal');
  const [approach, setApproach] = useState<Approach | null>(null);
  const [memberNodes, setMemberNodes] = useState<string[] | null>(null);
  const [vectorQuerySeed, setVectorQuerySeed] = useState<string | undefined>(undefined);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [wsConnected, setWsConnected] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  const [toast, setToast] = useState<{ tone: 'info' | 'error' | 'success'; msg: string } | null>(null);

  const notify = useCallback((tone: 'info' | 'error' | 'success', msg: string) => {
    setToast({ tone, msg });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4200);
    return () => clearTimeout(t);
  }, [toast]);

  const fetchState = useCallback(async () => {
    try {
      const snap = await api.getState();
      setState(snap);
      setWorkspaceMemberId((prev) => prev || snap.currentMemberId);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to reach Sequent server.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchState();
  }, [fetchState]);

  // Real WebSocket connection with idempotent event handlers & reconnect
  useEffect(() => {
    let closedByEffect = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    function connect() {
      if (closedByEffect) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const socket = new WebSocket(`${proto}//${window.location.host}/ws`);
      wsRef.current = socket;

      socket.onopen = () => {
        setWsConnected(true);
        void fetchState();
      };

      socket.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data as string) as { event: string; payload: unknown };
          setState((prev) => {
            if (!prev) return prev;
            switch (msg.event) {
              case 'presence:update':
                return { ...prev, presenceIds: msg.payload as string[] };
              case 'audit:append': {
                const entry = msg.payload as AuditEntry;
                if (prev.auditLog.some((e) => e.id === entry.id)) return prev;
                return { ...prev, auditLog: [...prev.auditLog, entry] };
              }
              case 'workspace:update': {
                const ws = msg.payload as WorkspaceSnapshot;
                return {
                  ...prev,
                  workspaces: { ...prev.workspaces, [ws.memberId]: ws },
                };
              }
              case 'node:create': {
                const node = msg.payload as ProofNode;
                if (prev.nodes.some((n) => n.id === node.id)) return prev;
                return { ...prev, nodes: [...prev.nodes, node] };
              }
              case 'node:update': {
                const updated = msg.payload as ProofNode;
                return {
                  ...prev,
                  nodes: prev.nodes.map((n) => (n.id === updated.id ? updated : n)),
                };
              }
              case 'edge:create': {
                const edge = msg.payload as ProofEdge;
                if (prev.edges.some((e) => e.id === edge.id)) return prev;
                return { ...prev, edges: [...prev.edges, edge] };
              }
              case 'chat:new': {
                const chat = msg.payload as ChatMessage;
                if (prev.messages.some((m) => m.id === chat.id)) return prev;
                return { ...prev, messages: [...prev.messages, chat] };
              }
              case 'chat:pin': {
                const patch = msg.payload as { id: string; pinned: boolean };
                return {
                  ...prev,
                  messages: prev.messages.map((m) =>
                    m.id === patch.id ? { ...m, pinned: patch.pinned } : m
                  ),
                };
              }
              case 'publish:update': {
                const job = msg.payload as PublishJob;
                const exists = prev.publishJobs.some((j) => j.id === job.id);
                return {
                  ...prev,
                  publishJobs: exists
                    ? prev.publishJobs.map((j) => (j.id === job.id ? job : j))
                    : [job, ...prev.publishJobs],
                };
              }
              default:
                return prev;
            }
          });
        } catch {
          // Ignore malformed frame
        }
      };

      socket.onclose = () => {
        setWsConnected(false);
        if (!closedByEffect) {
          reconnectTimer = setTimeout(connect, 2500);
        }
      };
    }

    connect();
    return () => {
      closedByEffect = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, [fetchState]);

  async function handleSwitchMember(memberId: string) {
    try {
      const res = await api.switchMember(memberId);
      setState((prev) => (prev ? { ...prev, currentMemberId: res.member.id } : prev));
      setWorkspaceMemberId(res.member.id);
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'presence:identify', memberId: res.member.id }));
      }
      notify('info', `Authenticated as ${res.member.name} (${res.member.roleLabel}).`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to switch session.');
    }
  }

  function handleNavigate(tab: string) {
    setActiveTab(tab as TabId);
    setMobileNavOpen(false);
  }

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#fafbfd] text-slate-600 text-sm">
        Loading Sequent research workspace…
      </div>
    );
  }

  if (loadError || !state) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#fafbfd] p-6">
        <div className="max-w-md bg-white border border-slate-200 rounded-xl p-6 space-y-3">
          <h1 className="text-lg font-semibold text-slate-900">Unable to load Sequent</h1>
          <p className="text-xs text-slate-600">{loadError || 'Server returned no state.'}</p>
          <button
            onClick={() => void fetchState()}
            className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg"
          >
            Retry connection
          </button>
        </div>
      </div>
    );
  }

  const currentMember =
    state.members.find((m) => m.id === state.currentMemberId) ?? state.members[0];
  const activeNav = NAV_ITEMS.find((n) => n.id === activeTab) ?? NAV_ITEMS[0];

  const primaryHeaderAction = () => {
    switch (activeTab) {
      case 'overview':
        return { label: 'Open Workspace', onClick: () => handleNavigate('workspace') };
      case 'workspace':
        return { label: 'Inspect Mind Map', onClick: () => handleNavigate('mindmap') };
      case 'mindmap':
        return { label: 'Vector Space', onClick: () => handleNavigate('vectors') };
      case 'vectors':
        return { label: 'Ask RAG Partner', onClick: () => handleNavigate('workspace') };
      default:
        return { label: 'Technical Blueprint', onClick: () => handleNavigate('blueprint') };
    }
  };
  const headerCta = primaryHeaderAction();

  return (
    <div className="min-h-screen flex bg-[#fafbfd] text-slate-900">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-[248px] lg:flex-col lg:fixed lg:inset-y-0 bg-white border-r border-slate-200">
        <div className="h-14 px-5 flex items-center border-b border-slate-100">
          <button
            onClick={() => handleNavigate('overview')}
            className="font-display text-xl font-semibold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            ⊢ Sequent
          </button>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => handleNavigate(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-[13px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Active RBAC Session Switcher */}
        <div className="p-4 border-t border-slate-200 space-y-2.5">
          <div className="flex items-center gap-2.5">
            <Avatar src={currentMember.avatarUrl} name={currentMember.name} size="sm" />
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-900 truncate">
                {currentMember.name}
              </div>
              <div className="text-[11px] text-slate-500 truncate">
                {currentMember.roleLabel}
              </div>
            </div>
          </div>
          <label htmlFor="rbac-role-select" className="block text-[11px] text-slate-500">
            Active RBAC Session
          </label>
          <select
            id="rbac-role-select"
            value={currentMember.id}
            onChange={(e) => void handleSwitchMember(e.target.value)}
            className="w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800"
          >
            {state.members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.shortName} · {m.roleLabel}
              </option>
            ))}
          </select>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/35"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative w-[264px] max-w-[82vw] bg-white h-full flex flex-col border-r border-slate-200 z-10">
            <div className="h-14 px-5 flex items-center justify-between border-b border-slate-100">
              <span className="font-display text-xl font-semibold text-slate-900">
                ⊢ Sequent
              </span>
              <button
                aria-label="Close navigation"
                onClick={() => setMobileNavOpen(false)}
                className="p-1.5 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => handleNavigate(item.id)}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium ${
                      active ? 'bg-slate-900 text-white' : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-200 space-y-2">
              <div className="text-[11px] text-slate-500">Active RBAC Session</div>
              <select
                value={currentMember.id}
                onChange={(e) => void handleSwitchMember(e.target.value)}
                className="w-full px-2.5 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800"
              >
                {state.members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.shortName} · {m.roleLabel}
                  </option>
                ))}
              </select>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 lg:pl-[248px] flex flex-col min-w-0">
        {/* Clean 3-Zone Top Bar */}
        <header className="sticky top-0 z-30 h-14 bg-white/95 backdrop-blur border-b border-slate-200 px-4 sm:px-8 flex items-center justify-between gap-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              aria-label="Open navigation"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-1.5 text-slate-600 hover:bg-slate-100 rounded-lg"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="text-sm font-medium text-slate-500 truncate whitespace-nowrap">
              <span className="hidden sm:inline">{state.activeProject.shortTitle}</span>
              <span className="hidden sm:inline mx-2 text-slate-300">/</span>
              <span className="text-slate-900 font-semibold">{activeNav.label}</span>
            </div>
          </div>

          <div className="hidden md:block text-xs text-slate-500 whitespace-nowrap shrink-0">
            {state.activeProject.code} · {state.activeProject.milestoneLabel}
          </div>

          <button
            onClick={headerCta.onClick}
            className="px-4 py-2 text-xs font-medium bg-blue-700 text-white hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            {headerCta.label}
          </button>
        </header>

        <main className="flex-1 px-4 sm:px-8 py-8 min-w-0">
          {activeTab === 'overview' && (
            <OverviewView
              state={state}
              onNavigate={handleNavigate}
              onOpenWorkspace={(mid) => {
                setWorkspaceMemberId(mid);
                setActiveTab('workspace');
              }}
              onFocusNode={(nid) => {
                setSelectedNodeId(nid);
                setActiveTab('mindmap');
              }}
              onNotify={notify}
            />
          )}

          {activeTab === 'workspace' && (
            <WorkspaceView
              state={state}
              selectedMemberId={workspaceMemberId}
              onSelectMember={setWorkspaceMemberId}
              onWorkspaceUpdated={() => void fetchState()}
              onNotify={notify}
              onInspectVectorRef={(q) => {
                setVectorQuerySeed(q);
                setActiveTab('vectors');
              }}
            />
          )}

          {activeTab === 'mindmap' && (
            <ResearchPanel state={state} selectedNodeId={selectedNodeId} selected={approach} onSelectApproach={setApproach} onFilter={setMemberNodes} onSelectNode={setSelectedNodeId} onNotify={(m) => notify('error', m)} />
          )}

          {activeTab === 'mindmap' && (
            <FrontierPanel state={state} onSelect={setSelectedNodeId} onNotify={(m) => notify('error', m)} />
          )}

          {activeTab === 'mindmap' && (
            <MindMapView
              state={(() => {
                const keep = (id: string) => (!approach || approach.nodeIds.includes(id)) && (!memberNodes || memberNodes.includes(id));
                return { ...state, nodes: state.nodes.filter((n) => keep(n.id)), edges: state.edges.filter((e) => keep(e.source) && keep(e.target)) };
              })()}
              selectedNodeId={selectedNodeId}
              onSelectNode={setSelectedNodeId}
              onNotify={notify}
            />
          )}

          {activeTab === 'vectors' && (
            <VectorSpaceView
              state={state}
              initialQuery={vectorQuerySeed}
              onJumpToNode={(nid) => {
                setSelectedNodeId(nid);
                setActiveTab('mindmap');
              }}
            />
          )}

          {activeTab === 'comms' && (
            <CommsView
              state={state}
              wsConnected={wsConnected}
              onJumpToNode={(nid) => {
                setSelectedNodeId(nid);
                setActiveTab('mindmap');
              }}
              onNotify={notify}
            />
          )}

          {activeTab === 'audit' && <AuditLogView state={state} onNotify={notify} />}

          {activeTab === 'publishing' && <PublishingView state={state} onNotify={notify} />}

          {activeTab === 'blueprint' && <BlueprintView state={state} />}
        </main>
      </div>

      {/* Transient Feedback Toast */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 right-5 z-50 max-w-sm px-4 py-3 rounded-lg border text-xs font-medium shadow-sm ${
            toast.tone === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-900'
              : toast.tone === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-white border-slate-200 text-slate-800'
          }`}
        >
          {toast.msg}
        </div>
      )}
    </div>
  );
}
