/**
 * Gamification-Experiment – Backend als Google-Apps-Script (an ein Google Sheet gebunden)
 *
 * Die Tabelle ist die Datenbank: drei Tabellenblätter "sessions", "responses", "events".
 * Jede Zeile = ein Datensatz, jede Spalte = ein Feld → direkt als CSV exportierbar
 * (Datei → Herunterladen → CSV) oder über admin.html als CSV/Excel.
 *
 * Sicherheitsmodell
 *  • Teilnehmende können nur ANHÄNGEN (action "insert"). Es gibt keine Funktion zum
 *    Ändern oder Löschen über das Web.
 *  • Lesen (action "read") nur mit Admin-Passwort. Das Passwort steht NICHT im Code,
 *    sondern wird im Sheet über das Menü "Umfrage → Admin-Passwort setzen" gesetzt und
 *    nur als gesalzener SHA-256-Hash in den Script-Eigenschaften gespeichert.
 *  • Nach 10 Fehlversuchen in 15 Minuten wird das Lesen 15 Minuten gesperrt.
 *  • Es werden keine IP-Adressen, Namen oder E-Mails gespeichert.
 */

var TABLES = {
  sessions: ['id', 'variant', 'forced_variant', 'started_at', 'device_type', 'viewport',
             'touch', 'reduced_motion', 'app_version', 'received_at'],
  responses: ['id', 'session_id', 'question_id', 'answer', 'skipped', 'is_bias_question',
              'time_ms', 'visits', 'changes', 'clicks', 'client_ts', 'received_at'],
  events: ['id', 'session_id', 'event_type', 'question_id', 't_ms', 'detail', 'client_ts',
           'received_at']
};
var MAX_ITEMS_PER_REQUEST = 300;
var MAX_CELL_CHARS = 4000;

/* ------------------------------------------------------------------ Menü & Einrichtung */

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Umfrage')
    .addItem('1. Tabellenblätter einrichten', 'setup')
    .addItem('2. Admin-Passwort setzen', 'setAdminPassword')
    .addToUi();
}

/** Legt die drei Tabellenblätter mit Kopfzeilen an (mehrfach ausführbar). */
function setup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(TABLES).forEach(function (name) {
    var sh = ss.getSheetByName(name) || ss.insertSheet(name);
    var cols = TABLES[name];
    sh.getRange(1, 1, 1, cols.length).setValues([cols]).setFontWeight('bold');
    sh.setFrozenRows(1);
    // Alles als Text speichern: verhindert, dass Google Zeitstempel/Zahlen umdeutet.
    sh.getRange(1, 1, sh.getMaxRows(), cols.length).setNumberFormat('@');
  });
  var def = ss.getSheetByName('Tabelle1') || ss.getSheetByName('Sheet1');
  if (def && ss.getSheets().length > 3 && def.getLastRow() === 0) ss.deleteSheet(def);
  try { SpreadsheetApp.getUi().alert('Fertig: Tabellenblätter sessions, responses und events sind angelegt.'); } catch (e) {}
}

/** Fragt das Admin-Passwort ab und speichert nur einen gesalzenen Hash. */
function setAdminPassword() {
  var ui = SpreadsheetApp.getUi();
  var res = ui.prompt('Admin-Passwort setzen',
    'Mindestens 10 Zeichen. Es wird nur als Hash gespeichert und ist für admin.html nötig.',
    ui.ButtonSet.OK_CANCEL);
  if (res.getSelectedButton() !== ui.Button.OK) return;
  var pw = res.getResponseText();
  if (!pw || pw.length < 10) { ui.alert('Bitte mindestens 10 Zeichen verwenden.'); return; }
  var salt = Utilities.getUuid();
  PropertiesService.getScriptProperties().setProperties({
    ADMIN_SALT: salt,
    ADMIN_HASH: sha256_(salt + pw)
  });
  ui.alert('Admin-Passwort gespeichert.');
}

/* ------------------------------------------------------------------ Web-Endpunkte */

function doGet() {
  return ContentService.createTextOutput('Umfrage-Endpunkt aktiv.');
}

function doPost(e) {
  var body;
  try {
    body = JSON.parse((e && e.postData && e.postData.contents) || '');
  } catch (err) {
    return json_({ ok: false, error: 'bad_json' });
  }
  try {
    if (body.action === 'insert') return json_(insert_(body.items));
    if (body.action === 'read') return json_(read_(body.password));
    return json_({ ok: false, error: 'unknown_action' });
  } catch (err) {
    return json_({ ok: false, error: 'server_error', message: String(err && err.message || err) });
  }
}

