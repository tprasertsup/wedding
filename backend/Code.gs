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
      sendEditEmail(email, data.name.trim(), token, lang);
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

function sendEditEmail(email, name, token, lang) {
  // Update WEBSITE_URL before deploying
  const WEBSITE_URL = 'https://nineandtom.vercel.app';
  const editUrl = `${WEBSITE_URL}/edit.html?token=${token}`;

  const isThai = (lang === 'th');
  const safeName = escapeHtml_(name);

  const subject = isThai
    ? 'ยืนยัน RSVP งานแต่งงานไนน์ & ทอม — 11 กรกฎาคม 2570'
    : "RSVP Confirmation — Nine & Tom's Wedding · July 11, 2027";

  const html = isThai ? `
  <div style="font-family:'Noto Serif Thai',Georgia,serif;max-width:580px;margin:0 auto;background:#f7f3eb;padding:0;border:1px solid #c6aead;">
    <div style="background:#efe8da;padding:40px 40px 30px;text-align:center;border-bottom:1px solid #a47c7e;">
      <h1 style="font-family:'Noto Serif Thai',Georgia,serif;font-size:28px;color:#232b25;margin:0;font-weight:400;letter-spacing:1px;">ไนน์ &amp; ทอม</h1>
      <p style="color:#4e544b;font-size:13px;letter-spacing:2px;margin:6px 0 0;">11 กรกฎาคม 2570</p>
    </div>
    <div style="padding:40px;">
      <p style="color:#232b25;font-size:16px;">${safeName}! 🌸</p>
      <p style="color:#4e544b;line-height:1.9;">ได้รับการยืนยันแล้วนะคะ — ดีใจมากเลยที่จะได้เจอกันในวันที่ 11 กรกฎาคม!</p>
      <p style="color:#4e544b;line-height:1.9;">ถ้าอยากแก้ไขข้อมูลอะไรก็ตาม ไม่ว่าจะเป็นเรื่องอาหาร คนมาด้วย หรืออะไรก็ได้ — กดลิงก์ด้านล่างได้เลยนะคะ เก็บอีเมลนี้ไว้ด้วย เพราะเป็นลิงก์ส่วนตัวของคุณ</p>
      <div style="text-align:center;margin:35px 0;">
        <a href="${editUrl}"
           style="display:inline-block;background:#232b25;border:2px solid #232b25;color:#f7f3eb;padding:14px 36px;
                  text-decoration:none;font-size:12px;letter-spacing:2px;
                  text-transform:uppercase;font-family:Archivo,Arial,sans-serif;">
          อัปเดต RSVP ของฉัน
        </a>
      </div>
      <p style="color:#4e544b;font-size:12px;line-height:1.8;text-align:center;">
        ขอให้แก้ไขภายใน <strong>1 มิถุนายน 2570</strong> นะคะ เผื่อมีอะไรเปลี่ยนแปลง<br>
        มีคำถามอะไรก็ทักหาไนน์หรือทอมได้เลยค่ะ 😊
      </p>
      <hr style="border:none;border-top:1px solid #a47c7e;margin:30px 0;">
      <p style="color:#232b25;font-size:14px;font-style:italic;text-align:center;">
        รอเจอคุณนะคะ 🌸<br>— ไนน์ & ทอม
      </p>
    </div>
  </div>` : `
  <div style="font-family:'EB Garamond',Georgia,serif;max-width:580px;margin:0 auto;background:#f7f3eb;padding:0;border:1px solid #c6aead;">
    <div style="background:#efe8da;padding:40px 40px 30px;text-align:center;border-bottom:1px solid #a47c7e;">
      <h1 style="font-family:Gloock,'Cormorant Garamond',Georgia,serif;font-size:28px;color:#232b25;margin:0;font-weight:400;letter-spacing:1px;">Nine &amp; Tom</h1>
      <p style="color:#4e544b;font-size:13px;letter-spacing:3px;text-transform:uppercase;margin:6px 0 0;">July 11, 2027</p>
    </div>
    <div style="padding:40px;">
      <p style="color:#232b25;font-size:16px;">${safeName}! 🌸</p>
      <p style="color:#4e544b;line-height:1.8;">You're officially on the list — we are SO excited to see you on July 11th!</p>
      <p style="color:#4e544b;line-height:1.8;">If anything changes between now and then — plus one, dietary needs, anything at all — just use the button below to update your RSVP. Hang onto this email, it's your personal link and always yours to use.</p>
      <div style="text-align:center;margin:35px 0;">
        <a href="${editUrl}"
           style="display:inline-block;background:#232b25;border:2px solid #232b25;color:#f7f3eb;padding:14px 36px;
                  text-decoration:none;font-size:12px;letter-spacing:3px;
                  text-transform:uppercase;font-family:Archivo,Arial,sans-serif;">
          Update My RSVP
        </a>
      </div>
      <p style="color:#4e544b;font-size:12px;line-height:1.7;text-align:center;">
        Kindly update by <strong>June 1, 2027</strong> if anything changes.<br>
        Questions? Just reach out to Nine or Tom directly — we don't bite 😊
      </p>
      <hr style="border:none;border-top:1px solid #a47c7e;margin:30px 0;">
      <p style="color:#232b25;font-size:14px;font-style:italic;text-align:center;">
        Can't wait to celebrate with you 🌸<br>— Nine &amp; Tom
      </p>
    </div>
  </div>`;

  MailApp.sendEmail({
    to: email,
    subject: subject,
    htmlBody: html,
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
