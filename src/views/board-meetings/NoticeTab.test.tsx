import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

/**
 * Owner, 14 Dec 2026: agenda items picked from the library go into the Word notice and agenda
 * with no extra step, so applying the picker saves the meeting at once.
 */

const patch = vi.fn(async (_body: Record<string, unknown>) => ({ body: _body }));
vi.mock('@/hooks/use-board-meetings', () => ({
  useMeetingActions: () => ({
    patch: { mutateAsync: patch, isPending: false },
    sendNotice: { mutateAsync: vi.fn(), isPending: false },
    approve: { mutateAsync: vi.fn(), isPending: false },
    submit: { mutateAsync: vi.fn(), isPending: false },
    sendBack: { mutateAsync: vi.fn(), isPending: false },
  }),
  useDirectorActions: () => ({ add: { mutateAsync: vi.fn(), isPending: false }, update: { mutateAsync: vi.fn(), isPending: false } }),
}));
vi.mock('./NoticePreview', () => ({ NoticePreview: () => null }));
vi.mock('./AgendaPickerDialog', () => ({
  AgendaPickerDialog: ({ onApply }: { onApply: (a: unknown[]) => void }) => (
    <button type="button" onClick={() => onApply([{ key: 'k1', libraryId: 'lib-auditor', text: 'To appoint the first statutory auditors', subs: [] }])}>
      apply picks
    </button>
  ),
}));
vi.mock('@/components/ui/toast-saved', () => ({ toastSaved: vi.fn() }));

const { NoticeTab } = await import('./NoticeTab');

const meeting = {
  id: 'm1',
  engagementId: 'e1',
  meetingNo: 'ACME/BM/01',
  meetingDate: '2026-12-30',
  meetingTime: '11:00',
  secondZone: null,
  mode: 'vc',
  meetingType: 'first',
  venue: '',
  teamsLink: null,
  agenda: [],
  recipients: [],
  signatoryDirectorId: null,
  bodyOverride: null,
  status: 'draft',
  version: 1,
  reviewNote: null,
  manager: null,
  directorEmails: true,
  directors: [],
  events: [],
  notice: { body: [] },
  dates: { breaksGap: false, gapLimit: null, lastMeetingDate: null, lastMeetingNo: null, noticeSend: '2026-12-20', shortNoticeIfSentToday: false },
  can: { editNotice: true, approve: false, sendNotice: false, submit: true },
};

describe('NoticeTab agenda picks', () => {
  it('saves the meeting as soon as library items are applied', async () => {
    render(<NoticeTab meeting={meeting as never} />);
    fireEvent.click(screen.getByText('apply picks'));
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
    expect(patch.mock.calls[0]![0]).toMatchObject({ agenda: [{ libraryId: 'lib-auditor', text: 'To appoint the first statutory auditors' }] });
  });
});
