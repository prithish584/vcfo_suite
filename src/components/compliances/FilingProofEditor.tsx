"use client";

/**
 * Staff side of the client portal's 📎 Proof chips and filing side panel
 * (client portal v7, rule 15): upload / remove proofs (acknowledgement,
 * challan, certificate) and set ARN, tax paid and the focus-track dates of
 * one filing. Shown in the staff Filings register next to the window control.
 * An open filing can also be marked filed here, on a date the person picks
 * (today by default, never later than today). While the filing is open, the
 * dialog's main button is "Save and mark filed" in the pinned footer, so
 * filling the details and recording the filing is one press that never
 * scrolls out of view (owner report, 16 Dec 2026: the details were saved but
 * the filing stayed open because Mark filed sat lower down the dialog).
 *
 * Data: /api/client/compliances?id=, /[id]/proofs, /[id]/proofs/[proofId],
 * /[id]/details (repository `client-compliances.ts`; writes are staff-only),
 * and PATCH /api/filings/[id]/status for Mark filed.
 */
import { useId, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { toastSaved } from "@/components/ui/toast-saved";
import { FILING_CHECK_STATUS } from "@/lib/compliance-tasks/approval-chain";
import { Paperclip } from "lucide-react";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SubmitBlockNote } from "@/components/ui/submit-block";
import { firstBlocker } from "@/lib/submit-block";
import { todayIST } from "@/lib/compliance/filings";
import { PROOF_SHAREPOINT_COPY, type ProofSharepointResult } from "@/lib/sharepoint/proof-path";

interface Proof {
  id: string;
  fileName: string;
  kind: string;
  uploadedAt: string;
  legacy?: boolean;
  /** Where the proof sits in SharePoint, when it was saved there or copied from there. */
  sharepointWebUrl?: string | null;
}

interface Details {
  /** Read only here: set through Mark filed, never through the details save. */
  filedOn?: string | null;
  acknowledgementNo?: string | null;
  amountPaid?: string | null;
  dataReceivedOn?: string | null;
  preparingSince?: string | null;
  draftDueOn?: string | null;
  approvalDueOn?: string | null;
  approvedOn?: string | null;
}

const DATE_FIELDS: Array<[keyof Details, string]> = [
  ["dataReceivedOn", "Data received"],
  ["preparingSince", "Preparing since"],
  ["draftDueOn", "Draft due"],
  ["approvalDueOn", "Approval due"],
  ["approvedOn", "Approved on"],
];

