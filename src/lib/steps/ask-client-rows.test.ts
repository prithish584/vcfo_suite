import { describe, expect, it } from 'vitest';
import { askClientRows, fieldHasValue } from './field-states';

const now = new Date('2026-12-14T10:00:00Z');
const fields = [
  { id: 'pan', label: 'PAN' },
  { id: 'address', label: 'Address' },
  { id: 'email', label: 'Email' },
  { id: 'din', label: 'DIN' },
  { id: 'nic', label: 'NIC code' },
];

describe('askClientRows', () => {
  it('ticks empty, asked and sent-back fields and leaves filled and reviewed ones off', () => {
    const rows = askClientRows(
      fields,
      { email: 'a@b.in', nic: '62011' },
      [
        { fieldId: 'address', state: 'asked', askedAt: '2026-12-12T10:00:00Z' },
        { fieldId: 'din', state: 'sent_back', askedAt: '2026-12-10T10:00:00Z' },
        { fieldId: 'nic', state: 'answered', askedAt: '2026-12-10T10:00:00Z' },
      ],
      now,
    );
    expect(rows.map((r) => [r.fieldId, r.status, r.defaultOn, r.note])).toEqual([
      ['pan', 'empty', true, 'Empty'],
      ['address', 'asked', true, 'Asked · 2d'],
      ['email', 'filled', false, 'Filled'],
      ['din', 'sent_back', true, 'Sent back'],
      ['nic', 'answered', false, 'Review'],
    ]);
  });

  it('counts a repeat field as filled when any entry has a value', () => {
    expect(fieldHasValue('directors', { 'directors.e1.name': 'Asha' })).toBe(true);
    expect(fieldHasValue('directors', { 'directors.e1.name': '  ' })).toBe(false);
    expect(fieldHasValue('pan', { pan: '' })).toBe(false);
  });
});
