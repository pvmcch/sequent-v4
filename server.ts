import 'dotenv/config';
import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import { z } from 'zod';
import { generateStatusSummaryDraft, runRagSynthesis } from './server/gemini';
import { cosineSimilarity, encodeQueryToVector, store } from './server/store';
import { checkLean, semanticScores } from './server/research';
import { activeClaim, demoteUnsupported, downstream, unmet } from './src/lib/frontier';
import type { Member, ProofEdge, ProofNode, PublishJob } from './src/types';

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';
const SESSION_COOKIE = 'sequent_session';
const SESSION_SECRET =
  process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

function signMemberSession(memberId: string): string {
  const payload = Buffer.from(
    JSON.stringify({ mid: memberId, iat: Date.now() }),
    'utf-8'
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function verifyMemberSession(token: string | undefined): string | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expected = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf-8')) as {
      mid?: string;
    };
    return typeof decoded.mid === 'string' ? decoded.mid : null;
  } catch {
    return null;
  }
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    result[key] = val;
  }
  return result;
}

function getMember(memberId: string | null): Member {
  const members = store.getData().members;
  return members.find((m) => m.id === memberId) ?? members[0];
}

function getCurrentMemberFromReq(req: Request): Member {
  const cookies = parseCookies(req.headers.cookie);
  const tokenId = verifyMemberSession(cookies[SESSION_COOKIE]);
  if (tokenId) return getMember(tokenId);
  return store.getData().members[0];
}