export function FilingProofEditor({ instanceId, label }: { instanceId: string; label: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="ghost" className="h-7 gap-1 px-2 text-xs" onClick={() => setOpen(true)} aria-label={`Proof and details · ${label}`}>
        <Paperclip className="h-3.5 w-3.5" aria-hidden />
        Proof
      </Button>
      {open ? <FilingProofEditorDialog instanceId={instanceId} label={label} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

/** The edit dialog on its own, for a caller that keeps its own trigger (the read dialog's Edit, the Proof pending chip). */
export function FilingProofEditorDialog({ instanceId, label, onClose }: { instanceId: string; label: string; onClose: () => void }) {
  const qc = useQueryClient();
  const base = `/api/client/compliances/${encodeURIComponent(instanceId)}`;
  const fileRef = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState("acknowledgement");
  const fid = useId();
  const [draft, setDraft] = useState<Details | null>(null);
  const today = todayIST();
  const [filedOn, setFiledOn] = useState(today);

  const proofs = useQuery({
    queryKey: ["filing-proofs", instanceId],
    queryFn: async () => ((await (await fetch(`${base}/proofs`)).json()) as { proofs: Proof[] }).proofs ?? [],
  });
  const details = useQuery({
    queryKey: ["filing-details", instanceId],
    queryFn: async () => {
      const res = await fetch(`/api/client/compliances?id=${encodeURIComponent(instanceId)}`);
      const body = (await res.json()) as { filing?: Details; rows?: Details[] };
      return body.filing ?? body.rows?.[0] ?? {};
    },
  });
  const d: Details = draft ?? details.data ?? {};

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["filing-proofs", instanceId] });
    void qc.invalidateQueries({ queryKey: ["filings"] });
    void qc.invalidateQueries({ queryKey: ["client-compliances"] });
  };

  const upload = useMutation({
    mutationFn: async (file: File) => {
      const form = new FormData();
      form.set("file", file);
      form.set("kind", kind);
      const res = await fetch(`${base}/proofs`, { method: "POST", body: form });
      if (!res.ok) throw new Error("Upload failed");
      const body = (await res.json().catch(() => ({}))) as { sharepoint?: ProofSharepointResult };
      return body.sharepoint ?? null;
    },
    onSuccess: (sharepoint) => {
      if (sharepoint?.status === "saved") {
        const url = sharepoint.webUrl;
        toastSaved("Proof uploaded", {
          kind: "uploaded",
          sub: `Also saved to SharePoint: ${sharepoint.folder}`,
          action: url ? { label: "Open", onClick: () => window.open(url, "_blank", "noopener,noreferrer") } : undefined,
        });
      } else {
        const why = sharepoint ? PROOF_SHAREPOINT_COPY[sharepoint.reason] : "";
        toastSaved("Proof uploaded", { kind: "uploaded", ...(why ? { sub: why } : {}) });
      }
      refresh();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const remove = useMutation({
    mutationFn: async (proofId: string) => {
      const res = await fetch(`${base}/proofs/${encodeURIComponent(proofId)}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Could not remove the proof");
    },
    onSuccess: refresh,
    onError: (e: Error) => toast.error(e.message),
  });
  /** Saves ARN, tax paid and the focus-track dates. */
  const saveDetails = async () => {
    const patch: Record<string, string | null> = {};
    for (const k of ["acknowledgementNo", "amountPaid", ...DATE_FIELDS.map(([f]) => f)] as Array<keyof Details>) {
      const v = d[k];
      patch[k] = v && String(v).trim() ? String(v).trim() : null;
    }
    const res = await fetch(`${base}/details`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(patch),
    });
    if (!res.ok) throw new Error("Could not save the details");
  };
  const save = useMutation({
    mutationFn: saveDetails,
    onSuccess: () => {
      toastSaved("Filing details saved");
      refresh();
      onClose();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  /** Saves any changed details first, then records the filing on the picked date. */
  const markFiled = useMutation({
    mutationFn: async () => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(filedOn) || filedOn > todayIST()) throw new Error("The filed-on date cannot be later than today");
      if (draft) await saveDetails();
      const res = await fetch(`/api/filings/${encodeURIComponent(instanceId)}/status`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "file", filedOn }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? "Could not mark the filing filed");
      }
      return ((await res.json().catch(() => ({}))) as { row?: { status?: string } }).row ?? null;
    },
    onSuccess: (row) => {
      // Approval chain: a lead's or manager's "Mark filed" sends the filing details for the check.
      if (row?.status === FILING_CHECK_STATUS) toastSaved("Sent for the filing check", { kind: "saved", sub: label });
      else toastSaved("Marked filed", { kind: "filed", sub: label });
      void qc.invalidateQueries();
      onClose();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const set = (k: keyof Details, v: string) => setDraft({ ...d, [k]: v });
  const filedOnSaved = details.data?.filedOn ?? null;
  // Why Mark filed is off: the filed-on date was cleared.
  const filedBlocker = firstBlocker([{ when: !filedOn, reason: "Pick the filed-on date", to: `${fid}-filed` }]);

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{label} · proof and details</DialogTitle>
        </DialogHeader>
        <section className="space-y-2">
          <h4 className="text-xs font-semibold text-ink-muted">Proofs (the client sees them, except workings)</h4>
          {(proofs.data ?? []).length === 0 ? <p className="text-sm text-ink-muted">No proof yet — the client sees “Proof pending” once filed.</p> : null}
          <ul className="divide-y divide-line rounded-md border border-line">
            {(proofs.data ?? []).map((p) => (
              <li key={p.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                <span className="min-w-0 flex-1 truncate">{p.fileName}</span>
                <span className="text-xs text-ink-muted">{p.kind}</span>
                {p.sharepointWebUrl ? (
                  <a href={p.sharepointWebUrl} target="_blank" rel="noopener noreferrer" className="text-xs font-medium text-brand-text hover:underline">
                    In SharePoint
                  </a>
                ) : null}
                {!p.legacy ? (
                  <Button size="sm" variant="ghost" onClick={() => remove.mutate(p.id)} disabled={remove.isPending}>
                    Remove
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
          <div className="flex items-center gap-2">
            <select className="h-9 rounded-md border border-line bg-background px-2 text-sm" value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="acknowledgement">Acknowledgement</option>
              <option value="challan">Challan</option>
              <option value="return">Return</option>
              <option value="working">Working (staff only)</option>
              <option value="certificate">Certificate</option>
              <option value="other">Other</option>
            </select>
            <input
              ref={fileRef}
              type="file"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) upload.mutate(f);
                e.target.value = "";
              }}
            />
            <Button size="sm" variant="outline" onClick={() => fileRef.current?.click()} disabled={upload.isPending}>
              Upload proof
            </Button>
          </div>
        </section>
        <section className="mt-4 flex flex-wrap items-end gap-2">
          {filedOnSaved ? (
            <p className="text-sm text-ink">
              Filed on{" "}
              <span className="tabular-nums">
                {new Date(`${filedOnSaved}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}
              </span>
            </p>
          ) : (
            <>
              <label htmlFor={`${fid}-filed`} className="flex flex-col gap-1 text-xs font-medium">
                Filed on
                <Input id={`${fid}-filed`} type="date" className="w-[170px]" value={filedOn} max={today} onChange={(e) => setFiledOn(e.target.value)} />
              </label>
              <p className="pb-2 text-xs text-ink-muted">Save and mark filed records this date.</p>
            </>
          )}
        </section>
        <section className="mt-4 grid grid-cols-2 gap-3">
          <label htmlFor={`${fid}-ack`} className="flex flex-col gap-1 text-xs font-medium">
            ARN / acknowledgement no.
            <Input id={`${fid}-ack`} value={d.acknowledgementNo ?? ""} onChange={(e) => set("acknowledgementNo", e.target.value)} />
          </label>
          <label htmlFor={`${fid}-paid`} className="flex flex-col gap-1 text-xs font-medium">
            Tax paid (₹)
            <Input id={`${fid}-paid`} inputMode="decimal" value={d.amountPaid ?? ""} onChange={(e) => set("amountPaid", e.target.value)} />
          </label>
          {DATE_FIELDS.map(([k, l]) => (
            <label key={k} htmlFor={`${fid}-${k}`} className="flex flex-col gap-1 text-xs font-medium">
              {l}
              <Input id={`${fid}-${k}`} type="date" value={(d[k] as string | null | undefined) ?? ""} onChange={(e) => set(k, e.target.value)} />
            </label>
          ))}
        </section>
        {/* Pinned footer: the main step is always in view, however long the proof list grows. */}
        <DialogFooter>
          {filedOnSaved ? null : <SubmitBlockNote id={`${fid}-filed-why`} blocker={filedBlocker} className="mr-auto" />}
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
          {filedOnSaved || details.isPending ? (
            <Button onClick={() => save.mutate()} disabled={save.isPending || !draft}>
              Save details
            </Button>
          ) : (
            <>
              <Button variant="secondary" onClick={() => save.mutate()} disabled={save.isPending || markFiled.isPending || !draft}>
                Save details only
              </Button>
              <Button
                onClick={() => markFiled.mutate()}
                disabled={Boolean(filedBlocker) || markFiled.isPending || save.isPending}
                aria-describedby={filedBlocker ? `${fid}-filed-why` : undefined}
              >
                {markFiled.isPending ? "Marking filed" : "Save and mark filed"}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
