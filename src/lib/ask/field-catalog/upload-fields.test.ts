import { describe, expect, it } from 'vitest';
import { COPY_FIELD_BY_DOC, isUploadField, UPLOAD_FIELD_BY_DOC, UPLOAD_FIELDS, uploadField } from './upload-fields';

describe('upload fields', () => {
  it('lists every file field on the incorporation steps, including those inside a repeating list', () => {
    expect(UPLOAD_FIELDS.length).toBeGreaterThan(20);
    expect(UPLOAD_FIELDS.every((f) => f.stepId && f.fieldId && f.label)).toBe(true);
    expect(uploadField('pre-15', 'panCopyUrl')).toMatchObject({ group: 'directors', entryLabel: 'Director' });
    expect(uploadField('pre-12', 'certificateOfIncorporationFinalUrl')?.group).toBeUndefined();
  });

  it('answers whether a step and field take a file', () => {
    expect(isUploadField('pre-14', 'registeredOfficeNocUrl')).toBe(true);
    expect(isUploadField('pre-15', 'panNumber')).toBe(false);
    expect(isUploadField('no-such', 'panCopyUrl')).toBe(false);
  });

  it('maps document types to upload fields, best first', () => {
    expect(UPLOAD_FIELD_BY_DOC.utility_bill?.map((f) => f.fieldId)).toEqual(['utilityBillCopyUrl', 'registeredOfficeUtilityBillCopyUrl']);
    expect(UPLOAD_FIELD_BY_DOC.incorporation_certificate?.[0]?.stepId).toBe('pre-12');
    expect(UPLOAD_FIELD_BY_DOC.contract).toBeUndefined();
  });

  it('keeps the director copy alias the planner used', () => {
    expect(COPY_FIELD_BY_DOC).toEqual({
      pan_card: 'panCopyUrl',
      aadhaar_card: 'aadhaarCopyUrl',
      passport: 'passportCopyUrl',
      driving_licence: 'drivingLicenceCopyUrl',
      photo: 'recentPhotographUrl',
      utility_bill: 'utilityBillCopyUrl',
    });
  });
});

describe('photo', () => {
  it("maps a photograph to the director's photograph field, as a copy on the person's entry", async () => {
    const { COPY_FIELD_BY_DOC, UPLOAD_FIELD_BY_DOC } = await import('./upload-fields');
    expect(UPLOAD_FIELD_BY_DOC.photo?.map((f) => `${f.stepId}/${f.fieldId}`)).toEqual(['pre-15/recentPhotographUrl']);
    expect(COPY_FIELD_BY_DOC.photo).toBe('recentPhotographUrl');
  });

  it('types a photograph by its file name', async () => {
    const { guessDocType } = await import('@/lib/ask/data-router/read');
    expect(guessDocType('', 'Asha Rao photo.jpg')).toBe('photo');
    expect(guessDocType('', 'passport size photograph.png')).toBe('photo');
  });
});
