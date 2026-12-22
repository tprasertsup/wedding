# Nine & Tom Wedding Website

This repository contains the static wedding website and its Google Sheets / Apps Script RSVP backend. This guide covers setting up the backend in your own Google account.

## What the RSVP flow does

1. A guest submits the RSVP form on the website.
2. The Apps Script web app validates the submission and saves it to the `RSVPs` tab in your spreadsheet.
3. If the guest provided an email address, Apps Script sends a confirmation email with a private link to view and edit their RSVP. If no email was provided, no email is sent and the RSVP is still saved.
4. The `GuestList_Afternoon` and `GuestList_Evening` tabs are refreshed from active RSVPs.

Email is optional. Guests who leave it blank will not receive an edit link; keep the spreadsheet private and make any later changes for them in the sheet.

## Set up the Google Sheet and Apps Script

1. Sign in to the Google account that should own the RSVP data and email sender.
2. Create a blank spreadsheet at [sheets.google.com](https://sheets.google.com), for example `Nine & Tom Wedding RSVPs`.
3. In the spreadsheet, choose **Extensions → Apps Script**.
4. Replace the starter code in the Apps Script editor with the complete contents of [`backend/Code.gs`](backend/Code.gs), then save the project.
5. In `sendEditEmail()`, confirm `WEBSITE_URL` points to the deployed website's origin (currently `https://nineandtom.vercel.app`). The edit link is formed from this URL plus `/edit.html?token=...`.
6. In Apps Script, choose **Deploy → New deployment**, select **Web app**, and configure:
   - **Execute as:** Me (the Google account that owns the script)
   - **Who has access:** Anyone
7. Deploy, complete Google's authorization prompts, and copy the web app URL ending in `/exec`. The script needs access to the bound spreadsheet and permission to send email through `MailApp`.

The web app must be accessible to anyone so guests can submit without signing in. The spreadsheet itself should remain private; do not share it publicly. The endpoint accepts public submissions, so keep the script's input validation in place and monitor the sheet.

## Connect the website

Set the deployed `/exec` URL in both places:

- `APPS_SCRIPT_URL` near the top of [`assets/js/main.js`](assets/js/main.js)
- `APPS_SCRIPT_URL` in the script near the bottom of [`edit.html`](edit.html)

The RSVP form and edit page must use the same deployment URL. Publish the website after changing it. The alternate pages under `design/` are mockups and do not need updating unless you plan to publish one of them.

## Spreadsheet columns

The `RSVPs` tab is created automatically when the first RSVP arrives. Its columns are:

| Column | Value |
| --- | --- |
| A | Submitted At |
| B | Token — private edit-link token; keep the sheet private |
| C | Name |
| D | Email (blank if not supplied) |
| E | Phone |
| F | Preferred Name |
| G | LINE ID |
| H | Session (`afternoon`, `evening`, `both`, or `unable`) |
| I | Dietary |
| J | Plus One? (`yes` or `no`) |
| K | Plus One Name |
| L | Notes |
| M | Blessing |
| N | Status (`active`) |
| O | Updated At |
| P | Language (`en` or `th`) |

The separate `Blessings` tab is created when a blessing is submitted. The two guest-list tabs are maintained from active RSVP rows.

## Test the flow

1. Open the published website and submit a test RSVP with an email address you can access.
2. Confirm a row appears in `RSVPs` and the appropriate guest list is updated.
3. Confirm the email arrives, open its edit link, and verify the RSVP values load and can be saved.
4. Submit another test RSVP without an email. Confirm it is saved and that no email is sent.
5. Delete test rows when finished; the guest-list tabs will refresh as the sheet is edited.

## Updating the Apps Script

After changing `backend/Code.gs`, save it and update the existing web-app deployment:

1. Choose **Deploy → Manage deployments**.
2. Edit the web-app deployment, select **New version**, and deploy.
3. The web-app URL normally remains the same. If Google gives you a different URL, update it in both website locations listed above and republish the website.

## Optional: install the row-change trigger

New RSVP submissions and ordinary cell edits already rebuild the guest lists. To also rebuild them after inserting or deleting rows, run `setupTriggers()` once from the Apps Script editor and approve the requested authorization.

For more setup notes, see [`backend/SETUP.md`](backend/SETUP.md).
