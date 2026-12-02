import { afterEach, describe, expect, it, vi } from 'vitest';
import { misCall, misErrorText, misKeys, MisApiError } from './use-mis';

afterEach(() => vi.unstubAllGlobals());

describe('misCall', () => {
  it('answers the body on success', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ books: [] }), { status: 200 })),
    );
    expect(await misCall('/api/mis/books')).toEqual({ books: [] });
  });

  it("turns the route's error code into words for the person, keeping the code", async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ error: 'not_trial_balance' }), { status: 400 })),
    );
    const err = (await misCall('/x').catch((e: unknown) => e)) as MisApiError;
    expect(err).toBeInstanceOf(MisApiError);
    expect(err).toMatchObject({ status: 400, code: 'not_trial_balance' });
    expect(err.message).toMatch(/not a Tally trial balance/);
  });

  it('words the file-count refusals for either import, not only entomo', () => {
    expect(misErrorText('too_many_files')).toBe('Pick one zip, or the files themselves, up to two.');
    expect(misErrorText('one_file_only')).toBe('Pick one file for this import.');
  });

  it('falls back to the code, then to a general line', () => {
    expect(misErrorText('something_new')).toBe('something_new');
    expect(misErrorText(undefined)).toBe('Something went wrong. Try again.');
  });
});

describe('misKeys', () => {
  it('scopes the month and uploads by book and month, so a write refreshes only that month', () => {
    expect(misKeys.month('b1', '2026-04')).toEqual(['mis', 'month', 'b1', '2026-04']);
    expect(misKeys.uploads('b1', '2026-04')).toEqual(['mis', 'uploads', 'b1', '2026-04']);
    expect(misKeys.setup('b1')).toEqual(['mis', 'setup', 'b1']);
  });

  it('has a key for every month of a book, which an upload for another month refreshes', () => {
    expect(misKeys.month('b1', '2026-05').slice(0, 3)).toEqual(misKeys.bookMonths('b1'));
    expect(misKeys.uploads('b1', '2026-05').slice(0, 3)).toEqual(misKeys.bookUploads('b1'));
  });
});
