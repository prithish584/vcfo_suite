import { NextResponse } from 'next/server';
import { getOwnAskRun } from '@/db/repositories/ask-runs';
import { crewOfState, crewViewEnabled } from '@/lib/ask/agent/crew';
import { fetchDiagramEnabled, fetchTrailOfState } from '@/lib/ask/fetch-trail';
import { pendingScreen } from '@/lib/ask/agent/screen';
import { emptyDropState, type DropRunView, type DropState } from '@/lib/ask/drop/types';
import { requireAsk } from '@/lib/ask/route-guard';
import { reapIfStale } from '@/lib/ask/stale-run';

const UUID = /^[0-9a-f-]{36}$/i;

/**
 * GET /api/ask/runs/:id: the progress of a run, for the panel's poll. Only the run's owner reads it;
 * anyone else gets a 404, as for a run that does not exist. The state is stored masked, so nothing
 * here carries an identity number.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireAsk();
  if (gate.ok === false) return gate.response;
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  try {
    let run = await getOwnAskRun(gate.ctx, id);
    if (!run) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    // A run that went silent has stopped (two minutes for a drop inside the web server, 30 for a job):
    // a drop carries on from its next file or puts what it read on a card; an agent run says so in the chat.
    if (await reapIfStale(run, new Date()).catch(() => false)) run = (await getOwnAskRun(gate.ctx, id)) ?? run;
    const state: DropState = { ...emptyDropState(), ...((run.state ?? {}) as unknown as Partial<DropState>) };
    const view: DropRunView = {
      id: run.id,
      status: run.status,
      progress: state.progress,
      files: state.files,
      groups: state.groups,
      unplaced: state.unplaced,
      answerMessageId: state.answerMessageId ?? null,
      // The agent crew panel (on for everyone; ASK_AGENT_CREW_VIEW=off hides it).
      crew: run.kind === 'agent' && crewViewEnabled(process.env) ? crewOfState(run.state) : null,
      // The fetch diagram (on for everyone; ASK_FETCH_DIAGRAM=off hides it).
      fetches: run.kind === 'agent' && fetchDiagramEnabled(process.env) ? fetchTrailOfState(run.state) : null,
      // Steps for the person's own browser (the in-app navigator); the panel hands them to the player.
      screen: run.kind === 'agent' ? pendingScreen(run) : null,
    };
    return NextResponse.json(view, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('[ask-vcfo] run read failed', error);
    return NextResponse.json({ error: 'Could not load the progress' }, { status: 500 });
  }
}
