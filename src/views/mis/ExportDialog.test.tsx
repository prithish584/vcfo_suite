import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ExportDialog, fullCharts } from './ExportDialog';
import type { MisViews } from '@/lib/mis/views';

/** The MIS Export panel: each section's chart view and chart type, the format, then download or save. */

const VIEWS: MisViews = { org: 'composition', clients: 'cost', lines: 'revenue' };

function renderIt(props: Partial<Parameters<typeof ExportDialog>[0]> = {}) {
  const onDownload = vi.fn();
  const onSave = vi.fn();
  render(
    <ExportDialog
      onOpenChange={() => undefined}
      monthName="Apr-26"
      initialViews={VIEWS}
      initialCharts={{ clients: 'line' }}
      latestSeq={1}
      next={2}
      why={null}
      saving={false}
      onDownload={onDownload}
      onSave={onSave}
      {...props}
    />,
  );
  return { onDownload, onSave };
}

const select = (label: string) => screen.getByLabelText(label) as HTMLSelectElement;
const options = (label: string) => Array.from(select(label).options).map((o) => o.textContent);

describe('fullCharts', () => {
  it('fills each section with the chosen type when it suits the view, else the natural one', () => {
    expect(fullCharts({ org: 'mvy', clients: 'pct', lines: 'cost' }, { org: 'donut', clients: 'donut', lines: 'line' })).toEqual({ org: 'bar', clients: 'donut', lines: 'line' });
  });
});

describe('ExportDialog', () => {
  it('starts from the dashboard choices, with every chart type filled in', () => {
    renderIt();
    expect(screen.getByText('Export Apr-26')).toBeTruthy();
    expect(select('Chart view for Organisation level').value).toBe('composition');
    expect(select('Chart type for Organisation level').value).toBe('donut');
    expect(select('Chart type for Client level').value).toBe('line');
    expect(select('Chart type for Service line level').value).toBe('donut');
  });

  it('keeps the chart type valid when a view changes', () => {
    renderIt();
    fireEvent.change(select('Chart view for Organisation level'), { target: { value: 'mvy' } });
    expect(options('Chart type for Organisation level')).toEqual(['Bar']);
    expect(select('Chart type for Organisation level').value).toBe('bar');
    expect(select('Chart type for Organisation level').disabled).toBe(true);

    // A margin view offers a donut of margins too; the client section's line choice still suits it and stays.
    fireEvent.change(select('Chart view for Client level'), { target: { value: 'pct' } });
    expect(options('Chart type for Client level')).toEqual(['Bar', 'Donut', 'Line']);
    expect(select('Chart type for Client level').value).toBe('line');

    // The service line section was a donut; Profitability % offers a donut of margins, so it stays one.
    fireEvent.change(select('Chart view for Service line level'), { target: { value: 'pct' } });
    expect(select('Chart type for Service line level').value).toBe('donut');
  });

  it('downloads the latest version in the chosen format, drawn the way the panel says', () => {
    const { onDownload, onSave } = renderIt();
    fireEvent.change(select('Chart view for Client level'), { target: { value: 'revenue' } });
    fireEvent.change(select('Chart type for Client level'), { target: { value: 'bar' } });
    fireEvent.click(screen.getByRole('radio', { name: 'Excel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Download v1' }));
    expect(onSave).not.toHaveBeenCalled();
    const [format, query] = onDownload.mock.calls[0];
    expect(format).toBe('excel');
    const q = new URLSearchParams(query);
    expect(q.get('views')).toBe('org:composition,clients:revenue,lines:revenue');
    expect(q.get('charts')).toBe('org:donut,clients:bar,lines:donut');
  });

  it('saves the next version with the note', () => {
    const { onSave } = renderIt();
    fireEvent.click(screen.getByRole('radio', { name: 'Both' }));
    fireEvent.change(screen.getByLabelText('What changed (optional)'), { target: { value: 'Final' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save as v2 and download' }));
    expect(onSave).toHaveBeenCalledWith('both', expect.stringContaining('views='), 'Final');
  });

  it('without the right to save, offers the download only and says why', () => {
    renderIt({ why: "Only the MIS's manager exports" });
    expect(screen.queryByRole('button', { name: /Save as/ })).toBeNull();
    expect(screen.getByText("Only the MIS's manager exports, so a new version cannot be saved here.")).toBeTruthy();
  });
});
