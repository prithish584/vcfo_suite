'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { errorMessage, toastError, toastSuccess } from '@/lib/toast-errors';
import { isReconnectError } from './labels';
import { ReconnectNote } from './ReconnectNote';
import { useEvidence, useEvidenceFolders, useEvidenceRootFinding } from './use-evidence';

type Crumb = { id: string; name: string };

/**
 * The SharePoint folder the evidence crawl reads. "Find the folder" looks for
 * `<client>/*- VCFO/Statutory Payments & Filings` under the project's linked client folder; when it
 * is not there, the person opens folders from the client folder down and keeps the right one.
 * SharePoint is read with the person's own Microsoft 365 connection; nothing is written there.
 */
export function EvidenceRootPicker({
  engagementId,
  current,
  reconnectHref,
  onKept,
}: {
  engagementId: string;
  current: string | null;
  reconnectHref: string;
  onKept?: () => void;
}) {
  const [looking, setLooking] = useState(false);
  const [trail, setTrail] = useState<Crumb[]>([]);
  const finding = useEvidenceRootFinding(engagementId, looking);
  const here = trail[trail.length - 1] ?? null;
  const folders = useEvidenceFolders(engagementId, here?.id ?? null);
  const { setRoot } = useEvidence(engagementId, null);

  const keep = (body: { auto: true } | { itemId: string; path: string | null }, path: string) =>
    setRoot.mutate(body, {
      onSuccess: () => {
        toastSuccess('Evidence folder kept', path);
        setLooking(false);
        setTrail([]);
        onKept?.();
      },
      onError: (err) => toastError('Could not keep the folder', errorMessage(err)),
    });

  const result = finding.data?.finding ?? null;
  const browseFrom = result && result.kind !== 'no_client_folder' ? result.clientFolder : null;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[13px] text-ink">
          {current ? (
            <>
              Evidence folder: <span className="font-medium">{current}</span>
            </>
          ) : (
            'No evidence folder is set yet.'
          )}
        </span>
        <Button size="sm" variant={current ? 'quiet' : 'default'} onClick={() => setLooking((open) => !open)}>
          {looking ? 'Close' : current ? 'Change' : 'Find the folder'}
        </Button>
      </div>

      {looking ? (
        <div className="space-y-2 rounded-md border border-line-soft p-3">
          {finding.isLoading ? <p className="text-[13px] text-ink-muted">Looking in SharePoint…</p> : null}
          {finding.error ? (
            isReconnectError(finding.error) ? (
              <ReconnectNote href={reconnectHref} />
            ) : (
              <p className="text-[13px] text-danger">{errorMessage(finding.error)}</p>
            )
          ) : null}

          {result?.kind === 'found' ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[13px] text-ink">
                Found <span className="font-medium">{result.root.path}</span>
              </span>
              <Button size="sm" onClick={() => keep({ auto: true }, result.root.path)} disabled={setRoot.isPending}>
                {setRoot.isPending ? 'Keeping…' : 'Use this folder'}
              </Button>
            </div>
          ) : null}
          {result && result.kind !== 'found' ? <p className="text-[13px] text-ink-muted">{result.note}</p> : null}

          {browseFrom ? (
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-1 text-[12.5px]">
                <span className="text-ink-muted">Pick by hand:</span>
                <Button size="sm" variant="link" onClick={() => setTrail([browseFrom])}>
                  {browseFrom.name}
                </Button>
                {trail.slice(1).map((crumb, i) => (
                  <span key={crumb.id} className="inline-flex items-center gap-1">
                    <span className="text-ink-muted">/</span>
                    <Button size="sm" variant="link" onClick={() => setTrail(trail.slice(0, i + 2))}>
                      {crumb.name}
                    </Button>
                  </span>
                ))}
              </div>
              {here ? (
                <>
                  {folders.isLoading ? <p className="text-[12.5px] text-ink-muted">Listing…</p> : null}
                  {folders.error ? <p className="text-[12.5px] text-danger">{errorMessage(folders.error)}</p> : null}
                  <ul className="max-h-56 overflow-y-auto">
                    {(folders.data?.folders ?? []).map((f) => (
                      <li key={f.id}>
                        <Button size="sm" variant="quiet" onClick={() => setTrail([...trail, { id: f.id, name: f.name }])}>
                          {f.name}
                        </Button>
                      </li>
                    ))}
                    {folders.data && !folders.data.folders.length ? <li className="text-[12.5px] text-ink-muted">No folders inside.</li> : null}
                  </ul>
                  {trail.length > 1 ? (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={setRoot.isPending}
                      onClick={() => {
                        const path = trail.map((c) => c.name).join('/');
                        keep({ itemId: here.id, path }, path);
                      }}
                    >
                      Use {here.name}
                    </Button>
                  ) : null}
                </>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
