'use strict';

const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {
  combined
} = require('../scripts/build');
const iso = ms => new Date(ms).toISOString();
const fmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Berlin',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23'
});
const Utilities = {
  formatDate(date, zone, pat) {
    assert.equal(zone, 'Europe/Berlin');
    const a = Object.fromEntries(fmt.formatToParts(date).map(x => [x.type, x.value]));
    const out = {
      'yyyy-MM-dd': [a.year, a.month, a.day].join('-'),
      H: a.hour,
      m: a.minute,
      'dd.MM.yyyy HH:mm': a.day + '.' + a.month + '.' + a.year + ' ' + a.hour + ':' + a.minute
    };
    if (!out[pat]) throw Error('Unsupported format ' + pat);
    return out[pat];
  }
};
const id = i => '00000000-0000-4000-8000-' + String(i).padStart(12, '0');
const loc = {
  TM_LAT: '52.5186',
  TM_LNG: '13.374',
  TM_STATE: 'BE'
};

function makeEnv(bundle = false) {
  const f = {
    now: Date.parse('2026-12-10T13:45:00Z'),
    files: [],
    messages: [],
    props: {
      ...loc
    },
    requests: [],
    calls: [],
    triggers: [],
    books: [],
    count: 6,
    status: 200,
    tk: 200,
    region: 200,
    price: 1749,
    driveError: false,
    locked: false,
    quota: 99,
    fail: '',
    latency: 0
  };
  class Clock extends Date {
    constructor(...args) {
      super(...(args.length ? args : [f.now]));
    }
    static now() {
      return f.now;
    }
  }
  class Range {
    constructor(sh, r, c, n, m) {
      Object.assign(this, {
        sh,
        r,
        c,
        n,
        m
      });
    }
    getValues() {
      return Array.from({
        length: this.n
      }, (_, i) => Array.from({
        length: this.m
      }, (_, j) => this.sh.rows[this.r - 1 + i]?.[this.c - 1 + j] ?? ''));
    }
    getValue() {
      return this.getValues()[0][0];
    }
    setValue(v) {
      return this.setValues([[v]]);
    }
    setValues(rows) {
      assert.equal(rows.length, this.n);
      if (f.fail === this.sh.name + ':' + this.r) {
        f.fail = '';
        throw Error('SIMULATED');
      }
      rows.forEach((row, i) => {
        assert.equal(row.length, this.m);
        const dst = this.sh.rows[this.r + i - 1] ??= [];
        row.forEach((v, j) => {
          if (typeof v === 'string') assert.ok(v.length <= 50000);
          dst[this.c + j - 1] = v;
        });
      });
      return this;
    }
    clearContent() {
      this.sh.rows.splice(this.r - 1, this.n);
      return this;
    }
    setNumberFormat(pattern) {
      for (let i=0; i<this.n; i++) for (let j=0; j<this.m; j++)
        this.sh.formats.set([this.r+i, this.c+j].join(','), pattern);
      return this;
    }
    setVerticalAlignment() {
      return this;
    }
    setWrap() {
      return this;
    }
    setBackground() {
      return this;
    }
    setFontColor() {
      return this;
    }
    setFontFamily() {
      return this;
    }
    setFontWeight() {
      return this;
    }
    setFontSize() {
      return this;
    }
  }
  class Sheet {
    constructor(name) {
      this.name = name;
      this.rows = [];
      this.formats = new Map();
      this.max = 1000;
    }
    // Simulated UI input. Model exactly the ISO date coercion needed for Config.
    enter(r, c, value) {
      if (this.formats.get([r,c].join(',')) !== '@' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
        const utc = Date.parse(value + 'T00:00:00Z');
        const offset = Number(Utilities.formatDate(new Date(utc),'Europe/Berlin','H'));
        value = new Date(utc - offset * 3600000);
      }
      this.getRange(r,c).setValue(value);
    }
    setName(n) {
      this.name = n;
      return this;
    }
    getRange(r, c, n = 1, m = 1) {
      if (typeof r === 'string') {
        const match = /^([A-Z])(\d+)$/.exec(r);
        if (!match) return new Range(this, 1, 1, 1, 1);
        c = match[1].charCodeAt(0) - 64;
        r = Number(match[2]);
      }
      return new Range(this, r, c, n, m);
    }
    getLastRow() {
      return this.rows.length;
    }
    getLastColumn() {
      return Math.max(0, ...this.rows.map(r => r?.length || 0));
    }
    setFrozenRows() {}
    setHiddenGridlines() {}
    setColumnWidth() {}
    setRowHeights() {}
    getMaxRows() {
      return this.max;
    }
    insertRowsAfter(n, m) {
      this.max += m;
    }
    deleteRows(start, count) {
      this.rows.splice(start - 1, count);
      this.max -= count;
    }
  }
  function book() {
    const n = f.books.length,
      sheets = [new Sheet('Sheet1')];
    const ss = {
      getId: () => 'sheet-' + n,
      getUrl: () => 'https://example.invalid/sheet-' + n,
      getSheets: () => sheets,
      getSheetByName: name => sheets.find(sh => sh.name === name),
      insertSheet(name, i = sheets.length) {
        const sh = new Sheet(name);
        sheets.splice(i, 0, sh);
        return sh;
      },
      setSpreadsheetTimeZone(v) {
        assert.equal(v, 'Europe/Berlin');
      },
      setActiveSheet() {}
    };
    f.books.push(ss);
    return ss;
  }
  const main = book(),
    sheet = n => main.getSheetByName(n);
  const props = {
    getProperty: k => f.props[k] ?? null,
    getProperties: () => ({
      ...f.props
    }),
    setProperty(k, v) {
      f.props[k] = String(v);
      return this;
    }
  };
  function file(name, value) {
    const n = f.files.length;
    const o = {
      value,
      getId: () => 'file-' + n,
      getUrl: () => 'https://example.invalid/file-' + n,
      isTrashed: () => !!f.trashed,
      getSharingAccess: () => f.sharing || 'PRIVATE',
      setContent(v) {
        if (f.driveError) throw Error('secret URL');
        o.value = v;
      }
    };
    f.files.push(o);
    return o;
  }
  function stations() {
    return Array.from({
      length: f.count
    }, (_, i) => ({
      id: id(i + 1),
      externalId: id(i + 101),
      name: 'Station ' + (i + 1),
      street: 'Musterweg ' + (i + 1),
      postcode: '00000',
      city: 'Beispielstadt',
      status: 'open',
      priceCents: f.price + i * 10,
      isOpen24h: true,
      distanceM: 500 + i * 300,
      priceTs: iso(f.now - 100000),
      lastSeenAt: iso(f.now - 300000),
      state: 'BE',
      ...f.mutate?.(i)
    }));
  }
  function fetch(url, opt) {
    f.requests.push({
      url,
      opt
    });
    f.now += f.latency;
    let data,
      status,
      headers = {};
    if (url.includes('list.php')) {
      status = f.tk;
      data = {
        ok: true,
        stations: stations().map(s => ({
          id: s.externalId,
          isOpen: s.status === 'open',
          price: s.priceCents / 1000,
          street: s.street,
          brand: s.name,
          place: s.city
        }))
      };
    } else if (url.includes('detail.php')) {
      status = f.tk;
      data = {
        ok: true,
        station: {
          id: new URL(url).searchParams.get('id'),
          wholeDay: true,
          ...f.detail
        }
      };
    } else if (url.includes('history/nuts/')) {
      status = f.region;
      headers = {
        'retry-after': '7200'
      };
      data = {
        code: 'DE300',
        granularity: 'hour',
        items: []
      };
    } else if (url.includes('/history/')) {
      status = f.historyCode || 200;
      data = {
        count: 1,
        since: iso(f.now - 28 * 86400000),
        items: [{
          validFrom: iso(f.now - 12 * 86400000),
          validTo: null,
          fuel: 'e5',
          priceCents: 1749
        }]
      };
    } else {
      status = f.status;
      data = {
        count: f.count,
        items: stations()
      };
    }
    return {
      getResponseCode: () => status,
      getAllHeaders: () => headers,
      getContentText: () => JSON.stringify(data)
    };
  }
  const ctx = vm.createContext({
    Date: Clock,
    Utilities,
    console: {
      log: v => f.calls.push(v)
    },
    LockService: {
      getScriptLock: () => ({
        tryLock: () => !f.locked,
        releaseLock() {
          f.calls.push('unlock');
        }
      })
    },
    PropertiesService: {
      getScriptProperties: () => props
    },
    SpreadsheetApp: {
      getActiveSpreadsheet: () => main,
      create: book,
      flush() {
        f.calls.push('flush');
      },
      openById: id => f.books.find(s => s.getId() === id)
    },
    DriveApp: {
      Access: {
        PRIVATE: 'PRIVATE'
      },
      createFile: file,
      getFileById: id => f.files.find(s => s.getId() === id)
    },
    MimeType: {
      PLAIN_TEXT: 'text/plain'
    },
    UrlFetchApp: {
      fetch
    },
    MailApp: {
      getRemainingDailyQuota: () => f.quota,
      sendEmail(...args) {
        f.messages.push(args);
      }
    },
    ScriptApp: {
      getProjectTriggers: () => [...f.triggers],
      deleteTrigger: t => f.triggers.splice(f.triggers.indexOf(t), 1),
      newTrigger: name => ({
        timeBased: () => ({
          everyMinutes: n => ({
            create() {
              f.triggers.push({
                getHandlerFunction: () => name,
                n
              });
            }
          })
        })
      })
    }
  });
  vm.runInContext(bundle ? fs.readFileSync(path.join(__dirname, '../dist/Tankmonitor.gs'), 'utf8') : combined, ctx);
  const invoke = (name, ...args) => ctx[name](...args);
  const run = expr => vm.runInContext(expr, ctx);
  const config = settings => ctx.parseConfig_(settings || {}, f.props);
  const set = (name, v) => {
    sheet('Config').rows.find(r => r[0] === name)[1] = v;
  };
  const tick = (minutes = 15) => {
    f.now += minutes * 60000;
    invoke('collect');
  };
  const state = () => JSON.parse(sheet('State').rows[0][0]);
  const ctl = () => JSON.parse(sheet('Control').rows[1][0]);
  return {
    f,
    ctx,
    invoke,
    run,
    config,
    set,
    tick,
    sheet,
    state,
    ctl,
    stations
  };
}

