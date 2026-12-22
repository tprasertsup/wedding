// ============================================================
// Nine & Tom Wedding RSVP — Google Apps Script Backend
// Deploy as: Web App > Execute as Me > Anyone can access
// ============================================================

const SHEET_NAME = 'RSVPs';
const RSVP_DEADLINE = new Date('2027-06-01');

const RSVP_HEADERS = [
  'Submitted At', 'Token', 'Name', 'Email', 'Phone',
  'Preferred Name', 'LINE ID', 'Session', 'Dietary', 'Plus One?', 'Plus One Name',
  'Notes', 'Blessing', 'Status', 'Updated At', 'Language'
];

// --------------- Spreadsheet Triggers ---------------

// Simple trigger — fires automatically on any cell edit in the spreadsheet.
// No setup required; just keep this function named "onEdit".
function onEdit(e) {
  if (e.range.getSheet().getName() === SHEET_NAME) {
    rebuildGuestLists();
  }
}

// Installable trigger — fires when rows are inserted or deleted.
// Register it once by running setupTriggers() from the Apps Script editor.
function onChange(e) {
  if (e.changeType === 'INSERT_ROW' || e.changeType === 'REMOVE_ROW') {
    rebuildGuestLists();
  }
}

// Run once from the Apps Script editor to install the onChange trigger:
//   Extensions > Apps Script > select "setupTriggers" > Run
function setupTriggers() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ScriptApp.getProjectTriggers().forEach(function(t) {
    if (t.getHandlerFunction() === 'onChange') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('onChange')
    .forSpreadsheet(ss)
    .onChange()
    .create();
  SpreadsheetApp.getUi().alert('Done! Guest lists will now auto-sync when rows are added or deleted on the RSVPs sheet.');
}

// Run once to update column headers on an existing RSVPs sheet:
//   Extensions > Apps Script > select "fixSheetHeaders" > Run
function fixSheetHeaders() {
  const sheet = getSheet();
  sheet.getRange(1, 1, 1, RSVP_HEADERS.length).setValues([RSVP_HEADERS]);
}

// --------------- HTTP Handlers ---------------

function doGet(e) {
  const token = (e.parameter && e.parameter.token) || '';
  if (!token) return jsonOut({ error: 'Token required.' }, 400);
  return getRSVP(token);
}

function doPost(e) {
  try {
    let data;
    try {
      data = JSON.parse(e.postData.contents);
    } catch (_) {
      return jsonOut({ error: 'Invalid JSON body.' });
    }
    if (data.action === 'blessing') return createBlessing(data);
    if (data.action === 'update')  return updateRSVP(data);
    return createRSVP(data);
  } catch (err) {
    return jsonOut({ error: 'Server error: ' + err.message });
  }
}

// --------------- RSVP Operations ---------------

function createRSVP(data) {
  if (!data.name || !data.session) {
    return jsonOut({ error: 'Name and session are required.' }, 400);
  }

  const validSessions = ['afternoon', 'evening', 'both', 'unable'];
  if (validSessions.indexOf(data.session) === -1) {
    return jsonOut({ error: 'Invalid session.' }, 400);
  }

  const email = (data.email || '').trim().toLowerCase();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return jsonOut({ error: 'Please enter a valid email address.' }, 400);
  }

  if (email && findRowByEmail(email)) {
    return jsonOut({
      error: 'This email has already been registered. Check your inbox for your personal edit link.',
      alreadyExists: true
    }, 409);
  }

  const sheet = getSheet();
  const token = Utilities.getUuid();
  const now = new Date().toISOString();
  const lang = (data.lang === 'th') ? 'th' : 'en';

  sheet.appendRow([
    now,          // A: created_at
    token,        // B: token
    data.name.trim(),
    email,
    (data.phone || '').trim(),
    (data.preferredName || '').trim(),
    (data.lineId || '').trim(),
    data.session,
    data.dietary || '',
    data.plusone || 'no',
    (data.plusoneName || '').trim(),
    (data.notes || '').trim(),
    (data.blessing || '').trim(),
    'active',     // N: status
    '',           // O: updated_at
    lang          // P: lang
  ]);

  let emailSent = null;
  if (email) {
    emailSent = true;
    try {
      sendEditEmail(email, data.name.trim(), token, lang, data.session);
    } catch (err) {
      emailSent = false;
      console.error('RSVP confirmation email failed for ' + email + ': ' + err.message);
    }
  }
  rebuildGuestLists();

  return jsonOut({
    success: true,
    emailSent: emailSent
  });
}

