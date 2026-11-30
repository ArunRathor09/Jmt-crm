# Google Sheets lead sync disabled

The CRM no longer accepts Google Sheets lead sync requests. Existing CRM leads are not deleted or hidden.

## Disconnect the spreadsheet

1. In the spreadsheet, open **Extensions → Apps Script** and replace the old sync code with [`scripts/google-sheets-dubai-sync.gs`](../scripts/google-sheets-dubai-sync.gs).
2. Save and run `disableDubaiLeadSync`. Approve the requested permissions. It removes the edit and polling triggers and deletes this integration's script properties.
3. If another Google account installed the triggers, run `disableDubaiLeadSync` once using that account too.
4. Deploy the CRM changes. The old webhook route will no longer exist.
5. Remove `GOOGLE_SHEETS_WEBHOOK_SECRET` from the production environment if it was configured for this integration.