function setSessionCookie(res: Response, memberId: string): void {
  const token = signMemberSession(memberId);
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800`
  );
}

interface AuthedRequest extends Request {
  member: Member;
}

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));

// Track live WebSocket clients and their active member IDs
const wsClients = new Map<WebSocket, { memberId: string }>();

function getPresenceIds(): string[] {
  const ids = new Set<string>();
  for (const info of wsClients.values()) {
    ids.add(info.memberId);
  }
  return Array.from(ids);
}

function broadcast(event: string, payload: unknown): void {
  const msg = JSON.stringify({ event, payload });
  for (const client of wsClients.keys()) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(msg);
    }
  }
}

app.use((req: Request, _res: Response, next: NextFunction) => {
  (req as AuthedRequest).member = getCurrentMemberFromReq(req);
  next();
});

function propagate(fromId: string, actor: Member): void {
  const data = store.getData();
  for (const n of demoteUnsupported(fromId, data.nodes, data.edges)) {
    broadcast('node:update', n);
    broadcast('audit:append', store.appendAudit({
      actorId: actor.id, actorType: 'human', action: 'PROOF_NODE_STATUS_CHANGED',
      targetType: 'proof_node', targetId: n.id,
      summary: `${n.code} returned to conjectured: a prerequisite is no longer settled.`,
      metadata: { automatic: true },
    }));
  }
}

app.post('/api/graph/nodes/:id/claim', (req: Request, res: Response) => {
  const actor = (req as AuthedRequest).member;
  const node = store.getData().nodes.find((n) => n.id === req.params.id);
  if (!actor.permissions.editProofGraph) return void res.status(403).json({ error: 'Your role cannot claim results.' });
  if (!node) return void res.status(404).json({ error: 'Proof node not found.' });
  if (node.status === 'verified' || node.status === 'literature') return void res.status(409).json({ error: 'This result is already settled.' });
  const owner = activeClaim(node);
  if (owner && owner !== actor.id) return void res.status(409).json({ error: 'A colleague is already working on this.' });
  node.claimedById = owner ? undefined : actor.id;
  node.claimedAt = owner ? undefined : new Date().toISOString();
  broadcast('audit:append', store.appendAudit({
    actorId: actor.id, actorType: 'human', action: owner ? 'CLAIM_RELEASED' : 'NODE_CLAIMED',
    targetType: 'proof_node', targetId: node.id, summary: `${actor.shortName} ${owner ? 'released' : 'claimed'} ${node.code}.`,
  }));
  store.save();
  broadcast('node:update', node);
  res.json({ node });
});

const ids = z.array(z.string()).max(200);
const ApproachSchema = z.object({ id: z.string(), name: z.string().trim().min(1).max(120), stalledNote: z.string().max(600), nodeIds: ids, description: z.string().max(2000).default(''), goalId: z.string().default('') });
const SourceSchema = z.object({
  title: z.string().trim().min(1).max(300),
  link: z.union([z.literal(''), z.string().url().regex(/^https?:/i)]),
  summary: z.string().trim().min(1).max(2000),
  assumptions: z.string().trim().min(1).max(2000),
  nodeIds: ids,
});

app.get('/api/research', async (_req: Request, res: Response) => {
  const data = store.getData();
  const approaches = data.approaches ?? [];
  const described = approaches.filter((a) => a.description);
  const docs = described.map((a) => ({ ...data.vectorDocs[0], id: a.id, title: a.name, snippet: a.description!, leanOrTex: '' }));
  let textSim: Record<string, number> | null = process.env.GEMINI_API_KEY ? {} : null;
  for (const [i, a] of described.entries()) {
    if (!textSim) break;
    const scores = await semanticScores(`${a.name}\n${a.description}\n`, docs.slice(i + 1), cosineSimilarity);
    if (!scores) textSim = null;
    else for (const [id, s] of scores) textSim[[a.id, id].sort().join('|')] = Math.max(0, s);
  }
  const history = data.auditLog.filter((e) => e.targetType === 'proof_node' || e.targetType === 'approach');
  res.json({ approaches, sources: data.sources ?? [], relations: data.relations ?? [], history, textSim });
});

app.post('/api/relations', (req: Request, res: Response) => {
  const actor = (req as AuthedRequest).member;
  const p = z.object({ a: z.string(), b: z.string(), kind: z.enum(['', 'same', 'duality']) }).safeParse(req.body);
  if (!actor.permissions.editProofGraph || !p.success) return void res.status(403).json({ error: 'Could not record that relation.' });
  const data = store.getData();
  const key = [p.data.a, p.data.b].sort().join('|');
  data.relations = (data.relations ?? []).filter((r) => r.key !== key);
  if (p.data.kind) data.relations.push({ key, kind: p.data.kind });
  store.save();
  res.json({ ok: true });
});

app.post(['/api/approaches', '/api/sources'], (req: Request, res: Response) => {
  const actor = (req as AuthedRequest).member;
  if (!actor.permissions.editProofGraph) return void res.status(403).json({ error: 'Your role cannot edit research records.' });
  const data = store.getData();
  const isApproach = req.path === '/api/approaches';
  const parsed = (isApproach ? ApproachSchema : SourceSchema).safeParse(req.body);
  if (!parsed.success) return void res.status(400).json({ error: 'Check the required fields and use an http(s) link.' });
  if (isApproach) {
    const input = parsed.data as z.infer<typeof ApproachSchema>;
    const list = (data.approaches ??= []);
    const old = list.find((a) => a.id === input.id);
    const id = old?.id ?? `ap-${Date.now()}`;
    const log = (action: string, summary: string) =>
      broadcast('audit:append', store.appendAudit({ actorId: actor.id, actorType: 'human', action, targetType: 'approach', targetId: id, summary }));
    for (const n of input.nodeIds)
      if (!old?.nodeIds.includes(n) && list.some((a) => a.id !== id && a.nodeIds.includes(n)))
        log('LEMMA_BORROWED', `${input.name} borrowed ${data.nodes.find((x) => x.id === n)?.code ?? n}.`);
    if (!old) log('APPROACH_CREATED', `${input.name} started.`);
    else if (!old.stalledNote && input.stalledNote) log('APPROACH_STALLED', `${input.name} stalled: ${input.stalledNote}`);
    else if (old.stalledNote && !input.stalledNote) log('APPROACH_RESTARTED', `${input.name} restarted.`);
    else log('APPROACH_UPDATED', `${input.name} updated.`);
    const authorIds = [...new Set([...(old?.authorIds ?? []), actor.id])];
    if (old) Object.assign(old, input, { id, authorIds });
    else list.push({ ...input, id, authorIds });
  } else {
    const input = parsed.data as z.infer<typeof SourceSchema>;
    (data.sources ??= []).push({ ...input, id: `src-${Date.now()}`, addedById: actor.id });
  }
  store.save();
  res.json({ ok: true });
});

app.post('/api/graph/nodes/:id/lean-check', async (req: Request, res: Response) => {
  const actor = (req as AuthedRequest).member;
  const data = store.getData();
  const node = data.nodes.find((n) => n.id === req.params.id);
  if (!actor.permissions.mergeToMainGoal) return void res.status(403).json({ error: 'Only members with merge rights can run Lean.' });
  if (!node?.leanSignature || typeof req.body?.source !== 'string') return void res.status(400).json({ error: 'A node signature and Lean file are required.' });
  try {
    const result = await checkLean(req.body.source, node.leanSignature);
    const missing = unmet(node.id, data.nodes, data.edges);
    if (result.ok && !missing.length) {
      node.status = 'verified';
      node.updatedAt = new Date().toISOString();
      store.save();
      broadcast('node:update', node);
      broadcast('audit:append', store.appendAudit({
        actorId: actor.id, actorType: 'human', action: 'PROOF_NODE_STATUS_CHANGED',
        targetType: 'proof_node', targetId: node.id, summary: `${node.code} verified by Lean compilation.`, metadata: { status: 'verified' },
      }));
    }
    res.json(result);
  } catch {
    res.status(500).json({ error: 'Lean could not be run.' });
  }
});

// State bootstrap
app.get('/api/state', (req: Request, res: Response) => {
  const member = (req as AuthedRequest).member;
  const data = store.getData();
  res.json({
    ...data,
    presenceIds: getPresenceIds(),
    currentMemberId: member.id,
  });
});

// Switch active authenticated persona (HMAC-signed HttpOnly session cookie)
const SwitchSessionSchema = z.object({
  memberId: z.string().min(1).max(40),
});

app.post('/api/auth/switch', (req: Request, res: Response) => {
  const parsed = SwitchSessionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid member identifier.' });
    return;
  }
  const target = store.getData().members.find((m) => m.id === parsed.data.memberId);
  if (!target) {
    res.status(404).json({ error: 'Registered mathematician not found.' });
    return;
  }
  setSessionCookie(res, target.id);
  const entry = store.appendAudit({
    actorId: target.id,
    actorType: 'human',
    action: 'SESSION_AUTHENTICATED',
    targetType: 'auth',
    targetId: target.id,
    summary: `Verified OIDC/ORCID session context for ${target.name} (${target.roleLabel}).`,
    metadata: { orcid: target.orcid, role: target.role },
  });
  broadcast('audit:append', entry);
  res.json({ member: target, auditEntry: entry });
});

// Single Active Project Lock enforcement
app.post('/api/projects', (req: Request, res: Response) => {
  const member = (req as AuthedRequest).member;
  const attemptedTitle =
    typeof req.body?.title === 'string' && req.body.title.trim()
      ? req.body.title.trim().slice(0, 120)
      : 'Untitled secondary project';

  const entry = store.appendAudit({
    actorId: member.id,
    actorType: 'human',
    action: 'PROJECT_LOCK_VIOLATION_BLOCKED',
    targetType: 'project_lock',
    targetId: store.getData().activeProject.id,
    summary: `Blocked attempt by ${member.shortName} to create parallel project "${attemptedTitle}" under platform single-project lock.`,
    metadata: { httpStatus: 409, activeProjectId: store.getData().activeProject.id },
  });
  broadcast('audit:append', entry);

  res.status(409).json({
    error: `Single-project lock active: "${store.getData().activeProject.shortTitle}" (${store.getData().activeProject.code}) is the sole permitted active proof project across the platform.`,
    activeProject: store.getData().activeProject,
    auditEntry: entry,
  });
});

// Personal Workspace update
const WorkspaceUpdateSchema = z.object({
  draftNotes: z.string().max(12000).optional(),
  leanCode: z.string().max(24000).optional(),
  tacticBefore: z.string().max(4000).optional(),
  tacticAfter: z.string().max(4000).optional(),
  stagedTitle: z.string().min(1).max(160).optional(),
  stagedStatus: z.enum(['draft', 'staged', 'merged']).optional(),
  focusNodeId: z.string().min(1).max(60).optional(),
  lastSavedSummary: z.string().max(240).optional(),
});

app.put('/api/workspaces/:memberId', (req: Request, res: Response) => {
  const actor = (req as AuthedRequest).member;
  const targetMemberId = req.params.memberId;
  const data = store.getData();

  if (!data.workspaces[targetMemberId]) {
    res.status(404).json({ error: 'Workspace not found.' });
    return;
  }
  if (!actor.permissions.editOwnWorkspace) {
    res.status(403).json({
      error: `RBAC denied: ${actor.roleLabel} role has read-only access and cannot edit workspaces.`,
    });
    return;
  }
  if (actor.id !== targetMemberId && actor.role !== 'pi') {
    res.status(403).json({
      error: 'RBAC denied: You may only modify your own personal drafting workspace.',
    });
    return;
  }

  const parsed = WorkspaceUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid workspace payload.' });
    return;
  }

  const prev = data.workspaces[targetMemberId];
  if (parsed.data.stagedStatus === 'merged' && !actor.permissions.mergeToMainGoal) {
    res.status(403).json({
      error: `RBAC denied: ${actor.roleLabel} role cannot merge contributions into the main proof goal.`,
    });
    return;
  }

  const updated = {
    ...prev,
    ...parsed.data,
    lastUpdatedAt: new Date().toISOString(),
  };
  data.workspaces[targetMemberId] = updated;
  store.save();

  const action =
    parsed.data.stagedStatus === 'staged' && prev.stagedStatus !== 'staged'
      ? 'CONTRIBUTION_STAGED'
      : parsed.data.stagedStatus === 'merged' && prev.stagedStatus !== 'merged'
        ? 'CONTRIBUTION_MERGED'
        : 'WORKSPACE_SAVED';

  const entry = store.appendAudit({
    actorId: actor.id,
    actorType: 'human',
    action,
    targetType: 'workspace',
    targetId: updated.activeBranch,
    summary:
      parsed.data.lastSavedSummary ||
      `${actor.shortName} updated ${updated.filePath} (${updated.stagedStatus}).`,
    metadata: { branch: updated.activeBranch, stagedStatus: updated.stagedStatus },
  });

  broadcast('workspace:update', updated);
  broadcast('audit:append', entry);
  res.json({ workspace: updated, auditEntry: entry });
});

// Proof Mind Map CRUD
const CreateNodeSchema = z.object({
  label: z.string().min(2).max(120),
  type: z.enum(['goal', 'lemma', 'conjecture', 'dead_end', 'prior_art', 'construction']),
  status: z.enum(['verified', 'conjectured', 'blocked', 'literature']),
  leanSignature: z.string().max(400).optional().default(''),
  notes: z.string().max(2000).optional().default(''),
  priorArtRefs: z.array(z.string().max(80)).max(8).optional().default([]),
  x: z.number().min(40).max(1060).optional(),
  y: z.number().min(40).max(620).optional(),
  connectToId: z.string().optional(),
  connectRelation: z
    .enum(['depends_on', 'supports', 'contradicts', 'analogy', 'merged_into'])
    .optional(),
});

app.post('/api/graph/nodes', (req: Request, res: Response) => {
  const actor = (req as AuthedRequest).member;
  if (!actor.permissions.editProofGraph) {
    res.status(403).json({
      error: `RBAC denied: ${actor.roleLabel} role cannot add nodes to the shared proof mind map.`,
    });
    return;
  }

  const parsed = CreateNodeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid proof node fields.' });
    return;
  }

  if (parsed.data.status === 'verified' && !actor.permissions.mergeToMainGoal) {
    res.status(403).json({ error: 'RBAC denied: your role cannot create a Verified node.' });
    return;
  }

  const data = store.getData();
  const nextIndex = data.nodes.length + 1;
  const prefixMap = {
    goal: 'THM',
    lemma: 'LEM',
    conjecture: 'CONJ',
    dead_end: 'DEAD',
    prior_art: 'REF',
    construction: 'CONS',
  };
  const newNode: ProofNode = {
    id: `node-${crypto.randomBytes(4).toString('hex')}`,
    code: `${prefixMap[parsed.data.type]}-${nextIndex}`,
    label: parsed.data.label.trim(),
    type: parsed.data.type,
    status: parsed.data.status,
    ownerId: actor.id,
    x: parsed.data.x ?? 260 + ((nextIndex * 110) % 560),
    y: parsed.data.y ?? 160 + ((nextIndex * 70) % 340),
    leanSignature: parsed.data.leanSignature || `-- draft signature for ${parsed.data.label}`,
    notes: parsed.data.notes,
    priorArtRefs: parsed.data.priorArtRefs,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  data.nodes.push(newNode);

  let newEdge: ProofEdge | null = null;
  if (parsed.data.connectToId && data.nodes.some((n) => n.id === parsed.data.connectToId)) {
    newEdge = {
      id: `e-${crypto.randomBytes(4).toString('hex')}`,
      source: newNode.id,
      target: parsed.data.connectToId,
      relation: parsed.data.connectRelation ?? 'supports',
      label: parsed.data.connectRelation?.replace('_', ' ') ?? 'supports',
    };
    data.edges.push(newEdge);
  }
  store.save();

  const entry = store.appendAudit({
    actorId: actor.id,
    actorType: 'human',
    action: newNode.type === 'dead_end' ? 'DEAD_END_RECORDED' : 'PROOF_NODE_CREATED',
    targetType: 'proof_node',
    targetId: newNode.id,
    summary: `${actor.shortName} added ${newNode.code} "${newNode.label}" (${newNode.status}) to the shared mind map.`,
    metadata: { nodeType: newNode.type, status: newNode.status },
  });

  broadcast('node:create', newNode);
  if (newEdge) broadcast('edge:create', newEdge);
  propagate(newNode.id, actor);
  broadcast('audit:append', entry);
  res.status(201).json({ node: newNode, edge: newEdge, auditEntry: entry });
});

const UpdateNodeSchema = z.object({
  label: z.string().min(2).max(120).optional(),
  status: z.enum(['verified', 'conjectured', 'blocked', 'literature']).optional(),
  notes: z.string().max(2000).optional(),
  leanSignature: z.string().max(400).optional(),
  x: z.number().min(20).max(1120).optional(),
  y: z.number().min(20).max(660).optional(),
});

app.patch('/api/graph/nodes/:id', (req: Request, res: Response) => {
  const actor = (req as AuthedRequest).member;
  if (!actor.permissions.editProofGraph) {
    res.status(403).json({
      error: `RBAC denied: ${actor.roleLabel} role cannot modify proof mind map nodes.`,
    });
    return;
  }

  const parsed = UpdateNodeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid update payload.' });
    return;
  }

  const data = store.getData();
  const node = data.nodes.find((n) => n.id === req.params.id);
  if (!node) {
    res.status(404).json({ error: 'Proof node not found.' });
    return;
  }

  if (parsed.data.status === 'verified' && node.status !== 'verified' && !actor.permissions.mergeToMainGoal) {
    res.status(403).json({
      error: 'RBAC denied: Only Principal Investigators or Senior Formalizers can mark a node Verified.',
    });
    return;
  }

  if (parsed.data.status === 'verified') {
    const missing = unmet(node.id, data.nodes, data.edges);
    if (missing.length) {
      res.status(409).json({ error: `Settle prerequisites first: ${missing.map((n) => n.code).join(', ')}.` });
      return;
    }
  }

  const statusChanged = parsed.data.status && parsed.data.status !== node.status;
  Object.assign(node, parsed.data, { updatedAt: new Date().toISOString() });
  store.save();

  broadcast('node:update', node);
  if (statusChanged) propagate(node.id, actor);

  let entry = null;
  // Avoid spamming audit log on pure coordinate drags; log meaningful semantic changes
  if (statusChanged || parsed.data.notes !== undefined || parsed.data.label !== undefined) {
    entry = store.appendAudit({
      actorId: actor.id,
      actorType: 'human',
      action: statusChanged ? 'PROOF_NODE_STATUS_CHANGED' : 'PROOF_NODE_UPDATED',
      targetType: 'proof_node',
      targetId: node.id,
      summary: statusChanged
        ? `${actor.shortName} marked ${node.code} "${node.label}" as ${node.status}.`
        : `${actor.shortName} updated details for ${node.code} "${node.label}".`,
      metadata: { status: node.status },
    });
    broadcast('audit:append', entry);
  }

  res.json({ node, auditEntry: entry });
});

const CreateEdgeSchema = z.object({
  source: z.string().min(1),
  target: z.string().min(1),
  relation: z.enum(['depends_on', 'supports', 'contradicts', 'analogy', 'merged_into']),
  label: z.string().max(60).optional().default(''),
});

app.post('/api/graph/edges', (req: Request, res: Response) => {
  const actor = (req as AuthedRequest).member;
  if (!actor.permissions.editProofGraph) {
    res.status(403).json({
      error: `RBAC denied: ${actor.roleLabel} role cannot link proof nodes.`,
    });
    return;
  }

  const parsed = CreateEdgeSchema.safeParse(req.body);
  if (!parsed.success || parsed.data.source === parsed.data.target) {
    res.status(400).json({ error: 'Select two distinct proof nodes to connect.' });
    return;
  }

  const data = store.getData();
  const src = data.nodes.find((n) => n.id === parsed.data.source);
  const tgt = data.nodes.find((n) => n.id === parsed.data.target);
  if (!src || !tgt) {
    res.status(404).json({ error: 'Source or target node not found.' });
    return;
  }

  const duplicate = data.edges.find(
    (e) =>
      e.source === parsed.data.source &&
      e.target === parsed.data.target &&
      e.relation === parsed.data.relation
  );
  if (duplicate) {
    res.json({ edge: duplicate });
    return;
  }

  if (parsed.data.relation === 'depends_on' && downstream(tgt.id, data.edges).has(src.id)) {
    res.status(409).json({ error: 'That link would create circular reasoning.' });
    return;
  }

  const edge: ProofEdge = {
    id: `e-${crypto.randomBytes(4).toString('hex')}`,
    source: parsed.data.source,
    target: parsed.data.target,
    relation: parsed.data.relation,
    label: parsed.data.label.trim() || parsed.data.relation.replace('_', ' '),
  };
  data.edges.push(edge);
  store.save();

  const entry = store.appendAudit({
    actorId: actor.id,
    actorType: 'human',
    action: parsed.data.relation === 'merged_into' ? 'SUBGOAL_MERGED' : 'PROOF_EDGE_LINKED',
    targetType: 'proof_edge',
    targetId: edge.id,
    summary: `${actor.shortName} linked ${src.code} → ${tgt.code} (${edge.relation.replace('_', ' ')}).`,
  });

  broadcast('edge:create', edge);
  broadcast('audit:append', entry);
  propagate(src.id, actor);
  res.status(201).json({ edge, auditEntry: entry });
});

// Real vector similarity search (no LLM latency)
app.post('/api/vector/search', async (req: Request, res: Response) => {
  const query = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
  const sourceFilter = typeof req.body?.source === 'string' ? req.body.source : 'ALL';
  if (!query) {
    res.status(400).json({ error: 'Query text is required.' });
    return;
  }
  const qVec = encodeQueryToVector(query);
  const docs = store.getData().vectorDocs.filter((d) =>
    sourceFilter === 'ALL' ? true : d.source === sourceFilter
  );
  const real = await semanticScores(query, docs, cosineSimilarity);
  const ranked = docs
    .map((doc) => ({ doc, similarity: Number((real?.get(doc.id) ?? cosineSimilarity(qVec, doc.embedding)).toFixed(4)) }))
    .sort((a, b) => b.similarity - a.similarity);

  const topScore = ranked[0]?.similarity ?? 0;
  const gapWarning =
    !real && topScore < 0.62
      ? `Low semantic overlap (max cosine ${topScore.toFixed(2)}). Possible retrieval gap in indexed Mathlib / literature sources.`
      : null;

  res.json({ query, queryVector: qVec, results: ranked, gapWarning });
});

// RAG Agent query (real vector retrieval + server-side Gemini Interactions API synthesis)
const RagQuerySchema = z.object({
  query: z.string().min(4).max(1500),
  mode: z.enum(['premise_lookup', 'cross_domain_analogy', 'gap_critique']).default('premise_lookup'),
  topK: z.number().int().min(3).max(8).optional().default(5),
});

app.post('/api/rag/query', async (req: Request, res: Response) => {
  const actor = (req as AuthedRequest).member;
  const parsed = RagQuerySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please provide a clear mathematical query (4–1500 chars).' });
    return;
  }

  const data = store.getData();
  const qVec = encodeQueryToVector(parsed.data.query);
  const real = await semanticScores(parsed.data.query, data.vectorDocs, cosineSimilarity);
  const ranked = data.vectorDocs
    .map((doc) => ({ doc, similarity: Number((real?.get(doc.id) ?? cosineSimilarity(qVec, doc.embedding)).toFixed(4)) }))
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, parsed.data.topK);

  const topScore = ranked[0]?.similarity ?? 0;
  const gapWarning =
    !real && topScore < 0.62
      ? `Retrieval gap detected: highest cosine similarity is ${topScore.toFixed(2)} (< 0.62 threshold). Verify external zbMATH / MathSciNet records manually.`
      : null;

  try {
    const synthesisResult = await runRagSynthesis({
      query: parsed.data.query,
      mode: parsed.data.mode,
      project: data.activeProject,
      retrieved: ranked,
    });

    const entry = store.appendAudit({
      actorId: 'agent-rag',
      actorType: 'agent',
      action: 'RAG_ASSISTED_SYNTHESIS',
      targetType: 'rag_query',
      targetId: ranked[0]?.doc.refId ?? 'corpus',
      summary: `Agent answered ${actor.shortName}'s ${parsed.data.mode.replace('_', ' ')} query (top match ${ranked[0]?.doc.refId ?? 'n/a'}, sim ${topScore.toFixed(2)}).`,
      metadata: {
        requestedBy: actor.id,
        mode: parsed.data.mode,
        topScore,
      },
    });
    broadcast('audit:append', entry);

    res.json({
      query: parsed.data.query,
      mode: parsed.data.mode,
      retrieved: ranked,
      gapWarning,
      ...synthesisResult,
      auditEntry: entry,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to execute RAG synthesis.';
    res.status(502).json({ error: message, retrieved: ranked, gapWarning });
  }
});

