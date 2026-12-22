import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import type { VectorDoc } from '../src/types';

const MODEL = process.env.EMBEDDING_MODEL || 'gemini-embedding-001';
const cache = new Map<string, number[]>();

async function embed(text: string): Promise<number[]> {
  let v = cache.get(text);
  if (!v) {
    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
    const r = await ai.models.embedContent({ model: MODEL, contents: text });
    v = r.embeddings?.[0]?.values;
    if (!v) throw new Error('No embedding returned.');
    cache.set(text, v);
  }
  return v;
}

/** Real-embedding scores by document id, or null to fall back to the keyword demo scorer. */
export async function semanticScores(query: string, docs: VectorDoc[], cos: (a: number[], b: number[]) => number) {
  if (!process.env.GEMINI_API_KEY) return null;
  try {
    const q = await embed(query);
    const scores = new Map<string, number>();
    for (const d of docs) scores.set(d.id, cos(q, await embed(`${d.title}\n${d.snippet}\n${d.leanOrTex}`)));
    return scores;
  } catch (err) {
    console.warn('Embedding failed, using keyword scorer:', err);
    return null;
  }
}

const squash = (s: string) => s.replace(/--.*$/gm, '').replace(/\s+/g, ' ').trim();

/** Compiles a submitted Lean file. Lean can run arbitrary code: enable only in a sandbox. */
export async function checkLean(source: string, signature: string): Promise<{ ok: boolean; output: string }> {
  const project = process.env.LEAN_PROJECT_DIR;
  if (!project) return { ok: false, output: 'Lean checking is off: set LEAN_PROJECT_DIR on a sandboxed server.' };
  const sig = squash(signature.split(':=')[0]);
  if (!sig || !squash(source).includes(sig)) return { ok: false, output: "The file must contain this node's Lean signature." };
  if (/\b(sorry|admit|axiom|native_decide)\b/.test(source)) return { ok: false, output: 'sorry, admit, axiom and native_decide are not accepted.' };
  const dir = await mkdtemp(path.join(project, '.check-'));
  try {
    const file = path.join(dir, 'Submission.lean');
    await writeFile(file, source);
    return await new Promise((resolve) =>
      execFile('lake', ['env', 'lean', file], { cwd: project, timeout: 120_000, env: { PATH: process.env.PATH, HOME: process.env.HOME } },
        (err, stdout, stderr) => {
          const output = `${stdout}${stderr}${err ? `\n${err.message}` : ''}`.slice(0, 4000);
          resolve({ ok: !err && !/declaration uses .sorry/.test(output), output });
        })
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
