import { GoogleGenAI } from '@google/genai';
import type { ActiveProject, ProofNode, RagResultItem } from '../src/types';

function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in server secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

export async function runRagSynthesis(params: {
  query: string;
  mode: 'premise_lookup' | 'cross_domain_analogy' | 'gap_critique';
  project: ActiveProject;
  retrieved: RagResultItem[];
}): Promise<{
  synthesis: string;
  crossDomainAnalogies: string[];
  suggestedNextChecks: string[];
}> {
  const ai = getClient();

  const contextLines = params.retrieved
    .map(
      (r, idx) =>
        `[${idx + 1}] (${r.doc.source} · ${r.doc.refId} · sim=${r.similarity.toFixed(3)}) ${r.doc.title}: ${r.doc.snippet} Formula/API: ${r.doc.leanOrTex}`
    )
    .join('\n');

  const modeGuidance =
    params.mode === 'premise_lookup'
      ? 'Focus on concrete Mathlib APIs, hypotheses, and exact lemma preconditions a human mathematician must manually verify.'
      : params.mode === 'cross_domain_analogy'
        ? 'Surface unexpected structural analogies across spectral theory, additive combinatorics, arithmetic geometry, and representation theory. Emphasize where analogies break down.'
        : 'Identify retrieval gaps, missing Lean 4 formalization prerequisites, potential counterexample traps, or dead ends to avoid.';

  const systemInstruction = `You are a rigorous mathematical research partner assisting human mathematicians inside Sequent.
Do NOT claim to automate away original proof discovery or output fabricated theorem proofs.
Act as a high-leverage cognitive partner: cite ONLY the retrieved references accurately by their refId, flag missing assumptions honestly, and propose concrete manual verification checks in Lean 4 / Mathlib.
Keep the synthesis concise, mathematically precise, and free of fluff.
${modeGuidance}`;

  const input = `Active Locked Project: ${params.project.title}
Target Bound: ${params.project.targetBound}
Lean Version: ${params.project.leanVersion} · Mathlib commit ${params.project.mathlibCommit}

Mathematician Query (${params.mode}):
${params.query}

Retrieved RAG Vector Corpus Matches:
${contextLines}

Respond with JSON matching the schema.`;

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    input,
    system_instruction: systemInstruction,
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          synthesis: {
            type: 'string',
            description: 'A rigorous 2-3 sentence synthesis grounded in the retrieved references and Lean/Mathlib context.',
          },
          crossDomainAnalogies: {
            type: 'array',
            items: { type: 'string' },
            description: '2-3 concise cross-domain analogies or structural bridges citing refIds.',
          },
          suggestedNextChecks: {
            type: 'array',
            items: { type: 'string' },
            description: '2-3 concrete manual formalization or proof-verification checks for the mathematician.',
          },
        },
        required: ['synthesis', 'crossDomainAnalogies', 'suggestedNextChecks'],
      },
    },
  });

  const text = interaction.output_text?.trim();
  if (!text) {
    throw new Error('Model returned an empty response for RAG synthesis.');
  }

  return JSON.parse(text) as {
    synthesis: string;
    crossDomainAnalogies: string[];
    suggestedNextChecks: string[];
  };
}

export async function generateStatusSummaryDraft(params: {
  project: ActiveProject;
  nodes: ProofNode[];
  recentAuditSummaries: string[];
}): Promise<string> {
  const ai = getClient();

  const verified = params.nodes.filter((n) => n.status === 'verified').map((n) => `${n.code} ${n.label}`);
  const conjectured = params.nodes.filter((n) => n.status === 'conjectured').map((n) => `${n.code} ${n.label}`);
  const blocked = params.nodes.filter((n) => n.status === 'blocked').map((n) => `${n.code} ${n.label}`);

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    store: false,
    system_instruction:
      'Write a crisp, factual, human-readable mathematical research milestone status summary in plain Markdown suitable for GitHub Releases, OSF Preprints, and Zenodo deposits. Never exaggerate certainty. Distinguish clearly between verified Lean 4 theorems, active conjectures, and archived dead ends. End with a line stating that Principal Investigator human approval is required prior to public release.',
    input: `Project: ${params.project.title} (${params.project.code})
Target bound: ${params.project.targetBound}
Milestone: ${params.project.milestoneLabel}
Lean/Mathlib: ${params.project.leanVersion} / ${params.project.mathlibCommit}

Verified (${verified.length}): ${verified.join('; ') || 'None'}
Conjectured/In Progress (${conjectured.length}): ${conjectured.join('; ') || 'None'}
Blocked/Dead Ends (${blocked.length}): ${blocked.join('; ') || 'None'}

Recent Audit Trail:
${params.recentAuditSummaries.map((s) => `- ${s}`).join('\n')}`,
  });

  const output = interaction.output_text?.trim();
  if (!output) {
    throw new Error('Model returned an empty status summary draft.');
  }
  return output;
}