function prepared() {
  const e = makeEnv(true);
  e.invoke('setup');
  return e;
}

function series(e, count = 6, days = 28, formula, settings = {}) {
  const {
    f,
    ctx: g,
    config,
    stations
  } = e;
  f.count = count;
  const c = config(settings);
  c.generation = 1;
  const now = f.now,
    live = stations();
  const m = g.updateStations_(new Map(), g.tpParse_({
    count,
    items: live
  }), now);
  const current = [...m.values()];
  const rows = [];
  for (let k = days * 96; k >= 0; k--) {
    const ms = now - 900000 * k,
      {
        day,
        slot
      } = g.local_(ms);
    const prices = Object.fromEntries(current.map((s, i) => [s.id, formula ? formula(day, slot, i, k) : 1749 + i * 3 + (slot < 720 ? 0 : slot < 1080 ? 50 : 20)]));
    for (const s of current) if (!k) s.price = prices[s.id];
    rows.push({
      bucket: Math.floor(ms / 900000),
      ms,
      day,
      slot,
      provider: 'tankpuls',
      status: 'OK',
      open: count,
      prices,
      p10: g.q_(Object.values(prices), .1)
    });
  }
  return {
    c,
    rows,
    live: current,
    now,
    delivery: g.nextDelivery_(now, c)
  };
}
module.exports = {
  makeEnv,
  prepared,
  series,
  loc,
  id,
  iso
};
