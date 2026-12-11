/**
 * FalconeBiz's own `company_details` samples (master-data page, flat; One API page, nested), with
 * the placeholders they publish. Used by the CIN lookup tests and the Playwright stub.
 */
export const FALCON_COMPANY_SAMPLE_FLAT = {
  company_details: {
    cin: 'U93000MH2015PTC267169',
    company_name: 'ACME SERVICES PRIVATE LIMITED',
    incorporation_date: '2015-08-06',
    auth_capital: '100000',
    paid_capital: '100000',
    pincode: '400001',
    category: 'Company limited by Shares',
    class: 'Private',
    roc: 'RoC-Mumbai',
    statusname: 'Active',
    subcategory: 'Non-govt company',
    state: 'Maharashtra',
    district: 'Mumbai',
    activity: '(Other service activities) Other service activities',
    registration_no: '267169',
    list_status: 'Unlisted',
  },
  filings: { last_agm: 'AS-PER-THE-RECORDS', last_bal_sheet: 'AS-PER-THE-RECORDS' },
  contact_details: { address: '12 Marine Drive, Fort, Mumbai, Maharashtra', email: 'Accounts@Acme.example' },
  charges_borrowings: { chargeid: 'AS-PER-THE-RECORDS' },
  directors: [
    { din: '07182956', director_name: 'ASHA RAO', designation: 'Director', appointment_date: '2015-08-06' },
    { din: '7182957', director_name: 'VIKRAM SETH', designation: 'Director', appointment_date: '06/08/2015' },
  ],
};

export const FALCON_COMPANY_SAMPLE_NESTED = {
  company_details: {
    cin: 'U72900KA2020FTC123456',
    company_name: 'GLOBEX INDIA PRIVATE LIMITED',
    incorporation_date: '2020-01-15',
    auth_capital: '1000000',
    paid_capital: '500000',
    pincode: '560103',
    class: 'Private',
    roc: 'RoC-Bangalore',
    statusname: 'Active',
    subcategory: 'Subsidiary of Foreign Company',
    state: 'Karnataka',
    filings: { last_agm: '2022-09-30', last_bal_sheet: '2022-03-31' },
    contact_details: { address: '4th Floor, Prestige Tech Park, Bangalore', email: 'cs@globex.example' },
    directors: [{ din: '01234567', director_name: 'MEERA IYER', designation: 'Managing Director', appointment_date: '2020-01-15' }],
  },
};
