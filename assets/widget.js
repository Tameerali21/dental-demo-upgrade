/* Nora — "Never Miss a Customer" demo chat engine (dental edition).
   100% client-side. No network calls, no tracking. Works from file:// .
   Test hooks: ?fast=1 skips delays; window.__maya exposes state + send(). */
(function () {
  'use strict';

  var qs = new URLSearchParams(location.search);
  var FAST = qs.get('fast') === '1';

  /* ---------- business profile (personalizable via ?biz= etc.) ---------- */
  var BIZ = {
    name:    qs.get('biz')     || 'Bright Smile Dental Studio',
    tagline: qs.get('tagline') || 'Family & Cosmetic Dentistry',
    city:    qs.get('city')    || 'Austin, TX',
    address: qs.get('addr') || qs.get('address') || '4210 N Lamar Blvd, Austin, TX 78756',
    phone:   qs.get('phone')   || '(512) 555-0182',
    host: 'Nora'
  };
  // short ref prefix from the name's initials, e.g. "Bright Smile" -> "BS", "Rose & Rye" -> "RR"
  BIZ.refPrefix = (BIZ.name.split(/\s+/).map(function (w) { return w.charAt(0); }).filter(function (c) { return /[A-Za-z]/.test(c); }).join('').slice(0, 2).toUpperCase()) || 'BS';

  /* apply personalization to the page */
  function personalize() {
    document.querySelectorAll('[data-biz="name"]').forEach(function (el) { el.textContent = BIZ.name; });
    document.querySelectorAll('[data-biz="tagline"]').forEach(function (el) { el.textContent = BIZ.tagline; });
    document.querySelectorAll('[data-biz="city"]').forEach(function (el) { el.textContent = BIZ.city; });
    document.querySelectorAll('[data-biz="address"]').forEach(function (el) { el.textContent = BIZ.address; });
    document.querySelectorAll('[data-biz="phone"]').forEach(function (el) { el.textContent = BIZ.phone; });
    /* tap-to-call must dial the personalized number, not the hardcoded default (QA fix 2026-10-15: href stayed tel:+15125550182 while text showed the clinic's own number) */
    /* tap-to-call must dial the personalized number, not the hardcoded default (QA fix 2026-10-15: href stayed tel:+15125550182 while text showed the clinic's own number).
       digits-and-plus-only in the href so a hostile ?phone= param can't smuggle markup/JS. */
    document.querySelectorAll('#call-cta, a[data-biz="phone"]').forEach(function (el) { el.setAttribute('href', 'tel:' + String(BIZ.phone).replace(/[^+\d]/g, '')); });
    document.querySelectorAll('[data-biz="host"]').forEach(function (el) { el.textContent = BIZ.host; });
    document.querySelectorAll('[data-biz="host-initial"]').forEach(function (el) { el.textContent = BIZ.host.charAt(0); });
    /* addr-card heading (fleet pattern: explicit id binding, mirrors hvac/legal) */
    var ab = document.getElementById('addr-biz');
    if (ab) ab.textContent = BIZ.name;
    document.title = BIZ.name + ' — ' + BIZ.tagline + ' | ' + BIZ.city;
  }
  /* ---------- deep personalization: ?services= ?hours= ----------
     services: pipe-separated REAL service names -> rendered into the services grid (max 8).
     hours: pipe-separated "Day(s): time" pairs -> rendered into the hours table (max 6).
     Graceful fallback: the page keeps its built-in fictional content when a param is absent. */
  function dpEsc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function deepPersonalize() {
    var svc = qs.get('services');
    if (svc) {
      var items = svc.split('|').map(function (s) { return s.trim(); }).filter(function (s) { return s; }).slice(0, 8);
      var grid = document.querySelector('#services .menu-grid, #menu .menu-grid, #rooms .menu-grid, #practice .menu-grid, #services .cards');
      if (grid && items.length) {
        var isCards = grid.classList.contains('cards');
        grid.innerHTML = items.map(function (name) {
          var n = dpEsc(name);
          if (isCards) {
            return '<div class="card"><div class="ico">&#10003;</div><h3>' + n + '</h3>' +
              '<p>Offered at ' + dpEsc(BIZ.name) + ' &mdash; chat below for details &amp; pricing.</p></div>';
          }
          return '<div class="menu-card"><div class="cat">Service</div><h3>' + n + '</h3>' +
            '<p>Offered at ' + dpEsc(BIZ.name) + ' &mdash; ask ' + dpEsc(BIZ.host) + ' below for details &amp; pricing.</p></div>';
        }).join('');
      }
    }
    var hrs = qs.get('hours');
    if (hrs) {
      var rows = hrs.split('|').map(function (s) { return s.trim(); }).filter(function (s) { return s; }).slice(0, 6);
      var table = document.querySelector('table.hours') || document.querySelector('#visit table');
      if (table && rows.length) {
        var chatCell = null;
        Array.prototype.forEach.call(table.rows, function (r) {
          if (/chat/i.test(r.textContent) && r.cells[1]) chatCell = r.cells[1].innerHTML;
        });
        var html = rows.map(function (r) {
          var i = r.indexOf(':');
          var day = (i > 0 ? r.slice(0, i) : r).trim();
          var time = (i > 0 ? r.slice(i + 1) : '').trim();
          return '<tr><td>' + dpEsc(day) + '</td><td>' + dpEsc(time) + '</td></tr>';
        }).join('');
        if (chatCell) html += '<tr><td>Chat with ' + dpEsc(BIZ.host) + '</td><td>' + chatCell + '</td></tr>';
        table.innerHTML = html;
      }
    }
  }


  /* ---------- leads (localStorage only) ---------- */
  var LEAD_KEY = 'nmc_dental_leads';
  var leads = [];
  try { leads = JSON.parse(localStorage.getItem(LEAD_KEY) || '[]'); } catch (e) { leads = []; }
  function saveLead(l) {
    l.at = new Date().toISOString(); l.biz = BIZ.name;
    leads.push(l);
    try { localStorage.setItem(LEAD_KEY, JSON.stringify(leads)); } catch (e) {}
    renderInbox(); /* keep the prospect-visible inbox panel live */
  }

  /* ---------- captured-leads inbox preview (prospect-visible panel) ----------
     The after-hours card promises "Saved to your dashboard" — this panel makes
     that claim visible on the page. Reads localStorage only, everything escaped. */
  var inboxEls = null;
  function inboxDom() {
    if (!inboxEls) {
      var p = document.getElementById('inbox-panel'),
          l = document.getElementById('inbox-list'),
          t = document.getElementById('inbox-toggle'),
          c = document.getElementById('inbox-count');
      if (!p || !l || !t) return null;
      inboxEls = { panel: p, list: l, toggle: t, count: c };
    }
    return inboxEls;
  }
  function fmtLeadTime(iso) {
    try {
      var d = new Date(iso);
      if (isNaN(d.getTime())) return iso || '';
      return d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
    } catch (e) { return iso || ''; }
  }
  function renderInbox() {
    var dom = inboxDom();
    if (!dom) return;
    if (dom.count) dom.count.textContent = String(leads.length);
    if (!leads.length) {
      dom.list.innerHTML = '<div class="inbox-empty"><b>No leads yet</b> &mdash; try the &#127769; 11:42 PM after-hours flow in the chat &mdash; the captured lead will appear right here.</div>';
      return;
    }
    dom.list.innerHTML = leads.slice().reverse().map(function (l) {
      var when = l.at
        ? '<time datetime="' + escapeHtml(l.at) + '">' + escapeHtml(fmtLeadTime(l.at)) + '</time>'
        : '&mdash;';
      var detail = (l.details && l.details !== '\u2014' && l.details !== '-')
        ? '<div class="lead-detail">&ldquo;' + escapeHtml(l.details) + '&rdquo;</div>'
        : '';
      return '<div class="lead-row">' +
        '<span class="lead-name">' + escapeHtml(l.name || '\u2014') + '</span>' +
        '<span class="lead-tag">' + escapeHtml(l.topic || 'Lead') + '</span>' +
        '<span class="lead-phone">' + escapeHtml(l.phone || '\u2014') + '</span>' +
        '<span class="lead-src">' + escapeHtml(l.source || '') + '</span>' +
        '<div class="lead-when">Captured ' + when + '</div>' +
        detail +
        '</div>';
    }).join('');
  }

  /* ---------- dom ---------- */
  var panel, msgs, chipsBox, input, bubble, unread, closeBtn;
  var opened = false, autoOpened = false, greeted = false;

  /* conversation state */
  var S = {
    mode: 'idle',          // idle | booking | afterhours | review | quiz | prepquiz | familyquiz | emergencyquiz | sensitivityquiz | implantquiz | gumquiz | nightguardquiz | veneerquiz
    step: 0,
    booking: {},
    ah: {},
    quiz: {},
    prepquiz: {},
    familyquiz: {},
    emergencyquiz: {},
    sensitivityquiz: {},
    implantquiz: {},
    gumquiz: {},
    nightguardquiz: {},
    veneerquiz: {},
    seniorquiz: {},
    secondopinionquiz: {},
    lastTopic: null
  };

  function $(id) { return document.getElementById(id); }

  function delay(ms) {
    return new Promise(function (res) { setTimeout(res, FAST ? 0 : ms); });
  }

  function scrollDown() { msgs.scrollTop = msgs.scrollHeight; }

  function el(tag, cls, html) {
    var d = document.createElement(tag);
    if (cls) d.className = cls;
    if (html !== undefined) d.innerHTML = html;
    return d;
  }

  /* ---------- rendering ---------- */
  function addUser(text) {
    var row = el('div', 'mrow user');
    row.appendChild(el('div', 'bubble', escapeHtml(text)));
    msgs.appendChild(row); scrollDown();
  }

  function addBot(html, opts) {
    var row = el('div', 'mrow bot');
    row.appendChild(el('div', 'mavatar', BIZ.host.charAt(0)));
    var b = el('div', 'bubble', html);
    row.appendChild(b);
    msgs.appendChild(row);
    if (opts && opts.notice) b.classList.add('notice');
    scrollDown();
    return b;
  }

  function addNotice(html) {
    var row = el('div', 'mrow bot');
    row.appendChild(el('div', 'notice', html));
    row.style.maxWidth = '100%';
    msgs.appendChild(row); scrollDown();
  }

  function addDashCard(rows) {
    var row = el('div', 'mrow bot');
    var card = el('div', 'dashcard');
    card.appendChild(el('div', 'dl-head', '&#128203; Saved to your dashboard'));
    rows.forEach(function (r) {
      card.appendChild(el('div', 'dl-row', '<span>' + r[0] + ':</span> <b>' + escapeHtml(r[1]) + '</b>'));
    });
    row.appendChild(card);
    row.style.maxWidth = '100%';
    msgs.appendChild(row); scrollDown();
  }

  function showTyping() {
    var row = el('div', 'mrow bot', '');
    row.id = 'maya-typing-row';
    row.appendChild(el('div', 'mavatar', BIZ.host.charAt(0)));
    var b = el('div', 'bubble typing', '<i></i><i></i><i></i>');
    row.appendChild(b);
    msgs.appendChild(row); scrollDown();
  }
  function hideTyping() {
    var t = $('maya-typing-row');
    if (t) t.remove();
  }

  function setChips(list) {
    chipsBox.innerHTML = '';
    (list || []).forEach(function (c) {
      var btn = el('button', 'chip', c.label);
      btn.type = 'button';
      btn.addEventListener('click', function () { userSays(c.value || c.label, c.silent); });
      chipsBox.appendChild(btn);
    });
    scrollDown();
  }

  function showStars() {
    chipsBox.innerHTML = '';
    var wrap = el('div', 'stars-row');
    for (var i = 1; i <= 5; i++) {
      (function (n) {
        var s = el('button', 'star-btn', '&#11088;');
        s.type = 'button';
        s.setAttribute('aria-label', n + ' star' + (n > 1 ? 's' : ''));
        s.addEventListener('click', function () { pickStars(n); });
        wrap.appendChild(s);
      })(i);
    }
    chipsBox.appendChild(wrap);
    scrollDown();
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* ---------- tap-to-call helper (fleet standard, 2026-10-16) ----------
     href is digits-and-plus-only (XSS-safe even from a hostile ?phone= param);
     the visible text reuses the normal phone escaping. */
  function callLinkHtml() {
    var href = 'tel:' + String(BIZ.phone).replace(/[^+\d]/g, '');
    return '<a class="call-link" href="' + escapeHtml(href) + '">&#128222; Call ' + escapeHtml(BIZ.phone) + '</a>';
  }

  /* ---------- bot speech ---------- */
  function say(html, chips, opts) {
    showTyping();
    var wait = Math.min(700 + html.length * 6, 1900);
    return delay(wait).then(function () {
      hideTyping();
      addBot(html);
      setChips(chips);
    });
  }

  function sayMany(items) {
    // items: [{html, chips, notice}]
    var p = Promise.resolve();
    items.forEach(function (it) {
      p = p.then(function () {
        showTyping();
        var wait = Math.min(600 + (it.html || '').length * 5, 1700);
        return delay(wait).then(function () {
          hideTyping();
          if (it.dash) { addDashCard(it.dash); }
          else if (it.notice) { addNotice(it.html); }
          else { addBot(it.html); }
          setChips(it.chips);
        });
      });
    });
    return p;
  }

  /* ---------- helpers ---------- */
  function makeRef() {
    var chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    var r = '';
    for (var i = 0; i < 5; i++) r += chars.charAt(Math.floor(Math.random() * chars.length));
    return BIZ.refPrefix + '-' + r;
  }

  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

  /* word-start keyword match (proven 2026-10-03 standard): "located" must not
     trigger the "cat" amenities keyword, "recall" must not trigger the "call you"
     branch, "anywhere" must not trigger the "where" branch, "foreclosure" must
     not trip the "close" hours keyword. Prefix keywords like 'schedul'/'insur'
     still match 'schedule'/'insurance'; phrases keep word-start match. */
  function escRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  function has(t) {
    var words = Array.prototype.slice.call(arguments, 1);
    return words.some(function (w) {
      return new RegExp('(^|[^a-z])' + escRe(w)).test(t);
    });
  }

  /* ---------- intent answers ---------- */
  function hoursHtml() {
    return '<b>Our hours:</b><br>Mon&ndash;Fri &middot; 8 AM &ndash; 6 PM<br>' +
      'Saturday &middot; 9 AM &ndash; 2 PM<br>Sunday &middot; closed<br><br>' +
      'Toothache can\'t wait? We hold <b>same-day emergency slots</b> every weekday. Want me to book you in?';
  }

  function servicesHtml() {
    return 'Everything your smile needs, under one roof. &#129463;<br><br>' +
      'Ask me about any treatment &mdash; I can explain what it involves and <b>book your consultation</b>, ' +
      'where the team gives you a clear, personalized quote. No surprise bills. What are you looking for?';
  }

  function insuranceHtml() {
    return 'Great news &mdash; we work with <b>most major PPO plans</b>: Delta Dental, Cigna, Aetna, MetLife, Guardian and more. &#129309;<br><br>' +
      'We <b>verify your benefits before your visit</b>, so you\'ll know exactly what\'s covered &mdash; no surprise bills, ever. No insurance? Ask about our in-house membership plan. Want me to book you a visit?';
  }

  function defaultChips() {
    return [
      { label: '&#129463; Our services' },
      { label: '&#128197; Book an appointment' },
      { label: '&#127769; After-hours demo' },
      { label: '&#11088; Rate your visit' },
      { label: '&#129522; 60-sec smile quiz', value: 'quiz' },
      { label: '&#128203; 60-sec consult-prep quiz', value: 'prep quiz' },
      { label: '&#128106; 60-sec family quiz', value: 'family quiz' },
      { label: '&#128680; 60-sec emergency quiz', value: 'emergency quiz' },
      { label: '&#10052; 60-sec sensitivity quiz', value: 'sensitivity quiz' },
      { label: '&#129463; 60-sec implant quiz', value: 'implant quiz' },
      { label: '&#128166; 60-sec gum quiz', value: 'gum quiz' },
      { label: '&#128164; 60-sec night-guard quiz', value: 'night-guard quiz' },
      { label: '&#128142; 60-sec veneer quiz', value: 'veneer quiz' },
      { label: '&#127807; 60-sec senior quiz', value: 'senior quiz' },
      { label: '&#128269; 60-sec second-opinion quiz', value: 'second-opinion quiz' }
    ];
  }

  function greet() {
    greeted = true;
    return say(
      'Hi there! I\'m <b>' + escapeHtml(BIZ.host) + '</b>, ' + escapeHtml(BIZ.name) + '\'s care coordinator. &#129463;<br><br>' +
      'Ask me about <b>services</b>, <b>insurance</b> or <b>hours</b> &mdash; or I can <b>book your appointment</b> right now. What can I help with?',
      defaultChips()
    );
  }

  /* ---------- flows ---------- */
  var REASONS = ['Cleaning', 'Toothache', 'Whitening', 'Checkup', 'Braces / Invisalign', 'Filling'];

  function startBooking() {
    S.mode = 'booking'; S.step = 0; S.booking = {};
    return say('Lovely &mdash; let\'s get you in. <b>What\'s the visit for?</b>',
      REASONS.map(function (r) { return { label: r }; }));
  }

  function bookingStep(text) {
    var t = text.toLowerCase().trim();
    if (S.step === 0) {
      var reason = 'Checkup';
      for (var i = 0; i < REASONS.length; i++) {
        if (t.indexOf(REASONS[i].toLowerCase().split(' ')[0]) !== -1) { reason = REASONS[i]; break; }
      }
      if (has(t, 'toothache', 'tooth pain', 'hurt', 'pain', 'emergency', 'broken', 'cracked', 'swollen')) reason = 'Toothache (urgent)';
      if (has(t, 'clean')) reason = 'Cleaning';
      if (has(t, 'whiten')) reason = 'Whitening';
      if (has(t, 'invisalign', 'brace', 'aligner', 'straighten')) reason = 'Braces / Invisalign';
      if (has(t, 'filling', 'cavity')) reason = 'Filling';
      S.booking.reason = reason; S.step = 1;
      return say('<b>' + escapeHtml(reason) + '</b> &mdash; got it. <b>What\'s your name?</b>');
    }
    if (S.step === 1) {
      var name = text.trim();
      if (name.length < 2 || name.length > 40) {
        return say('And your <b>name</b> for the appointment?');
      }
      S.booking.name = name; S.step = 2;
      return say('Thanks, ' + escapeHtml(cap(name.split(' ')[0])) +
        '! Want a <b>text reminder</b> before your visit? Drop your number &mdash; or skip it.',
        [{ label: 'Skip', value: 'skip' }]);
    }
    if (S.step === 2) {
      var digits = t.replace(/\D/g, '');
      if (t !== 'skip' && digits.length < 7) {
        return say('Hmm, that doesn\'t look like a complete number &mdash; mind double-checking it? <i>(or tap Skip)</i>',
          [{ label: 'Skip', value: 'skip' }]);
      }
      if (t !== 'skip') S.booking.phone = text.trim();
      S.step = 3;
      return say('<b>Which day</b> works best for you?',
        [{ label: 'Tomorrow' }, { label: 'Monday' }, { label: 'Wednesday' }, { label: 'Saturday' }]);
    }
    if (S.step === 3) {
      var day = 'Monday';
      if (has(t, 'tomorrow', 'today')) day = 'Tomorrow';
      else {
        var dm = t.match(/monday|tuesday|wednesday|thursday|friday|saturday|sunday/);
        if (dm) day = cap(dm[0]);
      }
      S.booking.day = day; S.step = 4;
      return say('<b>' + escapeHtml(day) + '</b> it is. <b>Morning or afternoon</b> &mdash; what time suits you?',
        [{ label: '9:00 AM' }, { label: '11:00 AM' }, { label: '2:00 PM' }, { label: '4:00 PM' }, { label: '5:30 PM' }]);
    }
    if (S.step === 4) {
      var tm = t.match(/\d{1,2}(:\d{2})?\s*(am|pm)?/);
      if (!tm) {
        return say('What <b>time</b> should I hold for you? <i>(e.g. 2:00 PM)</i>',
          [{ label: '9:00 AM' }, { label: '2:00 PM' }, { label: '4:00 PM' }]);
      }
      var time = text.trim();
      if (!/am|pm/i.test(time)) time += ' PM';
      var ref = makeRef();
      S.booking.ref = ref;
      var line = '<b>&#9989; You\'re booked!</b><br><br><b>' + escapeHtml(S.booking.reason) + '</b> &middot; ' +
        escapeHtml(S.booking.day) + ' at <b>' + escapeHtml(time) + '</b><br>Patient: <b>' + escapeHtml(S.booking.name) + '</b><br>' +
        'Reference: <span class="ref">' + ref + '</span><br><br>';
      if (S.booking.phone) line += 'We\'ll text your reminder. ';
      line += 'Arrive 10 minutes early &mdash; we\'ll have everything ready. Anything else I can help with?<br><br>Prefer to talk it through? ' + callLinkHtml();
      S.mode = 'idle'; S.step = 0;
      return say(line, [{ label: '&#129463; Our services' }, { label: '&#128336; Hours & location' }]);
    }
  }

  function startAfterHours() {
    S.mode = 'afterhours'; S.step = 0; S.ah = {};
    return sayMany([
      {
        notice: true,
        html: '&#127769; <b>It\'s 11:42 PM</b> &mdash; we\'re closed right now, but I\'m ' + escapeHtml(BIZ.host) +
          ', ' + escapeHtml(BIZ.name) + '\'s care coordinator, and I\'m still here. <b>No patient waits till morning.</b>'
      },
      { html: 'What\'s going on? Leave your <b>name</b> and I\'ll make sure the morning team calls you first thing &mdash; <b>toothaches jump the queue</b>.' }
    ]);
  }

  function afterHoursStep(text) {
    var t = text.trim();
    if (S.step === 0) {
      if (t.length < 2 || t.length > 40 || /\d/.test(t)) {
        return say('What <b>name</b> should I save this under?');
      }
      S.ah.name = t; S.step = 1;
      return say('Thanks, ' + escapeHtml(cap(t.split(' ')[0])) + '! And the best <b>number</b> for the morning team to reach you?');
    }
    if (S.step === 1) {
      var digits = t.replace(/\D/g, '');
      if (digits.length < 7) {
        return say('Hmm, that doesn\'t look like a complete number &mdash; mind double-checking it? <i>(digits only is fine)</i>');
      }
      S.ah.phone = t; S.step = 2;
      return say('Got it. Briefly &mdash; <b>what\'s bothering you?</b> <i>(e.g. "toothache", "broken tooth")</i>',
        [{ label: 'Toothache', value: 'Toothache' }, { label: 'Broken tooth', value: 'Broken tooth' }, { label: 'Skip', value: 'skip' }]);
    }
    if (S.step === 2) {
      S.ah.concern = (t === 'skip') ? 'General inquiry' : t;
      saveLead({ name: S.ah.name, phone: S.ah.phone, concern: S.ah.concern, topic: S.ah.concern, details: '—', source: 'after-hours 11:42 PM' });
      S.mode = 'idle'; S.step = 0;
      return sayMany([
        { html: '<b>&#9989; Saved!</b> The morning team will call you <b>first thing</b> &mdash; urgent cases get the day\'s first slots. No need to suffer till 8 AM wondering if anyone saw your message.' },
        {
          dash: [
            ['New lead', S.ah.name],
            ['Phone', S.ah.phone],
            ['Need', S.ah.concern],
            ['Captured', '11:42 PM (after hours)']
          ]
        },
        {
          html: 'That\'s the whole point &mdash; <b>every late-night toothache becomes a morning appointment</b>, not a patient lost to the practice down the street. Anything else tonight?',
          chips: defaultChips()
        }
      ]);
    }
  }

  function startReview() {
    S.mode = 'review'; S.step = 0;
    return say('We\'d love to hear it &mdash; <b>how was your visit?</b> Tap the stars:').then(function () {
      showStars();
    });
  }

  function pickStars(n) {
    chipsBox.innerHTML = '';
    addUser('\u2B50'.repeat(n));
    if (n === 5) {
      S.mode = 'idle';
      say('That made our whole team smile! &#128525;<br><br>Would you <b>share that on Google</b>? It genuinely keeps a local practice like ours thriving.',
        [{ label: 'Not now', value: 'not now' }]).then(function () {
          var row = document.querySelector('#maya-msgs .mrow.bot:last-child .bubble');
          if (row) {
            var a = document.createElement('a');
            a.className = 'gbtn'; a.href = 'https://www.google.com/maps'; a.target = '_blank'; a.rel = 'noopener';
            a.textContent = '\u2B50 Leave a Google review';
            row.appendChild(document.createElement('br'));
            row.appendChild(a); scrollDown();
          }
        });
    } else {
      S.mode = 'review'; S.step = 1;
      say('Thank you for being honest &mdash; that\'s how we get better. <b>What could we do better</b> next time?');
    }
  }

  function reviewStep(text) {
    S.mode = 'idle'; S.step = 0;
    saveLead({ name: '(review feedback)', phone: '\u2014', topic: 'Private feedback', details: text.trim(), source: 'review routing' });
    return say('<b>Noted &mdash; truly.</b> Our practice manager will personally follow up on this.<br><br>' +
      'We\'d love a second chance to earn those last stars. Can I book you in for a follow-up visit?',
      [{ label: '&#128197; Book an appointment' }, { label: 'No thanks', value: 'no thanks' }]);
  }

  /* ---------- 60-sec smile quiz (lead-capture pilot, fleet pattern 2026-10-23) ----------
     HONESTY (hard rule): Nora NEVER invents prices, treatment outcomes, availability,
     or guarantees — the quiz promises a personalized consultation plan plus an exact
     written quote AT THE VISIT, never fabricated specifics. */
  var QUIZ_CONCERNS = ['Toothache / urgent', 'Cleaning', 'Whitening', 'Braces / Invisalign', 'Filling / Cavity', 'Just a checkup'];
  var QUIZ_TIMELINES = ['ASAP', 'This week', 'This month', 'Just exploring'];

  function canonChoice(t, options) {
    var tl = t.toLowerCase();
    for (var i = 0; i < options.length; i++) {
      if (tl === options[i].toLowerCase()) return options[i];
    }
    return t.trim().slice(0, 60); /* free text accepted, length-capped */
  }

  function startQuiz() {
    S.mode = 'quiz'; S.step = 0; S.quiz = {};
    return say('The <b>60-second smile quiz!</b> &#129522;<br><br>' +
      'Three quick questions and I&rsquo;ll build your <b>smile profile</b> &mdash; then I&rsquo;ll put together a <b>personalized consultation plan</b>. No spam, no guesswork.<br><br>' +
      '<b>What&rsquo;s your top dental concern?</b>',
      QUIZ_CONCERNS.map(function (c) { return { label: c }; }));
  }

  function quizStep(text) {
    var t = text.trim();
    if (S.step === 0) {
      S.quiz.concern = canonChoice(t, QUIZ_CONCERNS); S.step = 1;
      return say('Got it &mdash; <b>' + escapeHtml(S.quiz.concern) + '</b>. &#129522;<br><br><b>When</b> are you thinking of coming in?',
        QUIZ_TIMELINES.map(function (x) { return { label: x }; }));
    }
    if (S.step === 1) {
      S.quiz.timeline = canonChoice(t, QUIZ_TIMELINES); S.step = 2;
      return say('Noted &mdash; <b>' + escapeHtml(S.quiz.timeline) + '</b> it is. &#129522;<br><br><b>What&rsquo;s your name</b> for the smile profile?');
    }
    if (S.step === 2) {
      if (t.length < 2 || t.length > 40) {
        return say('And your <b>name</b> for the smile profile?');
      }
      S.quiz.name = t; S.step = 3;
      return say('Thanks, ' + escapeHtml(cap(t.split(' ')[0])) + '! And the best <b>number</b> to send your consultation plan to?');
    }
    if (S.step === 3) {
      var digits = t.replace(/\D/g, '');
      if (digits.length < 7) {
        return say('Hmm, that doesn\'t look like a complete number &mdash; mind double-checking it? <i>(digits only is fine)</i>');
      }
      S.quiz.phone = t;
      return finishQuiz();
    }
  }

  function finishQuiz() {
    var q = S.quiz;
    saveLead({
      name: q.name,
      phone: q.phone,
      topic: 'Smile quiz — qualified lead',
      details: 'Concern ' + q.concern + ' · Timeline ' + q.timeline,
      source: 'smile quiz'
    });
    S.mode = 'idle'; S.step = 0; S.quiz = {};
    return sayMany([
      { html: '<b>&#9989; Quiz complete!</b> &#129522;<br><br>Here&rsquo;s your smile profile:' },
      {
        dash: [
          ['Concern', q.concern],
          ['Timeline', q.timeline]
        ]
      },
      {
        html: 'I&rsquo;ll put together your <b>personalized consultation plan</b> and send it to your number. ' +
          'At your visit the team gives you an <b>exact written quote</b> before anything starts &mdash; <b>no surprise bills</b>, ever. ' +
          'That&rsquo;s the whole point &mdash; <b>every visitor becomes an appointment</b>, not a patient lost to the practice down the street. Anything else I can help with?',
        chips: defaultChips()
      }
    ]);
  }


  /* ---------- 60-sec consult-prep quiz (fleet second-quiz port, 2026-10-28) ----------
     HONESTY (hard rule): Nora NEVER invents prices, outcomes, before/afters,
     guarantees, or availability — the quiz promises a personalized consultation
     plan built around the visitor's priority, plus what to bring to the first
     visit, never fabricated specifics. */
  var PREP_PRIORS = ['First visit here', 'Returning patient', 'Regular elsewhere'];
  var PREP_PRIORITIES = ['Pain relief first', 'Whiter smile', 'Straighter teeth', 'Low-maintenance care'];

  function startPrepQuiz() {
    S.mode = 'prepquiz'; S.step = 0; S.prepquiz = {};
    return say('<b>&#128203; The 60-second consult-prep quiz!</b><br><br>' +
      'Two quick questions and I&rsquo;ll build your <b>consult-prep profile</b> &mdash; then I&rsquo;ll put together a <b>personalized consultation plan</b> built around what matters most to you, plus what to bring to your first visit. No spam, no guesswork.<br><br>' +
      '<b>First: what&rsquo;s your dental history?</b>',
      PREP_PRIORS.map(function (c) { return { label: c }; }));
  }

  function prepQuizStep(text) {
    var t = text.trim();
    if (S.step === 0) {
      S.prepquiz.prior = canonChoice(t, PREP_PRIORS); S.step = 1;
      return say('Got it &mdash; <b>' + escapeHtml(S.prepquiz.prior) + '</b>. &#128203;<br><br><b>What matters most</b> for your visit?',
        PREP_PRIORITIES.map(function (x) { return { label: x }; }));
    }
    if (S.step === 1) {
      S.prepquiz.priority = canonChoice(t, PREP_PRIORITIES); S.step = 2;
      return say('Noted &mdash; <b>' + escapeHtml(S.prepquiz.priority) + '</b> it is. &#128203;<br><br><b>What&rsquo;s your name</b> for the consult-prep profile?');
    }
    if (S.step === 2) {
      if (t.length < 2 || t.length > 40) {
        return say('And your <b>name</b> for the consult-prep profile?');
      }
      S.prepquiz.name = t; S.step = 3;
      return say('Thanks, ' + escapeHtml(cap(t.split(' ')[0])) + '! And the best <b>number</b> to send your consultation plan to?');
    }
    if (S.step === 3) {
      var digits = t.replace(/\D/g, '');
      if (digits.length < 7) {
        return say('Hmm, that doesn\'t look like a complete number &mdash; mind double-checking it? <i>(digits only is fine)</i>');
      }
      S.prepquiz.phone = t;
      return finishPrepQuiz();
    }
  }

  function finishPrepQuiz() {
    var q = S.prepquiz;
    saveLead({
      name: q.name,
      phone: q.phone,
      topic: 'Consult-prep quiz — qualified lead',
      details: 'Prior ' + q.prior + ' · Priority ' + q.priority,
      source: 'consult-prep quiz'
    });
    S.mode = 'idle'; S.step = 0; S.prepquiz = {};
    return sayMany([
      { html: '<b>&#9989; Quiz complete!</b> &#128203;<br><br>Here&rsquo;s your consult-prep profile:' },
      {
        dash: [
          ['Prior', q.prior],
          ['Priority', q.priority]
        ]
      },
      {
        html: 'I&rsquo;ll put together a <b>personalized consultation plan</b> built around your priority and send it to your number &mdash; plus what to bring (photos of smile goals you like, your insurance card if you have one, and a list of any medications), so your first visit is all signal, no guesswork. ' +
          'That&rsquo;s the whole point &mdash; <b>every visitor becomes a consultation</b>, not a patient lost to the practice down the street. Anything else I can help with?',
        chips: defaultChips()
      }
    ]);
  }

  /* ---------- 60-sec family quiz (fleet third-quiz port, 2026-11-04) ----------
     HONESTY (hard rule): Nora NEVER invents prices, outcomes, before/afters,
     guarantees, availability, or slots held — the quiz promises a personalized
     family plan plus a family block appointment OPTION, and an exact written
     quote AT THE VISIT, never fabricated specifics. */
  var FAMILY_HOUSEHOLDS = ['Just me', 'Me + partner', 'Whole family', 'Kids only'];
  var FAMILY_TIMELINES = ['ASAP', 'This week', 'This month', 'Just exploring'];

  function startFamilyQuiz() {
    S.mode = 'familyquiz'; S.step = 0; S.familyquiz = {};
    return say('<b>&#128106; The 60-second family quiz!</b><br><br>' +
      'Three quick questions and I&rsquo;ll build your <b>family profile</b> &mdash; then I&rsquo;ll put together a <b>personalized family plan</b> for everyone under one roof. No spam, no guesswork.<br><br>' +
      '<b>First: who&rsquo;s the plan for?</b>',
      FAMILY_HOUSEHOLDS.map(function (c) { return { label: c }; }));
  }

  function familyQuizStep(text) {
    var t = text.trim();
    if (S.step === 0) {
      S.familyquiz.household = canonChoice(t, FAMILY_HOUSEHOLDS); S.step = 1;
      return say('Got it &mdash; <b>' + escapeHtml(S.familyquiz.household) + '</b>. &#128106;<br><br><b>When</b> are you thinking of coming in?',
        FAMILY_TIMELINES.map(function (x) { return { label: x }; }));
    }
    if (S.step === 1) {
      S.familyquiz.timeline = canonChoice(t, FAMILY_TIMELINES); S.step = 2;
      return say('Noted &mdash; <b>' + escapeHtml(S.familyquiz.timeline) + '</b> it is. &#128106;<br><br><b>What&rsquo;s your name</b> for the family profile?');
    }
    if (S.step === 2) {
      if (t.length < 2 || t.length > 40) {
        return say('And your <b>name</b> for the family profile?');
      }
      S.familyquiz.name = t; S.step = 3;
      return say('Thanks, ' + escapeHtml(cap(t.split(' ')[0])) + '! And the best <b>number</b> to send your family plan to?');
    }
    if (S.step === 3) {
      var digits = t.replace(/\D/g, '');
      if (digits.length < 7) {
        return say('Hmm, that doesn\'t look like a complete number &mdash; mind double-checking it? <i>(digits only is fine)</i>');
      }
      S.familyquiz.phone = t;
      return finishFamilyQuiz();
    }
  }

  function finishFamilyQuiz() {
    var q = S.familyquiz;
    saveLead({
      name: q.name,
      phone: q.phone,
      topic: 'Family quiz — qualified lead',
      details: 'Household ' + q.household + ' · Timeline ' + q.timeline,
      source: 'family quiz'
    });
    S.mode = 'idle'; S.step = 0; S.familyquiz = {};
    return sayMany([
      { html: '<b>&#9989; Quiz complete!</b> &#128106;<br><br>Here&rsquo;s your family profile:' },
      {
        dash: [
          ['Household', q.household],
          ['Timeline', q.timeline]
        ]
      },
      {
        html: 'I&rsquo;ll put together your <b>personalized family plan</b> and send it to your number &mdash; including a <b>family block appointment option</b>, so everyone can be seen together in one visit window if that suits you. ' +
          'At your visit the team gives you an <b>exact written quote</b> before anything starts &mdash; <b>no surprise bills</b>, ever. ' +
          'That&rsquo;s the whole point &mdash; <b>every family enquiry becomes a real plan</b>, not a family lost to the practice down the street. Anything else I can help with?',
        chips: defaultChips()
      }
    ]);
  }

  /* ---------- 60-sec emergency quiz (fleet fourth-quiz port, 2026-11-09) ----------
     HONESTY (hard rule): Nora NEVER invents prices, outcomes, before/afters,
     guarantees, availability, or slots held — the quiz promises a personalized
     emergency plan built around the visitor's answers, plus what to do right
     now while waiting for the visit, and an exact written quote AT THE VISIT,
     never fabricated specifics. */
  var EMERGENCY_TYPES = ['Tooth pain', 'Broken tooth', 'Knocked-out tooth', 'Swelling / abscess'];
  var EMERGENCY_PAINS = ['Mild — annoying', 'Moderate — hard to ignore', 'Severe — can\'t sleep or eat', 'Worst ever — need help now'];

  function startEmergencyQuiz() {
    S.mode = 'emergencyquiz'; S.step = 0; S.emergencyquiz = {};
    return say('<b>&#128680; The 60-second emergency quiz!</b><br><br>' +
      'Two quick questions and I&rsquo;ll build your <b>emergency profile</b> &mdash; then I&rsquo;ll put together a <b>personalized emergency plan</b> built around what&rsquo;s happening, plus what to do right now while you wait for your visit. No spam, no guesswork.<br><br>' +
      '<b>First: what&rsquo;s the emergency?</b>',
      EMERGENCY_TYPES.map(function (c) { return { label: c }; }));
  }

  function emergencyQuizStep(text) {
    var t = text.trim();
    if (S.step === 0) {
      S.emergencyquiz.type = canonChoice(t, EMERGENCY_TYPES); S.step = 1;
      return say('Got it &mdash; <b>' + escapeHtml(S.emergencyquiz.type) + '</b>. &#128680;<br><br><b>How bad is the pain</b> right now?',
        EMERGENCY_PAINS.map(function (x) { return { label: x }; }));
    }
    if (S.step === 1) {
      S.emergencyquiz.pain = canonChoice(t, EMERGENCY_PAINS); S.step = 2;
      return say('Noted &mdash; <b>' + escapeHtml(S.emergencyquiz.pain) + '</b> it is. &#128680;<br><br><b>What&rsquo;s your name</b> for the emergency profile?');
    }
    if (S.step === 2) {
      if (t.length < 2 || t.length > 40) {
        return say('And your <b>name</b> for the emergency profile?');
      }
      S.emergencyquiz.name = t; S.step = 3;
      return say('Thanks, ' + escapeHtml(cap(t.split(' ')[0])) + '! And the best <b>number</b> to send your emergency plan to?');
    }
    if (S.step === 3) {
      var digits = t.replace(/\D/g, '');
      if (digits.length < 7) {
        return say('Hmm, that doesn\'t look like a complete number &mdash; mind double-checking it? <i>(digits only is fine)</i>');
      }
      S.emergencyquiz.phone = t;
      return finishEmergencyQuiz();
    }
  }

  function finishEmergencyQuiz() {
    var q = S.emergencyquiz;
    saveLead({
      name: q.name,
      phone: q.phone,
      topic: 'Emergency quiz — qualified lead',
      details: 'Emergency ' + q.type + ' · Pain ' + q.pain,
      source: 'emergency quiz'
    });
    S.mode = 'idle'; S.step = 0; S.emergencyquiz = {};
    return sayMany([
      { html: '<b>&#9989; Quiz complete!</b> &#128680;<br><br>Here&rsquo;s your emergency profile:' },
      {
        dash: [
          ['Emergency', q.type],
          ['Pain', q.pain]
        ]
      },
      {
        html: 'I&rsquo;ll put together your <b>personalized emergency plan</b> and send it to your number &mdash; including what to do right now while you wait for your visit (keep the area clean, avoid chewing on that side, and call us straight away if swelling spreads or the pain spikes). ' +
          'At your visit the team gives you an <b>exact written quote</b> before anything starts &mdash; <b>no surprise bills</b>, ever. ' +
          'That&rsquo;s the whole point &mdash; <b>every urgent enquiry becomes a real plan</b>, not a patient lost to the practice down the street. Anything else I can help with?',
        chips: defaultChips()
      }
    ]);
  }

  /* ---------- 60-sec sensitivity quiz (fleet fifth-quiz port, 2026-11-14) ----------
     HONESTY (hard rule): Nora NEVER invents prices, outcomes, before/afters,
     guarantees, availability, or slots held — the quiz promises a personalized
     sensitivity plan built around the visitor's answers, plus what to do right
     now while waiting for the visit, and an exact written quote AT THE VISIT,
     never fabricated specifics. */
  var SENSITIVITY_TRIGGERS = ['Hot drinks & food', 'Cold drinks & ice cream', 'Sweet foods', 'Brushing or cold air'];
  var SENSITIVITY_DURATIONS = ['Just started', 'A few weeks', 'Months — comes and goes', 'Years — I avoid triggers'];

  function startSensitivityQuiz() {
    S.mode = 'sensitivityquiz'; S.step = 0; S.sensitivityquiz = {};
    return say('<b>&#10052; The 60-second sensitivity quiz!</b><br><br>' +
      'Two quick questions and I&rsquo;ll build your <b>sensitivity profile</b> &mdash; then I&rsquo;ll put together a <b>personalized sensitivity plan</b> built around what sets it off, plus what to do right now while you wait for your visit. No spam, no guesswork.<br><br>' +
      '<b>First: what sets it off?</b>',
      SENSITIVITY_TRIGGERS.map(function (c) { return { label: c }; }));
  }

  function sensitivityQuizStep(text) {
    var t = text.trim();
    if (S.step === 0) {
      S.sensitivityquiz.trigger = canonChoice(t, SENSITIVITY_TRIGGERS); S.step = 1;
      return say('Got it &mdash; <b>' + escapeHtml(S.sensitivityquiz.trigger) + '</b>. &#10052;<br><br><b>How long</b> has it bothered you?',
        SENSITIVITY_DURATIONS.map(function (x) { return { label: x }; }));
    }
    if (S.step === 1) {
      S.sensitivityquiz.duration = canonChoice(t, SENSITIVITY_DURATIONS); S.step = 2;
      return say('Noted &mdash; <b>' + escapeHtml(S.sensitivityquiz.duration) + '</b> it is. &#10052;<br><br><b>What&rsquo;s your name</b> for the sensitivity profile?');
    }
    if (S.step === 2) {
      if (t.length < 2 || t.length > 40) {
        return say('And your <b>name</b> for the sensitivity profile?');
      }
      S.sensitivityquiz.name = t; S.step = 3;
      return say('Thanks, ' + escapeHtml(cap(t.split(' ')[0])) + '! And the best <b>number</b> to send your sensitivity plan to?');
    }
    if (S.step === 3) {
      var digits = t.replace(/\D/g, '');
      if (digits.length < 7) {
        return say('Hmm, that doesn\'t look like a complete number &mdash; mind double-checking it? <i>(digits only is fine)</i>');
      }
      S.sensitivityquiz.phone = t;
      return finishSensitivityQuiz();
    }
  }

  function finishSensitivityQuiz() {
    var q = S.sensitivityquiz;
    saveLead({
      name: q.name,
      phone: q.phone,
      topic: 'Sensitivity quiz — qualified lead',
      details: 'Trigger ' + q.trigger + ' · Duration ' + q.duration,
      source: 'sensitivity quiz'
    });
    S.mode = 'idle'; S.step = 0; S.sensitivityquiz = {};
    return sayMany([
      { html: '<b>&#9989; Quiz complete!</b> &#10052;<br><br>Here&rsquo;s your sensitivity profile:' },
      {
        dash: [
          ['Trigger', q.trigger],
          ['Duration', q.duration]
        ]
      },
      {
        html: 'I&rsquo;ll put together your <b>personalized sensitivity plan</b> and send it to your number &mdash; including what to do right now while you wait for your visit (go easy on very hot or very cold foods, use a soft brush with a light touch, and note which tooth reacts so the team can check it first). ' +
          'At your visit the team gives you an <b>exact written quote</b> before anything starts &mdash; <b>no surprise bills</b>, ever. ' +
          'That&rsquo;s the whole point &mdash; <b>every sensitive-tooth enquiry becomes a real plan</b>, not a patient lost to the practice down the street. Anything else I can help with?',
        chips: defaultChips()
      }
    ]);
  }

  /* ---------- 60-sec implant quiz (fleet sixth-quiz port, 2026-11-19) ----------
     HONESTY (hard rule): Nora NEVER invents prices, outcomes, before/afters,
     guarantees, availability, or slots held — the quiz promises a personalized
     implant plan built around the visitor's answers, plus what to expect at
     the consultation, and an exact written quote AT THE VISIT, never
     fabricated specifics. */
  var IMPLANT_SITUATIONS = ['One missing tooth', 'Several missing teeth', 'Loose denture / bridge', 'Just exploring options'];
  var IMPLANT_TIMELINES = ['Just lost it', 'A few months ago', 'Over a year ago', 'Tooth still there — failing'];

  function startImplantQuiz() {
    S.mode = 'implantquiz'; S.step = 0; S.implantquiz = {};
    return say('<b>&#129463; The 60-second implant quiz!</b><br><br>' +
      'Two quick questions and I&rsquo;ll build your <b>implant profile</b> &mdash; then I&rsquo;ll put together a <b>personalized implant plan</b> built around your situation, plus what to expect at your consultation. No spam, no guesswork.<br><br>' +
      '<b>First: what&rsquo;s the situation with the tooth?</b>',
      IMPLANT_SITUATIONS.map(function (c) { return { label: c }; }));
  }

  function implantQuizStep(text) {
    var t = text.trim();
    if (S.step === 0) {
      S.implantquiz.situation = canonChoice(t, IMPLANT_SITUATIONS); S.step = 1;
      return say('Got it &mdash; <b>' + escapeHtml(S.implantquiz.situation) + '</b>. &#129463;<br><br><b>How long</b> has it been like this?',
        IMPLANT_TIMELINES.map(function (x) { return { label: x }; }));
    }
    if (S.step === 1) {
      S.implantquiz.timeline = canonChoice(t, IMPLANT_TIMELINES); S.step = 2;
      return say('Noted &mdash; <b>' + escapeHtml(S.implantquiz.timeline) + '</b> it is. &#129463;<br><br><b>What&rsquo;s your name</b> for the implant profile?');
    }
    if (S.step === 2) {
      if (t.length < 2 || t.length > 40) {
        return say('And your <b>name</b> for the implant profile?');
      }
      S.implantquiz.name = t; S.step = 3;
      return say('Thanks, ' + escapeHtml(cap(t.split(' ')[0])) + '! And the best <b>number</b> to send your implant plan to?');
    }
    if (S.step === 3) {
      var digits = t.replace(/\D/g, '');
      if (digits.length < 7) {
        return say('Hmm, that doesn\'t look like a complete number &mdash; mind double-checking it? <i>(digits only is fine)</i>');
      }
      S.implantquiz.phone = t;
      return finishImplantQuiz();
    }
  }

  function finishImplantQuiz() {
    var q = S.implantquiz;
    saveLead({
      name: q.name,
      phone: q.phone,
      topic: 'Implant quiz — qualified lead',
      details: 'Situation ' + q.situation + ' · Timeline ' + q.timeline,
      source: 'implant quiz'
    });
    S.mode = 'idle'; S.step = 0; S.implantquiz = {};
    return sayMany([
      { html: '<b>&#9989; Quiz complete!</b> &#129463;<br><br>Here&rsquo;s your implant profile:' },
      {
        dash: [
          ['Situation', q.situation],
          ['Timeline', q.timeline]
        ]
      },
      {
        html: 'I&rsquo;ll put together your <b>personalized implant plan</b> and send it to your number &mdash; including what to expect at your consultation, so you know the options before you decide anything. ' +
          'At your visit the team gives you an <b>exact written quote</b> before anything starts &mdash; <b>no surprise bills</b>, ever. ' +
          'That&rsquo;s the whole point &mdash; <b>every missing-tooth enquiry becomes a real plan</b>, not a patient lost to the practice down the street. Anything else I can help with?',
        chips: defaultChips()
      }
    ]);
  }

  /* ---------- 60-sec gum quiz (fleet seventh-quiz port, 2026-12-01) ----------
     HONESTY (hard rule): Nora NEVER invents prices, outcomes, before/afters,
     guarantees, availability, or slots held — the quiz promises a personalized
     gum plan built around the visitor's answers, plus what to expect at
     the consultation, and an exact written quote AT THE VISIT, never
     fabricated specifics. */
  var GUM_SYMPTOMS = ['Bleeding when I brush', 'Swollen or sore gums', 'Gums pulling back', 'Bad breath / taste'];
  var GUM_DURATIONS = ['Just started', 'A few weeks', 'A few months', 'Over a year'];

  function startGumQuiz() {
    S.mode = 'gumquiz'; S.step = 0; S.gumquiz = {};
    return say('<b>&#128166; The 60-second gum quiz!</b><br><br>' +
      'Two quick questions and I&rsquo;ll build your <b>gum profile</b> &mdash; then I&rsquo;ll put together a <b>personalized gum plan</b> built around what&rsquo;s bothering your gums, plus what to expect at your consultation. No spam, no guesswork.<br><br>' +
      '<b>First: what&rsquo;s bothering your gums?</b>',
      GUM_SYMPTOMS.map(function (c) { return { label: c }; }));
  }

  function gumQuizStep(text) {
    var t = text.trim();
    if (S.step === 0) {
      S.gumquiz.symptom = canonChoice(t, GUM_SYMPTOMS); S.step = 1;
      return say('Got it &mdash; <b>' + escapeHtml(S.gumquiz.symptom) + '</b>. &#128166;<br><br><b>How long</b> has it been like this?',
        GUM_DURATIONS.map(function (x) { return { label: x }; }));
    }
    if (S.step === 1) {
      S.gumquiz.duration = canonChoice(t, GUM_DURATIONS); S.step = 2;
      return say('Noted &mdash; <b>' + escapeHtml(S.gumquiz.duration) + '</b> it is. &#128166;<br><br><b>What&rsquo;s your name</b> for the gum profile?');
    }
    if (S.step === 2) {
      if (t.length < 2 || t.length > 40) {
        return say('And your <b>name</b> for the gum profile?');
      }
      S.gumquiz.name = t; S.step = 3;
      return say('Thanks, ' + escapeHtml(cap(t.split(' ')[0])) + '! And the best <b>number</b> to send your gum plan to?');
    }
    if (S.step === 3) {
      var digits = t.replace(/\D/g, '');
      if (digits.length < 7) {
        return say('Hmm, that doesn\'t look like a complete number &mdash; mind double-checking it? <i>(digits only is fine)</i>');
      }
      S.gumquiz.phone = t;
      return finishGumQuiz();
    }
  }

  function finishGumQuiz() {
    var q = S.gumquiz;
    saveLead({
      name: q.name,
      phone: q.phone,
      topic: 'Gum quiz — qualified lead',
      details: 'Gums ' + q.symptom + ' · Duration ' + q.duration,
      source: 'gum quiz'
    });
    S.mode = 'idle'; S.step = 0; S.gumquiz = {};
    return sayMany([
      { html: '<b>&#9989; Quiz complete!</b> &#128166;<br><br>Here&rsquo;s your gum profile:' },
      {
        dash: [
          ['Gums', q.symptom],
          ['Duration', q.duration]
        ]
      },
      {
        html: 'I&rsquo;ll put together your <b>personalized gum plan</b> and send it to your number &mdash; including what to expect at your consultation, so you know the options before you decide anything. ' +
          'At your visit the team gives you an <b>exact written quote</b> before anything starts &mdash; <b>no surprise bills</b>, ever. ' +
          'That&rsquo;s the whole point &mdash; <b>every gum enquiry becomes a real plan</b>, not a patient lost to the practice down the street. Anything else I can help with?',
        chips: defaultChips()
      }
    ]);
  }

  /* ---------- 60-sec night-guard quiz (fleet eighth-quiz port, 2026-12-07) ----------
     HONESTY (hard rule): Nora NEVER invents prices, outcomes, before/afters,
     guarantees, availability, or slots held — the quiz promises a personalized
     night-guard plan built around the visitor's answers, plus what to expect at
     the consultation, and an exact written quote AT THE VISIT, never
     fabricated specifics. */
  var NIGHTGUARD_SYMPTOMS = ['Grinding my teeth', 'Jaw pain in the morning', 'Worn / chipped teeth', 'Partner hears me grind'];
  var NIGHTGUARD_DURATIONS = ['Just started', 'A few weeks', 'A few months', 'Over a year'];

  function startNightGuardQuiz() {
    S.mode = 'nightguardquiz'; S.step = 0; S.nightguardquiz = {};
    return say('<b>&#128164; The 60-second night-guard quiz!</b><br><br>' +
      'Two quick questions and I&rsquo;ll build your <b>night-guard profile</b> &mdash; then I&rsquo;ll put together a <b>personalized night-guard plan</b> built around what&rsquo;s waking you up at night, plus what to expect at your consultation. No spam, no guesswork.<br><br>' +
      '<b>First: what&rsquo;s waking you up at night?</b>',
      NIGHTGUARD_SYMPTOMS.map(function (c) { return { label: c }; }));
  }

  function nightGuardQuizStep(text) {
    var t = text.trim();
    if (S.step === 0) {
      S.nightguardquiz.symptom = canonChoice(t, NIGHTGUARD_SYMPTOMS); S.step = 1;
      return say('Got it &mdash; <b>' + escapeHtml(S.nightguardquiz.symptom) + '</b>. &#128164;<br><br><b>How long</b> has it been like this?',
        NIGHTGUARD_DURATIONS.map(function (x) { return { label: x }; }));
    }
    if (S.step === 1) {
      S.nightguardquiz.duration = canonChoice(t, NIGHTGUARD_DURATIONS); S.step = 2;
      return say('Noted &mdash; <b>' + escapeHtml(S.nightguardquiz.duration) + '</b> it is. &#128164;<br><br><b>What&rsquo;s your name</b> for the night-guard profile?');
    }
    if (S.step === 2) {
      if (t.length < 2 || t.length > 40) {
        return say('And your <b>name</b> for the night-guard profile?');
      }
      S.nightguardquiz.name = t; S.step = 3;
      return say('Thanks, ' + escapeHtml(cap(t.split(' ')[0])) + '! And the best <b>number</b> to send your night-guard plan to?');
    }
    if (S.step === 3) {
      var digits = t.replace(/\D/g, '');
      if (digits.length < 7) {
        return say('Hmm, that doesn\'t look like a complete number &mdash; mind double-checking it? <i>(digits only is fine)</i>');
      }
      S.nightguardquiz.phone = t;
      return finishNightGuardQuiz();
    }
  }

  function finishNightGuardQuiz() {
    var q = S.nightguardquiz;
    saveLead({
      name: q.name,
      phone: q.phone,
      topic: 'Night-guard quiz — qualified lead',
      details: 'Night guard ' + q.symptom + ' · Duration ' + q.duration,
      source: 'night-guard quiz'
    });
    S.mode = 'idle'; S.step = 0; S.nightguardquiz = {};
    return sayMany([
      { html: '<b>&#9989; Quiz complete!</b> &#128164;<br><br>Here&rsquo;s your night-guard profile:' },
      {
        dash: [
          ['Night guard', q.symptom],
          ['Duration', q.duration]
        ]
      },
      {
        html: 'I&rsquo;ll put together your <b>personalized night-guard plan</b> and send it to your number &mdash; including what to expect at your consultation, so you know the options before you decide anything. ' +
          'At your visit the team gives you an <b>exact written quote</b> before anything starts &mdash; <b>no surprise bills</b>, ever. ' +
          'That&rsquo;s the whole point &mdash; <b>every grinding enquiry becomes a real plan</b>, not a patient lost to the practice down the street. Anything else I can help with?',
        chips: defaultChips()
      }
    ]);
  }

  /* ---------- 60-sec veneer quiz (fleet ninth-quiz port, 2026-12-12) ----------
     HONESTY (hard rule): Nora NEVER invents prices, outcomes, before/afters,
     guarantees, availability, or slots held — the quiz promises a personalized
     veneer plan built around the visitor's answers, plus what to expect at
     the consultation, and an exact written quote AT THE VISIT, never
     fabricated specifics. */
  var VENEER_GOALS = ['Chipped / uneven teeth', 'Gaps between teeth', 'Shape / size I dislike', 'Full smile makeover'];
  var VENEER_DURATIONS = ['Just started thinking', 'A few weeks', 'A few months', 'Over a year'];

  function startVeneerQuiz() {
    S.mode = 'veneerquiz'; S.step = 0; S.veneerquiz = {};
    return say('<b>&#128142; The 60-second veneer quiz!</b><br><br>' +
      'Two quick questions and I&rsquo;ll build your <b>veneer profile</b> &mdash; then I&rsquo;ll put together a <b>personalized veneer plan</b> built around the smile you want, plus what to expect at your consultation. No spam, no guesswork.<br><br>' +
      '<b>First: what would you most like to change about your smile?</b>',
      VENEER_GOALS.map(function (c) { return { label: c }; }));
  }

  function veneerQuizStep(text) {
    var t = text.trim();
    if (S.step === 0) {
      S.veneerquiz.goal = canonChoice(t, VENEER_GOALS); S.step = 1;
      return say('Got it &mdash; <b>' + escapeHtml(S.veneerquiz.goal) + '</b>. &#128142;<br><br><b>How long</b> have you been thinking about it?',
        VENEER_DURATIONS.map(function (x) { return { label: x }; }));
    }
    if (S.step === 1) {
      S.veneerquiz.duration = canonChoice(t, VENEER_DURATIONS); S.step = 2;
      return say('Noted &mdash; <b>' + escapeHtml(S.veneerquiz.duration) + '</b> it is. &#128142;<br><br><b>What&rsquo;s your name</b> for the veneer profile?');
    }
    if (S.step === 2) {
      if (t.length < 2 || t.length > 40) {
        return say('And your <b>name</b> for the veneer profile?');
      }
      S.veneerquiz.name = t; S.step = 3;
      return say('Thanks, ' + escapeHtml(cap(t.split(' ')[0])) + '! And the best <b>number</b> to send your veneer plan to?');
    }
    if (S.step === 3) {
      var digits = t.replace(/\D/g, '');
      if (digits.length < 7) {
        return say('Hmm, that doesn\'t look like a complete number &mdash; mind double-checking it? <i>(digits only is fine)</i>');
      }
      S.veneerquiz.phone = t;
      return finishVeneerQuiz();
    }
  }

  function finishVeneerQuiz() {
    var q = S.veneerquiz;
    saveLead({
      name: q.name,
      phone: q.phone,
      topic: 'Veneer quiz — qualified lead',
      details: 'Veneers ' + q.goal + ' · Thinking ' + q.duration,
      source: 'veneer quiz'
    });
    S.mode = 'idle'; S.step = 0; S.veneerquiz = {};
    return sayMany([
      { html: '<b>&#9989; Quiz complete!</b> &#128142;<br><br>Here&rsquo;s your veneer profile:' },
      {
        dash: [
          ['Veneers', q.goal],
          ['Thinking', q.duration]
        ]
      },
      {
        html: 'I&rsquo;ll put together your <b>personalized veneer plan</b> and send it to your number &mdash; including what to expect at your consultation, so you know the options before you decide anything. ' +
          'At your visit the team gives you an <b>exact written quote</b> before anything starts &mdash; <b>no surprise bills</b>, ever. ' +
          'That&rsquo;s the whole point &mdash; <b>every veneer enquiry becomes a real plan</b>, not a patient lost to the practice down the street. Anything else I can help with?',
        chips: defaultChips()
      }
    ]);
  }

  /* ---------- 60-sec senior quiz (fleet tenth-quiz port, 2026-12-17) ----------
     HONESTY (hard rule): Nora NEVER invents prices, outcomes, guarantees,
     availability, or slots held \u2014 the quiz promises a personalized
     senior care plan built around the visitor's answers, plus what to
     expect at the consultation, and an exact written quote AT THE VISIT,
     never fabricated specifics. */
  var SENIOR_CONCERNS = ['Eating comfortably', 'Sore spots / dry mouth', 'Keeping natural teeth strong', 'Smiling with confidence'];
  var SENIOR_DURATIONS = ['Just started thinking', 'A few weeks', 'A few months', 'Over a year'];

  function startSeniorQuiz() {
    S.mode = 'seniorquiz'; S.step = 0; S.seniorquiz = {};
    return say('<b>&#127807; The 60-second senior quiz!</b><br><br>' +
      'Two quick questions and I&rsquo;ll build your <b>senior profile</b> &mdash; then I&rsquo;ll put together a <b>personalized senior care plan</b> built around what matters most to you, plus what to expect at your consultation. No spam, no guesswork.<br><br>' +
      '<b>First: what matters most to you right now?</b>',
      SENIOR_CONCERNS.map(function (c) { return { label: c }; }));
  }

  function seniorQuizStep(text) {
    var t = text.trim();
    if (S.step === 0) {
      S.seniorquiz.concern = canonChoice(t, SENIOR_CONCERNS); S.step = 1;
      return say('Got it &mdash; <b>' + escapeHtml(S.seniorquiz.concern) + '</b>. &#127807;<br><br><b>How long</b> has this been on your mind?',
        SENIOR_DURATIONS.map(function (x) { return { label: x }; }));
    }
    if (S.step === 1) {
      S.seniorquiz.duration = canonChoice(t, SENIOR_DURATIONS); S.step = 2;
      return say('Noted &mdash; <b>' + escapeHtml(S.seniorquiz.duration) + '</b> it is. &#127807;<br><br><b>What&rsquo;s your name</b> for the senior profile?');
    }
    if (S.step === 2) {
      if (t.length < 2 || t.length > 40) {
        return say('And your <b>name</b> for the senior profile?');
      }
      S.seniorquiz.name = t; S.step = 3;
      return say('Thanks, ' + escapeHtml(cap(t.split(' ')[0])) + '! And the best <b>number</b> to send your senior care plan to?');
    }
    if (S.step === 3) {
      var digits = t.replace(/\D/g, '');
      if (digits.length < 7) {
        return say('Hmm, that doesn\'t look like a complete number &mdash; mind double-checking it? <i>(digits only is fine)</i>');
      }
      S.seniorquiz.phone = t;
      return finishSeniorQuiz();
    }
  }

  function finishSeniorQuiz() {
    var q = S.seniorquiz;
    saveLead({
      name: q.name,
      phone: q.phone,
      topic: 'Senior quiz \u2014 qualified lead',
      details: 'Senior care ' + q.concern + ' \u00b7 Thinking ' + q.duration,
      source: 'senior quiz'
    });
    S.mode = 'idle'; S.step = 0; S.seniorquiz = {};
    return sayMany([
      { html: '<b>&#9989; Quiz complete!</b> &#127807;<br><br>Here&rsquo;s your senior profile:' },
      {
        dash: [
          ['Senior care', q.concern],
          ['Thinking', q.duration]
        ]
      },
      {
        html: 'I&rsquo;ll put together your <b>personalized senior care plan</b> and send it to your number &mdash; including what to expect at your consultation, so you know the options before you decide anything. ' +
          'At your visit the team gives you an <b>exact written quote</b> before anything starts &mdash; <b>no surprise bills</b>, ever. ' +
          'That&rsquo;s the whole point &mdash; <b>every senior enquiry becomes a real plan</b>, not a patient lost to the practice down the street. Anything else I can help with?',
        chips: defaultChips()
      }
    ]);
  }


  /* ---------- 60-sec second-opinion quiz (fleet eleventh-quiz port, 2026-12-22) ----------
     HONESTY (hard rule): Nora NEVER invents prices, outcomes, guarantees,
     availability, slots held, or diagnoses — and never promises a different
     opinion or a lower quote. The quiz promises a personalized second-opinion
     plan built around the visitor's answers, the team confirms the details
     at the visit, and an exact written quote AT THE VISIT. */
  var SECONDOPINION_REASONS = ['Quote felt too high', 'Plan felt rushed', 'Want another option', 'Not sure it is needed'];
  var SECONDOPINION_TIMINGS = ['Just got the plan', 'A few weeks ago', 'A few months ago', 'Over a year ago'];

  function startSecondOpinionQuiz() {
    S.mode = 'secondopinionquiz'; S.step = 0; S.secondopinionquiz = {};
    return say('<b>&#128269; The 60-second second-opinion quiz!</b><br><br>' +
      'Two quick questions and I&rsquo;ll build your <b>second-opinion profile</b> &mdash; then I&rsquo;ll put together a <b>personalized second-opinion plan</b> built around what is giving you pause, plus what to bring so the team can confirm the details at your visit. No spam, no guesswork.<br><br>' +
      '<b>First: what is prompting the second look?</b>',
      SECONDOPINION_REASONS.map(function (c) { return { label: c }; }));
  }

  function secondOpinionQuizStep(text) {
    var t = text.trim();
    if (S.step === 0) {
      S.secondopinionquiz.reason = canonChoice(t, SECONDOPINION_REASONS); S.step = 1;
      return say('Got it &mdash; <b>' + escapeHtml(S.secondopinionquiz.reason) + '</b>. &#128269;<br><br><b>When</b> did you get the first plan?',
        SECONDOPINION_TIMINGS.map(function (x) { return { label: x }; }));
    }
    if (S.step === 1) {
      S.secondopinionquiz.timing = canonChoice(t, SECONDOPINION_TIMINGS); S.step = 2;
      return say('Noted &mdash; <b>' + escapeHtml(S.secondopinionquiz.timing) + '</b> it is. &#128269;<br><br><b>What&rsquo;s your name</b> for the second-opinion profile?');
    }
    if (S.step === 2) {
      if (t.length < 2 || t.length > 40) {
        return say('And your <b>name</b> for the second-opinion profile?');
      }
      S.secondopinionquiz.name = t; S.step = 3;
      return say('Thanks, ' + escapeHtml(cap(t.split(' ')[0])) + '! And the best <b>number</b> to send your second-opinion plan to?');
    }
    if (S.step === 3) {
      var digits = t.replace(/\D/g, '');
      if (digits.length < 7) {
        return say('Hmm, that doesn\'t look like a complete number &mdash; mind double-checking it? <i>(digits only is fine)</i>');
      }
      S.secondopinionquiz.phone = t;
      return finishSecondOpinionQuiz();
    }
  }

  function finishSecondOpinionQuiz() {
    var q = S.secondopinionquiz;
    saveLead({
      name: q.name,
      phone: q.phone,
      topic: 'Second-opinion quiz \u2014 qualified lead',
      details: 'Second opinion ' + q.reason + ' \u00b7 First plan ' + q.timing,
      source: 'second-opinion quiz'
    });
    S.mode = 'idle'; S.step = 0; S.secondopinionquiz = {};
    return sayMany([
      { html: '<b>&#9989; Quiz complete!</b> &#128269;<br><br>Here&rsquo;s your second-opinion profile:' },
      {
        dash: [
          ['Reason', q.reason],
          ['First plan', q.timing]
        ]
      },
      {
        html: 'I&rsquo;ll put together your <b>personalized second-opinion plan</b> and send it to your number &mdash; including what to bring (your existing treatment plan and any X-rays you already have, if you have them), so the team can confirm the details at your visit. ' +
          'At your visit the team gives you an <b>exact written quote</b> before anything starts &mdash; <b>no surprise bills</b>, ever. ' +
          'That&rsquo;s the whole point &mdash; <b>every second-opinion enquiry becomes a real plan</b>, not a patient lost to the practice down the street. Anything else I can help with?',
        chips: defaultChips()
      }
    ]);
  }

  /* ---------- main router ---------- */
  function route(text) {
    var t = text.toLowerCase().trim();

    if (S.mode === 'secondopinionquiz') return secondOpinionQuizStep(text);
    if (S.mode === 'booking') return bookingStep(text);
    if (S.mode === 'afterhours') return afterHoursStep(text);
    if (S.mode === 'quiz') return quizStep(text);
    if (S.mode === 'prepquiz') return prepQuizStep(text);
    if (S.mode === 'familyquiz') return familyQuizStep(text);
    if (S.mode === 'emergencyquiz') return emergencyQuizStep(text);
    if (S.mode === 'sensitivityquiz') return sensitivityQuizStep(text);
    if (S.mode === 'gumquiz') return gumQuizStep(text);
    if (S.mode === 'nightguardquiz') return nightGuardQuizStep(text);
    if (S.mode === 'veneerquiz') return veneerQuizStep(text);
    if (S.mode === 'seniorquiz') return seniorQuizStep(text);
    if (S.mode === 'implantquiz') return implantQuizStep(text);
    if (S.mode === 'review' && S.step === 1) return reviewStep(text);

    if (has(t, 'book', 'appoint', 'schedul', 'visit for', 'slot')) return startBooking();
    if (has(t, 'after hour', 'after-hour', 'closed', 'late night', 'midnight', '11:42')) return startAfterHours();
    if (has(t, 'review', 'rate', 'stars', 'feedback')) return startReview();
    /* 60-sec smile quiz: word-start keywords only — audited 2026-10-23 that NO
       dental router keyword starts with 'qui', so the chip value 'quiz' can
       never be hijacked (the word-start 'buy' prefix bug class caught on
       real-estate, 2026-10-20, does not apply here). */
    /* 60-sec emergency quiz: trigger FIRST, before the family/prep/smile quiz
       triggers — the chip value 'emergency quiz' contains 'quiz', so the smile
       quiz's word-start 'quiz' match would otherwise hijack it into the smile
       quiz (the real-estate 'buy'/'buyer' bug class, 2026-10-20). ROUTER AUDIT
       2026-11-09 (topic choice): candidates were 'emergency quiz', 'insurance
       quiz', 'whitening quiz' — all three are structurally clean, but
       'emergency quiz' has the CLEANEST separation: the only earlier router
       branches are booking ('book'/'appoint'/'schedul'/'visit for'/'slot'),
       after-hours ('after hour'/'closed'/'late night'/'midnight'/'11:42') and
       review ('review'/'rate'/'stars'/'feedback') — none matches 'emergency
       quiz' or 'urgent quiz'; the emergency INFO branch ('emergency','urgent',
       'broken tooth','swollen',...) sits AFTER the quiz triggers, so bare
       'emergency' / 'toothache' / 'urgent' still reach it, never the quiz.
       ('insurance quiz' would also work — 'insurance'/'insur' info branch is
       likewise after the quiz triggers — but 'insurance' is also a booking-step
       reason keyword; 'whitening quiz' would also work — 'whiten' branch is
       after the quiz triggers — but 'whitening' is a smile-quiz Q1 chip, so
       the topic would blur into the smile quiz. Emergency triage is the most
       distinct, highest-intent fourth quiz.) Bare 'emergency' alone does NOT
       start the quiz — it falls through to the emergency info branch below. */
    /* 60-sec sensitivity quiz: trigger FIRST among quiz triggers, before the
       emergency/family/prep/smile quiz triggers — the chip value 'sensitivity
       quiz' contains 'quiz', so the smile quiz's word-start 'quiz' match would
       otherwise hijack it into the smile quiz (the real-estate 'buy'/'buyer'
       bug class, 2026-10-20). ROUTER AUDIT 2026-11-14 (topic choice):
       candidates were 'whitening quiz', 'kids quiz', 'checkup quiz',
       'sensitivity quiz', 'night-guard quiz', 'senior quiz', 'sports quiz'.
       'sensitivity quiz' is the CLEANEST: no router keyword anywhere matches
       'sensitivity' or 'sensitivity quiz' (the word appears only inside the
       whitening info COPY, never as a trigger); it is not a smile-quiz Q1 chip
       ('Whitening' is — so 'whitening quiz' would blur into the smile quiz),
       not a booking reason, not a family/kids branch keyword ('kids quiz'
       would blur into the family quiz; 'checkup quiz' would blur into the
       smile-quiz 'Just a checkup' chip); the only earlier router branches are
       booking ('book'/'appoint'/'schedul'/'visit for'/'slot'), after-hours
       ('after hour'/'closed'/'late night'/'midnight'/'11:42') and review
       ('review'/'rate'/'stars'/'feedback') — none matches 'sensitivity quiz'.
       Bare 'sensitivity' alone does NOT start the quiz — it falls through to
       the graceful fallback (same class as bare 'prep'). */
    /* 60-sec gum quiz: trigger FIRST among quiz triggers, before the
       implant/sensitivity/emergency/family/prep/smile quiz triggers — the chip
       value 'gum quiz' contains 'quiz', so the smile quiz's word-start 'quiz'
       match would otherwise hijack it into the smile quiz (the real-estate
       'buy'/'buyer' bug class, 2026-10-20). ROUTER AUDIT 2026-12-01 (topic
       choice): candidates were 'gum quiz', 'denture quiz', 'night-guard quiz',
       'senior quiz', 'sports quiz', 'whitening quiz', 'braces quiz'. 'gum quiz'
       is the CLEANEST: no earlier router branch matches it (booking,
       after-hours and review keywords share nothing with 'gum'/'quiz'); the
       word 'gum' appears in NO router branch anywhere, so bare 'gum' still
       falls through to the graceful fallback, never the quiz; it is not a
       smile-quiz Q1 chip ('Whitening' is — so 'whitening quiz' would blur
       into the smile quiz), not a booking reason ('Braces / Invisalign' is —
       so 'braces quiz' would blur too), not a family/kids branch keyword;
       'denture quiz' is likewise clean but blurs into the implant quiz's
       'Loose denture / bridge' Q1 chip; 'night-guard quiz' is clean ('guardian'
       insurance keyword needs the full word 'guardian', 'guard' alone never
       matches) but a narrower topic; 'senior quiz'/'sports quiz' are clean
       but lower-intent than gum health. Bare 'gum' alone does NOT start the
       quiz — it falls through to the graceful fallback below. */
    /* 60-sec night-guard quiz: trigger FIRST among quiz triggers, before the
       gum/implant/sensitivity/emergency/family/prep/smile quiz triggers — the
       chip value 'night-guard quiz' contains 'quiz', so the smile quiz's
       word-start 'quiz' match would otherwise hijack it into the smile quiz
       (the real-estate 'buy'/'buyer' bug class, 2026-10-20). ROUTER AUDIT
       2026-12-07 (topic choice, fresh static audit of every router branch):
       candidates were 'night-guard quiz', 'denture quiz', 'senior quiz',
       'sports quiz', 'whitening quiz', 'braces quiz'. 'night-guard quiz' is
       the CLEANEST HIGH-INTENT pick: no earlier router branch matches it —
       booking ('book'/'appoint'/'schedul'/'visit for'/'slot'), after-hours
       ('after hour'/'closed'/'late night'/'midnight'/'11:42') and review
       ('review'/'rate'/'stars'/'feedback') share nothing with
       'night'/'guard'/'quiz' ('late night' needs the literal phrase 'late
       night'; 'midnight' needs the literal word 'midnight'; neither appears
       in 'night-guard quiz'); the insurance 'guardian' keyword needs the full
       word 'guardian', so 'guard' alone never matches it; the word 'night'
       appears in NO router branch anywhere, so bare 'night-guard', bare
       'night' and bare 'guard' all still fall through to the graceful
       fallback, never the quiz; it is not a smile-quiz Q1 chip ('Whitening'
       is — so 'whitening quiz' would blur into the smile quiz), not a
       booking reason ('Braces / Invisalign' is — so 'braces quiz' would blur
       too), not a family/kids branch keyword; 'denture quiz' is likewise
       clean but blurs into the implant quiz's 'Loose denture / bridge' Q1
       chip; 'senior quiz'/'sports quiz' are clean but lower-intent than a
       custom night guard (high-value appliance, clear consultation path).
       Alias 'night guard quiz' (space, no hyphen) rides the same trigger for
       free-text users. Bare 'night-guard' alone does NOT start the quiz — it
       falls through to the graceful fallback below. */
    /* 60-sec veneer quiz: trigger FIRST among quiz triggers, before the
       night-guard/gum/implant/sensitivity/emergency/family/prep/smile quiz
       triggers — the chip value 'veneer quiz' contains 'quiz', so the smile
       quiz's word-start 'quiz' match would otherwise hijack it into the smile
       quiz (the real-estate 'buy'/'buyer' bug class, 2026-10-20). ROUTER AUDIT
       2026-12-12 (topic choice, fresh static audit of every router branch):
       candidates were 'veneer quiz', 'crown quiz', 'root-canal quiz' /
       'root canal quiz', 'sports quiz', 'senior quiz'. 'veneer quiz' is the
       CLEANEST HIGH-INTENT pick: the word 'veneer' appears NOWHERE else in
       widget.js or index.html (grep-verified, zero hits) — no router branch,
       no Q1 chip of any of the 8 existing quizzes, no booking reason; the
       only earlier router branches are booking ('book'/'appoint'/'schedul'/
       'visit for'/'slot'), after-hours ('after hour'/'closed'/'late night'/
       'midnight'/'11:42') and review ('review'/'rate'/'stars'/'feedback') —
       none matches 'veneer quiz'; bare 'veneer'/'veneers' fall through to the
       graceful fallback, never the quiz. 'crown quiz' is structurally clean
       ('crown' info branch sits AFTER the quiz triggers, bare 'crown' still
       reaches restorative info) but blurs into the smile quiz's 'Filling /
       Cavity' chip, the implant quiz's 'Loose denture / bridge' chip and the
       index.html 'Dental Crowns' menu card; 'root canal quiz' likewise works
       structurally but blurs into the emergency quiz's pain triage and the
       smile quiz's 'Toothache / urgent' chip; 'senior quiz'/'sports quiz' are
       clean but lower-intent than veneers (high-ticket cosmetic, clear
       consultation path). Alias 'veneers quiz' rides the same trigger. */
    /* 60-sec senior quiz: trigger FIRST among quiz triggers, before the
       veneer/night-guard/gum/implant/sensitivity/emergency/family/prep/smile
       quiz triggers \u2014 the chip value 'senior quiz' contains 'quiz', so the
       smile quiz's word-start 'quiz' match would otherwise hijack it into
       the smile quiz (the real-estate 'buy'/'buyer' bug class, 2026-10-20).
       ROUTER AUDIT 2026-12-17 (topic choice, fresh static audit of every
       router branch): candidates were 'senior quiz', 'sports quiz',
       'aligner quiz', 'wisdom quiz', 'sedation quiz', 'crown quiz',
       'denture quiz', 'bonding quiz', 'retainer quiz', 'mouthguard quiz'.
       'senior quiz' is the CLEANEST pick: the word 'senior' appears in
       widget.js ONLY inside prior router-audit comments (8 hits, all
       comments \u2014 no router branch, no Q1 chip of any of the 9 existing
       quizzes, no booking reason) and nowhere in index.html; the only
       earlier router branches are booking ('book'/'appoint'/'schedul'/
       'visit for'/'slot'), after-hours ('after hour'/'closed'/'late
       night'/'midnight'/'11:42') and review ('review'/'rate'/'stars'/
       'feedback') \u2014 none matches 'senior quiz'; bare 'senior'/'seniors'
       fall through to the graceful fallback, never the quiz. 'aligner
       quiz' rejected: 'aligner' is a booking-reason keyword ('Braces /
       Invisalign') + aligner info branch + index card. 'wisdom quiz'
       rejected: 'wisdom' sits in the restorative info branch + index
       'Wisdom Tooth Removal' card, blurs into emergency/extraction.
       'sedation quiz' rejected: 'sedation' is an anxiety-branch keyword +
       index copy. 'crown quiz'/'denture quiz' rejected again (blur into
       smile/implant chips, see 2026-12-12 audit). 'sports quiz' is clean
       (comment-only, like senior) but narrower/lower-intent;
       'bonding'/'retainer'/'mouthguard' are zero-hit but narrower and
       blur into veneer/aligner/night-guard respectively. Alias 'seniors
       quiz' rides the same trigger. */
    /* 60-sec second-opinion quiz: trigger FIRST among quiz triggers, before
       the senior/veneer/night-guard/gum/implant/sensitivity/emergency/family/
       prep/smile quiz triggers — the chip value 'second-opinion quiz'
       contains 'quiz', so the smile quiz's word-start 'quiz' match would
       otherwise hijack it into the smile quiz (the real-estate 'buy'/'buyer'
       bug class, 2026-10-20). ROUTER AUDIT 2026-12-22 (topic choice, fresh
       static audit of every router branch): candidates were
       'second-opinion quiz', 'sports quiz', 'breath quiz', 'new-patient quiz',
       'insurance quiz', 'whitening quiz', 'braces quiz', 'sleep quiz',
       'aligner quiz', 'wisdom quiz', 'sedation quiz', 'crown quiz',
       'denture quiz'. 'second-opinion quiz' is the CLEANEST pick: the words
       'second-opinion'/'opinion' appear NOWHERE in widget.js or index.html
       before this port (grep-verified, zero hits) — no router branch, no Q1
       chip of any of the 10 existing quizzes, no booking reason; the only
       earlier router branches are booking ('book'/'appoint'/'schedul'/
       'visit for'/'slot'), after-hours ('after hour'/'closed'/'late night'/
       'midnight'/'11:42') and review ('review'/'rate'/'stars'/'feedback')
       — none matches 'second-opinion quiz' or 'second opinion quiz'; bare
       'second-opinion'/'second opinion' fall through to the graceful
       fallback, never the quiz. It invents no service: the page already
       claims consultations, exams and an exact written quote at the visit.
       'sports quiz' is clean (comment-only) but narrower and implies a
       sports-mouthguard service the page never claims; 'breath quiz' blurs
       into the gum quiz's 'Bad breath / taste' Q1 chip; 'new-patient quiz'
       blurs into the prep quiz's 'First visit here' chip and the index
       'New patients welcome' copy; 'insurance quiz' is an info branch +
       greeting word; 'whitening quiz'/'braces quiz' are smile-quiz Q1 chips
       + booking reasons; 'sleep quiz' blurs into night-guard and implies a
       sleep service never claimed; aligner/wisdom/sedation/crown/denture
       rejected as in the 2026-12-17 audit. Alias 'second opinion quiz'
       (space, no hyphen) rides the same trigger. */
    if (has(t, 'second-opinion quiz', 'second opinion quiz')) return startSecondOpinionQuiz();
    if (has(t, 'senior quiz', 'seniors quiz')) return startSeniorQuiz();
    if (has(t, 'veneer quiz', 'veneers quiz')) return startVeneerQuiz();
    if (has(t, 'night-guard quiz', 'night guard quiz')) return startNightGuardQuiz();
    if (has(t, 'gum quiz')) return startGumQuiz();
    /* 60-sec implant quiz: trigger before the
       sensitivity/emergency/family/prep/smile quiz triggers — the chip value
       'implant quiz' contains 'quiz', so the smile quiz's word-start 'quiz'
       match would otherwise hijack it into the smile quiz (the real-estate
       'buy'/'buyer' bug class, 2026-10-20). ROUTER AUDIT 2026-11-19 (topic
       choice): candidates were 'implant quiz', 'gum quiz', 'night-guard quiz',
       'denture quiz', 'senior quiz', 'sports quiz'. 'implant quiz' is the
       CLEANEST: no earlier router branch matches it (booking, after-hours and
       review keywords share nothing with 'implant'/'quiz'); the implant INFO
       branch ('filling'/'cavity'/'crown'/'root canal'/'implant'/...) sits
       AFTER the quiz triggers, so bare 'implant' still reaches implant info,
       never the quiz; it is not a smile-quiz Q1 chip ('Whitening' is — so
       'whitening quiz' would blur into the smile quiz), not a booking reason,
       not a family/kids branch keyword ('kids quiz' would blur into the
       family quiz; 'checkup quiz' would blur into the smile-quiz 'Just a
       checkup' chip); the 'guardian' insurance keyword does not match
       'night-guard quiz' but that topic is narrower, and 'gum quiz'/'denture
       quiz' are likewise clean but lower-intent than implants. Alias
       'implants quiz' rides the same trigger. Bare 'implant' alone does NOT
       start the quiz — it falls through to the implant info branch below. */
    if (has(t, 'implant quiz', 'implants quiz')) return startImplantQuiz();
    if (has(t, 'sensitivity quiz')) return startSensitivityQuiz();
    if (has(t, 'emergency quiz', 'urgent quiz')) return startEmergencyQuiz();
    /* 60-sec family quiz: trigger BEFORE the prep-quiz trigger (and therefore
       before the smile-quiz trigger) — the chip value 'family quiz' contains
       'quiz', so the smile quiz's word-start 'quiz' match would otherwise
       hijack it into the smile quiz (the real-estate 'buy'/'buyer' bug class,
       2026-10-20). Bare 'family' alone does NOT start the quiz — it falls
       through to the existing family/kids service branch below. */
    if (has(t, 'family quiz')) return startFamilyQuiz();
    /* 60-sec consult-prep quiz: trigger BEFORE the smile-quiz trigger — the chip
       value 'prep quiz' contains 'quiz', so the smile quiz's word-start 'quiz'
       match would otherwise hijack it into the smile quiz (the real-estate
       'buy'/'buyer' bug class, 2026-10-20). Bare 'prep' alone triggers nothing. */
    if (has(t, 'prep quiz', 'consult prep quiz', 'consultation prep quiz')) return startPrepQuiz();
    if (has(t, 'quiz', 'smile quiz', 'dental quiz', 'find my treatment', 'match quiz')) return startQuiz();
    if (has(t, 'toothache', 'tooth pain', 'tooth hurt', 'emergency', 'urgent', 'broken tooth', 'cracked', 'chipped tooth', 'swollen', 'bleeding')) {
      return say('Tooth pain is the worst &mdash; let\'s not wait on it. &#129463;<br><br>We hold <b>same-day emergency slots</b> every weekday, and urgent cases jump the queue. Want me to <b>book you in</b> right now?',
        [{ label: '&#128197; Book an appointment' }, { label: '&#128336; Hours & location' }]);
    }
    if (has(t, 'insurance', 'insur', 'ppo', 'delta', 'cigna', 'aetna', 'metlife', 'guardian', 'coverage', 'covered', 'benefits', 'no insurance')) return say(insuranceHtml(), [{ label: '&#128197; Book an appointment' }]);
    /* location branch runs before service branches (house standard) */
    if (has(t, 'where', 'address', 'location', 'direction', 'park', 'find you')) {
      return say('Find us at <b>' + escapeHtml(BIZ.address) + '</b> &mdash; easy in-and-out in ' + escapeHtml(BIZ.city) + ', free parking right outside. &#128205;<br><br>' + callLinkHtml() + ' &mdash; we\'re happy to help anytime.',
        [{ label: '&#128197; Book an appointment' }]);
    }
    if (has(t, 'hour', 'open', 'close', 'when do you', 'what time')) return say(hoursHtml(), [{ label: '&#128197; Book an appointment' }]);
    if (has(t, 'whiten')) return say('Our in-office whitening lifts <b>up to 8 shades in one visit</b> &mdash; enamel-safe and sensitivity-managed. &#10024;<br><br>Want me to book your whitening consultation for an exact quote?', [{ label: '&#128197; Book an appointment' }]);
    if (has(t, 'invisalign', 'brace', 'aligner', 'straighten', 'orthodont')) return say('Yes &mdash; we offer <b>clear aligners</b> with a 3D smile preview, so you see the result before you commit. Book a consultation and the team will map your plan and pricing. Want to book?', [{ label: '&#128197; Book an appointment' }]);
    if (has(t, 'clean', 'hygiene', 'scaling', 'polish')) return say('Our gentle cleaning + full exam includes polish, gum check, and a complete treatment plan with zero pressure. Most visits take under an hour. Book a visit and you will get the exact quote upfront. &#129463;', [{ label: '&#128197; Book an appointment' }]);
    if (has(t, 'filling', 'cavity', 'crown', 'root canal', 'implant', 'extraction', 'wisdom')) return say('We\'ve got you covered &mdash; tooth-colored fillings, crowns, implants, root canals and more. Every treatment starts with a clear, written quote &mdash; <b>no surprise bills</b>. Want me to book an exam?', [{ label: '&#128197; Book an appointment' }]);
    if (has(t, 'kid', 'child', 'children', 'pediatric', 'toddler', 'family')) return say('We love little smiles! &#128118; <b>Gentle first visits</b> for kids, no scary drills talk, and parents stay chairside the whole time. Family block appointments available too.', [{ label: '&#128197; Book an appointment' }]);
    if (has(t, 'nervous', 'anxious', 'scared', 'afraid', 'sedation', 'gentle', 'pain-free', 'painful', 'does it hurt')) return say('You\'re not alone &mdash; and you\'re safe here. &#129293; <b>Gentle, judgment-free care</b> with sedation options for anxious patients. Most of our nervous patients tell us afterwards: <i>"that was it?"</i>', [{ label: '&#128197; Book an appointment' }]);
    if (has(t, 'service', 'treatment', 'offer', 'do you do', 'price list', 'menu')) return say(servicesHtml(), [{ label: '&#128197; Book an appointment' }]);
    if (has(t, 'price', 'cost', 'how much', 'expensive', 'cheap', '$$', 'fee')) return say('Every treatment plan is personalized, so the team gives you a <b>clear written quote</b> at your consultation &mdash; <b>no surprise bills</b>, ever. Want me to book you in?', [{ label: '&#129463; Our services' }]);
    if (has(t, 'human', 'person', 'real person', 'call you', 'phone number', 'speak to', 'dentist')) return say('Of course &mdash; ' + callLinkHtml() + ' during open hours and a real human picks up. But honestly? I can handle <b>appointments, insurance questions, and pricing</b> right here, even at 2 AM. &#128521;', defaultChips());
    if (has(t, 'thank', 'thanks', 'thx', 'great', 'awesome', 'perfect')) return say('Anytime! That\'s what I\'m here for. &#129463;', defaultChips());
    if (has(t, 'bye', 'goodbye', 'see you', 'later')) { S.mode = 'idle'; return say('Take care of that smile &mdash; see you soon at ' + escapeHtml(BIZ.name) + '! &#129463;'); }
    if (/\b(hi+|hello|hey+|hola|yo)\b/.test(t) || has(t, 'good morning', 'good evening')) return say('Hey hey! &#128075; What can I do for you &mdash; <b>services</b>, <b>insurance</b>, or shall I <b>book your appointment</b>?', defaultChips());
    if (has(t, 'no thanks', 'not now', 'nope', "i'm good", 'im good')) { S.mode = 'idle'; return say('No worries at all! I\'m here whenever you need me. &#129463;', defaultChips()); }

    /* graceful fallback — never dead-ends */
    S.lastTopic = text;
    return say('Great question &mdash; let me have the team confirm that for you. &#128172;<br><br>Meanwhile, can I help with an <b>appointment</b>, our <b>services</b>, or <b>insurance</b>?',
      [{ label: '&#128197; Book an appointment' }, { label: '&#129463; Our services' }, { label: '&#128336; Hours & location' }]);
  }

  function userSays(text, silent) {
    if (!text || !text.trim()) return Promise.resolve();
    text = text.trim();
    setChips([]);
    if (!silent) addUser(text);
    return route(text);
  }

  /* ---------- open / close ---------- */
  function openPanel(silent) {
    opened = true;
    panel.classList.add('open');
    bubble.classList.add('hidden');
    unread.classList.add('hidden');
    if (!greeted && !silent) greet();
  }
  function closePanel() {
    opened = false;
    panel.classList.remove('open');
    bubble.classList.remove('hidden');
  }

  function init() {
    panel = $('maya-panel'); msgs = $('maya-msgs'); chipsBox = $('maya-chips');
    input = $('maya-input'); bubble = $('maya-bubble'); unread = $('maya-unread'); closeBtn = $('maya-close');
    personalize();
    deepPersonalize();

    /* bubble click greets normally; hero CTA passes silent=true to skip straight to booking */
    bubble.addEventListener('click', function () { openPanel(); });
    closeBtn.addEventListener('click', closePanel);
    $('maya-send').addEventListener('click', function () { userSays(input.value); input.value = ''; input.focus(); });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { userSays(input.value); input.value = ''; }
    });

    /* hero CTA opens widget straight into booking */
    document.querySelectorAll('[data-action="book"]').forEach(function (b) {
      b.addEventListener('click', function (e) {
        e.preventDefault();
        openPanel(true); /* silent: goes straight to booking, no greeting */
        setTimeout(function () { if (S.mode === 'idle') startBooking(); }, FAST ? 50 : 600);
      });
    });

    /* proactive nudge — once, ~8s in */
    setTimeout(function () {
      if (!opened && !autoOpened) {
        autoOpened = true;
        unread.classList.remove('hidden');
        bubble.classList.add('hidden');
        panel.classList.add('open');
        opened = true;
        if (!greeted) greet();
      }
    }, FAST ? 600 : 8000);

    /* captured-leads inbox toggle (prospect-visible "Saved to your dashboard") */
    var idom = inboxDom();
    if (idom) {
      renderInbox();
      idom.toggle.addEventListener('click', function () {
        var isHidden = idom.panel.hasAttribute('hidden');
        if (isHidden) { idom.panel.removeAttribute('hidden'); renderInbox(); }
        else { idom.panel.setAttribute('hidden', ''); }
        idom.toggle.setAttribute('aria-expanded', isHidden ? 'true' : 'false');
      });
    }

    /* test hooks */
    window.__maya = {
      BIZ: BIZ, S: S,
      send: function (t) { openPanel(); return userSays(t); },
      open: openPanel, close: closePanel,
      pickStars: pickStars,
      saveLead: saveLead, renderInbox: renderInbox,
      getLeads: function () { return leads; },
      clearLeads: function () { leads = []; try { localStorage.removeItem(LEAD_KEY); } catch (e) {} renderInbox(); }
    };
    window.__getLeads = function () { return leads; };
    window.__clearLeads = function () { leads = []; try { localStorage.removeItem(LEAD_KEY); } catch (e) {} renderInbox(); };
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