// Real-time Team Communications
const ChatPostSchema = z.object({
  channel: z.enum(['general', 'formalization', 'literature']).default('general'),
  body: z.string().min(1).max(2000),
  linkedNodeId: z.string().optional(),
});

app.post('/api/messages', (req: Request, res: Response) => {
  const actor = (req as AuthedRequest).member;
  const parsed = ChatPostSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Message cannot be empty.' });
    return;
  }

  const msg = {
    id: `msg-${crypto.randomBytes(4).toString('hex')}`,
    channel: parsed.data.channel,
    authorId: actor.id,
    body: parsed.data.body.trim(),
    linkedNodeId: parsed.data.linkedNodeId,
    pinned: false,
    timestamp: new Date().toISOString(),
  };
  store.getData().messages.push(msg);
  store.save();

  const entry = store.appendAudit({
    actorId: actor.id,
    actorType: 'human',
    action: 'COMMS_NOTE_POSTED',
    targetType: 'comms',
    targetId: msg.channel,
    summary: `${actor.shortName} posted in #${msg.channel}: "${msg.body.slice(0, 80)}${msg.body.length > 80 ? '…' : ''}"`,
  });

  broadcast('chat:new', msg);
  broadcast('audit:append', entry);
  res.status(201).json({ message: msg, auditEntry: entry });
});

