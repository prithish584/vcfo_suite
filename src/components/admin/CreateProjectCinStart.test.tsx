import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { CreateProjectCinStart } from './CreateProjectCinStart';
import { normalizeCompanyResponse } from '@/lib/cin-lookup/normalize';
import { FALCON_COMPANY_SAMPLE_FLAT } from '@/lib/cin-lookup/fixtures';
import type { NormalizedCompanyData } from '@/lib/cin-lookup/types';

/**
 * The first box on the New project form: a CIN and Fetch. A found company fills the form through
 * `onFound`; a failed lookup says so in one line, and the form is still filled by hand.
 */

const acme = normalizeCompanyResponse(FALCON_COMPANY_SAMPLE_FLAT, 'U93000MH2015PTC267169');
const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

function answer(status: number, body: unknown) {
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(body), { status }));
}

function Harness({ onFound = () => {}, onSkip = () => {} }: { onFound?: (d: NormalizedCompanyData) => void; onSkip?: () => void }) {
  const [cin, setCin] = useState('');
  return <CreateProjectCinStart cin={cin} setCin={setCin} onFound={onFound} onSkip={onSkip} />;
}

function typeCin(value: string) {
  fireEvent.change(screen.getByLabelText('CIN'), { target: { value } });
}

describe('CreateProjectCinStart', () => {
  it('keeps Fetch off until the CIN is well formed', () => {
    render(<Harness />);
    const fetchButton = screen.getByRole('button', { name: /fetch/i });
    expect(fetchButton).toBeDisabled();
    typeCin('u93000mh2015ptc267169');
    expect(screen.getByLabelText('CIN')).toHaveValue('U93000MH2015PTC267169');
    expect(fetchButton).toBeEnabled();
  });

  it('posts the CIN, hands the record to the form and shows one summary line', async () => {
    const onFound = vi.fn();
    answer(200, { ok: true, data: acme });
    render(<Harness onFound={onFound} />);
    typeCin('U93000MH2015PTC267169');
    fireEvent.click(screen.getByRole('button', { name: /fetch/i }));
    await waitFor(() => expect(onFound).toHaveBeenCalledWith(acme));
    expect(fetchMock).toHaveBeenCalledWith('/api/tools/cin-lookup', expect.objectContaining({ method: 'POST', body: JSON.stringify({ cin: 'U93000MH2015PTC267169' }) }));
    expect(screen.getByText('ACME SERVICES PRIVATE LIMITED')).toBeInTheDocument();
    expect(screen.getByText(/2 directors/)).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: /MCA lists this company/ })).toBeNull();
  });

  it('flags a company MCA does not list as Active', async () => {
    answer(200, { ok: true, data: { ...acme, status: 'Strike Off' } });
    render(<Harness />);
    typeCin('U93000MH2015PTC267169');
    fireEvent.keyDown(screen.getByLabelText('CIN'), { key: 'Enter' });
    expect(await screen.findByRole('img', { name: 'MCA lists this company as Strike Off' })).toBeInTheDocument();
  });

  it.each([
    [404, 'Not found on MCA'],
    [503, 'MCA lookup is not set up'],
  ])('says what happened on a %s and fills nothing', async (status, text) => {
    const onFound = vi.fn();
    answer(status, { ok: false, error: 'x' });
    render(<Harness onFound={onFound} />);
    typeCin('U93000MH2015PTC267169');
    fireEvent.click(screen.getByRole('button', { name: /fetch/i }));
    expect(await screen.findByText(new RegExp(text))).toBeInTheDocument();
    expect(onFound).not.toHaveBeenCalled();
  });

  it('drops an answer for a CIN that was edited while it was out', async () => {
    const onFound = vi.fn();
    let release: (r: Response) => void = () => {};
    fetchMock.mockReturnValueOnce(new Promise<Response>((resolve) => (release = resolve)));
    render(<Harness onFound={onFound} />);
    typeCin('U93000MH2015PTC267169');
    fireEvent.click(screen.getByRole('button', { name: /fetch/i }));
    typeCin('U93000MH2015PTC267170');
    release(new Response(JSON.stringify({ ok: true, data: acme }), { status: 200 }));
    await waitFor(() => expect(screen.getByRole('button', { name: /fetch/i })).toBeEnabled());
    expect(onFound).not.toHaveBeenCalled();
    expect(screen.queryByText('ACME SERVICES PRIVATE LIMITED')).toBeNull();
  });

  it('clears a failure line once the CIN is changed', async () => {
    answer(404, { ok: false });
    render(<Harness />);
    typeCin('U93000MH2015PTC267169');
    fireEvent.click(screen.getByRole('button', { name: /fetch/i }));
    expect(await screen.findByText(/Not found on MCA/)).toBeInTheDocument();
    typeCin('U93000MH2015PTC26716');
    expect(screen.queryByText(/Not found on MCA/)).toBeNull();
  });

  it('skips to the project name for a company not yet incorporated', () => {
    const onSkip = vi.fn();
    render(<Harness onSkip={onSkip} />);
    fireEvent.click(screen.getByRole('button', { name: 'New company? Skip' }));
    expect(onSkip).toHaveBeenCalled();
  });
});
