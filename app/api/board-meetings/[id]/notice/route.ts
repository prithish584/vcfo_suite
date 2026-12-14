import { NextResponse } from 'next/server';
import { requireAnyRole } from '@/auth/guards';
import { getMeetingWithLetterhead } from '@/db/repositories/board-meetings';
import { standardDownloadName } from '@/lib/files/download-name';
import { noticeDocx } from '@/lib/board-meetings/notice-docx';
import { meetingError, type RouteContext } from '../../_respond';

/**
 * GET /api/board-meetings/:id/notice — the notice and agenda as a Word file (what the preview
 * shows), on the client's letterhead when one is uploaded in the Company letterhead step.
 */
export async function GET(_request: Request, context: RouteContext) {
  const guard = await requireAnyRole('super_admin', 'admin', 'manager', 'intern', 'client');
  if (guard.ok === false) return NextResponse.json({ error: guard.error }, { status: guard.status });
  const { id } = await context.params;
  try {
    const { meeting, letterhead } = await getMeetingWithLetterhead(guard.ctx, id);
    const file = standardDownloadName(`Notice and Agenda ${meeting.meetingNo}`, meeting.company.name, 'docx');
    return new Response(new Uint8Array(noticeDocx(meeting.notice, letterhead)), {
      headers: {
        'content-type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'content-disposition': `attachment; filename="${file}"`,
        'cache-control': 'no-store',
      },
    });
  } catch (e) {
    return meetingError(e);
  }
}