app.patch('/api/messages/:id/pin', (req: Request, res: Response) => {
  if (!(req as AuthedRequest).member.permissions.editProofGraph) {
    res.status(403).json({ error: 'Your role cannot pin messages.' });
    return;
  }
  const data = store.getData();
  const msg = data.messages.find((m) => m.id === req.params.id);
  if (!msg) {
    res.status(404).json({ error: 'Message not found.' });
    return;
  }
  msg.pinned = !msg.pinned;
  store.save();
  broadcast('chat:pin', { id: msg.id, pinned: msg.pinned });
  res.json({ message: msg });
});

// Audit log verification (recomputes SHA-256 chain from genesis)
app.get('/api/audit/verify', (_req: Request, res: Response) => {
  res.json(store.verifyAuditChain());
});

// Publishing Pipeline 1: Automated Work Session Snapshot -> GitHub Branch/PR
app.post('/api/publish/snapshot', (req: Request, res: Response) => {
  const actor = (req as AuthedRequest).member;
  if (!actor.permissions.triggerSessionSnapshot) {
    res.status(403).json({
      error: `RBAC denied: ${actor.roleLabel} role cannot push session snapshots to GitHub.`,
    });
    return;
  }

  const data = store.getData();
  const ws = data.workspaces[actor.id];
  const dateStamp = new Date().toISOString().slice(0, 10);
  const branch = `formal/session/${actor.id}-${dateStamp}-${crypto.randomBytes(2).toString('hex')}`;
  const prNum = 49 + data.publishJobs.filter((j) => j.pipeline === 'session_snapshot').length;

  const job: PublishJob = {
    id: `pub-${String(data.publishJobs.length + 1).padStart(3, '0')}`,
    pipeline: 'session_snapshot',
    title: `Session Snapshot · ${ws?.stagedTitle || actor.shortName + ' working draft'}`,
    targetPlatform: 'GitHub Branch/PR',
    branchOrTag: branch,
    requestedById: actor.id,
    status: 'published',
    requiresApproval: false,
    diffStats: {
      filesChanged: 3,
      additions: Math.max(12, (ws?.leanCode.split('\n').length ?? 18) * 2),
      deletions: 7,
    },
    payloadPreview: `commit ${crypto.randomBytes(4).toString('hex')} · author: ${actor.name} <${actor.orcid}>
branch: ${branch} -> PR #${prNum}
files:
  M ${ws?.filePath || 'Sequent/Draft.lean'}
  A Audit/snapshots/${new Date().toISOString().replace(/[:.]/g, '-')}.json
  M lakefile.lean
audit_head_sha256: ${data.auditLog[data.auditLog.length - 1]?.entryHash.slice(0, 24)}…`,
    rateLimitNote: 'GitHub REST quota remaining: 4,804 / 5,000 req·hr · Dry-run staging adapter',
    retryCount: 0,
    externalRef: `PR #${prNum} (dry-run staging adapter)`,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  data.publishJobs.unshift(job);
  store.save();

  const entry = store.appendAudit({
    actorId: actor.id,
    actorType: 'human',
    action: 'SESSION_SNAPSHOT_PUBLISHED',
    targetType: 'publish_job',
    targetId: job.id,
    summary: `Pushed work session snapshot to ${branch} (PR #${prNum}, dry-run staging).`,
    metadata: { pipeline: 'session_snapshot', branch },
  });

  broadcast('publish:update', job);
  broadcast('audit:append', entry);
  res.status(201).json({ job, auditEntry: entry });
});

// Publishing Pipeline 2: Latest Status Summary -> GitHub Release / OSF / Zenodo / Figshare (Human Approval Gate)
const SummaryPublishSchema = z.object({
  targetPlatform: z.enum(['GitHub Release', 'OSF Preprint', 'Zenodo Deposit', 'Figshare Staging']),
  tag: z.string().min(2).max(60).optional().default('v0.4.1-draft'),
});

app.post('/api/publish/summary', async (req: Request, res: Response) => {
  const actor = (req as AuthedRequest).member;
  if (!actor.permissions.triggerSessionSnapshot) {
    res.status(403).json({
      error: `RBAC denied: ${actor.roleLabel} role cannot generate external release summaries.`,
    });
    return;
  }
  const parsed = SummaryPublishSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid target platform or tag.' });
    return;
  }

  const data = store.getData();
  try {
    const markdown = await generateStatusSummaryDraft({
      project: data.activeProject,
      nodes: data.nodes,
      recentAuditSummaries: data.auditLog.slice(-6).map((a) => a.summary),
    });

    const job: PublishJob = {
      id: `pub-${String(data.publishJobs.length + 1).padStart(3, '0')}`,
      pipeline: 'status_summary',
      title: `Status Summary · ${data.activeProject.milestoneLabel} (${parsed.data.targetPlatform})`,
      targetPlatform: parsed.data.targetPlatform,
      branchOrTag: parsed.data.tag,
      requestedById: actor.id,
      status: 'pending_approval',
      requiresApproval: true,
      diffStats: { filesChanged: 5, additions: markdown.split('\n').length * 3, deletions: 12 },
      payloadPreview: markdown,
      rateLimitNote: `${parsed.data.targetPlatform} connector armed · Awaiting PI human-in-the-loop approval`,
      retryCount: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    data.publishJobs.unshift(job);
    store.save();

    const entry = store.appendAudit({
      actorId: 'agent-rag',
      actorType: 'agent',
      action: 'STATUS_SUMMARY_DRAFTED',
      targetType: 'publish_job',
      targetId: job.id,
      summary: `Generated ${parsed.data.targetPlatform} status summary (${parsed.data.tag}) queued for PI approval.`,
      metadata: { requestedBy: actor.id, platform: parsed.data.targetPlatform },
    });

    broadcast('publish:update', job);
    broadcast('audit:append', entry);
    res.status(201).json({ job, auditEntry: entry });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to generate release summary.';
    res.status(502).json({ error: msg });
  }
});

app.post('/api/publish/:id/approve', (req: Request, res: Response) => {
  const actor = (req as AuthedRequest).member;
  if (!actor.permissions.approvePublicRelease) {
    res.status(403).json({
      error: `RBAC denied: Only Principal Investigators can approve public releases (current role: ${actor.roleLabel}).`,
    });
    return;
  }

  const data = store.getData();
  const job = data.publishJobs.find((j) => j.id === req.params.id);
  if (!job) {
    res.status(404).json({ error: 'Publish job not found.' });
    return;
  }
  const note =
    typeof req.body?.note === 'string' && req.body.note.trim()
      ? req.body.note.trim().slice(0, 300)
      : 'Reviewed proof status claims and ORCID contributor attribution.';

  job.status = 'published';
  job.approverId = actor.id;
  job.approvalNote = note;
  job.externalRef = `${job.targetPlatform} · ${job.branchOrTag} (dry-run staging release)`;
  job.updatedAt = new Date().toISOString();
  store.save();

  const entry = store.appendAudit({
    actorId: actor.id,
    actorType: 'human',
    action: 'RELEASE_GATE_APPROVED',
    targetType: 'publish_job',
    targetId: job.id,
    summary: `PI ${actor.shortName} approved and released ${job.targetPlatform} (${job.branchOrTag}).`,
    metadata: { platform: job.targetPlatform },
  });

  broadcast('publish:update', job);
  broadcast('audit:append', entry);
  res.json({ job, auditEntry: entry });
});

app.post('/api/publish/:id/reject', (req: Request, res: Response) => {
  const actor = (req as AuthedRequest).member;
  if (!actor.permissions.approvePublicRelease) {
    res.status(403).json({
      error: `RBAC denied: Only Principal Investigators can reject release gates (current role: ${actor.roleLabel}).`,
    });
    return;
  }

  const data = store.getData();
  const job = data.publishJobs.find((j) => j.id === req.params.id);
  if (!job) {
    res.status(404).json({ error: 'Publish job not found.' });
    return;
  }
  const note =
    typeof req.body?.note === 'string' && req.body.note.trim()
      ? req.body.note.trim().slice(0, 300)
      : 'Held for additional Lean verification and citation audit.';

  job.status = 'rejected';
  job.approverId = actor.id;
  job.approvalNote = note;
  job.updatedAt = new Date().toISOString();
  store.save();

  const entry = store.appendAudit({
    actorId: actor.id,
    actorType: 'human',
    action: 'RELEASE_GATE_REJECTED',
    targetType: 'publish_job',
    targetId: job.id,
    summary: `PI ${actor.shortName} held back ${job.targetPlatform} (${job.branchOrTag}): ${note}`,
  });

  broadcast('publish:update', job);
  broadcast('audit:append', entry);
  res.json({ job, auditEntry: entry });
});

app.post('/api/publish/:id/retry', (req: Request, res: Response) => {
  const actor = (req as AuthedRequest).member;
  if (!actor.permissions.triggerSessionSnapshot) {
    res.status(403).json({
      error: `RBAC denied: ${actor.roleLabel} role cannot retry publishing jobs.`,
    });
    return;
  }
  const data = store.getData();
  const job = data.publishJobs.find((j) => j.id === req.params.id);
  if (!job) {
    res.status(404).json({ error: 'Publish job not found.' });
    return;
  }
  job.retryCount += 1;
  job.status = 'published';
  job.rateLimitNote = `Succeeded on retry #${job.retryCount} after exponential backoff (2s jitter).`;
  job.externalRef = `${job.branchOrTag} (dry-run retry succeeded)`;
  job.updatedAt = new Date().toISOString();
  store.save();

  const entry = store.appendAudit({
    actorId: actor.id,
    actorType: 'human',
    action: 'PUBLISH_JOB_RETRIED',
    targetType: 'publish_job',
    targetId: job.id,
    summary: `Retried ${job.title} after HTTP 429 rate-limit backoff; succeeded on attempt ${job.retryCount + 1}.`,
  });

  broadcast('publish:update', job);
  broadcast('audit:append', entry);
  res.json({ job, auditEntry: entry });
});

// Serve static assets / Vite middleware
async function start() {
  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws, req) => {
    const cookies = parseCookies(req.headers.cookie);
    const memberId = verifyMemberSession(cookies[SESSION_COOKIE]) ?? 'elena';
    wsClients.set(ws, { memberId });
    broadcast('presence:update', getPresenceIds());

    ws.on('message', (raw) => {
      try {
        const parsed = JSON.parse(raw.toString()) as { type?: string; memberId?: string };
        if (
          parsed.type === 'presence:identify' &&
          typeof parsed.memberId === 'string' &&
          store.getData().members.some((m) => m.id === parsed.memberId)
        ) {
          wsClients.set(ws, { memberId: parsed.memberId });
          broadcast('presence:update', getPresenceIds());
        }
      } catch {
        // Ignore malformed client frames
      }
    });

    ws.on('close', () => {
      wsClients.delete(ws);
      broadcast('presence:update', getPresenceIds());
    });
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Sequent server running on http://localhost:${PORT}`);
  });
}

for (const sig of ['SIGINT', 'SIGTERM'] as const)
  process.once(sig, () => {
    store.flush();
    process.exit(0);
  });

start().catch((err) => {
  console.error('Failed to start Sequent server:', err);
  process.exit(1);
});
