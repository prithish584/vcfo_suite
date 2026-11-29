/**
 * `npm run eval:taught:live` — the regression cases of the rules the firm taught Ask VCFO.
 *
 * Every rule approved on the Teach page with a test question has a row in `ask_eval_cases`. This
 * script asks each question again against the REAL models with the firm rules in the prompt, and a
 * judge model checks the answer against what a right answer says. It costs tokens; run it before a
 * release, never in CI. It needs the database (DATABASE_URL) and a provider, and exits with 1 when a
 * case fails, so a taught rule that stopped working blocks the release.
 *
 * It tests the rule and the prompt, not project data: tools and retrieved documents are left out.
 */
import '../../../scripts/load-env';

import { systemListEvalCases, systemListFirmMemories, systemRecordEvalResult } from '@/db/repositories/ask-memories';
import type { AskShell } from '@/data/ask/schema';
import { askBudgets, askConfig } from '@/lib/ask/config';
import { generateAnswer } from '@/lib/ask/generate';
import { expectsData, runGuard } from '@/lib/ask/guard';
import { formatMemoriesForPrompt } from '@/lib/ask/memory/memory';
import { metricsForRole } from '@/lib/ask/metrics/match';
import { getAskProvider } from '@/lib/ask/provider';
import { estimateCostUsd } from '@/lib/ask/provider/pricing';
import { validateAnswer } from '@/lib/ask/validate';
import { judge } from './judge';

const SHELLS: readonly AskShell[] = ['client', 'admin', 'super'];

async function main() {
  const provider = await getAskProvider();
  if (!provider) {
    console.error('No provider configured. Set ANTHROPIC_API_KEY (or Bedrock env) and try again.');
    process.exit(2);
  }
  const config = askConfig();
  const cases = await systemListEvalCases();
  if (cases.length === 0) {
    console.log('No taught rule has a test question yet. Add one when approving a rule on the Teach page.');
    process.exit(0);
  }
  const firm = await systemListFirmMemories();
  let passed = 0;
  let cost = 0;

  for (const c of cases) {
    const shell = SHELLS.find((s) => s === c.shell) ?? 'admin';
    let line = '';
    let reason: string;
    let pass = false;
    // A project or agent rule is not among the firm rules, so its own case adds it, as the pipeline
    // would for a question asked inside that project.
    const own = c.scope === 'firm' ? [] : [{ id: c.memoryId, kind: c.kind, scope: c.scope, text: c.rule }];
    const memory = formatMemoriesForPrompt([...firm, ...own]);
    try {
      const guard = await runGuard(provider, {
        model: config.models.guard,
        shell,
        message: c.question,
        history: [],
        topics: [],
        metrics: metricsForRole(shell === 'client' ? 'client' : 'admin').map((m) => m.name),
      });
      cost += estimateCostUsd(guard.model, guard.usage);
      const generated = await generateAnswer({
        provider,
        model: expectsData(guard.result.intent) ? config.models.answer : config.models.document,
        effort: config.answerEffort,
        maxTotalTokens: askBudgets().answerMaxTokens,
        shell,
        firmName: 'SBC',
        snapshot: null,
        sources: [],
        history: [],
        message: guard.result.rewrittenQuery,
        language: guard.result.language,
        depth: 'normal',
        decision: guard.result.intent === 'decision_request',
        tools: [],
        // A client reads no staff rule, as in the pipeline.
        memory: shell === 'client' ? undefined : memory,
        validate: (raw) =>
          validateAnswer(raw && typeof raw === 'object' ? { ...(raw as object), origin: 'generated', depth: 'normal' } : raw, {
            shell,
            allowedCitationIds: new Set<string>(),
            toolResultTexts: [],
          }),
      });
      cost += estimateCostUsd(generated.model, generated.usage);
      const result = generated.result;
      line = result.ok === true ? [result.answer.line, result.answer.why].filter(Boolean).join(' ') : 'textOnly' in result ? result.textOnly : '';
      const judged = await judge(provider, config.models.agent, { question: c.question, answer: line, rule: c.rule, expect: c.expect, avoid: c.avoid });
      cost += estimateCostUsd(judged.model, judged.usage);
      pass = judged.verdict.pass;
      reason = judged.verdict.reason;
    } catch (error) {
      reason = `error: ${(error as Error).message}`;
    }
    await systemRecordEvalResult(c.id, pass ? 'pass' : 'fail');
    if (pass) passed += 1;
    console.log(`${pass ? 'PASS' : 'FAIL'}  ${c.question}\n      rule: ${c.rule}\n      answer: ${line.slice(0, 200)}\n      judge: ${reason}`);
  }
  console.log(`\n${passed}/${cases.length} taught rules still hold. About $${cost.toFixed(3)}.`);
  process.exit(passed === cases.length ? 0 : 1);
}

void main();
