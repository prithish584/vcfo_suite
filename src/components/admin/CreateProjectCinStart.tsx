'use client';

import { useRef, useState } from 'react';
import { CheckCircle2, Loader2, Search, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PortalLink } from '@/views/compliances/identity';
import { isValidCin } from '@/lib/cin-lookup/validate';
import type { NormalizedCompanyData } from '@/lib/cin-lookup/types';

interface CinLookupAnswer {
  ok?: boolean;
  data?: NormalizedCompanyData;
  error?: string;
}

export interface CreateProjectCinStartProps {
  cin: string;
  setCin: (value: string) => void;
  /** Called with the MCA record once it is found; the form fills itself from it. */
  onFound: (data: NormalizedCompanyData) => void;
  /** "New company? Skip": moves the person on to the project name. */
  onSkip: () => void;
}

/** One short line for a failed lookup; the form can always be filled by hand. */
function failureNote(status: number, error: string | undefined): string {
  if (status === 404) return 'Not found on MCA. Check the CIN, or fill the details by hand.';
  if (status === 503) return 'MCA lookup is not set up. Fill the details by hand.';
  if (status === 429) return error || 'Too many MCA lookups this hour. Fill the details by hand.';
  return error || 'MCA did not answer. Try again, or fill the details by hand.';
}

/**
 * The first box on the New project form: a CIN, then Fetch. The CIN is read through
 * `/api/tools/cin-lookup` (FalconeBiz, MCA company master data) and the form fills itself.
 * A company that is not yet incorporated has no CIN, so "Skip" goes straight to the name.
 */
export function CreateProjectCinStart({ cin, setCin, onFound, onSkip }: CreateProjectCinStartProps) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [found, setFound] = useState<NormalizedCompanyData | null>(null);
  /** The CIN in the box now; an answer for a CIN that was edited away is dropped. */
  const currentCin = useRef(cin.trim().toUpperCase());
  const cinOk = isValidCin(cin);
  const cinBad = cin.trim().length >= 21 && !cinOk;

  async function fetchCin() {
    if (!cinOk || busy) return;
    const asked = cin.trim().toUpperCase();
    setBusy(true);
    setNote(null);
    try {
      const res = await fetch('/api/tools/cin-lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cin: asked }),
      });
      const body = (await res.json().catch(() => ({}))) as CinLookupAnswer;
      // The person typed another CIN while this one was out: its answer must not fill the form.
      if (currentCin.current !== asked) return;
      if (!res.ok || !body.ok || !body.data) {
        setFound(null);
        setNote(failureNote(res.status, body.error));
        return;
      }
      setFound(body.data);
      onFound(body.data);
    } catch {
      setFound(null);
      setNote('MCA did not answer. Try again, or fill the details by hand.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mb-5">
      <Label htmlFor="create-cin" className="text-[12px] text-ink-muted">
        CIN
      </Label>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Input
          id="create-cin"
          value={cin}
          onChange={(e) => {
            currentCin.current = e.target.value.trim().toUpperCase();
            setCin(e.target.value.toUpperCase());
            setFound(null);
            setNote(null);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void fetchCin();
            }
          }}
          placeholder="U12345KA2024PTC123456"
          maxLength={21}
          className="h-11 min-w-0 flex-1 font-mono text-[14px] uppercase sm:w-[17rem] sm:flex-none"
          aria-invalid={cinBad}
          aria-describedby="create-cin-note"
          autoComplete="off"
          spellCheck={false}
          // eslint-disable-next-line jsx-a11y/no-autofocus -- deliberate: the CIN is the first thing asked on a new project
          autoFocus
        />
        <Button type="button" variant="secondary" className="h-11" disabled={!cinOk || busy} onClick={() => void fetchCin()}>
          {busy ? <Loader2 className="animate-spin" aria-hidden /> : <Search aria-hidden />}
          Fetch
        </Button>
        <button
          type="button"
          onClick={onSkip}
          className="px-1 text-[12.5px] text-ink-muted underline-offset-4 hover:text-ink hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          New company? Skip
        </button>
      </div>
      <div id="create-cin-note" aria-live="polite">
        {cinBad ? (
          <p className="mt-1.5 text-[12px] text-danger">21 characters, for example U12345KA2024PTC123456</p>
        ) : found ? (
          <FoundLine data={found} />
        ) : note ? (
          <p className="mt-1.5 text-[12px] text-ink-muted">{note}</p>
        ) : null}
      </div>
    </div>
  );
}

/** "✓ NAME · Active · RoC-Mumbai · Private · 3 directors ↗", with a triangle when not Active. */
function FoundLine({ data }: { data: NormalizedCompanyData }) {
  const inactive = Boolean(data.status) && !/^active$/i.test(data.status);
  const directors = data.directors.length;
  const parts = [data.roc, data.companyClass, directors ? `${directors} director${directors === 1 ? '' : 's'}` : ''].filter(Boolean);
  return (
    <p className="mt-2 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[12.5px] text-ink-muted">
      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-positive" aria-hidden />
      <span className="font-medium text-ink">{data.name}</span>
      {data.status ? (
        <span className="inline-flex items-center gap-1">
          · {data.status}
          {inactive ? (
            <span
              role="img"
              aria-label={`MCA lists this company as ${data.status}`}
              title={`MCA lists this company as ${data.status}. Check before creating the project.`}
              className="inline-flex"
            >
              <TriangleAlert className="h-3.5 w-3.5 text-warning" aria-hidden />
            </span>
          ) : null}
        </span>
      ) : null}
      {parts.map((p) => (
        <span key={p}>· {p}</span>
      ))}
      <PortalLink area="MCA" className="h-5 w-5" />
    </p>
  );
}
