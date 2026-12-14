import { NextResponse } from 'next/server';
import { requireAnyRole } from '@/auth/guards';
import { getMeetingWithLetterhead } from '@/db/repositories/board-meetings';
import { standardDownloadName } from '@/lib/files/download-name';
import { buildMinutes } from '@/lib/board-meetings/minutes';
import { minutesDocx } from '@/lib/board-meetings/minutes-docx';
import { meetingError, type RouteContext } from '../../_respond';

/**
 * GET /api/board-meetings/:id/minutes-draft — the first draft of the board meeting minutes as a
 * Word file, from the agenda, the directors' attendance and the chairperson, on the client's
 * letterhead when one is uploaded in the Company letterhead step. Staff only; board meetings
 * only (general meetings of members have their own minutes).
 */
export async function GET(_request: Request, context: RouteContext) {
  const guard = await requireAnyRole('super_admin', 'admin', 'manager', 'intern');
  if (guard.ok === false) return NextResponse.json({ error: guard.error }, { status: guard.status });
  const { id } = await context.params;
  try {
    const { meeting, letterhead } = await getMeetingWithLetterhead(guard.ctx, id);
    if (meeting.kind !== 'board') return NextResponse.json({ error: 'minutes_board_only' }, { status: 400 });
    const doc = buildMinutes({
      companyName: meeting.company.name,
      meetingNo: meeting.meetingNo,
      meetingType: meeting.meetingType,
      meetingDate: meeting.meetingDate,
      meetingTime: meeting.meetingTime,
      secondZone: meeting.secondZone,
      mode: meeting.mode,
      venue: meeting.venue,
      agenda: meeting.agenda,
      directors: meeting.directors,
      replies: meeting.replies,
      chairDirectorId: meeting.signatoryDirectorId,
    });
    const file = standardDownloadName(`Minutes draft ${meeting.meetingNo}`, meeting.company.name, 'docx');
    return new Response(new Uint8Array(minutesDocx(doc, meeting.notice.footer, letterhead)), {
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
