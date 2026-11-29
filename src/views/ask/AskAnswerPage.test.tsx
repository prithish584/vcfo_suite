import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { AnswerEnvelope } from '@/data/ask/schema';
import { BLOCK_SAMPLES } from '@/components/ask/visuals/blocks/samples';

const askState = vi.hoisted(() => ({ value: null as null | Record<string, unknown> }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/components/ask/ask-context', () => ({ useAskOptional: () => askState.value }));
vi.mock('@/components/ask/use-ask-link-base', () => ({ useAskLinkBase: () => '/app/admin' }));

const { AskAnswerPage } = await import('./AskAnswerPage');
const { AskAnswerCard } = await import('@/components/ask/AskAnswerCard');

const ID = '0b7f3c1e-2d4a-4e8b-9c51-6a7d8e9f0a1b';
const withBlocks: AnswerEnvelope = {
  line: '7 projects are waiting on the client.',
  citations: [{ id: 'listWaitingOnClient', label: 'Live project data' }],
  actions: [],
  origin: 'deterministic',
  depth: 'normal',
  blocks: [BLOCK_SAMPLES.records],
};

describe('AskAnswerPage', () => {
  it('draws the question, the line, the blocks and the sources, with a print button', () => {
    render(<AskAnswerPage answer={withBlocks} question="What is waiting on the client?" createdAt={new Date('2026-11-29T09:30:00Z')} />);
    expect(screen.getByRole('heading', { level: 1, name: 'What is waiting on the client?' })).toBeTruthy();
    expect(screen.getByText('7 projects are waiting on the client.')).toBeTruthy();
    expect(screen.getByText('Summit Foods Private Limited')).toBeTruthy();
    expect(screen.getByText('Live project data')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Print or save as PDF' })).toBeTruthy();
    expect(screen.getByText(/29 Nov 2026/)).toBeTruthy();
    expect(document.querySelector('main.ask-print-page')).not.toBeNull();
  });

  it('marks a model-written answer as AI', () => {
    render(<AskAnswerPage answer={{ ...withBlocks, origin: 'generated' }} question={null} createdAt={new Date()} />);
    expect(document.querySelector('[data-ai-notice]')).not.toBeNull();
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
  });
});

describe('AskAnswerCard "Open as page"', () => {
  const ask = (shell: string) => ({ shell, preview: false, busy: false, firmName: 'SBC', engagementId: null, conversationId: 'c1' });
  const link = () => screen.queryByRole('link', { name: /Open as page/ });

  it('links a staff answer with blocks to its page', () => {
    askState.value = ask('admin');
    render(<AskAnswerCard answer={withBlocks} messageId={ID} />);
    expect(link()?.getAttribute('href')).toBe(`/ask/answer/${ID}`);
    expect(link()?.getAttribute('target')).toBe('_blank');
  });

  it('shows no link without blocks, without a stored message, or for a client', () => {
    askState.value = ask('admin');
    const { unmount } = render(<AskAnswerCard answer={{ ...withBlocks, blocks: undefined }} messageId={ID} />);
    expect(link()).toBeNull();
    unmount();
    const second = render(<AskAnswerCard answer={withBlocks} messageId={null} />);
    expect(link()).toBeNull();
    second.unmount();
    askState.value = ask('client');
    render(<AskAnswerCard answer={withBlocks} messageId={ID} />);
    expect(link()).toBeNull();
  });
});
