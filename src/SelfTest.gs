function selfTest() {
  const results = [];
  const eq = (a, b) => {
    if (JSON.stringify(a) !== JSON.stringify(b)) throw Error('expected ' + JSON.stringify(b) + ' got ' + JSON.stringify(a));
  };
  const ok = x => {
    if (!x) throw Error('assertion failed');
  };
  const throws = (f, msg) => {
    let hit = false;
    try {
      f();
    } catch (e) {
      hit = e.message === msg;
    }
    ok(hit);
  };
  const test = (name, f) => {
    try {
      f();
      results.push({
        name,
        pass: true
      });
    } catch (e) {
      results.push({
        name,
        pass: false,
        error: e.message
      });
    }
  };
  const id = '00000000-0000-4000-8000-000000000101',
    tp = '00000000-0000-4000-8000-000000000001',
    ms = Date.parse('2026-12-12T14:00:00Z'),
    c = {
      ...Object.fromEntries(DEFAULTS.map(x => [x[0], x[1]])),
      excluded_station_ids: [],
      confirmed_super_plus_ids: [], unavailable_98_ids: [], base: 'e5', area: 'BE', tasks: [540,900]
    };
  const tpRow = {
    id: tp,
    externalId: id,
    status: 'open',
    brandName: 'Test',
    street: 'Teststraße 1',
    postcode: '00000',
    city: 'Teststadt',
    priceCents: 1749,
    isOpen24h: true
  };
  const tkRow = {
    id,
    isOpen: true,
    brand: 'Test',
    street: 'Teststraße',
    houseNumber: '1',
    postCode: '00000',
    place: 'Teststadt',
    price: 1.749
  };
  test('TP price units and canonical identity', () => {
    const a = tpParse_({
      count: 1,
      items: [tpRow]
    })[0];
    eq(a.id, id);
    eq(a.price, 1749);
    eq(euro_(a.price), 1.749);
  });
  test('TK units match TP', () => {
    const a = tkParse_({
      ok: true,
      stations: [tkRow]
    })[0];
    eq(a.id, id);
    eq(a.price, 1749);
  });
  test('TP without externalId namespaced', () => eq(tpParse_({
    count: 1,
    items: [{
      ...tpRow,
      externalId: null
    }]
  })[0].id, 'tp:' + tp));
  test('TP closed price not used', () => eq(tpParse_({
    count: 1,
    items: [{
      ...tpRow,
      status: 'closed'
    }]
  })[0].price, null));
  test('TK closed price not used', () => eq(tkParse_({
    ok: true,
    stations: [{
      ...tkRow,
      isOpen: false,
      price: false
    }]
  })[0].price, null));
  test('TP rejects truncation', () => throws(() => tpParse_({
    count: 2,
    items: [tpRow]
  }), 'TP_SCHEMA_OR_TRUNCATED'));
  test('TP ignores isolated wrong price unit', () => {
    const r = tpParse_({
      count: 1,
      items: [{
        ...tpRow,
        priceCents: 1.749
      }]
    })[0];
    eq(r.price, null);
    eq(r.price_issue, 'INVALID_PRICE');
  });
  test('TK rejects invalid response', () => throws(() => tkParse_({
    ok: false
  }), 'TK_REJECTED'));
  test('Duplicate canonical ID rejected', () => throws(() => tpParse_({
    count: 2,
    items: [tpRow, {
      ...tpRow,
      id: id
    }]
  }), 'DUPLICATE_STATION'));
  test('24h, weekend and holiday', () => {
    const s = {
      hours: hours_({
        isOpen24h: true
      }),
      hours_checked: ms,
      full24: true
    };
    eq(usableHours_(s, '2026-12-25', 1260, 1335, ms), 1440);
  });
  test('weekday split and closing buffer', () => {
    const h = hours_({
      openingHours: [{
        text: 'Mo-Fr',
        start: '06:00:00',
        end: '20:00:00'
      }, {
        text: 'Sa, So',
        start: '08:00:00',
        end: '18:00:00'
      }]
    });
    eq(closeFor_(h, '2026-12-14', 1140, 1215), null);
    eq(closeFor_(h, '2026-12-14', 1125, 1200), 1200);
    eq(closeFor_(h, '2026-12-12', 1140, 1155), null);
  });
  test('overnight opening carries into next day', () => {
    const h = hours_({
      openingHours: [{
        days: ['fri'],
        times: [{
          open: '22:00',
          close: '02:00'
        }]
      }]
    });
    eq(closeFor_(h, '2026-12-12', 60, 120), 120);
    eq(closeFor_(h, '2026-12-12', 120, 135), null);
  });
  test('split shifts do not bridge closure', () => {
    const h = hours_({
      openingHours: [{
        days: ['sat'],
        times: [{
          open: '08:00',
          close: '12:00'
        }, {
          open: '13:00',
          close: '20:00'
        }]
      }]
    });
    eq(closeFor_(h, '2026-12-12', 690, 810), null);
  });
  test('unknown hours never confirmed', () => eq(closeFor_(hours_({
    openingHours: {}
  }), '2026-12-12', 900, 975), null));
  test('stale hours excluded', () => eq(usableHours_({
    hours: hours_({
      isOpen24h: true
    }),
    hours_checked: ms - 8 * 86400000,
    full24: true
  }, '2026-12-12', 900, 975, ms), null));
  test('temporary closure override', () => {
    const o = parseOverride_('12.12.2026, 14:00:00 - 12.12.2026, 18:00:00: geschlossen');
    ok(o.closed);
    eq(usableHours_({
      hours: hours_({
        isOpen24h: true
      }),
      hours_checked: ms,
      full24: true,
      overrides: [o]
    }, '2026-12-12', 900, 975, ms), null);
  });
  test('TK detail schema and regular hours', () => {
    const s = tkDetail_({
      ok: true,
      station: {
        id,
        wholeDay: false,
        openingTimes: [{
          text: 'Mo-So',
          start: '06:00:00',
          end: '22:00:00'
        }],
        overrides: []
      }
    }, id);
    eq(closeFor_(s.hours, '2026-12-12', 1200, 1275), 1320);
  });
  test('unknown special hours fail closed', () => {
    const s = tkDetail_({
      ok: true,
      station: {
        id,
        wholeDay: true,
        overrides: ['unknown holiday']
      }
    }, id);
    eq(usableHours_({
      ...s,
      hours_checked: ms
    }, '2026-12-12', 900, 975, ms), null);
  });
  test('Saxony holiday calendar and moveable dates', () => {
    eq(easter_(2027), '2027-03-28');
    ok(holiday_('2027-03-26'));
    ok(holiday_('2023-11-22','SN'));
    ok(holiday_('2026-11-18','SN'));
    ok(!holiday_('2026-12-24'));
  });
  test('Berlin summer/winter and DST repeated hour', () => {
    eq(local_(Date.parse('2026-07-12T15:00:00Z')).minute, 1020);
    eq(local_(ms).minute, 900);
    const a = Date.parse('2026-10-25T00:15:00Z'),
      b = a + 3600000;
    eq(local_(a).minute, local_(b).minute);
    ok(Math.floor(a / TM.step) !== Math.floor(b / TM.step));
  });
  test('15 minute backoff on normal 429', () => {
    const e = new Error('HTTP_429');
    e.retry = '60';
    eq(delay_(e, 1, ms) - ms, 900000);
  });
  test('Retry-After HTTP date respected', () => {
    const e = new Error('HTTP_429');
    e.retry = new Date(ms + 7200000).toUTCString();
    eq(delay_(e, 1, ms), ms + 7200000);
  });
  test('failover, cooldown and recovery', () => {
    const ctl = {
        fail: {}
      },
      calls = [],
      fetch = n => {
        calls.push(n);
        if (n === 'tankpuls') fail_('HTTP_429');
        return [{
          id,
          open: true,
          price: 1749
        }];
      };
    eq(chooseProvider_(c, ctl, ms, fetch, true).name, 'tankerkoenig');
    eq(calls, ['tankpuls', 'tankerkoenig']);
    calls.length = 0;
    eq(chooseProvider_(c, ctl, ms + 1000, fetch, true).name, 'tankerkoenig');
    eq(calls, ['tankerkoenig']);
    eq(chooseProvider_(c, ctl, ms + 900000, n => [{
      id,
      open: true,
      price: 1749
    }], true).name, 'tankpuls');
  });
  test('no fallback without permission/key', () => {
    const ctl = {
      fail: {}
    };
    eq(chooseProvider_(c, ctl, ms, () => fail_('HTTP_429'), false).name, null);
  });
  test('all providers fail safely', () => {
    const r = chooseProvider_(c, {
      fail: {}
    }, ms, () => fail_('FETCH_ERROR'), true);
    eq(r.name, null);
    eq(r.stations, []);
  });
  test('station metadata persisted across provider change', () => {
    const m = updateStations_(new Map(), tpParse_({
      count: 1,
      items: [tpRow]
    }), ms);
    updateStations_(m, tkParse_({
      ok: true,
      stations: [tkRow]
    }), ms + 1000);
    eq(m.size, 1);
    eq(m.get(id).hours_checked, ms);
    ok(m.get(id).full24);
  });
  test('source mismatch checks common prices and identity', () => {
    const a = {
        provider: 'tankpuls',
        ms,
        prices: {
          a: 1700,
          b: 1710,
          c: 1720
        }
      },
      b = {
        provider: 'tankerkoenig',
        ms: ms + 900000,
        prices: {
          a: 1700,
          b: 1710,
          c: 1720
        }
      };
    ok(!sourceDiff_(a, b));
    ok(sourceDiff_(a, {
      ...b,
      prices: {
        a: 1740,
        b: 1750,
        c: 1760
      }
    }));
    ok(sourceDiff_(a, {
      ...b,
      prices: {
        d: 1700
      }
    }));
  });
  test('future window excludes short cheap spike', () => {
    const m = new Map();
    for (let t = 900; t < 1020; t += 15) m.set(t, {
      mid: t === 945 ? 1900 : 1700,
      upper: t === 945 ? 1900 : 1700,
      n: 4
    });
    const w = bestWindow_(m, 0, 900, 1020, () => 1320);
    eq(w.t, 960);
  });
  test('closing before projected minimum excludes station', () => {
    const m = new Map();
    for (let t = 1140; t < 1320; t += 15) m.set(t, {
      mid: t < 1200 ? 1750 : 1700,
      upper: t < 1200 ? 1750 : 1700,
      n: 4
    });
    const w = bestWindow_(m, 0, 1140, 1320, (a, b) => b <= 1215 ? 1215 : null);
    eq(w.t, 1140);
  });
  test('no forecasts on incomplete data', () => {
    const r = build_(c, [], [], ms, ms, {fail:{}}, [], []).state;
    eq(r.station_plan.days_ahead, []);
    ok(r.quality.flags.includes('STALE'));
  });
  test('configuration offset is not part of E5 price', () => {
    const r = row_(ms, 'tankpuls', [{
      id,
      open: true,
      price: 1749
    }], [], c);
    eq(JSON.parse(r[9])[id], 1749);
  });
  function daysFixture(change = false) {
    const out = [];
    for (let i = 0; i < 8; i++) {
      const day = addDay_('2026-12-12', i - 8),
        slots = new Map();
      for (let s = 420; s < 1320; s += 15) {
        const level = 1750 + i * 2,
          p = level + (change && i >= 6 ? s < 720 ? -30 : 30 : s < 720 ? 30 : -30);
        slots.set(s, {
          p10: p,
          open: 3,
          prices: {
            [id]: p,
            a: p + 10,
            b: p + 20
          }
        });
      }
      out.push({
        day,
        slots,
        level: med_([...slots.values()].map(x => x.p10))
      });
    }
    return out;
  }
  test('pure level trend does not trigger profile reset', () => {
    const r = adaptive_(daysFixture(), null, '2026-12-12');
    ok(!r.reset);
    eq(r.train.length, 7);
  });
  test('persistent pattern change automatically resets', () => {
    const r = adaptive_(daysFixture(true), null, '2026-12-12');
    ok(r.reset);
    eq(r.since, '2026-12-10');
    eq(r.train.length, 2);
  });
  test('matched station trend ignores population shifts', () => {
    const d = daysFixture();
    eq(trend_(d), 2);
  });
  test('chronological evaluation returns observed error', () => {
    const r = diagnostic_(daysFixture());
    ok(r.n > 0);
    ok(r.mae_ct !== null);
    ok(r.naive_mae_ct !== null);
  });
  test('full station forecast selects actual eligible station', () => {
    const ds = daysFixture(),
      s = {
        id,
        name: 'A',
        address: 'Teststraße 1, Teststadt',
        open: true,
        price: 1700,
        hours: hours_({
          isOpen24h: true
        }),
        hours_checked: ms,
        full24: true
      };
    const p = plan_([{
      day: '2026-12-12',
      ms,
      slot: 900,
      prices: {
        [id]: 1700
      }
    }], ds.slice(-7), [s], c, ms, true);
    eq(p.days_ahead.length, 7);
    ok(p.days_ahead[0].options.length);
    const opt = p.days_ahead[0].options[0];
    eq(p.directory[opt.ref].address, s.address);
    ok(opt.window[0] >= '15:30');
  });
  test('excluded station never recommended', () => {
    const s = {
      id,
      name: 'A',
      address: 'Test',
      open: true,
      price: 1700,
      hours: hours_({
        isOpen24h: true
      }),
      hours_checked: ms,
      full24: true
    };
    const p = plan_([], daysFixture(), [s], {
      ...c,
      excluded_station_ids: [id]
    }, ms, true);
    eq(p.current, []);
    ok(p.days_ahead.every(x => !x.options.length));
  });
  test('spreadsheet formula injection guard', () => eq(safe_('=IMPORTXML("x")'), "'=IMPORTXML(\"x\")"));
  test('late externalId resolves alias without duplicate history', () => {
    const old = tpParse_({
      count: 1,
      items: [{
        ...tpRow,
        externalId: null
      }]
    });
    const m = updateStations_(new Map(), old, ms);
    updateStations_(m, tpParse_({
      count: 1,
      items: [tpRow]
    }), ms + 1);
    eq(m.size, 1);
    eq(canonicalize_(m, old)[0].id, id);
    eq(mapHistorical_([{
      prices: {
        ['tp:' + tp]: 1749
      }
    }], m)[0].prices, {
      [id]: 1749
    });
  });
  test('holiday and Christmas Eve non-24h require verification', () => {
    const s = {
      hours: hours_({
        openingHours: [{
          text: 'Mo-So',
          start: '06:00:00',
          end: '22:00:00'
        }]
      }),
      hours_checked: ms,
      full24: false
    };
    eq(usableHours_(s, '2026-12-24', 900, 975, ms), null);
    eq(usableHours_(s, '2026-12-25', 900, 975, ms), null);
  });
  test('repeat throttling increases cooldown', () => eq(delay_(new Error('HTTP_429'), 3, ms) - ms, 3600000));
  test('cross-sectional outlier ignored, uniform jump kept', () => {
    const a = [1740, 1750, 1760, 1770, 1780, 850].map(price => ({
      open: true,
      price
    }));
    eq(screenPrices_(a, ms)[5].price, null);
    ok(screenPrices_(a.slice(0, 5).map(x => ({
      ...x,
      price: x.price + 500
    })), ms).every(x => x.price !== null));
  });
  test('future price timestamp excluded', () => eq(screenPrices_([{
    open: true,
    price: 1749,
    price_ts: iso_(ms + 600000)
  }], ms)[0].price, null));
  test('confirmed fuel option preferred at near-equal price', () => eq(rankOptions_([{
    id: 'a',
    score: 1749,
    confirmed: false
  }, {
    id: 'b',
    score: 1752,
    confirmed: true
  }])[0].id, 'b'));
  test('window holdout uses only observations before decision', () => {
    const rows = [{ms,day: '2026-12-12'}, {ms: ms + 840000,day: '2026-12-12'}];
    eq(knownAt_(rows, ms).length,1);
    eq(knownAt_(rows, ms)[0].ms,ms);
  });
  const failures = results.filter(x => !x.pass);
  console.log(JSON.stringify({
    passed: results.length - failures.length,
    total: results.length,
    failures
  }));
  if (failures.length) throw Error('SELF_TEST_FAILED');
  return results;
}
