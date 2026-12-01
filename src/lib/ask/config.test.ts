// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import { askBudgets, askConfig } from './config';
import { INDIA_DEFAULT_MODELS } from './provider/residency';

const KEYS = ['ASK_VCFO_LLM_PROVIDER', 'ASK_VCFO_DATA_RESIDENCY', 'ASK_VCFO_BEDROCK_MODEL_FAST', 'ASK_VCFO_BEDROCK_MODEL_SMART', 'ASK_VCFO_BEDROCK_MODEL_DOCUMENT', 'ASK_VCFO_MODEL_AGENT'];
const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
const setEnv = (env: Record<string, string>) => {
  for (const k of KEYS) delete process.env[k];
  Object.assign(process.env, env);
};

afterEach(() => {
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

describe('Ask model tiers', () => {
  it('map to India profile ids on Bedrock: the agent takes the smart model, the rest the fast one', () => {
    setEnv({ ASK_VCFO_LLM_PROVIDER: 'bedrock' });
    const config = askConfig();
    expect(config.dataResidency).toBe('india');
    expect(config.models.agent).toBe(INDIA_DEFAULT_MODELS.smart);
    for (const tier of ['guard', 'answer', 'contextualizer', 'document', 'extract', 'watch'] as const) {
      expect(config.models[tier]).toBe(INDIA_DEFAULT_MODELS.fast);
    }
  });

  it('take FAST, SMART and per-tier overrides', () => {
    setEnv({
      ASK_VCFO_LLM_PROVIDER: 'bedrock',
      ASK_VCFO_BEDROCK_MODEL_FAST: 'in.anthropic.fast-x',
      ASK_VCFO_BEDROCK_MODEL_SMART: 'in.anthropic.smart-x',
      ASK_VCFO_BEDROCK_MODEL_DOCUMENT: 'in.anthropic.claude-sonnet-5',
    });
    const { models } = askConfig();
    expect(models.guard).toBe('in.anthropic.fast-x');
    expect(models.agent).toBe('in.anthropic.smart-x');
    expect(models.document).toBe('in.anthropic.claude-sonnet-5');
  });

  it('keep the Anthropic API ids and residency none by default', () => {
    setEnv({ ASK_VCFO_MODEL_AGENT: 'claude-opus-5-5' });
    const config = askConfig();
    expect(config.provider).toBe('anthropic');
    expect(config.dataResidency).toBe('none');
    expect(config.models.guard).toBe('claude-haiku-5-5');
    expect(config.models.agent).toBe('claude-opus-5-5');
  });
});

describe('Raised defaults for the general assistant (loop 3.6)', () => {
  const LIMIT_KEYS = ['ASK_RUN_MAX_TURNS', 'ASK_RUN_MAX_TOKENS', 'ASK_DAILY_TOKEN_BUDGET', 'ASK_VCFO_RATE_LIMIT_HOUR', 'ASK_VCFO_RATE_LIMIT_DAY'];
  const savedLimits = Object.fromEntries(LIMIT_KEYS.map((k) => [k, process.env[k]]));
  afterEach(() => {
    for (const [k, v] of Object.entries(savedLimits)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  it('give 40 turns, 600k run tokens, 120 an hour, 1000 a day and 10M tokens a day', () => {
    for (const k of LIMIT_KEYS) delete process.env[k];
    const budgets = askBudgets();
    expect(budgets.runMaxTurns).toBe(40);
    expect(budgets.runMaxTokens).toBe(600_000);
    expect(budgets.dailyTokens).toBe(10_000_000);
    expect(askConfig().rateLimit).toEqual({ hour: 120, day: 1000 });
  });

  it('still let the environment override each one', () => {
    Object.assign(process.env, {
      ASK_RUN_MAX_TURNS: '5',
      ASK_RUN_MAX_TOKENS: '1000',
      ASK_DAILY_TOKEN_BUDGET: '2000',
      ASK_VCFO_RATE_LIMIT_HOUR: '7',
      ASK_VCFO_RATE_LIMIT_DAY: '9',
    });
    const budgets = askBudgets();
    expect([budgets.runMaxTurns, budgets.runMaxTokens, budgets.dailyTokens]).toEqual([5, 1000, 2000]);
    expect(askConfig().rateLimit).toEqual({ hour: 7, day: 9 });
  });
});