function updateRSVP(data) {
  if (!data.token) return jsonOut({ error: 'Token required.' }, 400);
  if (data.session) {
    const validSessions = ['afternoon', 'evening', 'both', 'unable'];
    if (validSessions.indexOf(data.session) === -1) {
      return jsonOut({ error: 'Invalid session.' }, 400);
    }
  }

  if (new Date() > RSVP_DEADLINE) {
    return jsonOut({ error: 'The RSVP deadline has passed. Please contact Nine & Tom directly.' }, 403);
  }

  const row = findRowByToken(data.token);
  if (!row) return jsonOut({ error: 'Invalid or expired link.' }, 404);

  const sheet = getSheet();
  const r = row.rowIndex;

  if (data.name)       sheet.getRange(r, 3).setValue(data.name.trim());
  if (data.phone !== undefined) sheet.getRange(r, 5).setValue(data.phone.trim());
  if (data.preferredName !== undefined) sheet.getRange(r, 6).setValue(data.preferredName.trim());
  if (data.lineId !== undefined) sheet.getRange(r, 7).setValue(data.lineId.trim());
  if (data.session)    sheet.getRange(r, 8).setValue(data.session);
  if (data.dietary !== undefined) sheet.getRange(r, 9).setValue(data.dietary);
  if (data.plusone)    sheet.getRange(r, 10).setValue(data.plusone);
  if (data.plusoneName !== undefined) sheet.getRange(r, 11).setValue(data.plusoneName.trim());
  if (data.notes !== undefined) sheet.getRange(r, 12).setValue(data.notes.trim());
  if (data.blessing !== undefined) sheet.getRange(r, 13).setValue(data.blessing.trim());
  sheet.getRange(r, 15).setValue(new Date().toISOString());

  rebuildGuestLists();
  return jsonOut({ success: true });
}

function getRSVP(token) {
  const row = findRowByToken(token);
  if (!row) return jsonOut({ error: 'Invalid or expired link.' }, 404);

  const d = row.data;
  return jsonOut({
    name:        d[2],
    email:       d[3],
    phone:       d[4],
    preferredName:d[5],
    lineId:      d[6],
    session:     d[7],
    dietary:     d[8],
    plusone:     d[9],
    plusoneName: d[10],
    notes:       d[11],
    blessing:    d[12]
  });
}

// --------------- Sheet Helpers ---------------

function getSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_NAME);

  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME);
    sheet.appendRow(RSVP_HEADERS);
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, RSVP_HEADERS.length).setFontWeight('bold');
    sheet.setColumnWidths(1, RSVP_HEADERS.length, 160);
    sheet.getRange(1, 2, 1, 1).setColumnWidth(280);
  }

  return sheet;
}

function findRowByToken(token) {
  const sheet = getSheet();
  const data = sheet.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (data[i][1] === token && data[i][13] === 'active') {
      return { rowIndex: i + 1, data: data[i] };
    }
  }
  return null;
}

function findRowByEmail(email) {
  const sheet = getSheet();
  const data = sheet.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    const rowEmail = (data[i][3] || '').toString().trim().toLowerCase();
    if (rowEmail === email && data[i][13] === 'active') {
      return { rowIndex: i + 1, data: data[i] };
    }
  }
  return null;
}

// --------------- Email ---------------