/* ------------------------------------------------------------------ Schreiben (nur anhängen) */

function insert_(items) {
  if (!Array.isArray(items) || items.length === 0) return { ok: true, inserted: 0 };
  if (items.length > MAX_ITEMS_PER_REQUEST) return { ok: false, error: 'too_many_items' };

  // Validieren + normalisieren
  var byTable = {};
  var ids = [];
  for (var i = 0; i < items.length; i++) {
    var it = items[i];
    if (!it || !TABLES.hasOwnProperty(it.table) || !it.row || typeof it.row !== 'object') {
      return { ok: false, error: 'invalid_item', index: i };
    }
    var id = String(it.row.id || '');
    if (!/^[0-9a-f-]{36}$/i.test(id)) return { ok: false, error: 'invalid_id', index: i };
    if (it.table === 'sessions' && ['A', 'B'].indexOf(it.row.variant) < 0) {
      return { ok: false, error: 'invalid_variant', index: i };
    }
    if (it.table !== 'sessions' && !/^[0-9a-f-]{36}$/i.test(String(it.row.session_id || ''))) {
      return { ok: false, error: 'invalid_session', index: i };
    }
    (byTable[it.table] = byTable[it.table] || []).push(it.row);
    ids.push(it.table + ':' + id);
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    // Duplikate (erneut gesendete Datensätze) für 6 Stunden ausfiltern
    var cache = CacheService.getScriptCache();
    var seen = cache.getAll(ids) || {};
    var now = new Date().toISOString();
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var inserted = 0;
    var fresh = {};

    Object.keys(byTable).forEach(function (table) {
      var cols = TABLES[table];
      var rows = [];
      byTable[table].forEach(function (row) {
        var key = table + ':' + row.id;
        if (seen[key] || fresh[key]) return;
        fresh[key] = '1';
        rows.push(cols.map(function (c) {
          return c === 'received_at' ? now : cell_(row[c]);
        }));
      });
      if (!rows.length) return;
      var sh = ss.getSheetByName(table);
      if (!sh) { setup(); sh = ss.getSheetByName(table); }
      var start = sh.getLastRow() + 1;
      if (start + rows.length - 1 > sh.getMaxRows()) {
        sh.insertRowsAfter(sh.getMaxRows(), Math.max(rows.length, 500));
      }
      sh.getRange(start, 1, rows.length, cols.length).setNumberFormat('@').setValues(rows);
      inserted += rows.length;
    });
    if (Object.keys(fresh).length) cache.putAll(fresh, 21600);
    return { ok: true, inserted: inserted };
  } finally {
    lock.releaseLock();
  }
}

/** Wandelt einen Wert sicher in eine Zelle um (Objekte → JSON, Formel-Injektion verhindern). */
function cell_(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'object') v = JSON.stringify(v);
  var s = String(v);
  if (s.length > MAX_CELL_CHARS) s = s.slice(0, MAX_CELL_CHARS);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return s;
}

/* ------------------------------------------------------------------ Lesen (nur Admin) */

function read_(password) {
  var props = PropertiesService.getScriptProperties();
  var salt = props.getProperty('ADMIN_SALT');
  var hash = props.getProperty('ADMIN_HASH');
  if (!salt || !hash) return { ok: false, error: 'no_password_set' };

  var cache = CacheService.getScriptCache();
  var fails = Number(cache.get('read_fails') || 0);
  if (fails >= 10) return { ok: false, error: 'locked' };

  if (typeof password !== 'string' || sha256_(salt + password) !== hash) {
    cache.put('read_fails', String(fails + 1), 900);
    Utilities.sleep(800);
    return { ok: false, error: 'wrong_password' };
  }

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var out = {};
  Object.keys(TABLES).forEach(function (table) {
    var sh = ss.getSheetByName(table);
    out[table] = [];
    if (!sh || sh.getLastRow() < 2) return;
    var values = sh.getRange(1, 1, sh.getLastRow(), sh.getLastColumn()).getValues();
    var head = values[0];
    for (var r = 1; r < values.length; r++) {
      var o = {};
      for (var c = 0; c < head.length; c++) {
        var v = values[r][c];
        o[head[c]] = (v instanceof Date) ? v.toISOString() : v;
      }
      out[table].push(o);
    }
  });
  return { ok: true, tables: out, server_time: new Date().toISOString() };
}

/* ------------------------------------------------------------------ Hilfsfunktionen */

function sha256_(s) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8);
  return bytes.map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join('');
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