function sendEditEmail(email, name, token, lang, session) {
  const WEBSITE_URL = 'https://nineandtom.vercel.app';
  const editUrl = `${WEBSITE_URL}/edit.html?token=${encodeURIComponent(token)}`;
  const isThai = lang === 'th';
  const isUnable = session === 'unable';

  // Match the wedding website's ivory, forest green and dusty rose palette.
  // Use email-safe fonts and table layouts rather than relying on web fonts.
  const c = {
    page: '#f5f2e9', paper: '#faf8f1', ink: '#232b25',
    muted: '#4e544b', line: '#d5d0c5', rose: '#a47c7e'
  };
  const serif = isThai ? 'Georgia, Tahoma, serif' : 'Georgia, Times New Roman, serif';
  const sans = 'Arial, Tahoma, sans-serif';

  const sessions = {
    afternoon: isThai
      ? { title: 'ช่วงบ่าย', detail: '15:30 น. · พิธีแห่ขันหมากและยกน้ำชา' }
      : { title: 'Afternoon', detail: '15:30 · Khan Maak & Tea Ceremony' },
    evening: isThai
      ? { title: 'ช่วงเย็น', detail: '18:00 น. · งานเลี้ยงฉลองมงคลสมรส' }
      : { title: 'Evening', detail: '18:00 · Reception & Dinner' },
    both: isThai
      ? { title: 'ทั้งสองช่วง', detail: '15:30 น. · พิธีแห่ขันหมากและยกน้ำชา | 18:00 น. · งานเลี้ยงฉลองมงคลสมรส' }
      : { title: 'Both sessions', detail: '15:30 · Khan Maak & Tea Ceremony | 18:00 · Reception & Dinner' },
    unable: isThai
      ? { title: 'ไม่สามารถมาร่วมงานได้', detail: '' }
      : { title: 'Unable to attend', detail: '' }
  };
  const attendance = sessions[session];

  const copy = isThai ? {
    subject: 'ได้รับการตอบรับแล้ว | Nine & Tom · 11 กรกฎาคม 2570',
    date: '11 กรกฎาคม 2570',
    eyebrow: 'RSVP',
    heading: isUnable ? 'ขอบคุณที่แจ้งให้เราทราบ' : 'ได้รับการตอบรับแล้ว',
    greeting: `สวัสดีค่ะ คุณ${name}`, 
    message: isUnable
      ? 'ขอบคุณที่สละเวลาตอบกลับมานะคะ เสียดายที่ไม่ได้เจอกันในวันงาน แต่เราหวังว่าจะมีโอกาสได้พบกันในเร็ว ๆ นี้ ขอบคุณที่เป็นส่วนหนึ่งในเรื่องราวของเราค่ะ'
      : 'ขอบคุณที่ตอบรับมาร่วมงานแต่งงานของเรานะคะ ดีใจมากที่จะได้เจอกันและมีคุณร่วมเป็นส่วนหนึ่งในวันพิเศษของเรา',
    summary: 'การตอบรับของคุณ',
    edit: isUnable
      ? 'หากแผนเปลี่ยนแปลงและสามารถมาร่วมงานได้ สามารถอัปเดตการตอบรับผ่านลิงก์ส่วนตัวด้านล่างได้เลยนะคะ'
      : 'หากมีการเปลี่ยนแปลงเรื่องการเข้าร่วมงาน ผู้ติดตาม หรืออาหาร สามารถแก้ไขข้อมูลผ่านลิงก์ส่วนตัวด้านล่างได้เลยนะคะ',
    button: 'แก้ไขการตอบรับ',
    deadline: 'กรุณาอัปเดตข้อมูลภายในวันที่ 1 มิถุนายน 2570',
    privateLink: 'ลิงก์นี้เป็นลิงก์ส่วนตัวของคุณ กรุณาเก็บอีเมลนี้ไว้และไม่ส่งต่อลิงก์ให้ผู้อื่นนะคะ',
    contact: 'หากมีคำถาม สามารถติดต่อไนน์หรือทอมได้โดยตรงค่ะ',
    closing: 'ด้วยรัก',
    signature: 'ไนน์ & ทอม',
    website: 'เว็บไซต์งานแต่งงาน'
  } : {
    subject: 'RSVP received | Nine & Tom · July 11, 2027',
    date: 'July 11, 2027',
    eyebrow: 'RSVP',
    heading: isUnable ? 'Thank you for letting us know' : 'Your RSVP is confirmed',
    greeting: `Dear ${name},`,
    message: isUnable
      ? 'Thank you for taking the time to let us know. We’ll miss having you with us on our wedding day, but we hope to see you again soon. Thank you for being part of our story.'
      : 'Thank you for saying yes to celebrating with us. We’re so happy to have you be part of our special day and can’t wait to share it with you.',
    summary: 'Your response',
    edit: isUnable
      ? 'If your plans change and you’re able to join us, you’re more than welcome to update your RSVP using your personal link below.'
      : 'If your plans change, or you need to update your guest or dietary details, you can make changes using your personal link below.',
    button: 'Update my RSVP',
    deadline: 'Please make any changes by June 1, 2027.',
    privateLink: 'Keep this email for future reference. Your RSVP link is personal to you, so please do not forward it.',
    contact: 'If you have any questions, feel free to reach out to either of us.',
    closing: 'With love,',
    signature: 'Nine & Tom',
    website: 'Wedding website'
  };
  const esc = escapeHtml_;
  const safeUrl = esc(editUrl);
  const detailHtml = attendance && attendance.detail
    ? `<p style="margin:7px 0 0;font-family:${sans};font-size:13px;line-height:1.7;color:${c.muted};">${esc(attendance.detail).replace(/ \| /g, '<br>')}</p>`
    : '';
  const attendanceHtml = attendance ? `
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-collapse:collapse;margin:0;">
      <tr><td style="background-color:${c.page};border-left:2px solid ${c.rose};padding:17px 20px;">
        <p style="margin:0 0 7px;font-family:${sans};font-size:10px;line-height:1.5;letter-spacing:1.5px;text-transform:uppercase;color:${c.muted};">${esc(copy.summary)}</p>
        <p style="margin:0;font-family:${serif};font-size:20px;line-height:1.5;color:${c.ink};">${esc(attendance.title)}</p>
        ${detailHtml}
      </td></tr>
    </table>` : '';

  const html = `<!doctype html>
<html lang="${isThai ? 'th' : 'en'}">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background-color:${c.page};">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="${c.page}" style="background-color:${c.page};">
    <tr><td align="center" style="padding:24px 12px;">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="${c.paper}" style="max-width:560px;background-color:${c.paper};border:1px solid ${c.line};border-collapse:separate;color:${c.ink};">
        <tr><td align="center" style="padding:32px 24px 25px;border-bottom:1px solid ${c.line};">
          <p style="margin:0;font-family:Georgia,Times New Roman,serif;font-style:italic;font-size:35px;line-height:1.2;font-weight:400;color:${c.ink};">Nine &amp; Tom</p>
          <p style="margin:13px 0 0;font-family:${sans};font-size:10px;line-height:1.7;letter-spacing:1.8px;text-transform:uppercase;color:${c.muted};">${esc(copy.date)} &middot; Le Pasiri, Nonthaburi</p>
        </td></tr>
        <tr><td style="padding:34px 28px 32px;">
          <p style="margin:0 0 9px;font-family:${sans};font-size:10px;letter-spacing:3px;line-height:1.5;color:${c.muted};">${esc(copy.eyebrow)}</p>
          <h1 style="margin:0 0 22px;font-family:${serif};font-size:29px;font-weight:400;line-height:1.3;color:${c.ink};">${esc(copy.heading)}</h1>
          <p style="margin:0 0 10px;font-family:${serif};font-size:17px;line-height:1.7;color:${c.ink};">${esc(copy.greeting)}</p>
          <p style="margin:0 0 24px;font-family:${serif};font-size:16px;line-height:1.8;color:${c.muted};">${esc(copy.message)}</p>
          ${attendanceHtml}
          <p style="margin:24px 0 21px;font-family:${serif};font-size:16px;line-height:1.8;color:${c.muted};">${esc(copy.edit)}</p>
          <table role="presentation" align="center" cellspacing="0" cellpadding="0" border="0" style="margin:0 auto;">
            <tr><td align="center" bgcolor="${c.ink}" style="background-color:${c.ink};border:1px solid ${c.ink};">
              <a href="${safeUrl}" style="display:inline-block;padding:15px 30px;color:${c.paper};font-family:${sans};font-size:12px;line-height:1.5;letter-spacing:${isThai ? '0.5px' : '2px'};text-transform:uppercase;text-decoration:none;">${esc(copy.button)}</a>
            </td></tr>
          </table>
          <p style="margin:17px 0 0;text-align:center;font-family:${sans};font-size:12px;line-height:1.7;color:${c.muted};">${esc(copy.deadline)}</p>
          <p style="margin:8px 0 0;text-align:center;font-family:${sans};font-size:11px;line-height:1.7;color:${c.muted};">${esc(copy.privateLink)}</p>
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:28px 0 0;">
            <tr><td align="center" style="border-top:1px solid ${c.line};padding:24px 0 0;">
              <p style="margin:0;font-family:${serif};font-size:15px;line-height:1.7;color:${c.muted};">${esc(copy.contact)}</p>
              <p style="margin:20px 0 0;font-family:${serif};font-size:15px;font-style:italic;line-height:1.6;color:${c.muted};">${esc(copy.closing)}</p>
              <p style="margin:2px 0 0;font-family:${serif};font-size:23px;font-style:italic;line-height:1.4;color:${c.ink};">${esc(copy.signature)}</p>
              <p style="margin:20px 0 0;font-family:${sans};font-size:11px;line-height:1.6;"><a href="${WEBSITE_URL}/" style="color:${c.muted};text-decoration:underline;">${esc(copy.website)}</a></p>
            </td></tr>
          </table>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

  // Plain-text fallback for clients that do not display HTML emails.
  const body = [
    'Nine & Tom', `${copy.date} · Le Pasiri, Nonthaburi`, '',
    copy.heading, '', copy.greeting, copy.message, '',
    attendance ? `${copy.summary}: ${attendance.title}` : '',
    attendance ? attendance.detail.replace(/ \| /g, '\n') : '', '',
    copy.edit, `${copy.button}: ${editUrl}`, copy.deadline,
    copy.privateLink, '', copy.contact, '', copy.closing,
    copy.signature, '', `${copy.website}: ${WEBSITE_URL}/`
  ].join('\n');

  MailApp.sendEmail({
    to: email,
    subject: copy.subject,
    body: body,
    htmlBody: html,
    name: 'Nine & Tom',
    noReply: true
  });
}

// --------------- Blessing Wall ---------------

function createBlessing(data) {
  if (!data.name || !data.message) {
    return jsonOut({ error: 'Name and message are required.' }, 400);
  }

  const sheet = getBlessingSheet();
  sheet.appendRow([
    new Date().toISOString(),
    data.name.trim(),
    (data.relationship || '').trim(),
    data.message.trim()
  ]);

  return jsonOut({ success: true });
}

function getBlessingSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName('Blessings');

  if (!sheet) {
    sheet = ss.insertSheet('Blessings');
    sheet.appendRow(['timestamp', 'name', 'relationship', 'message']);
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, 4).setFontWeight('bold');
    sheet.setColumnWidths(1, 4, 220);
    sheet.getRange(1, 4, 1, 1).setColumnWidth(400);
  }

  return sheet;
}


function rebuildGuestLists() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = getSheet();
  const data = sheet.getDataRange().getValues();

  const afternoon = ensureListSheet_(ss, 'GuestList_Afternoon', ['Name', 'Preferred Name', 'Phone', 'LINE ID', 'Source', 'Plus One Of']);
  const evening = ensureListSheet_(ss, 'GuestList_Evening', ['Name', 'Preferred Name', 'Phone', 'LINE ID', 'Dietary', 'Source', 'Plus One Of']);
  clearListSheet_(afternoon);
  clearListSheet_(evening);

  const afternoonRows = [];
  const eveningRows = [];

  for (let i = 1; i < data.length; i++) {
    const r = data[i];
    if (r[13] !== 'active') continue;
    const primaryName = r[2];
    const guest = [r[2], r[5], r[4], r[6]];
    const session = r[7];
    const dietary = r[8] || '';
    const hasPlus = r[9] === 'yes' && r[10];

    if (session === 'afternoon' || session === 'both') afternoonRows.push([...guest, 'primary', '']);
    if (session === 'evening' || session === 'both') eveningRows.push([...guest, dietary, 'primary', '']);

    if (hasPlus) {
      const plus = [r[10], '', '', ''];
      if (session === 'afternoon' || session === 'both') afternoonRows.push([...plus, 'plus_one', primaryName]);
      if (session === 'evening' || session === 'both') eveningRows.push([...plus, dietary, 'plus_one', primaryName]);
    }
  }

  writeListRows_(afternoon, afternoonRows);
  writeListRows_(evening, eveningRows);
}

function ensureListSheet_(ss, name, headers) {
  let sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);
  sh.clear();
  sh.appendRow(headers);
  sh.setFrozenRows(1);
  sh.getRange(1, 1, 1, headers.length).setFontWeight('bold');
  return sh;
}

function clearListSheet_(sheet) {
  const last = sheet.getLastRow();
  if (last > 1) sheet.getRange(2, 1, last - 1, sheet.getLastColumn()).clearContent();
}

function writeListRows_(sheet, rows) {
  if (!rows.length) return;
  sheet.getRange(2, 1, rows.length, rows[0].length).setValues(rows);
}

// --------------- Utility ---------------

function jsonOut(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function escapeHtml_(value) {
  return (value || '').toString()
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
